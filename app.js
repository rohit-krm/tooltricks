const CLEAN_PATH = window.location.pathname.replace(/\/+$/, '') || '/';
const IS_SUPER_ADMIN_ROUTE = CLEAN_PATH === '/admin';
const INITIAL_MANAGE_ID = CLEAN_PATH.startsWith('/manage/') ? decodeURIComponent(CLEAN_PATH.slice(8)) : null;
const INITIAL_TOOL_ID = CLEAN_PATH.startsWith('/t/') ? decodeURIComponent(CLEAN_PATH.slice(3)) : null;
const DASHBOARD_CACHE_KEY = 'tt_dashboard_snapshot_v3';

const AppState = {
  idToken: null,
  adminToken: sessionStorage.getItem('tt_super_admin_token') || '',
  user: null,
  isSuperAdminRoute: IS_SUPER_ADMIN_ROUTE,
  pendingManageId: INITIAL_MANAGE_ID,
  pendingToolId: INITIAL_TOOL_ID,
  activePortalTab: 'STUDIO',
  groups: [],
  myTools: [],
  exploreTools: [],
  bugs: [],
  versions: [],
  activeGroupId: 'ALL',
  searchQuery: '',
  currentTool: null,
  userBugType: 'Bug'
};

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

document.addEventListener('DOMContentLoaded', async () => {
  if (AppState.isSuperAdminRoute) {
    document.getElementById('authTitle').textContent = 'Platform Control';
    document.getElementById('authSubtitle').textContent = 'Restricted Super-Admin Verification';
  }
  bindCoreEvents();
  await bootstrapApp();
});

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `fixed bottom-5 right-5 z-[100] max-w-xs rounded-xl px-4 py-3 text-sm text-white shadow-xl ${
    isError ? 'bg-rose-600' : 'bg-slate-900'
  }`;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

// Reusable Confirmation Dialog Helper
function askConfirmation(title, message, confirmLabel = 'Confirm', isDanger = false) {
  return new Promise((resolve) => {
    const modal = document.getElementById('actionConfirmModal');
    const okBtn = document.getElementById('okConfirmBtn');
    const cancelBtn = document.getElementById('cancelConfirmBtn');

    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalText').textContent = message;
    okBtn.textContent = confirmLabel;
    okBtn.className = isDanger
      ? 'rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700'
      : 'rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-700';

    modal.classList.remove('hidden');
    modal.classList.add('flex');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(result);
    };

    okBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);
  });
}

