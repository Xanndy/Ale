(() => {
  const STORAGE_KEY = 'techfix_os_state_v1';
  const DEFAULT_STATE = {
    shop: { name: 'TechFix OS', phone: 'Assistência & Bancada', whatsapp: '', address: '', defaultWarrantyMonths: 3 },
    orders: [], clients: [], transactions: [],
    ui: { tab: 'dashboard', search: '', orderFilter: 'all', warrantyFilter: 'all' }
  };
  let state = loadState();
  let activeModalCleanup = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(DEFAULT_STATE), ...parsed,
        shop: { ...DEFAULT_STATE.shop, ...(parsed.shop || {}) },
        ui: { ...DEFAULT_STATE.ui, ...(parsed.ui || {}) },
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        clients: Array.isArray(parsed.clients) ? parsed.clients : [],
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : []
      };
    } catch { return structuredClone(DEFAULT_STATE); }
  }

  function saveState() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  function uid(prefix = 'id') { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }
  function formatMoney(value) { return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }
  function formatDate(iso) { if (!iso) return '—'; const d = new Date(iso); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('pt-BR'); }
  function escapeHtml(str = '') {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function showToast(message, type = 'success') {
    const toast = document.getElementById('toast'), msg = document.getElementById('toast-msg');
    if (!toast || !msg) return;
    toast.classList.remove('bg-emerald-600', 'bg-rose-600', 'bg-blue-600');
    toast.classList.add(type === 'error' ? 'bg-rose-600' : type === 'info' ? 'bg-blue-600' : 'bg-emerald-600');
    msg.textContent = message; toast.classList.remove('hidden');
    clearTimeout(showToast._timer); showToast._timer = setTimeout(() => toast.classList.add('hidden'), 2800);
  }
  function refreshIcons() { if (window.lucide && typeof window.lucide.createIcons === 'function') window.lucide.createIcons(); }
  function syncBranding() {
    const dTitle = document.getElementById('brand-title-desktop'), dPhone = document.getElementById('brand-phone-desktop'), mTitle = document.getElementById('brand-title-mobile');
    if (dTitle) dTitle.textContent = state.shop.name || 'TechFix OS';
    if (dPhone) dPhone.textContent = state.shop.phone || 'Assistência & Bancada';
    if (mTitle) mTitle.textContent = state.shop.name || 'TechFix OS';
    document.title = `${state.shop.name || 'TechFix OS'} — Gestão de Assistência Técnica`;
  }
  function getWarrantyInfo(order) {
    const months = Number(order.warrantyMonths || 0);
    if (!months || !order.deliveredAt) return { status: 'none', label: 'Sem garantia', expiresAt: null, daysLeft: null };
    const expires = new Date(order.deliveredAt); expires.setMonth(expires.getMonth() + months);
    const diffDays = Math.ceil((expires.getTime() - Date.now()) / 86400000);
    if (diffDays < 0) return { status: 'expired', label: 'Vencida', expiresAt: expires.toISOString(), daysLeft: diffDays };
    if (diffDays <= 15) return { status: 'expiring', label: `Vence em ${diffDays}d`, expiresAt: expires.toISOString(), daysLeft: diffDays };
    return { status: 'active', label: `Ativa (${diffDays}d)`, expiresAt: expires.toISOString(), daysLeft: diffDays };
  }
  function matchesSearch(order) {
    const q = (state.ui.search || '').trim().toLowerCase();
    if (!q) return true;
    return [order.code, order.clientName, order.phone, order.device, order.issue, order.status].join(' ').toLowerCase().includes(q);
  }
  function navigate(tab) {
    const valid = ['dashboard', 'orders', 'warranty', 'clients', 'finance', 'reset'];
    state.ui.tab = valid.includes(tab) ? tab : 'dashboard';
    saveState(); updateNavStyles(); renderView();
  }
  function updateNavStyles() {
    const active = state.ui.tab;
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === active;
      btn.className = `nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${isActive ? 'bg-blue-600/15 text-blue-400 border border-blue-500/30' : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'}`;
    });
    document.querySelectorAll('.mob-btn').forEach((btn) => {
      btn.className = `mob-btn flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${btn.dataset.tab === active ? 'text-blue-400' : 'text-slate-400'}`;
    });
  }
  function handleSearch(value) { state.ui.search = value || ''; saveState(); renderView(); }
  function statusBadge(status) {
    const map = {
      open: ['Aberta', 'bg-amber-500/15 text-amber-300 border-amber-500/30'],
      repair: ['Em bancada', 'bg-blue-500/15 text-blue-300 border-blue-500/30'],
      ready: ['Pronta', 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'],
      delivered: ['Entregue', 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30']
    };
    const [label, cls] = map[status] || ['Aberta', 'bg-slate-700 text-slate-200 border-slate-600'];
    return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}">${label}</span>`;
  }
  function getFinanceTotals() {
    let income = 0, expense = 0;
    for (const tx of state.transactions) { if (tx.type === 'expense') expense += Number(tx.amount || 0); else income += Number(tx.amount || 0); }
    return { income, expense, balance: income - expense };
  }
  function renderView() {
    const container = document.getElementById('app-view');
    if (!container) return;
    syncBranding(); updateNavStyles();
    const views = {
      orders: renderOrdersView, warranty: renderWarrantyView, clients: renderClientsView,
      finance: renderFinanceView, reset: renderResetView, dashboard: renderDashboardView
    };
    container.innerHTML = (views[state.ui.tab] || renderDashboardView)();
    refreshIcons();
  }
  function renderDashboardView() {
    const filtered = state.orders.filter(matchesSearch);
    const openCount = state.orders.filter((o) => o.status !== 'delivered').length;
    const warrantyActive = state.orders.filter((o) => getWarrantyInfo(o).status === 'active').length;
    const { balance } = getFinanceTotals();
    const rows = filtered.slice(0, 8).map((o) => `<tr class="border-t border-slate-800/80 hover:bg-slate-800/40"><td class="py-3 px-4 font-mono text-xs text-sky-400">${escapeHtml(o.code)}</td><td class="py-3 px-4"><div class="font-medium text-sm text-white">${escapeHtml(o.clientName)}</div><div class="text-xs text-slate-400">${escapeHtml(o.device)}</div></td><td class="py-3 px-4">${statusBadge(o.status)}</td><td class="py-3 px-4 text-right font-medium text-sm">${formatMoney(o.price)}</td><td class="py-3 px-4 text-right"><button onclick="openOrderDetail('${o.id}')" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200">Abrir</button></td></tr>`).join('');
    return `<div class="flex flex-wrap items-center justify-between gap-3"><div><h2 class="text-xl font-bold text-white">Visão Geral</h2><p class="text-sm text-slate-400">Resumo da bancada, garantias e caixa.</p></div><button onclick="openNewOSModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2.5 rounded-xl"><i data-lucide="plus" class="w-4 h-4"></i> Nova OS</button></div><div class="grid grid-cols-2 lg:grid-cols-4 gap-4"><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">OS em aberto</div><div class="text-2xl font-bold text-white mt-1">${openCount}</div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Clientes</div><div class="text-2xl font-bold text-white mt-1">${state.clients.length}</div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Garantias ativas</div><div class="text-2xl font-bold text-emerald-400 mt-1">${warrantyActive}</div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Saldo em caixa</div><div class="text-2xl font-bold ${balance >= 0 ? 'text-cyan-400' : 'text-rose-400'} mt-1">${formatMoney(balance)}</div></div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden"><div class="px-4 py-3 border-b border-slate-800 flex items-center justify-between"><h3 class="font-semibold text-sm text-white">Ordens recentes</h3><button onclick="navigate('orders')" class="text-xs text-sky-400 hover:underline">Ver todas</button></div><div class="overflow-x-auto"><table class="w-full text-left"><thead class="bg-slate-950/60 text-xs text-slate-400"><tr><th class="py-2.5 px-4">OS</th><th class="py-2.5 px-4">Cliente / Aparelho</th><th class="py-2.5 px-4">Status</th><th class="py-2.5 px-4 text-right">Valor</th><th class="py-2.5 px-4 text-right">Ação</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="py-8 text-center text-sm text-slate-500">Nenhuma ordem encontrada.</td></tr>'}</tbody></table></div></div>`;
  }
  function renderOrdersView() {
    const filter = state.ui.orderFilter || 'all';
    const list = state.orders.filter((o) => matchesSearch(o) && (filter === 'all' || o.status === filter));
    const filters = [['all', 'Todas'], ['open', 'Abertas'], ['repair', 'Em bancada'], ['ready', 'Prontas'], ['delivered', 'Entregues']];
    return `<div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-bold text-white">Ordens de Serviço</h2><button onclick="openNewOSModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium px-4 py-2 rounded-xl"><i data-lucide="plus" class="w-4 h-4"></i> Nova OS</button></div><div class="flex flex-wrap gap-2">${filters.map(([k, l]) => `<button onclick="setOrderFilter('${k}')" class="px-3 py-1.5 rounded-xl text-xs font-medium border ${filter === k ? 'bg-blue-600 text-white border-blue-500' : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'}">${l}</button>`).join('')}</div><div class="grid gap-3">${list.map((o) => `<div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"><div class="space-y-1"><div class="flex items-center gap-2 flex-wrap"><span class="font-mono text-xs text-sky-400">${escapeHtml(o.code)}</span>${statusBadge(o.status)}<span class="text-xs text-slate-400">${formatDate(o.createdAt)}</span></div><div class="font-semibold text-white">${escapeHtml(o.clientName)} — <span class="text-slate-300 font-normal">${escapeHtml(o.device)}</span></div><div class="text-xs text-slate-400">${escapeHtml(o.issue || 'Sem descrição')}</div></div><div class="flex items-center gap-2 self-end sm:self-center"><span class="font-semibold text-sm text-emerald-400 mr-1">${formatMoney(o.price)}</span><button onclick="openOrderDetail('${o.id}')" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-white">Detalhes</button><button onclick="deleteOrder('${o.id}')" class="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400" title="Excluir OS"><i data-lucide="trash-2" class="w-4 h-4"></i></button></div></div>`).join('') || '<div class="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">Nenhuma OS neste filtro.</div>'}</div>`;
  }
  function renderWarrantyView() {
    const filter = state.ui.warrantyFilter || 'all';
    const items = state.orders.filter(matchesSearch).map((o) => ({ order: o, info: getWarrantyInfo(o) })).filter(({ info }) => filter === 'all' ? info.status !== 'none' : info.status === filter);
    return `<div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-bold text-white">Garantias</h2><div class="flex gap-2">${[['all', 'Todas'], ['active', 'Ativas'], ['expiring', 'Vencendo'], ['expired', 'Vencidas']].map(([k, l]) => `<button onclick="setWarrantyFilter('${k}')" class="px-3 py-1.5 rounded-xl text-xs font-medium border ${filter === k ? 'bg-emerald-600 text-white border-emerald-500' : 'bg-slate-900 text-slate-300 border-slate-800'}">${l}</button>`).join('')}</div></div><div class="grid gap-3">${items.map(({ order, info }) => `<div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"><div><div class="font-semibold text-white">${escapeHtml(order.code)} — ${escapeHtml(order.clientName)}</div><div class="text-xs text-slate-400">${escapeHtml(order.device)} • ${order.warrantyMonths} meses • Vence em ${formatDate(info.expiresAt)}</div></div><div class="flex items-center gap-2"><span class="px-2.5 py-1 rounded-full text-xs font-medium ${info.status === 'active' ? 'bg-emerald-500/15 text-emerald-300' : info.status === 'expiring' ? 'bg-amber-500/15 text-amber-300' : 'bg-rose-500/15 text-rose-300'}">${info.label}</span><button onclick="openOrderDetail('${order.id}')" class="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs">Ver OS</button></div></div>`).join('') || '<div class="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">Nenhuma garantia encontrada.</div>'}</div>`;
  }
  function renderClientsView() {
    const q = (state.ui.search || '').trim().toLowerCase();
    const list = state.clients.filter((c) => !q || `${c.name} ${c.phone}`.toLowerCase().includes(q));
    return `<div class="flex items-center justify-between gap-3"><h2 class="text-xl font-bold text-white">Clientes</h2><button onclick="openNewOSModal()" class="bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium px-3.5 py-2 rounded-xl">Novo Cliente / OS</button></div><div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">${list.map((c) => `<div class="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-1"><div class="font-semibold text-white">${escapeHtml(c.name)}</div><div class="text-xs text-sky-400">${escapeHtml(c.phone || 'Sem telefone')}</div><div class="text-xs text-slate-400">OS registradas: ${state.orders.filter((o) => o.phone === c.phone || o.clientName === c.name).length}</div></div>`).join('') || '<div class="col-span-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-sm text-slate-500">Nenhum cliente cadastrado ainda.</div>'}</div>`;
  }
  function renderFinanceView() {
    const { income, expense, balance } = getFinanceTotals();
    return `<div class="flex flex-wrap items-center justify-between gap-3"><h2 class="text-xl font-bold text-white">Financeiro</h2><button onclick="openTransactionModal()" class="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium px-4 py-2 rounded-xl"><i data-lucide="plus" class="w-4 h-4"></i> Lançamento</button></div><div class="grid grid-cols-1 sm:grid-cols-3 gap-4"><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Entradas</div><div class="text-xl font-bold text-emerald-400 mt-1">${formatMoney(income)}</div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Saídas</div><div class="text-xl font-bold text-rose-400 mt-1">${formatMoney(expense)}</div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl p-4"><div class="text-xs text-slate-400">Saldo</div><div class="text-xl font-bold text-cyan-400 mt-1">${formatMoney(balance)}</div></div></div><div class="bg-slate-900 border border-slate-800 rounded-2xl divide-y divide-slate-800">${state.transactions.slice().reverse().map((tx) => `<div class="p-4 flex items-center justify-between gap-3"><div><div class="text-sm font-medium text-white">${escapeHtml(tx.description || 'Lançamento')}</div><div class="text-xs text-slate-400">${formatDate(tx.date)}</div></div><div class="font-semibold text-sm ${tx.type === 'expense' ? 'text-rose-400' : 'text-emerald-400'}">${tx.type === 'expense' ? '-' : '+'}${formatMoney(tx.amount)}</div></div>`).join('') || '<div class="p-8 text-center text-sm text-slate-500">Sem lançamentos no caixa.</div>'}</div>`;
  }
  function renderResetView() {
    return `<div class="max-w-2xl space-y-4"><h2 class="text-xl font-bold text-white">Reset & Dados</h2><div class="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"><div class="flex flex-wrap gap-3"><button onclick="exportBackup()" class="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-sm font-medium">Exportar JSON</button><label class="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium cursor-pointer">Importar JSON<input type="file" accept="application/json" class="hidden" onchange="importBackup(event)" /></label></div><div class="pt-4 border-t border-slate-800 space-y-3"><p class="text-xs text-rose-300">Digite <strong>RESETAR</strong> para apagar todas as OS, clientes e lançamentos.</p><div class="flex gap-2"><input id="reset-confirm-input" type="text" placeholder="RESETAR" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white outline-none" /><button onclick="confirmFactoryReset()" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-medium">Limpar Tudo</button></div></div></div></div>`;
  }
  function openModal(html, cleanup = null) {
    const backdrop = document.getElementById('modal-backdrop'), box = document.getElementById('modal-box');
    if (!backdrop || !box) return;
    if (typeof activeModalCleanup === 'function') activeModalCleanup();
    activeModalCleanup = cleanup; box.innerHTML = html; backdrop.classList.remove('hidden'); refreshIcons();
  }
  function closeModal() {
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
    if (typeof activeModalCleanup === 'function') activeModalCleanup();
    activeModalCleanup = null;
  }
  function attachSignaturePad(canvasId, clearBtnId) {
    const canvas = document.getElementById(canvasId), clearBtn = document.getElementById(clearBtnId);
    if (!canvas) return () => '';
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    let drawing = false;
    const getPos = (e) => {
      const rect = canvas.getBoundingClientRect(), src = e.touches ? e.touches[0] : e;
      return { x: (src.clientX - rect.left) * (canvas.width / rect.width), y: (src.clientY - rect.top) * (canvas.height / rect.height) };
    };
    const start = (e) => { e.preventDefault(); drawing = true; const p = getPos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const move = (e) => { if (!drawing) return; e.preventDefault(); const p = getPos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); };
    const end = () => { drawing = false; };
    canvas.addEventListener('pointerdown', start); canvas.addEventListener('pointermove', move); window.addEventListener('pointerup', end);
    if (clearBtn) clearBtn.onclick = () => ctx.clearRect(0, 0, canvas.width, canvas.height);
    return () => canvas.toDataURL('image/png');
  }
  function openNewOSModal() {
    openModal(`<form onsubmit="submitNewOS(event)" class="p-6 space-y-4"><div class="flex items-center justify-between"><h3 class="text-lg font-bold text-white">Nova Ordem de Serviço</h3><button type="button" onclick="closeModal()" class="text-slate-400 hover:text-white"><i data-lucide="x" class="w-5 h-5"></i></button></div><div class="grid sm:grid-cols-2 gap-3"><input name="clientName" required placeholder="Nome do cliente" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="phone" placeholder="WhatsApp / Telefone" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="device" required placeholder="Aparelho (ex: Galaxy A05)" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="price" type="number" step="0.01" min="0" value="0" placeholder="Valor (R$)" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><select name="warrantyMonths" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm"><option value="0">Sem garantia</option><option value="1">1 mês</option><option value="3" ${state.shop.defaultWarrantyMonths === 3 ? 'selected' : ''}>3 meses</option><option value="6">6 meses</option><option value="12">12 meses</option></select><select name="status" class="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm"><option value="open">Aberta</option><option value="repair">Em bancada</option><option value="ready">Pronta</option></select></div><textarea name="issue" rows="3" placeholder="Defeito / observações" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm"></textarea><div class="grid sm:grid-cols-2 gap-3"><div class="space-y-1"><div class="flex justify-between text-xs text-slate-400"><span>Assinatura Técnico</span><button type="button" id="clear-tech-sig" class="text-sky-400">Limpar</button></div><canvas id="sig-tech" width="320" height="110" class="w-full bg-slate-950 border border-slate-800 rounded-xl touch-none"></canvas></div><div class="space-y-1"><div class="flex justify-between text-xs text-slate-400"><span>Assinatura Cliente</span><button type="button" id="clear-client-sig" class="text-sky-400">Limpar</button></div><canvas id="sig-client" width="320" height="110" class="w-full bg-slate-950 border border-slate-800 rounded-xl touch-none"></canvas></div></div><div class="flex justify-end gap-2 pt-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-800 text-sm">Cancelar</button><button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium">Salvar OS</button></div></form>`);
    window.__pendingSigGetters = { getTech: attachSignaturePad('sig-tech', 'clear-tech-sig'), getClient: attachSignaturePad('sig-client', 'clear-client-sig') };
  }
  function submitNewOS(e) {
    e.preventDefault();
    const fd = new FormData(e.target), clientName = String(fd.get('clientName') || '').trim(), phone = String(fd.get('phone') || '').trim(), price = Number(fd.get('price') || 0), status = String(fd.get('status') || 'open');
    const order = {
      id: uid('os'), code: `OS-${String(state.orders.length + 1).padStart(4, '0')}`, clientName, phone,
      device: String(fd.get('device') || '').trim(), issue: String(fd.get('issue') || '').trim(), price,
      warrantyMonths: Number(fd.get('warrantyMonths') || 0), status, createdAt: new Date().toISOString(),
      deliveredAt: status === 'delivered' ? new Date().toISOString() : null,
      sigTech: window.__pendingSigGetters?.getTech?.() || '', sigClient: window.__pendingSigGetters?.getClient?.() || ''
    };
    state.orders.unshift(order);
    if (clientName && !state.clients.some((c) => c.name.toLowerCase() === clientName.toLowerCase() && c.phone === phone)) state.clients.push({ id: uid('cli'), name: clientName, phone });
    if (price > 0) state.transactions.push({ id: uid('tx'), type: 'income', description: `${order.code} — ${order.device}`, amount: price, date: new Date().toISOString() });
    saveState(); closeModal(); renderView(); showToast(`Ordem ${order.code} criada!`);
  }
  function openOrderDetail(id) {
    const o = state.orders.find((item) => item.id === id); if (!o) return;
    const w = getWarrantyInfo(o);
    openModal(`<div class="p-6 space-y-4"><div id="print-area" class="space-y-3 bg-slate-950 border border-slate-800 rounded-2xl p-5"><div class="flex items-start justify-between gap-2"><div><div class="text-xs text-sky-400 font-mono">${escapeHtml(o.code)}</div><h3 class="text-lg font-bold text-white">${escapeHtml(state.shop.name)}</h3><p class="text-xs text-slate-400">${escapeHtml(state.shop.phone)}</p></div>${statusBadge(o.status)}</div><div class="grid sm:grid-cols-2 gap-2 text-sm pt-2 border-t border-slate-800"><div><span class="text-slate-400">Cliente:</span> ${escapeHtml(o.clientName)}</div><div><span class="text-slate-400">Telefone:</span> ${escapeHtml(o.phone || '—')}</div><div><span class="text-slate-400">Aparelho:</span> ${escapeHtml(o.device)}</div><div><span class="text-slate-400">Valor:</span> ${formatMoney(o.price)}</div><div><span class="text-slate-400">Garantia:</span> ${escapeHtml(w.label)}</div><div><span class="text-slate-400">Entrada:</span> ${formatDate(o.createdAt)}</div></div><p class="text-sm text-slate-300 pt-2 border-t border-slate-800">${escapeHtml(o.issue || 'Sem observações')}</p><div class="grid grid-cols-2 gap-3 pt-2">${o.sigTech ? `<img src="${o.sigTech}" alt="Assinatura técnico" class="h-16 object-contain bg-slate-900 rounded-lg border border-slate-800" />` : '<div class="text-xs text-slate-500">Sem assinatura técnico</div>'}${o.sigClient ? `<img src="${o.sigClient}" alt="Assinatura cliente" class="h-16 object-contain bg-slate-900 rounded-lg border border-slate-800" />` : '<div class="text-xs text-slate-500">Sem assinatura cliente</div>'}</div></div><div class="flex flex-wrap items-center justify-between gap-2 no-print"><div class="flex gap-1.5 flex-wrap">${['open', 'repair', 'ready', 'delivered'].map((st) => `<button onclick="updateOrderStatus('${o.id}', '${st}')" class="px-3 py-1.5 rounded-xl text-xs bg-slate-800 hover:bg-slate-700">${st}</button>`).join('')}</div><div class="flex gap-2"><button onclick="window.print()" class="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium">Imprimir</button><button onclick="captureOrderCard()" class="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium">Salvar PNG</button><button onclick="closeModal()" class="px-3 py-2 rounded-xl bg-slate-800 text-xs">Fechar</button></div></div></div>`);
  }
  function updateOrderStatus(id, status) {
    const o = state.orders.find((item) => item.id === id); if (!o) return;
    o.status = status; if (status === 'delivered' && !o.deliveredAt) o.deliveredAt = new Date().toISOString();
    saveState(); renderView(); openOrderDetail(id); showToast('Status atualizado!');
  }
  function deleteOrder(id) { state.orders = state.orders.filter((o) => o.id !== id); saveState(); renderView(); showToast('OS removida.', 'info'); }
  async function captureOrderCard() {
    const el = document.getElementById('print-area');
    if (!el || typeof window.html2canvas !== 'function') { showToast('Captura indisponível.', 'error'); return; }
    const canvas = await window.html2canvas(el, { backgroundColor: '#020617' });
    const link = document.createElement('a'); link.download = `ordem-servico-${Date.now()}.png`; link.href = canvas.toDataURL('image/png'); link.click();
    showToast('Imagem salva!');
  }
  function openShopSettingsModal() {
    openModal(`<form onsubmit="submitShopSettings(event)" class="p-6 space-y-4"><div class="flex items-center justify-between"><h3 class="text-lg font-bold text-white">Dados da Assistência</h3><button type="button" onclick="closeModal()" class="text-slate-400 hover:text-white"><i data-lucide="x" class="w-5 h-5"></i></button></div><input name="name" required value="${escapeHtml(state.shop.name)}" placeholder="Nome da assistência" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="phone" value="${escapeHtml(state.shop.phone)}" placeholder="Telefone / subtítulo" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="address" value="${escapeHtml(state.shop.address)}" placeholder="Endereço" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><label class="block text-xs text-slate-400">Garantia padrão (meses)<input name="defaultWarrantyMonths" type="number" min="0" max="36" value="${Number(state.shop.defaultWarrantyMonths || 3)}" class="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm text-white" /></label><div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-800 text-sm">Cancelar</button><button type="submit" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium">Salvar</button></div></form>`);
  }
  function submitShopSettings(e) {
    e.preventDefault(); const fd = new FormData(e.target);
    state.shop = { ...state.shop, name: String(fd.get('name') || 'TechFix OS').trim(), phone: String(fd.get('phone') || '').trim(), address: String(fd.get('address') || '').trim(), defaultWarrantyMonths: Number(fd.get('defaultWarrantyMonths') || 0) };
    saveState(); closeModal(); renderView(); showToast('Dados da assistência salvos!');
  }
  function openTransactionModal() {
    openModal(`<form onsubmit="submitTransaction(event)" class="p-6 space-y-4"><h3 class="text-lg font-bold text-white">Novo Lançamento</h3><select name="type" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm"><option value="income">Entrada</option><option value="expense">Saída</option></select><input name="description" required placeholder="Descrição (ex: Tela A05, Peça)" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><input name="amount" type="number" step="0.01" min="0.01" required placeholder="Valor (R$)" class="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-sm" /><div class="flex justify-end gap-2"><button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl bg-slate-800 text-sm">Cancelar</button><button type="submit" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium">Registrar</button></div></form>`);
  }
  function submitTransaction(e) {
    e.preventDefault(); const fd = new FormData(e.target);
    state.transactions.push({ id: uid('tx'), type: String(fd.get('type') || 'income'), description: String(fd.get('description') || '').trim(), amount: Number(fd.get('amount') || 0), date: new Date().toISOString() });
    saveState(); closeModal(); renderView(); showToast('Lançamento salvo!');
  }
  function setOrderFilter(filter) { state.ui.orderFilter = filter; saveState(); renderView(); }
  function setWarrantyFilter(filter) { state.ui.warrantyFilter = filter; saveState(); renderView(); }
  function exportBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `techfix-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click(); URL.revokeObjectURL(url); showToast('Backup exportado!');
  }
  function importBackup(e) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || '{}'));
        state = { ...structuredClone(DEFAULT_STATE), ...data, shop: { ...DEFAULT_STATE.shop, ...(data.shop || {}) }, ui: { ...DEFAULT_STATE.ui, ...(data.ui || {}) } };
        saveState(); renderView(); showToast('Backup importado!');
      } catch { showToast('Arquivo JSON inválido.', 'error'); }
    };
    reader.readAsText(file);
  }
  function confirmFactoryReset() {
    const input = document.getElementById('reset-confirm-input');
    if (!input || input.value.trim().toUpperCase() !== 'RESETAR') { showToast('Digite RESETAR para confirmar.', 'error'); return; }
    state = structuredClone(DEFAULT_STATE); saveState(); renderView(); showToast('Dados apagados.', 'info');
  }
  document.addEventListener('DOMContentLoaded', () => {
    const backdrop = document.getElementById('modal-backdrop');
    if (backdrop) backdrop.addEventListener('click', (e) => { if (e.target === backdrop) closeModal(); });
    const searchInput = document.getElementById('global-search');
    if (searchInput && state.ui.search) searchInput.value = state.ui.search;
    renderView();
  });
  Object.assign(window, {
    navigate, handleSearch, openNewOSModal, submitNewOS, openOrderDetail, updateOrderStatus, deleteOrder,
    captureOrderCard, openShopSettingsModal, submitShopSettings, openTransactionModal, submitTransaction,
    setOrderFilter, setWarrantyFilter, exportBackup, importBackup, confirmFactoryReset, closeModal
  });
})();
