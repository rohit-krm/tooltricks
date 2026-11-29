const CLEAN_PATH = window.location.pathname.replace(/\/+$/, '') || '/';
const IS_SUPER_ADMIN_ROUTE = CLEAN_PATH === '/admin';
const INITIAL_MANAGE_ID = CLEAN_PATH.startsWith('/manage/') ? decodeURIComponent(CLEAN_PATH.slice(8)) : null;
const INITIAL_TOOL_ID = CLEAN_PATH.startsWith('/t/') ? decodeURIComponent(CLEAN_PATH.slice(3)) : null;
const DASHBOARD_CACHE_KEY = 'tt_dashboard_snapshot_v1';

const AppState = {
  idToken: null,
  adminToken: sessionStorage.getItem('tt_super_admin_token') || '',
  user: null,
  isSuperAdminRoute: IS_SUPER_ADMIN_ROUTE,
  pendingManageId: INITIAL_MANAGE_ID,
  pendingToolId: INITIAL_TOOL_ID,
  activePortalTab: 'STUDIO',
  settings: { cacheTtlHours: 24 },
  groups: [],
  myTools: [],
  exploreTools: [],
  bugs: [],
  versions: [],
  activeGroupId: 'ALL',
  searchQuery: '',
  currentTool: null,
  activeTimerStart: 0,
  accumulatedSec: 0,
  reportedErrorsSession: new Set(),
  userLocation: '',
  userBugType: 'Bug',
  deferredPrompt: null
};

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  AppState.deferredPrompt = e;
  document.getElementById('installBtn')?.classList.remove('hidden');
});

fetch('/api/geo')
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => { if (d && d.location) AppState.userLocation = d.location; })
  .catch(() => {});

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