async function apiCall(action, payload = {}, isPost = false) {
  const body = Object.assign({ action }, payload);
  if (AppState.idToken) body.id_token = AppState.idToken;
  if (AppState.adminToken && !body.adminToken) body.adminToken = AppState.adminToken;

  if (!isPost) {
    const qs = new URLSearchParams();
    Object.entries(body).forEach(([k, v]) => {
      if (v !== undefined && v !== null) qs.append(k, String(v));
    });
    const res = await fetch(`${TOOLTRICKS_CONFIG.API_URL}?${qs.toString()}`);
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Request failed');
    return data;
  }

  const res = await fetch(TOOLTRICKS_CONFIG.API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function trackGaPageView(path, title) {
  if (typeof window.gtag === 'function') {
    window.gtag('event', 'page_view', { page_path: path, page_title: title || document.title });
  }
}

function applyDashboardPayload(data, handleInitialRoutes = true) {
  if (data.sessionToken) {
    AppState.idToken = data.sessionToken;
    localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, data.sessionToken);
  }

  AppState.user = data.user;
  AppState.groups = data.groups || [];
  AppState.myTools = data.myTools || [];
  AppState.exploreTools = data.exploreTools || [];
  AppState.bugs = data.bugs || [];
  AppState.versions = data.versions || [];

  document.getElementById('authGate').classList.add('hidden');
  const shell = document.getElementById('appShell');
  shell.classList.remove('hidden');
  shell.classList.add('flex');

  const uName = AppState.user.name || 'Creator';
  document.getElementById('topUserName').textContent = uName.split(' ')[0];
  document.getElementById('dropUserName').textContent = uName;
  document.getElementById('dropUserEmail').textContent = AppState.user.email;

  if (AppState.user.picture) {
    const img = document.getElementById('userDpImg');
    img.src = AppState.user.picture;
    img.classList.remove('hidden');
    document.getElementById('userDpFallback').classList.add('hidden');
  } else {
    document.getElementById('userDpFallback').textContent = uName.charAt(0).toUpperCase();
  }

  switchPortalTab(AppState.activePortalTab, false);
  if (window.refreshGroupsDatalist) window.refreshGroupsDatalist();

  if (handleInitialRoutes) {
    if (AppState.pendingManageId && window.openManagePage) {
      const mId = AppState.pendingManageId;
      AppState.pendingManageId = null;
      window.openManagePage(mId, false);
    }
    if (AppState.pendingToolId) {
      const tId = AppState.pendingToolId;
      AppState.pendingToolId = null;
      launchTool(tId, false);
    }
  }
}

async function bootstrapApp() {
  const loader = document.getElementById('authLoader');
  const errBox = document.getElementById('authError');
  const savedToken = localStorage.getItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
  if (savedToken) AppState.idToken = savedToken;

  // PUBLIC-FIRST ROUTE: Visitor opens /t/<tool_id> directly WITHOUT login!
  if (AppState.pendingToolId && !AppState.isSuperAdminRoute) {
    const tId = AppState.pendingToolId;
    AppState.pendingToolId = null;
    await launchTool(tId, false);
    if (savedToken) loadDashboardData(false).catch(() => {});
    return;
  }

  try {
    if (savedToken) {
      if (AppState.isSuperAdminRoute) {
        if (window.loadSuperAdminPortal) await window.loadSuperAdminPortal();
        return;
      }

      let renderedFromCache = false;
      try {
        const cachedRaw = localStorage.getItem(DASHBOARD_CACHE_KEY);
        if (cachedRaw) {
          const cachedData = JSON.parse(cachedRaw);
          if (cachedData && cachedData.user && cachedData.user.email) {
            applyDashboardPayload(cachedData, true);
            renderedFromCache = true;
          }
        }
      } catch (e) {}

      try {
        await loadDashboardData(!renderedFromCache);
        return;
      } catch (e) {
        localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
        localStorage.removeItem(DASHBOARD_CACHE_KEY);
        AppState.idToken = null;
        document.getElementById('appShell').classList.add('hidden');
        document.getElementById('appShell').classList.remove('flex');
        document.getElementById('authGate').classList.remove('hidden');
      }
    }

    await showGoogleSignInButton();
  } catch (err) {
    loader.classList.add('hidden');
    errBox.innerHTML = escapeHtml(err.message) +
      (AppState.isSuperAdminRoute ? '<div class="mt-2"><a href="/" class="font-bold underline text-teal-800">← Return to Tooltricks (/)</a></div>' : '');
    errBox.classList.remove('hidden');
  }
}

async function showGoogleSignInButton() {
  const loader = document.getElementById('authLoader');
  const pub = await apiCall('getPublicConfig');
  if (!pub.googleClientId) throw new Error('GOOGLE_CLIENT_ID missing in Config tab.');

  loader.classList.add('hidden');
  waitForGsi(() => {
    google.accounts.id.initialize({
      client_id: pub.googleClientId,
      callback: handleGoogleCredential,
      auto_select: true
    });
    google.accounts.id.renderButton(document.getElementById('googleBtnWrap'), {
      theme: 'outline', size: 'large', shape: 'pill', width: 260
    });
  });
}

function waitForGsi(cb) {
  if (window.google && google.accounts && google.accounts.id) return cb();
  setTimeout(() => waitForGsi(cb), 150);
}

async function handleGoogleCredential(response) {
  const errBox = document.getElementById('authError');
  const loader = document.getElementById('authLoader');
  errBox.classList.add('hidden');
  loader.textContent = 'Verifying account...';
  loader.classList.remove('hidden');

  try {
    AppState.idToken = response.credential;
    localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, response.credential);
    if (AppState.isSuperAdminRoute) {
      if (window.loadSuperAdminPortal) await window.loadSuperAdminPortal();
    } else {
      await loadDashboardData(true);
    }
  } catch (err) {
    localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    AppState.idToken = null;
    loader.classList.add('hidden');
    errBox.innerHTML = escapeHtml(err.message) +
      (AppState.isSuperAdminRoute ? '<div class="mt-2"><a href="/" class="font-bold underline text-teal-800">← Return to Tooltricks (/)</a></div>' : '');
    errBox.classList.remove('hidden');
  }
}

