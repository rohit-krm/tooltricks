/**
 * app.js
 * Core authentication, caching, search/filtering, and sandboxed HTML runner
 */
const AppState = {
  idToken: null,
  user: null,
  settings: { cacheTtlHours: 24 },
  tools: [],
  bugs: [],
  versions: [],
  activeCategory: 'All',
  searchQuery: '',
  currentTool: null,
  selectedBugType: 'Bug',
  deferredPrompt: null
};

// Register PWA Service Worker & Install prompt
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  AppState.deferredPrompt = e;
  const btn = document.getElementById('installBtn');
  if (btn) btn.classList.remove('hidden');
});

document.addEventListener('DOMContentLoaded', async () => {
  bindCoreEvents();
  await bootstrapApp();
});

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `fixed bottom-5 right-5 z-[100] max-w-xs rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur ${
    isError ? 'border-rose-500/50 bg-rose-950/90 text-rose-200' : 'border-slate-700 bg-slate-900/95 text-slate-100'
  }`;
  el.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function apiCall(action, payload = {}, isPost = false) {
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
    body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function bootstrapApp() {
  const loader = document.getElementById('authLoader');
  const errBox = document.getElementById('authError');

  try {
    // 1. Fetch public Google Client ID from Sheet Config
    const pub = await apiCall('getPublicConfig');
    if (!pub.googleClientId) {
      throw new Error('GOOGLE_CLIENT_ID is empty in Sheet Config tab.');
    }

    // 2. Restore saved session if available
    const savedToken = localStorage.getItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    if (savedToken) {
      AppState.idToken = savedToken;
      try {
        await loadDashboardData();
        return;
      } catch (e) {
        localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
        AppState.idToken = null;
      }
    }

    // 3. Render Google Sign-In button
    loader.classList.add('hidden');
    waitForGsi(() => {
      google.accounts.id.initialize({
        client_id: pub.googleClientId,
        callback: handleGoogleCredential
      });
      google.accounts.id.renderButton(document.getElementById('googleBtnWrap'), {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: 260
      });
    });
  } catch (err) {
    loader.classList.add('hidden');
    errBox.textContent = err.message;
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
  loader.textContent = 'Verifying workspace access...';
  loader.classList.remove('hidden');

  try {
    AppState.idToken = response.credential;
    localStorage.setItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION, response.credential);
    await loadDashboardData();
  } catch (err) {
    localStorage.removeItem(TOOLTRICKS_CONFIG.STORAGE_KEYS.SESSION);
    AppState.idToken = null;
    loader.classList.add('hidden');
    errBox.textContent = err.message;
    errBox.classList.remove('hidden');
  }
}

async function loadDashboardData() {
  const data = await apiCall('init');
  AppState.user = data.user;
  AppState.settings = data.settings || AppState.settings;
  AppState.tools = data.tools || [];
  AppState.bugs = data.bugs || [];
  AppState.versions = data.versions || [];

  document.getElementById('authGate').classList.add('hidden');
  document.getElementById('appShell').classList.remove('hidden');
  document.getElementById('appShell').classList.add('flex');
  document.getElementById('modeBadge').textContent = AppState.settings.appMode || 'PRIVATE';

  if (AppState.user.isAdmin) {
    document.getElementById('openAdminBtn').classList.remove('hidden');
    if (window.populateAdminSelects) window.populateAdminSelects();
  }

  renderCategories();
  renderTools();
}

function renderCategories() {
  const cats = ['All', ...new Set(AppState.tools.map((t) => t.category).filter(Boolean))];
  const bar = document.getElementById('categoryBar');
  bar.innerHTML = cats
    .map((c) => {
      const active = c === AppState.activeCategory;
      return `<button data-cat="${escapeHtml(c)}" class="cat-pill shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
        active ? 'bg-sky-500 text-slate-950 font-semibold' : 'bg-surface border border-border text-slate-300 hover:border-slate-600'
      }">${escapeHtml(c)}</button>`;
    })
    .join('');
}

function renderTools() {
  const q = AppState.searchQuery.toLowerCase().trim();
  const filtered = AppState.tools.filter((t) => {
    const matchCat = AppState.activeCategory === 'All' || t.category === AppState.activeCategory;
    if (!matchCat) return false;
    if (!q) return true;
    const hay = `${t.name} ${t.tags} ${t.description} ${t.category}`.toLowerCase();
    return hay.includes(q);
  });

  const pinned = filtered.filter((t) => t.isPinned && t.status === 'Active');
  const pinnedSec = document.getElementById('pinnedSection');
  if (pinned.length > 0 && !q && AppState.activeCategory === 'All') {
    pinnedSec.classList.remove('hidden');
    document.getElementById('pinnedGrid').innerHTML = pinned.map((t) => toolCardHtml(t, true)).join('');
  } else {
    pinnedSec.classList.add('hidden');
  }

  document.getElementById('toolsHeading').textContent =
    AppState.activeCategory === 'All' ? 'All Tools' : AppState.activeCategory;
  document.getElementById('toolsCount').textContent = `${filtered.length} tool${filtered.length === 1 ? '' : 's'}`;

  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('emptyState');
  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    grid.innerHTML = filtered.map((t) => toolCardHtml(t, false)).join('');
  }
}

