/**
 * app.js
 * Saarthi-style split sidebar navigation, Google Auth, caching & sandboxed HTML runner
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
    const pub = await apiCall('getPublicConfig');
    if (!pub.googleClientId) {
      throw new Error('GOOGLE_CLIENT_ID is empty in Sheet Config tab.');
    }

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

    loader.classList.add('hidden');
    waitForGsi(() => {
      google.accounts.id.initialize({
        client_id: pub.googleClientId,
        callback: handleGoogleCredential
      });
      google.accounts.id.renderButton(document.getElementById('googleBtnWrap'), {
        theme: 'outline',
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
  setSyncStatus('Syncing...', 'bg-amber-400');
  const data = await apiCall('init');
  AppState.user = data.user;
  AppState.settings = data.settings || AppState.settings;
  AppState.tools = data.tools || [];
  AppState.bugs = data.bugs || [];
  AppState.versions = data.versions || [];

  document.getElementById('authGate').classList.add('hidden');
  const shell = document.getElementById('appShell');
  shell.classList.remove('hidden');
  shell.classList.add('flex');

  // Populate User Footer
  const uName = AppState.user.name || 'Rohit Maurya';
  document.getElementById('userNameLabel').textContent = uName;
  document.getElementById('userAvatar').textContent = uName.charAt(0).toUpperCase();
  document.getElementById('modeBadge').textContent = `${AppState.user.role} • ${AppState.settings.appMode || 'PRIVATE'}`;
  setSyncStatus('Backend Synced', 'bg-emerald-500');

  if (AppState.user.isAdmin) {
    document.getElementById('openAdminBtn').classList.remove('hidden');
    if (window.populateAdminSelects) window.populateAdminSelects();
  }

  renderSidebar();
  renderTools();
}

function setSyncStatus(text, dotColor) {
  const t = document.getElementById('syncText');
  const d = document.getElementById('syncDot');
  if (t) t.textContent = text;
  if (d) d.className = `h-2 w-2 rounded-full ${dotColor}`;
}

function renderSidebar() {
  document.getElementById('totalToolsBadge').textContent = AppState.tools.length;

  const counts = { All: AppState.tools.length };
  AppState.tools.forEach((t) => {
    if (t.category) counts[t.category] = (counts[t.category] || 0) + 1;
  });

  const cats = Object.keys(counts);
  const nav = document.getElementById('categoryList');
  nav.innerHTML = cats
    .map((c) => {
      const active = c === AppState.activeCategory;
      return `
        <button data-cat="${escapeHtml(c)}" class="cat-item flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs font-medium transition ${
          active
            ? 'border border-teal-200 bg-teal-50/90 font-bold text-teal-900'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
        }">
          <span class="truncate">${escapeHtml(c)}</span>
          <span class="rounded-md px-1.5 py-0.5 text-[11px] ${
            active ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-500'
          }">${counts[c]}</span>
        </button>
      `;
    })
    .join('');

  // Pinned quick-launch shortcuts in sidebar
  const pinned = AppState.tools.filter((t) => t.isPinned);
  const pinWrap = document.getElementById('sidebarPinnedWrap');
  if (pinned.length > 0) {
    pinWrap.classList.remove('hidden');
    document.getElementById('sidebarPinnedList').innerHTML = pinned
      .map(
        (t) => `
        <button data-tool-id="${escapeHtml(t.toolId)}" class="tool-card flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs text-slate-700 hover:bg-slate-100">
          <span class="truncate font-medium">📌 ${escapeHtml(t.name)}</span>
          <span class="font-mono text-[10px] text-teal-700">${escapeHtml(t.version)}</span>
        </button>
      `
      )
      .join('');
  } else {
    pinWrap.classList.add('hidden');
  }
}

function renderTools() {
  const q = AppState.searchQuery.toLowerCase().trim();
  const filtered = AppState.tools.filter((t) => {
    const matchCat = AppState.activeCategory === 'All' || t.category === AppState.activeCategory;
    if (!matchCat) return false;
    if (!q) return true;
    return `${t.name} ${t.tags} ${t.description} ${t.category}`.toLowerCase().includes(q);
  });

  document.getElementById('activeCategoryTitle').textContent =
    AppState.activeCategory === 'All' ? 'All Tools' : AppState.activeCategory;
  document.getElementById('toolsCount').textContent = `Showing ${filtered.length} of ${AppState.tools.length} tools`;

  const grid = document.getElementById('toolsGrid');
  const empty = document.getElementById('emptyState');

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  grid.innerHTML = filtered
    .map((t) => {
      const hasBuild = Boolean(t.driveFileId);
      const statusBadge =
        t.status !== 'Active'
          ? `<span class="rounded-md bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">${escapeHtml(t.status)}</span>`
          : '';
      const issueBadge =
        t.openIssues > 0
          ? `<span class="rounded-md bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-medium text-rose-700">${t.openIssues} open</span>`
          : '';

      return `
        <div data-tool-id="${escapeHtml(t.toolId)}" class="tool-card group flex cursor-pointer flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs transition hover:border-teal-400 hover:shadow-md">
          <div>
            <div class="flex items-start justify-between gap-2">
              <div class="flex items-center gap-2.5 min-w-0">
                <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 border border-teal-100 text-sm font-bold text-teal-700">
                  ${escapeHtml(t.name.charAt(0).toUpperCase())}
                </div>
                <div class="min-w-0">
                  <h3 class="truncate text-sm font-bold text-slate-900 group-hover:text-teal-700">${escapeHtml(t.name)}</h3>
                  <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span>${escapeHtml(t.category)}</span>
                    <span>•</span>
                    <span class="font-mono font-semibold text-teal-700">${escapeHtml(t.version)}</span>
                  </div>
                </div>
              </div>

              <span class="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                hasBuild
                  ? 'bg-teal-50 text-teal-700 border border-teal-200 group-hover:bg-teal-600 group-hover:text-white'
                  : 'bg-slate-100 text-slate-500'
              }">
                ${hasBuild ? 'Launch →' : 'Upload HTML'}
              </span>
            </div>

            <p class="mt-3 line-clamp-2 text-xs leading-relaxed text-slate-600">
              ${escapeHtml(t.description || 'No description added yet.')}
            </p>
          </div>

          <div class="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
            <div class="flex items-center gap-1.5">
              ${statusBadge}
              ${issueBadge}
              ${!statusBadge && !issueBadge ? '<span>Ready</span>' : ''}
            </div>
            <span>${t.usageCount || 0} runs</span>
          </div>
        </div>
      `;
    })
    .join('');
}

async function launchTool(toolId, forceSync = false) {
  const tool = AppState.tools.find((t) => t.toolId === toolId);
  if (!tool) return;
  if (!tool.driveFileId) {
    // Open Studio directly pre-selected on this tool so user can upload HTML in 1 click
    const studioBtn = document.getElementById('openAdminBtn');
    if (studioBtn && !studioBtn.classList.contains('hidden')) {
      studioBtn.click();
      const sel = document.getElementById('editToolSelect');
      if (sel) {
        sel.value = tool.toolId;
        sel.dispatchEvent(new Event('change'));
      }
      showToast(`Select .html file for ${tool.name} and deploy.`);
    } else {
      showToast('HTML file not uploaded for this tool yet.', true);
    }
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
  // Mobile sidebar toggles
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const toggleSidebar = (open) => {
    sidebar.classList.toggle('-translate-x-full', !open);
    backdrop.classList.toggle('hidden', !open);
  };
  document.getElementById('openSidebarBtn').addEventListener('click', () => toggleSidebar(true));
  document.getElementById('closeSidebarBtn').addEventListener('click', () => toggleSidebar(false));
  backdrop.addEventListener('click', () => toggleSidebar(false));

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

  // Category filter clicks
  document.getElementById('categoryList').addEventListener('click', (e) => {
    const btn = e.target.closest('.cat-item');
    if (!btn) return;
    AppState.activeCategory = btn.dataset.cat;
    renderSidebar();
    renderTools();
    toggleSidebar(false);
  });

  // Tool card launch
  document.addEventListener('click', (e) => {
    const card = e.target.closest('.tool-card');
    if (card) {
      toggleSidebar(false);
      launchTool(card.dataset.toolId, false);
    }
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
        b.className = 'bug-type-btn flex-1 rounded-xl border border-slate-200 bg-slate-50 py-2 text-xs font-semibold text-slate-600';
      });
      btn.className = 'bug-type-btn flex-1 rounded-xl border border-teal-500 bg-teal-50 py-2 text-xs font-semibold text-teal-800';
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
    await loadDashboardData();
    showToast('Synced with Google Sheet');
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