async function loadDashboardData(handleInitialRoutes = false) {
  const icon = document.getElementById('refreshIcon');
  if (icon) icon.classList.add('animate-spin');
  try {
    const data = await apiCall('init');
    try { localStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(data)); } catch (e) {}
    applyDashboardPayload(data, handleInitialRoutes);
  } finally {
    if (icon) icon.classList.remove('animate-spin');
  }
}

function switchPortalTab(tabName, closeManage = true) {
  AppState.activePortalTab = tabName;
  AppState.activeGroupId = 'ALL';

  const studioBtn = document.getElementById('tabMyStudioBtn');
  const exploreBtn = document.getElementById('tabExploreBtn');

  if (tabName === 'STUDIO') {
    studioBtn.className = 'rounded-lg bg-white px-3 py-1 text-xs font-bold text-teal-900 shadow-xs transition';
    exploreBtn.className = 'rounded-lg px-3 py-1 text-xs font-semibold text-teal-100 hover:text-white transition';
  } else {
    exploreBtn.className = 'rounded-lg bg-white px-3 py-1 text-xs font-bold text-teal-900 shadow-xs transition';
    studioBtn.className = 'rounded-lg px-3 py-1 text-xs font-semibold text-teal-100 hover:text-white transition';
  }

  if (closeManage && window.closeManagePage) {
    window.closeManagePage(false);
  }
  renderSidebar();
  renderTools();
}

function getActiveListTools() {
  return AppState.activePortalTab === 'STUDIO' ? AppState.myTools : AppState.exploreTools;
}

function renderSidebar() {
  const listTools = getActiveListTools();
  const nav = document.getElementById('categoryList');
  const items = [{ groupId: 'ALL', groupName: 'All Tools', count: listTools.length }];

  AppState.groups.forEach((g) => {
    const count = listTools.filter((t) => t.groupId === g.groupId || t.groupName === g.groupName).length;
    if (AppState.activePortalTab === 'STUDIO' || count > 0) {
      items.push({ groupId: g.groupId, groupName: g.groupName, count });
    }
  });

  nav.innerHTML = items.map((item) => {
    const active = item.groupId === AppState.activeGroupId;
    return `
      <button data-gid="${escapeHtml(item.groupId)}" class="cat-item flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
        active ? 'border border-teal-200 bg-teal-50 font-bold text-teal-900' : 'text-slate-600 hover:bg-slate-100'
      }">
        <span class="truncate">${escapeHtml(item.groupName)}</span>
        <span class="rounded-md px-1.5 py-0.5 text-[11px] ${active ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'}">${item.count}</span>
      </button>
    `;
  }).join('');
}