function toolCardHtml(t, isCompact) {
  const hasBuild = Boolean(t.driveFileId);
  const statusPill =
    t.status !== 'Active'
      ? `<span class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">${escapeHtml(t.status)}</span>`
      : '';
  const issueBadge =
    t.openIssues > 0
      ? `<span class="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-300">${t.openIssues} open</span>`
      : '';

  return `
    <div data-tool-id="${escapeHtml(t.toolId)}" class="tool-card group cursor-pointer rounded-2xl border border-border bg-card p-4 transition hover:border-sky-500/50 hover:bg-slate-800/70">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <h3 class="truncate text-sm font-bold text-white group-hover:text-sky-300">${escapeHtml(t.name)}</h3>
            ${statusPill}
          </div>
          <div class="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
            <span>${escapeHtml(t.category)}</span>
            <span>•</span>
            <span class="font-mono text-sky-400">${escapeHtml(t.version)}</span>
            ${issueBadge}
          </div>
        </div>
        <span class="rounded-lg border border-border bg-surface px-2 py-1 text-[11px] font-medium text-slate-300 group-hover:border-sky-500/40 group-hover:text-sky-300">
          ${hasBuild ? 'Open →' : 'No HTML'}
        </span>
      </div>
      ${isCompact ? '' : `<p class="mt-2.5 line-clamp-2 text-xs leading-relaxed text-slate-400">${escapeHtml(t.description || 'No description added.')}</p>`}
    </div>
  `;
}

async function launchTool(toolId, forceSync = false) {
  const tool = AppState.tools.find((t) => t.toolId === toolId);
  if (!tool) return;
  if (!tool.driveFileId) {
    showToast('Upload an .html file for this tool in + Studio first.', true);
    return;
  }

  AppState.currentTool = tool;
  const modal = document.getElementById('runnerModal');
  const frame = document.getElementById('toolFrame');
  const loader = document.getElementById('runnerLoader');

  document.getElementById('runnerTitle').textContent = tool.name;
  document.getElementById('runnerVersion').textContent = tool.version;
  modal.classList.remove('hidden');
  modal.classList.add('flex');

  const cacheKey = `${TOOLTRICKS_CONFIG.STORAGE_KEYS.HTML_CACHE_PREFIX}${tool.toolId}_${tool.version}`;
  const cachedHtml = !forceSync ? localStorage.getItem(cacheKey) : null;

  if (cachedHtml) {
    loader.classList.add('hidden');
    frame.classList.remove('hidden');
    frame.srcdoc = cachedHtml;
    // Increment usage quietly in background
    apiCall('getToolHtml', { toolId: tool.toolId }).catch(() => {});
    return;
  }

  frame.classList.add('hidden');
  loader.classList.remove('hidden');
  loader.classList.add('flex');

  try {
    const res = await apiCall('getToolHtml', { toolId: tool.toolId });
    localStorage.setItem(cacheKey, res.html);
    loader.classList.add('hidden');
    loader.classList.remove('flex');
    frame.classList.remove('hidden');
    frame.srcdoc = res.html;
  } catch (err) {
    loader.classList.add('hidden');
    showToast(err.message, true);
  }
}

