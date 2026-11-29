const CLEAN_PATH = window.location.pathname.replace(/\/+$/, '') || '/';
const IS_ADMIN_ROUTE = CLEAN_PATH === '/admin' || CLEAN_PATH.startsWith('/admin/');
const INITIAL_MANAGE_ID = CLEAN_PATH.startsWith('/admin/manage/') ? decodeURIComponent(CLEAN_PATH.slice(14)) : null;
const INITIAL_TOOL_ID = CLEAN_PATH.startsWith('/t/') ? decodeURIComponent(CLEAN_PATH.slice(3)) : null;

const AppState = {
  idToken: null,
  user: null,
  isAdminRoute: IS_ADMIN_ROUTE,
  pendingManageId: INITIAL_MANAGE_ID,
  pendingToolId: INITIAL_TOOL_ID,
  settings: { cacheTtlHours: 24 },
  groups: [],
  tools: [],
  bugs: [],
  versions: [],
  users: [],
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
  if (AppState.isAdminRoute) {
    const sub = document.querySelector('#authGate p');
    if (sub) sub.textContent = 'Admin Studio Login • Restricted Access';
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

async function bootstrapApp() {
  const loader = document.getElementById('authLoader');
  const errBox = document.getElementById('authError');

  try {
    const pub = await apiCall('getPublicConfig');
    if (!pub.googleClientId) throw new Error('GOOGLE_CLIENT_ID missing in Config tab.');

    const savedToken = localStorage.getItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    if (savedToken) {
      AppState.idToken = savedToken;
      try {
        await loadDashboardData();
        return;
      } catch (e) {
        localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
        AppState.idToken = null;
        if (e.message && e.message.includes('Admin Privileges Required')) throw e;
      }
    }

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
      (AppState.isAdminRoute ? '<div class="mt-2"><a href="/" class="font-bold underline text-teal-800">← Go to User Workspace (/)</a></div>' : '');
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
  loader.textContent = AppState.isAdminRoute ? 'Verifying Admin access...' : 'Verifying access...';
  loader.classList.remove('hidden');

  try {
    AppState.idToken = response.credential;
    localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, response.credential);
    await loadDashboardData();
  } catch (err) {
    localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    AppState.idToken = null;
    loader.classList.add('hidden');
    errBox.innerHTML = escapeHtml(err.message) +
      (AppState.isAdminRoute ? '<div class="mt-2"><a href="/" class="font-bold underline text-teal-800">← Go to User Workspace (/)</a></div>' : '');
    errBox.classList.remove('hidden');
  }
}

async function loadDashboardData() {
  setSyncStatus('Syncing...', 'bg-amber-400', true);
  try {
    const data = await apiCall('init');

    if (AppState.isAdminRoute && !data.user.isAdmin) {
      throw new Error('Admin Privileges Required: Your account does not have Admin role.');
    }

    // Upgrade to 30-day persistent session token so user stays logged in across updates
    if (data.sessionToken) {
      AppState.idToken = data.sessionToken;
      localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, data.sessionToken);
    }

    AppState.user = data.user;
    AppState.settings = data.settings || AppState.settings;
    AppState.groups = data.groups || [];
    AppState.tools = data.tools || [];
    AppState.bugs = data.bugs || [];
    AppState.versions = data.versions || [];
    AppState.users = data.users || [];

    document.getElementById('authGate').classList.add('hidden');
    const shell = document.getElementById('appShell');
    shell.classList.remove('hidden');
    shell.classList.add('flex');

    const uName = AppState.user.name || 'Rohit';
    document.getElementById('topUserName').textContent = uName.split(' ')[0];
    document.getElementById('dropUserName').textContent = uName;
    document.getElementById('dropUserEmail').textContent = AppState.user.email;
    document.getElementById('dropModeTag').textContent = AppState.isAdminRoute
      ? 'ADMIN STUDIO (/admin)'
      : `${AppState.user.role} • ${AppState.settings.appMode}`;

    if (AppState.user.picture) {
      const img = document.getElementById('userDpImg');
      img.src = AppState.user.picture;
      img.classList.remove('hidden');
      document.getElementById('userDpFallback').classList.add('hidden');
    } else {
      document.getElementById('userDpFallback').textContent = uName.charAt(0).toUpperCase();
    }

    const dropdown = document.getElementById('userDropdown');
    let routeLink = document.getElementById('routeSwitchLink');
    if (!routeLink && AppState.user.isAdmin) {
      routeLink = document.createElement('a');
      routeLink.id = 'routeSwitchLink';
      routeLink.className = 'mt-1 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-semibold text-teal-700 hover:bg-teal-50';
      dropdown.insertBefore(routeLink, document.getElementById('logoutBtn'));
    }
    if (routeLink) {
      routeLink.href = AppState.isAdminRoute ? '/' : '/admin';
      routeLink.textContent = AppState.isAdminRoute ? '← Switch to User View (/)' : 'Open Admin Studio (/admin) →';
    }

    // Admin controls available whenever Admin is logged in
    const isAdminUser = Boolean(AppState.user.isAdmin);
    document.getElementById('openAddToolBtn').classList.toggle('hidden', !isAdminUser);
    document.getElementById('emptyAddToolBtn').classList.toggle('hidden', !isAdminUser);
    document.getElementById('openNewGroupBtn').classList.toggle('hidden', !isAdminUser);
    document.getElementById('openUsersApprovalBtn').classList.toggle('hidden', !isAdminUser);

    if (isAdminUser) {
      const pendingCount = AppState.users.filter((u) => u.status === 'Pending').length;
      document.getElementById('pendingUsersBadge').textContent = pendingCount;
    } else {
      const emptyTitle = document.querySelector('#emptyState h3');
      const emptyDesc = document.querySelector('#emptyState p');
      if (emptyTitle) emptyTitle.textContent = 'No public tools available yet';
      if (emptyDesc) emptyDesc.textContent = 'Check back soon — new tools will appear here once published.';
    }

    renderSidebar();
    renderTools();
    if (window.refreshGroupsDatalist) window.refreshGroupsDatalist();

    if (AppState.pendingManageId && isAdminUser && window.openManagePage) {
      const mId = AppState.pendingManageId;
      AppState.pendingManageId = null;
      AppState.isAdminRoute = true;
      window.openManagePage(mId, false);
    }

    if (AppState.pendingToolId) {
      const tId = AppState.pendingToolId;
      AppState.pendingToolId = null;
      const target = AppState.tools.find((t) => t.toolId === tId);
      if (target) {
        launchTool(target.toolId, false);
      } else {
        showToast('Tool not found or is set to Private.', true);
        history.replaceState({}, '', AppState.isAdminRoute ? '/admin' : '/');
      }
    }
  } finally {
    setSyncStatus('Synced', 'bg-emerald-500', false);
  }
}

function setSyncStatus(text, dotColor, isSpinning) {
  document.getElementById('syncText').textContent = text;
  document.getElementById('syncDot').className = `h-2 w-2 rounded-full ${dotColor}`;
  const icon = document.getElementById('refreshIcon');
  const btn = document.getElementById('refreshBtn');
  if (icon) icon.classList.toggle('animate-spin', Boolean(isSpinning));
  if (btn) btn.disabled = Boolean(isSpinning);
}

function getGalleryTools() {
  if (AppState.isAdminRoute) return AppState.tools;
  return AppState.tools.filter((t) => t.status === 'Live' && t.visibility === 'Public');
}

function renderSidebar() {
  const galleryTools = getGalleryTools();
  const nav = document.getElementById('categoryList');
  const items = [{ groupId: 'ALL', groupName: 'All Tools', count: galleryTools.length }];

  AppState.groups.forEach((g) => {
    const count = galleryTools.filter((t) => t.groupId === g.groupId || t.groupName === g.groupName).length;
    if (AppState.isAdminRoute || count > 0) {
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

  const pinned = galleryTools.filter((t) => t.isPinned);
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
  const galleryTools = getGalleryTools();
  const q = AppState.searchQuery.toLowerCase().trim();
  const activeGrp = AppState.groups.find((g) => g.groupId === AppState.activeGroupId);
  const baseTitle = activeGrp ? activeGrp.groupName : 'All Tools';
  document.getElementById('activeCategoryTitle').textContent = AppState.isAdminRoute
    ? `${baseTitle} • Admin Studio`
    : baseTitle;

  const filtered = galleryTools.filter((t) => {
    const matchGrp = AppState.activeGroupId === 'ALL' || t.groupId === AppState.activeGroupId || (activeGrp && t.groupName === activeGrp.groupName);
    if (!matchGrp) return false;
    if (!q) return true;
    return `${t.name} ${t.toolId} ${t.tags} ${t.description} ${t.groupName} ${t.status}`.toLowerCase().includes(q);
  });

  document.getElementById('toolsCount').textContent = filtered.length ? `${filtered.length} tool${filtered.length === 1 ? '' : 's'}` : '';

  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('emptyState');

  // Switch grid to a clean, high-density compact list layout
  grid.className = 'flex flex-col gap-2 max-w-4xl';

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  const isAdminUser = Boolean(AppState.user && AppState.user.isAdmin);

  grid.innerHTML = filtered
    .map((t) => {
      const hasHtml = Boolean(t.driveFileId);
      const views = Number(t.views) || 0;
      const lockIcon = t.hasPassword ? '🔒 ' : '';
      const issueBadge = isAdminUser && t.openIssues > 0
        ? `<span class="rounded bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">${t.openIssues} open</span>`
        : '';
      const statusBadge = AppState.isAdminRoute
        ? `<span class="rounded border px-1.5 py-0.5 text-[10px] font-semibold ${statusPillStyle(t.status)}">${escapeHtml(t.status)}</span>`
        : '';

      return `
        <div class="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-2xs transition hover:border-teal-400">
          <!-- Left: Compact Title + Group + Version + Views -->
          <div class="flex items-center gap-3 min-w-0 flex-1">
            <div class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 border border-teal-100 text-xs font-bold text-teal-700">
              ${escapeHtml(t.name.charAt(0).toUpperCase())}
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <h3 class="truncate text-sm font-bold text-slate-900">${lockIcon}${escapeHtml(t.name)}</h3>
                ${statusBadge}
                ${issueBadge}
              </div>
              <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span class="font-medium text-slate-600">${escapeHtml(t.groupName)}</span>
                <span>•</span>
                <span class="font-mono font-semibold text-teal-700">${escapeHtml(t.version)}</span>
                <span>•</span>
                <span>${views} view${views === 1 ? '' : 's'}</span>
              </div>
            </div>
          </div>

          <!-- Right: Compact Icon Actions (Manage & Analytics + Launch) -->
          <div class="flex items-center gap-1.5 shrink-0">
            ${isAdminUser ? `
              <button data-manage-id="${escapeHtml(t.toolId)}" title="Manage, Notes & Analytics" class="manage-trigger inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800">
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
  const tool = AppState.tools.find((t) => t.toolId === toolId);
  if (!tool) return;
  if (!tool.driveFileId) {
    if (AppState.user?.isAdmin && window.openManagePage) {
      AppState.isAdminRoute = true;
      window.openManagePage(tool.toolId, true);
      showToast('Select an .html file to deploy this tool.');
    }
    return;
  }

  const savedPassToken = getSavedPassToken(tool.toolId);
  if (tool.hasPassword && !AppState.user.isAdmin && !savedPassToken && !suppliedPassword) {
    openPasswordGate(tool);
    return;
  }

  AppState.currentTool = tool;
  if (window.location.pathname !== `/t/${tool.toolId}`) {
    history.pushState({ toolId: tool.toolId }, '', `/t/${tool.toolId}`);
  }

  const modal = document.getElementById('runnerModal');
  const frame = document.getElementById('toolFrame');
  const loader = document.getElementById('runnerLoader');
  const syncIcon = document.getElementById('syncToolIcon');

  document.getElementById('runnerTitle').textContent = tool.name;
  document.getElementById('runnerVersion').textContent = tool.version;
  document.getElementById('openQuickBugBtn').classList.remove('hidden');

  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const cacheKey = `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${tool.toolId}_${tool.version}`;
  const cachedHtml = !forceSync ? localStorage.getItem(cacheKey) : null;

  if (cachedHtml && (!tool.hasPassword || AppState.user.isAdmin || savedPassToken)) {
    loader.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.srcdoc = injectRuntimeErrorTracker(cachedHtml, tool.toolId);
    startScreenTimeTracker();
    apiCall('getToolHtml', {
      toolId: tool.toolId,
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
      toolId: tool.toolId,
      password: suppliedPassword,
      passToken: savedPassToken,
      location: AppState.userLocation
    }, true);

    if (res.passwordRequired) {
      modal.classList.add('hidden');
      openPasswordGate(tool, Boolean(suppliedPassword));
      return;
    }

    if (res.passToken) {
      savePassToken(tool.toolId, res.passToken, res.passExpiryHours);
    }

    localStorage.setItem(cacheKey, res.html);
    loader.classList.add('hidden');
    loader.classList.remove('flex');
    frame.classList.remove('hidden');
    frame.srcdoc = injectRuntimeErrorTracker(res.html, tool.toolId);
    startScreenTimeTracker();
  } catch (err) {
    loader.classList.add('hidden');
    showToast(err.message, true);
  } finally {
    if (syncIcon) syncIcon.classList.remove('animate-spin');
  }
}

function openPasswordGate(tool, showWrongError = false) {
  const gate = document.getElementById('passGateModal');
  gate.dataset.targetToolId = tool.toolId;
  document.getElementById('passGateTitle').textContent = tool.name;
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

  const returnPath = AppState.isAdminRoute
    ? (closedTool && document.getElementById('managePageMain') && !document.getElementById('managePageMain').classList.contains('hidden')
      ? `/admin/manage/${closedTool.toolId}`
      : '/admin')
    : '/';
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
    if (window.location.pathname.startsWith('/t/')) {
      history.replaceState({}, '', AppState.isAdminRoute ? '/admin' : '/');
    }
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
      AppState.isAdminRoute = true;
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
      showToast('Saved! Added to pending queue.');
      closeUserBugModal();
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
    location.reload();
  });
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