function trimTitle(str, max = 26) {
  const clean = String(str || '').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

function renderTools() {
  const isStudio = AppState.activePortalTab === 'STUDIO';
  const listTools = getActiveListTools();
  const q = AppState.searchQuery.toLowerCase().trim();
  const activeGrp = AppState.groups.find((g) => g.groupId === AppState.activeGroupId);

  document.getElementById('viewHeadingLabel').textContent = isStudio
    ? `My Studio • ${activeGrp ? activeGrp.groupName : 'All Tools'}`
    : `Explore • ${activeGrp ? activeGrp.groupName : 'All Tools'}`;

  const filtered = listTools.filter((t) => {
    const matchGrp = AppState.activeGroupId === 'ALL' || t.groupId === AppState.activeGroupId || (activeGrp && t.groupName === activeGrp.groupName);
    if (!matchGrp) return false;
    if (!q) return true;
    return `${t.name} ${t.toolId} ${t.description} ${t.groupName} ${t.ownerName}`.toLowerCase().includes(q);
  });

  document.getElementById('toolsCount').textContent = filtered.length ? `${filtered.length} tool${filtered.length === 1 ? '' : 's'}` : '';

  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('emptyState');

  if (filtered.length === 0) {
    grid.innerHTML = '';
    document.getElementById('emptyTitle').textContent = isStudio ? 'No tools in your studio yet' : 'No public tools yet';
    document.getElementById('emptyDesc').textContent = isStudio
      ? 'Click + New Tool to add your first HTML app.'
      : 'Publish any tool as Public to feature it here.';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  const myEmail = String(AppState.user?.email || '').toLowerCase();

  // Compact 2-3 Column Multi-Card Grid (Never takes full line width on laptop)
  grid.innerHTML = filtered.map((t) => {
    const isMine = t.ownerEmail === myEmail;
    const views = Number(t.views) || 0;
    const lockIcon = t.hasPassword ? '🔒 ' : '';
    const displayName = trimTitle(t.name, 25);

    const openTickets = isMine ? AppState.bugs.filter((b) => b.toolId === t.toolId && b.status !== 'Resolved').length : 0;
    const pendingPill = openTickets > 0
      ? `<span class="rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">${openTickets} open</span>`
      : '';

    const visPill = isStudio && t.visibility !== 'Public'
      ? `<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">${escapeHtml(t.visibility)}</span>`
      : '';

    return `
      <div class="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs transition hover:border-teal-400">
        <div class="flex items-start justify-between gap-2">
          <div class="flex items-center gap-2.5 min-w-0">
            <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-50 border border-teal-100 text-xs font-bold text-teal-700">
              ${escapeHtml(t.name.charAt(0).toUpperCase())}
            </div>
            <div class="min-w-0">
              <h3 title="${escapeHtml(t.name)}" class="truncate text-sm font-bold text-slate-900">${lockIcon}${escapeHtml(displayName)}</h3>
              <div class="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 truncate">
                <span>${escapeHtml(t.groupName)}</span>
                <span>•</span>
                <span class="font-mono font-semibold text-teal-700">${escapeHtml(t.version)}</span>
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            ${pendingPill}
            ${visPill}
          </div>
        </div>

        <p class="mt-2 line-clamp-1 text-xs text-slate-500">
          ${escapeHtml(t.description || (isStudio ? 'Single-file HTML tool' : `by ${t.ownerName}`))}
        </p>

        <div class="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5">
          <span class="text-[11px] text-slate-400">${views} view${views === 1 ? '' : 's'}</span>
          <div class="flex items-center gap-1.5">
            ${isMine ? `
              <button data-manage-id="${escapeHtml(t.toolId)}" class="manage-trigger rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
                Manage
              </button>
            ` : ''}
            <button data-launch-id="${escapeHtml(t.toolId)}" class="launch-trigger rounded-lg bg-teal-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-700">
              Launch ↗
            </button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function getSavedPassToken(toolId) {
  try {
    const raw = localStorage.getItem(`tt_pass_${toolId}`);
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    if (parsed.expiresAt && parsed.expiresAt > Date.now()) return parsed.token || '';
    localStorage.removeItem(`tt_pass_${toolId}`);
  } catch (e) {}
  return '';
}

function savePassToken(toolId, token, expiryHours) {
  if (!token) return;
  const ms = (Number(expiryHours) || 24) * 3600 * 1000;
  localStorage.setItem(`tt_pass_${toolId}`, JSON.stringify({
    token,
    expiresAt: Date.now() + ms
  }));
}

async function launchTool(toolId, forceSync = false, suppliedPassword = '') {
  const knownTool = AppState.myTools.find((t) => t.toolId === toolId) || AppState.exploreTools.find((t) => t.toolId === toolId);
  const myEmail = String(AppState.user?.email || '').toLowerCase();
  const isCreator = Boolean(knownTool && knownTool.ownerEmail === myEmail);

  const savedPassToken = getSavedPassToken(toolId);
  if (knownTool && knownTool.hasPassword && !isCreator && !savedPassToken && !suppliedPassword) {
    openPasswordGate(knownTool);
    return;
  }

  if (window.location.pathname !== `/t/${toolId}`) {
    history.pushState({ toolId }, '', `/t/${toolId}`);
  }

  const modal = document.getElementById('runnerModal');
  const frame = document.getElementById('toolFrame');
  const loader = document.getElementById('runnerLoader');
  const syncIcon = document.getElementById('syncToolIcon');

  document.getElementById('runnerTitle').textContent = knownTool ? knownTool.name : 'Loading...';
  document.getElementById('runnerVersion').textContent = knownTool ? knownTool.version : '';

  // Distraction-free pending Bugs/Ideas badge right in the runner header
  const pendingBadge = document.getElementById('runnerPendingBadge');
  if (isCreator) {
    const toolTickets = AppState.bugs.filter((b) => b.toolId === toolId && b.status !== 'Resolved');
    const bugCnt = toolTickets.filter((b) => b.type === 'Bug').length;
    const ideaCnt = toolTickets.filter((b) => b.type !== 'Bug').length;
    if (toolTickets.length > 0) {
      pendingBadge.textContent = `${bugCnt} Bug${bugCnt === 1 ? '' : 's'} • ${ideaCnt} Idea${ideaCnt === 1 ? '' : 's'}`;
      pendingBadge.classList.remove('hidden');
    } else {
      pendingBadge.classList.add('hidden');
    }
  } else {
    pendingBadge.classList.add('hidden');
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const cacheKey = knownTool ? `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${knownTool.toolId}_${knownTool.version}` : '';
  const cachedHtml = (!forceSync && cacheKey) ? localStorage.getItem(cacheKey) : null;

  if (cachedHtml && (!knownTool.hasPassword || isCreator || savedPassToken)) {
    AppState.currentTool = knownTool;
    loader.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.srcdoc = cachedHtml;
    trackGaPageView(`/t/${knownTool.toolId}`, knownTool.name);
    apiCall('getToolHtml', { toolId: knownTool.toolId, passToken: savedPassToken }).catch(() => {});
    return;
  }

  frame.classList.add('hidden');
  loader.classList.remove('hidden');
  loader.classList.add('flex');
  if (syncIcon) syncIcon.classList.add('animate-spin');

  try {
    const res = await apiCall('getToolHtml', {
      toolId,
      password: suppliedPassword,
      passToken: savedPassToken
    }, true);

    if (res.loginRequired) {
      modal.classList.add('hidden');
      AppState.pendingToolId = toolId;
      document.getElementById('authSubtitle').textContent = 'This tool is Private — sign in as owner to open';
      await showGoogleSignInButton();
      return;
    }

    if (res.passwordRequired) {
      modal.classList.add('hidden');
      openPasswordGate(res, Boolean(suppliedPassword));
      return;
    }

    if (res.passToken) {
      savePassToken(toolId, res.passToken, res.passExpiryHours);
    }

    AppState.currentTool = knownTool || { toolId: res.toolId, name: res.name, version: res.version };
    document.getElementById('runnerTitle').textContent = res.name;
    document.getElementById('runnerVersion').textContent = res.version;

    const finalCacheKey = `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${res.toolId}_${res.version}`;
    localStorage.setItem(finalCacheKey, res.html);

    loader.classList.add('hidden');
    loader.classList.remove('flex');
    frame.classList.remove('hidden');
    frame.srcdoc = res.html;
    trackGaPageView(`/t/${res.toolId}`, res.name);
  } catch (err) {
    modal.classList.add('hidden');
    loader.classList.add('hidden');
    showToast(err.message, true);
    if (AppState.user) {
      history.replaceState({}, '', '/');
    } else {
      document.getElementById('authError').textContent = err.message;
      document.getElementById('authError').classList.remove('hidden');
      document.getElementById('authLoader').classList.add('hidden');
    }
  } finally {
    if (syncIcon) syncIcon.classList.remove('animate-spin');
  }
}

function openPasswordGate(tool, showWrongError = false) {
  const gate = document.getElementById('passGateModal');
  gate.dataset.targetToolId = tool.toolId;
  document.getElementById('passGateTitle').textContent = tool.name || 'Protected Tool';
  document.getElementById('passGateSub').textContent = `Protected link • Unlocks for ${tool.passExpiryHours || 24} hours`;
  document.getElementById('passGateInput').value = '';
  document.getElementById('passGateError').classList.toggle('hidden', !showWrongError);
  gate.classList.remove('hidden');
  gate.classList.add('flex');
  setTimeout(() => document.getElementById('passGateInput').focus(), 50);
}

async function closeToolRunner() {
  const closedTool = AppState.currentTool;
  AppState.currentTool = null;
  document.getElementById('runnerModal').classList.add('hidden');
  document.getElementById('toolFrame').srcdoc = '';

  if (!AppState.user) {
    history.pushState({}, '', '/');
    await showGoogleSignInButton();
    return;
  }

  const isManageOpen = document.getElementById('managePageMain') && !document.getElementById('managePageMain').classList.contains('hidden');
  const returnPath = (isManageOpen && closedTool) ? `/manage/${closedTool.toolId}` : '/';
  if (window.location.pathname !== returnPath) {
    history.pushState({}, '', returnPath);
  }
}

function bindCoreEvents() {
  // Three-Line Sidebar Toggle (Works on BOTH Laptop & Mobile)
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');

  document.getElementById('toggleSidebarBtn').addEventListener('click', () => {
    const isDesktop = window.innerWidth >= 1024;
    if (isDesktop) {
      sidebar.classList.toggle('lg:hidden');
    } else {
      const opening = sidebar.classList.contains('-translate-x-full');
      sidebar.classList.toggle('-translate-x-full', !opening);
      backdrop.classList.toggle('hidden', !opening);
    }
  });

  const closeMobileSidebar = () => {
    sidebar.classList.add('-translate-x-full');
    backdrop.classList.add('hidden');
  };
  document.getElementById('closeSidebarMobileBtn').addEventListener('click', closeMobileSidebar);
  backdrop.addEventListener('click', closeMobileSidebar);

  document.getElementById('tabMyStudioBtn').addEventListener('click', () => switchPortalTab('STUDIO', true));
  document.getElementById('tabExploreBtn').addEventListener('click', () => switchPortalTab('EXPLORE', true));

  const passGate = document.getElementById('passGateModal');
  document.getElementById('cancelPassGateBtn').addEventListener('click', () => {
    passGate.classList.add('hidden');
    passGate.classList.remove('flex');
    if (window.location.pathname.startsWith('/t/')) history.replaceState({}, '', '/');
  });
  const submitPass = () => {
    const tId = passGate.dataset.targetToolId;
    const pwd = document.getElementById('passGateInput').value;
    if (!pwd || !tId) return;
    passGate.classList.add('hidden');
    passGate.classList.remove('flex');
    launchTool(tId, false, pwd);
  };
  document.getElementById('submitPassGateBtn').addEventListener('click', submitPass);
  document.getElementById('passGateInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') submitPass();
  });

  const userDropdown = document.getElementById('userDropdown');
  document.getElementById('userMenuBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    userDropdown.classList.toggle('hidden');
  });
  document.addEventListener('click', () => userDropdown.classList.add('hidden'));

  const searchInput = document.getElementById('searchInput');
  searchInput.addEventListener('input', (e) => {
    AppState.searchQuery = e.target.value;
    renderTools();
  });
  document.addEventListener('keydown', (e) => {
    if (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA') return;
    if (e.key === '/' && !document.getElementById('gridViewMain').classList.contains('hidden')) {
      e.preventDefault();
      searchInput.focus();
    }
  });

  document.getElementById('categoryList').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-item');
    if (!btn) return;
    AppState.activeGroupId = btn.dataset.gid;
    if (window.closeManagePage) window.closeManagePage(false);
    renderSidebar();
    renderTools();
    if (window.innerWidth < 1024) closeMobileSidebar();
  });

  document.addEventListener('click', (e) => {
    const launchBtn = e.target.closest('.launch-trigger');
    if (launchBtn) {
      launchTool(launchBtn.dataset.launchId, false);
      return;
    }
    const manageBtn = e.target.closest('.manage-trigger');
    if (manageBtn && window.openManagePage) {
      window.openManagePage(manageBtn.dataset.manageId, true);
    }
  });

  document.getElementById('closeRunnerBtn').addEventListener('click', closeToolRunner);

  document.getElementById('copyToolLinkBtn').addEventListener('click', async () => {
    if (!AppState.currentTool) return;
    const shareUrl = `${window.location.origin}/t/${AppState.currentTool.toolId}`;
    await navigator.clipboard.writeText(shareUrl);
    showToast(`Copied: ${shareUrl}`);
  });

  document.getElementById('reloadToolCacheBtn').addEventListener('click', () => {
    if (AppState.currentTool) launchTool(AppState.currentTool.toolId, true);
  });

  const userBugModal = document.getElementById('userBugModal');
  document.getElementById('openQuickBugBtn').addEventListener('click', () => {
    if (!AppState.currentTool) return;
    document.getElementById('userBugToolLabel').textContent = `${AppState.currentTool.name} (${AppState.currentTool.version})`;
    document.getElementById('userBugNoteInput').value = '';
    userBugModal.classList.remove('hidden');
    userBugModal.classList.add('flex');
  });

  const closeUserBugModal = () => {
    userBugModal.classList.add('hidden');
    userBugModal.classList.remove('flex');
  };
  document.getElementById('closeUserBugBtn').addEventListener('click', closeUserBugModal);
  document.getElementById('cancelUserBugBtn').addEventListener('click', closeUserBugModal);

  document.querySelectorAll('.ubug-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      AppState.userBugType = btn.dataset.ubugtype;
      document.querySelectorAll('.ubug-type-btn').forEach((b) => {
        b.className = 'ubug-type-btn flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-600';
      });
      btn.className = 'ubug-type-btn flex-1 rounded-xl border border-teal-500 bg-teal-50 py-2 text-xs font-semibold text-teal-800';
    });
  });

  document.getElementById('submitUserBugBtn').addEventListener('click', async () => {
    const note = document.getElementById('userBugNoteInput').value.trim();
    if (!note || !AppState.currentTool) return showToast('Please write a note first.', true);
    const btn = document.getElementById('submitUserBugBtn');
    btn.disabled = true;
    btn.textContent = 'Sending...';
    try {
      await apiCall('logBug', {
        toolId: AppState.currentTool.toolId,
        type: AppState.userBugType,
        note,
        reportedBy: AppState.user ? AppState.user.email : 'Public Visitor'
      }, true);
      showToast(`${AppState.userBugType} logged!`);
      closeUserBugModal();
      if (AppState.user && AppState.myTools.some((t) => t.toolId === AppState.currentTool.toolId)) {
        loadDashboardData(false);
      }
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit';
    }
  });

  document.getElementById('refreshBtn').addEventListener('click', async () => {
    await loadDashboardData(false);
    showToast('Synced');
  });

  document.getElementById('logoutBtn').addEventListener('click', () => {
    localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    localStorage.removeItem(DASHBOARD_CACHE_KEY);
    location.reload();
  });
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