async function apiCall(action, payload = {}, isPost = false, keepalive = false) {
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
    body: JSON.stringify(body),
    keepalive
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function applyDashboardPayload(data, handleInitialRoutes = true) {
  if (data.sessionToken) {
    AppState.idToken = data.sessionToken;
    localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, data.sessionToken);
  }

  AppState.user = data.user;
  AppState.settings = data.settings || AppState.settings;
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

  try {
    const savedToken = localStorage.getItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);

    if (savedToken) {
      AppState.idToken = savedToken;

      if (AppState.isSuperAdminRoute) {
        if (window.loadSuperAdminPortal) await window.loadSuperAdminPortal();
        return;
      }

      // 1. Instant 0ms render from local snapshot if available (skips "Connecting..." screen)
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

      // 2. Refresh latest data silently in background (or foreground on very first login)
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
  } catch (err) {
    loader.classList.add('hidden');
    errBox.innerHTML = escapeHtml(err.message) +
      (AppState.isSuperAdminRoute ? '<div class="mt-2"><a href="/" class="font-bold underline text-teal-800">← Return to Tooltricks (/)</a></div>' : '');
    errBox.classList.remove('hidden');
  }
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
  setSyncStatus('Syncing...', 'bg-amber-400', true);
  try {
    const data = await apiCall('init');
    try {
      localStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(data));
    } catch (e) {}
    applyDashboardPayload(data, handleInitialRoutes);
  } finally {
    setSyncStatus('Synced', 'bg-emerald-500', false);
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

function setSyncStatus(text, dotColor, isSpinning) {
  document.getElementById('syncText').textContent = text;
  document.getElementById('syncDot').className = `h-2 w-2 rounded-full ${dotColor}`;
  const icon = document.getElementById('refreshIcon');
  const btn = document.getElementById('refreshBtn');
  if (icon) icon.classList.toggle('animate-spin', Boolean(isSpinning));
  if (btn) btn.disabled = Boolean(isSpinning);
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

  nav.innerHTML = items
    .map((item) => {
      const active = item.groupId === AppState.activeGroupId;
      return `
        <button data-gid="${escapeHtml(item.groupId)}" class="cat-item flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
          active ? 'border border-teal-200 bg-teal-50 font-bold text-teal-900' : 'text-slate-600 hover:bg-slate-100'
        }">
          <span class="truncate">${escapeHtml(item.groupName)}</span>
          <span class="rounded-md px-1.5 py-0.5 text-[11px] ${active ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'}">${item.count}</span>
        </button>
      `;
    })
    .join('');

  const pinned = AppState.myTools.filter((t) => t.isPinned);
  const pinWrap = document.getElementById('sidebarPinnedWrap');
  if (pinned.length > 0) {
    pinWrap.classList.remove('hidden');
    document.getElementById('sidebarPinnedList').innerHTML = pinned
      .map((t) => `
        <button data-launch-id="${escapeHtml(t.toolId)}" class="launch-trigger flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100">
          <span class="truncate font-medium">📌 ${escapeHtml(t.name)}</span>
          <span class="font-mono text-[10px] text-teal-700">${escapeHtml(t.version)}</span>
        </button>
      `)
      .join('');
  } else {
    pinWrap.classList.add('hidden');
  }
}

function statusPillStyle(status) {
  const map = {
    Live: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Working: 'bg-sky-50 text-sky-700 border-sky-200',
    Planning: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Idea: 'bg-amber-50 text-amber-700 border-amber-200',
    Hold: 'bg-orange-50 text-orange-700 border-orange-200',
    Archived: 'bg-slate-100 text-slate-500 border-slate-200'
  };
  return map[status] || map.Idea;
}

function renderTools() {
  const isStudio = AppState.activePortalTab === 'STUDIO';
  const listTools = getActiveListTools();
  const q = AppState.searchQuery.toLowerCase().trim();
  const activeGrp = AppState.groups.find((g) => g.groupId === AppState.activeGroupId);
  const baseTitle = activeGrp ? activeGrp.groupName : 'All Tools';

  document.getElementById('viewHeadingLabel').textContent = isStudio
    ? `My Studio • ${baseTitle}`
    : `Explore Public Hub • ${baseTitle}`;

  const filtered = listTools.filter((t) => {
    const matchGrp = AppState.activeGroupId === 'ALL' || t.groupId === AppState.activeGroupId || (activeGrp && t.groupName === activeGrp.groupName);
    if (!matchGrp) return false;
    if (!q) return true;
    return `${t.name} ${t.toolId} ${t.tags} ${t.description} ${t.groupName} ${t.ownerName}`.toLowerCase().includes(q);
  });

  document.getElementById('toolsCount').textContent = filtered.length ? `${filtered.length} tool${filtered.length === 1 ? '' : 's'}` : '';

  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('emptyState');

  if (filtered.length === 0) {
    grid.innerHTML = '';
    document.getElementById('emptyTitle').textContent = isStudio ? 'No tools in your studio yet' : 'No public tools found';
    document.getElementById('emptyDesc').textContent = isStudio
      ? 'Click + New Tool to upload your first HTML app.'
      : 'Be the first to publish a tool by setting its visibility to Public!';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  const myEmail = String(AppState.user?.email || '').toLowerCase();

  grid.innerHTML = filtered
    .map((t) => {
      const hasHtml = Boolean(t.driveFileId);
      const isMine = t.ownerEmail === myEmail;
      const views = Number(t.views) || 0;
      const lockIcon = t.hasPassword ? '🔒 ' : '';

      const issueBadge = isMine && t.openIssues > 0
        ? `<span class="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">${t.openIssues} open</span>`
        : '';
      const statusBadge = isStudio
        ? `<span class="rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusPillStyle(t.status)}">${escapeHtml(t.status)}</span>`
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
              <div class="flex flex-wrap items-center gap-1.5">
                <h3 class="truncate text-sm font-bold text-slate-900">${lockIcon}${escapeHtml(t.name)}</h3>
                ${statusBadge}
                ${issueBadge}
              </div>
              <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                ${subMeta}
              </div>
            </div>
          </div>

          <div class="flex items-center gap-1.5 shrink-0">
            ${isMine ? `
              <button data-manage-id="${escapeHtml(t.toolId)}" title="Manage & Analytics" class="manage-trigger inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
                <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"/>
                </svg>
                <span class="hidden sm:inline">Manage</span>
              </button>
            ` : ''}

            <button data-launch-id="${escapeHtml(t.toolId)}" title="${hasHtml ? 'Launch Tool' : 'Upload HTML'}" class="launch-trigger inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
              hasHtml ? 'bg-teal-600 text-white hover:bg-teal-700' : 'bg-slate-100 text-slate-400'
            }">
              <span>${hasHtml ? 'Launch' : 'Upload'}</span>
              <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" d="M7 17L17 7M7 7h10v10"/>
              </svg>
            </button>
          </div>
        </div>
      `;
    })
    .join('');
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

function injectRuntimeErrorTracker(html, toolId) {
  const probe = `<script>
    (function(){
      var sendErr = function(msg){
        try { window.parent.postMessage({ type: 'tt_runtime_error', toolId: ${JSON.stringify(toolId)}, message: String(msg || 'Runtime Error').slice(0, 240) }, '*'); } catch(e){}
      };
      window.addEventListener('error', function(e){ sendErr((e.message || 'Script error') + (e.lineno ? ' (line ' + e.lineno + ')' : '')); });
      window.addEventListener('unhandledrejection', function(e){ sendErr('Promise rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason)); });
    })();
  <\/script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => m + probe);
  }
  return probe + html;
}

async function launchTool(toolId, forceSync = false, suppliedPassword = '') {
  const knownTool = AppState.myTools.find((t) => t.toolId === toolId) || AppState.exploreTools.find((t) => t.toolId === toolId);
  const myEmail = String(AppState.user?.email || '').toLowerCase();
  const isCreator = knownTool && knownTool.ownerEmail === myEmail;

  if (knownTool && !knownTool.driveFileId) {
    if (isCreator && window.openManagePage) {
      window.openManagePage(knownTool.toolId, true);
      showToast('Select an .html file to deploy this tool.');
    }
    return;
  }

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
  document.getElementById('openQuickBugBtn').classList.remove('hidden');

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const cacheKey = knownTool ? `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${knownTool.toolId}_${knownTool.version}` : '';
  const cachedHtml = (!forceSync && cacheKey) ? localStorage.getItem(cacheKey) : null;

  if (cachedHtml && (!knownTool.hasPassword || isCreator || savedPassToken)) {
    AppState.currentTool = knownTool;
    loader.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.srcdoc = injectRuntimeErrorTracker(cachedHtml, knownTool.toolId);
    startScreenTimeTracker();
    apiCall('getToolHtml', {
      toolId: knownTool.toolId,
      passToken: savedPassToken,
      location: AppState.userLocation
    }).catch(() => {});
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
      passToken: savedPassToken,
      location: AppState.userLocation
    }, true);

    if (res.passwordRequired) {
      modal.classList.add('hidden');
      openPasswordGate(res, Boolean(suppliedPassword));
      return;
    }

    if (res.passToken) {
      savePassToken(toolId, res.passToken, res.passExpiryHours);
    }

    const activeToolObj = knownTool || { toolId: res.toolId, name: res.name, version: res.version };
    AppState.currentTool = activeToolObj;
    document.getElementById('runnerTitle').textContent = res.name;
    document.getElementById('runnerVersion').textContent = res.version;

    const finalCacheKey = `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${res.toolId}_${res.version}`;
    localStorage.setItem(finalCacheKey, res.html);

    loader.classList.add('hidden');
    loader.classList.remove('flex');
    frame.classList.remove('hidden');
    frame.srcdoc = injectRuntimeErrorTracker(res.html, res.toolId);
    startScreenTimeTracker();
  } catch (err) {
    modal.classList.add('hidden');
    loader.classList.add('hidden');
    showToast(err.message, true);
    history.replaceState({}, '', '/');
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

function startScreenTimeTracker() {
  AppState.accumulatedSec = 0;
  AppState.activeTimerStart = document.visibilityState === 'visible' ? Date.now() : 0;
}

function flushScreenTimeTracker() {
  if (!AppState.currentTool) return;
  if (AppState.activeTimerStart > 0) {
    AppState.accumulatedSec += (Date.now() - AppState.activeTimerStart) / 1000;
    AppState.activeTimerStart = 0;
  }
  const sec = Math.round(AppState.accumulatedSec);
  AppState.accumulatedSec = 0;
  if (sec >= 2) {
    apiCall('trackAnalytics', { toolId: AppState.currentTool.toolId, durationSec: sec }, true, true).catch(() => {});
  }
}

function closeToolRunner() {
  flushScreenTimeTracker();
  const closedTool = AppState.currentTool;
  AppState.currentTool = null;
  document.getElementById('runnerModal').classList.add('hidden');
  document.getElementById('toolFrame').srcdoc = '';

  const isManageOpen = document.getElementById('managePageMain') && !document.getElementById('managePageMain').classList.contains('hidden');
  const returnPath = (isManageOpen && closedTool) ? `/manage/${closedTool.toolId}` : '/';
  if (window.location.pathname !== returnPath) {
    history.pushState({}, '', returnPath);
  }
}

function bindCoreEvents() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const toggleSidebar = (open) => {
    sidebar.classList.toggle('-translate-x-full', !open);
    backdrop.classList.toggle('hidden', !open);
  };
  document.getElementById('openSidebarBtn').addEventListener('click', () => toggleSidebar(true));
  document.getElementById('closeSidebarBtn').addEventListener('click', () => toggleSidebar(false));
  backdrop.addEventListener('click', () => toggleSidebar(false));

  document.getElementById('tabMyStudioBtn').addEventListener('click', () => switchPortalTab('STUDIO', true));
  document.getElementById('tabExploreBtn').addEventListener('click', () => switchPortalTab('EXPLORE', true));

  document.addEventListener('visibilitychange', () => {
    if (!AppState.currentTool) return;
    if (document.visibilityState === 'hidden') {
      if (AppState.activeTimerStart > 0) {
        AppState.accumulatedSec += (Date.now() - AppState.activeTimerStart) / 1000;
        AppState.activeTimerStart = 0;
      }
    } else {
      AppState.activeTimerStart = Date.now();
    }
  });
  window.addEventListener('pagehide', flushScreenTimeTracker);

  window.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'tt_runtime_error') return;
    const key = `${e.data.toolId}:${e.data.message}`;
    if (AppState.reportedErrorsSession.has(key)) return;
    AppState.reportedErrorsSession.add(key);
    apiCall('logBug', {
      toolId: e.data.toolId,
      type: 'Auto-Error',
      note: e.data.message,
      reportedBy: AppState.userLocation || 'Auto-Capture'
    }, true).catch(() => {});
  });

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
    if ((e.key === 'n' || e.key === 'N') && !document.getElementById('managePageMain').classList.contains('hidden')) {
      e.preventDefault();
      document.getElementById('mpQuickInput')?.focus();
    }
  });

  document.getElementById('categoryList').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-item');
    if (!btn) return;
    AppState.activeGroupId = btn.dataset.gid;
    if (window.closeManagePage) window.closeManagePage(false);
    renderSidebar();
    renderTools();
    toggleSidebar(false);
  });

  document.addEventListener('click', (e) => {
    const launchBtn = e.target.closest('.launch-trigger');
    if (launchBtn) {
      toggleSidebar(false);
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
    if (!note || !AppState.currentTool) return showToast('Please write a brief note first.', true);
    const btn = document.getElementById('submitUserBugBtn');
    btn.disabled = true;
    btn.textContent = 'Submitting...';
    try {
      await apiCall('logBug', {
        toolId: AppState.currentTool.toolId,
        type: AppState.userBugType,
        note,
        reportedBy: AppState.user.email
      }, true);
      showToast('Submitted to creator!');
      closeUserBugModal();
      if (AppState.myTools.some((t) => t.toolId === AppState.currentTool.toolId)) {
        loadDashboardData();
      }
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Submit';
    }
  });

  document.getElementById('refreshBtn').addEventListener('click', async () => {
    await loadDashboardData();
    showToast('Synced');
  });

  document.getElementById('installBtn').addEventListener('click', async () => {
    if (!AppState.deferredPrompt) return;
    AppState.deferredPrompt.prompt();
    await AppState.deferredPrompt.userChoice;
    AppState.deferredPrompt = null;
    document.getElementById('installBtn').classList.add('hidden');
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
