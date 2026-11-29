const CLEAN_PATH = window.location.pathname.replace(/\/+$/, '') || '/';
const IS_SUPER_ADMIN_ROUTE = CLEAN_PATH === '/admin';
const INITIAL_MANAGE_ID = CLEAN_PATH.startsWith('/manage/') ? decodeURIComponent(CLEAN_PATH.slice(8)) : null;
const INITIAL_TOOL_ID = CLEAN_PATH.startsWith('/t/') ? decodeURIComponent(CLEAN_PATH.slice(3)) : null;
const DASHBOARD_CACHE_KEY = 'tt_dashboard_snapshot_v2';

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
  currentTool: null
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
    window.gtag('event', 'page_view', {
      page_path: path,
      page_title: title || document.title
    });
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

  // PUBLIC-FIRST ROUTE: If visitor opens /t/<tool_id>, launch immediately WITHOUT requiring login!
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
  renderGroupPills();
  renderTools();
}

function getActiveListTools() {
  return AppState.activePortalTab === 'STUDIO' ? AppState.myTools : AppState.exploreTools;
}

function renderGroupPills() {
  const listTools = getActiveListTools();
  const bar = document.getElementById('groupPillsBar');
  const items = [{ groupId: 'ALL', groupName: `All (${listTools.length})` }];

  AppState.groups.forEach((g) => {
    const count = listTools.filter((t) => t.groupId === g.groupId || t.groupName === g.groupName).length;
    if (count > 0) {
      items.push({ groupId: g.groupId, groupName: `${g.groupName} (${count})` });
    }
  });

  bar.innerHTML = items.map((item) => {
    const active = item.groupId === AppState.activeGroupId;
    return `
      <button data-gid="${escapeHtml(item.groupId)}" class="grp-pill shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
        active ? 'bg-white text-teal-900 shadow-2xs' : 'bg-teal-900/50 text-teal-100 hover:bg-teal-900'
      }">
        ${escapeHtml(item.groupName)}
      </button>
    `;
  }).join('');
}

function renderTools() {
  const isStudio = AppState.activePortalTab === 'STUDIO';
  const listTools = getActiveListTools();
  const q = AppState.searchQuery.toLowerCase().trim();
  const activeGrp = AppState.groups.find((g) => g.groupId === AppState.activeGroupId);

  document.getElementById('viewHeadingLabel').textContent = isStudio
    ? `My Studio${activeGrp ? ' • ' + activeGrp.groupName : ''}`
    : `Explore Hub${activeGrp ? ' • ' + activeGrp.groupName : ''}`;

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

  grid.innerHTML = filtered.map((t) => {
    const isMine = t.ownerEmail === myEmail;
    const views = Number(t.views) || 0;
    const lockIcon = t.hasPassword ? '🔒 ' : '';
    const visBadge = isStudio && t.visibility !== 'Public'
      ? `<span class="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">${escapeHtml(t.visibility)}</span>`
      : '';
    const subMeta = isStudio
      ? `<span>${escapeHtml(t.groupName)}</span> • <span class="font-mono font-semibold text-teal-700">${escapeHtml(t.version)}</span> • <span>${views} view${views === 1 ? '' : 's'}</span>`
      : `<span>by ${escapeHtml(t.ownerName)}</span> • <span>${escapeHtml(t.groupName)}</span> • <span>${views} view${views === 1 ? '' : 's'}</span>`;

    return `
      <div class="flex items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs transition hover:border-teal-400">
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 border border-teal-100 text-xs font-bold text-teal-700">
            ${escapeHtml(t.name.charAt(0).toUpperCase())}
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <h3 class="truncate text-sm font-bold text-slate-900">${lockIcon}${escapeHtml(t.name)}</h3>
              ${visBadge}
            </div>
            <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
              ${subMeta}
            </div>
          </div>
        </div>

        <div class="flex items-center gap-1.5 shrink-0">
          ${isMine ? `
            <button data-manage-id="${escapeHtml(t.toolId)}" title="Edit Code & Settings" class="manage-trigger inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
              <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"/>
              </svg>
              <span class="hidden sm:inline">Manage</span>
            </button>
          ` : ''}

          <button data-launch-id="${escapeHtml(t.toolId)}" class="launch-trigger inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-700">
            <span>Launch</span>
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7M7 7h10v10"/>
            </svg>
          </button>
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

  // If an anonymous visitor opened /t/<id> directly, clicking Home takes them to main portal/login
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

  document.getElementById('groupPillsBar').addEventListener('click', (e) => {
    const pill = e.target.closest('.grp-pill');
    if (!pill) return;
    AppState.activeGroupId = pill.dataset.gid;
    renderGroupPills();
    renderTools();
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

  document.getElementById('submitUserBugBtn').addEventListener('click', async () => {
    const note = document.getElementById('userBugNoteInput').value.trim();
    if (!note || !AppState.currentTool) return showToast('Please write a note first.', true);
    const btn = document.getElementById('submitUserBugBtn');
    btn.disabled = true;
    btn.textContent = 'Sending...';
    try {
      await apiCall('logBug', {
        toolId: AppState.currentTool.toolId,
        type: 'Feedback',
        note,
        reportedBy: AppState.user ? AppState.user.email : 'Public Visitor'
      }, true);
      showToast('Sent to creator!');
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