function bindCoreEvents() {
  // Search & '/' shortcut
  const searchInput = document.getElementById('searchInput');
  searchInput.addEventListener('input', (e) => {
    AppState.searchQuery = e.target.value;
    renderTools();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
      e.preventDefault();
      searchInput.focus();
    }
  });

  // Category clicks
  document.getElementById('categoryBar').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-pill');
    if (!btn) return;
    AppState.activeCategory = btn.dataset.cat;
    renderCategories();
    renderTools();
  });

  // Tool card launch
  document.addEventListener('click', (e) => {
    const card = e.target.closest('.tool-card');
    if (card) launchTool(card.dataset.toolId, false);
  });

  // Runner controls
  document.getElementById('closeRunnerBtn').addEventListener('click', () => {
    document.getElementById('runnerModal').classList.add('hidden');
    document.getElementById('toolFrame').srcdoc = '';
  });

  document.getElementById('reloadToolCacheBtn').addEventListener('click', () => {
    if (AppState.currentTool) {
      showToast('Fetching latest HTML from Drive...');
      launchTool(AppState.currentTool.toolId, true);
    }
  });

  // Quick Bug/Idea modal
  document.getElementById('openBugModalBtn').addEventListener('click', () => {
    if (!AppState.currentTool) return;
    document.getElementById('bugToolLabel').textContent = `For: ${AppState.currentTool.name} (${AppState.currentTool.version})`;
    document.getElementById('bugNoteInput').value = '';
    const bm = document.getElementById('bugModal');
    bm.classList.remove('hidden');
    bm.classList.add('flex');
  });

  const closeBugModal = () => {
    document.getElementById('bugModal').classList.add('hidden');
    document.getElementById('bugModal').classList.remove('flex');
  };
  document.getElementById('closeBugModalBtn').addEventListener('click', closeBugModal);
  document.getElementById('cancelBugBtn').addEventListener('click', closeBugModal);

  document.querySelectorAll('.bug-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      AppState.selectedBugType = btn.dataset.bugtype;
      document.querySelectorAll('.bug-type-btn').forEach((b) => {
        b.className = 'bug-type-btn flex-1 rounded-xl border border-border bg-card py-2 text-xs font-semibold text-slate-300';
      });
      btn.className = 'bug-type-btn flex-1 rounded-xl border border-sky-500/50 bg-sky-500/15 py-2 text-xs font-semibold text-sky-300';
    });
  });

  document.getElementById('submitBugBtn').addEventListener('click', async () => {
    const note = document.getElementById('bugNoteInput').value.trim();
    if (!note || !AppState.currentTool) return showToast('Write a short note first.', true);
    const btn = document.getElementById('submitBugBtn');
    btn.disabled = true;
    btn.textContent = 'Saving...';
    try {
      await apiCall('logBug', {
        toolId: AppState.currentTool.toolId,
        type: AppState.selectedBugType,
        note
      }, true);
      showToast('Saved to Bugs_Ideas sheet!');
      closeBugModal();
      loadDashboardData();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save to Sheet';
    }
  });

  // Sync, PWA Install & Logout
  document.getElementById('refreshBtn').addEventListener('click', async () => {
    showToast('Syncing workspace...');
    await loadDashboardData();
    showToast('Synced!');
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
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
