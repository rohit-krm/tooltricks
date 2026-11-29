let newHtmlRaw = '';
let newHtmlFileName = '';
let managedToolId = null;
let codeMirrorInstance = null;
let isCodeUnlocked = false;
let loadedHtmlSource = '';

const SPIN_ICON_HTML = `<svg class="inline h-3.5 w-3.5 animate-spin mr-1" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path></svg>`;

function setBtnLoading(btn, isLoading, loadingText, idleHtml) {
  if (!btn) return;
  btn.disabled = isLoading;
  btn.classList.toggle('opacity-70', isLoading);
  btn.innerHTML = isLoading ? `${SPIN_ICON_HTML}<span>${loadingText}</span>` : idleHtml;
}

function syncLocalSnapshotCache() {
  try {
    const raw = localStorage.getItem(DASHBOARD_CACHE_KEY);
    if (!raw) return;
    const snap = JSON.parse(raw);
    snap.myTools = AppState.myTools;
    snap.exploreTools = AppState.exploreTools;
    snap.bugs = AppState.bugs;
    snap.versions = AppState.versions;
    localStorage.setItem(DASHBOARD_CACHE_KEY, JSON.stringify(snap));
  } catch (e) {}
}

document.addEventListener('DOMContentLoaded', () => {
  // 1. Minimal Add Tool Modal
  const addModal = document.getElementById('addToolModal');
  const openAddModal = () => {
    newHtmlRaw = '';
    newHtmlFileName = '';
    document.getElementById('addToolForm').reset();
    document.getElementById('newHtmlStatus').textContent = 'AI automatically fills Name, Group & Description';
    addModal.classList.remove('hidden');
    addModal.classList.add('flex');
  };
  document.getElementById('openAddToolBtn').addEventListener('click', openAddModal);
  document.getElementById('emptyAddToolBtn').addEventListener('click', openAddModal);
  document.getElementById('closeAddToolBtn').addEventListener('click', () => {
    addModal.classList.add('hidden');
    addModal.classList.remove('flex');
  });

  const runAutoAiScan = async (htmlText, fName) => {
    if (!htmlText || htmlText.trim().length < 25) return;
    const statusEl = document.getElementById('newHtmlStatus');
    statusEl.innerHTML = `${SPIN_ICON_HTML} AI scanning HTML to auto-fill details...`;
    try {
      const res = await apiCall('aiAnalyzeHtml', { htmlContent: htmlText, fileName: fName }, true);
      const s = res.suggestion || {};
      if (s.name && !document.getElementById('newToolName').value) document.getElementById('newToolName').value = s.name;
      if (s.groupName && !document.getElementById('newToolGroup').value) document.getElementById('newToolGroup').value = s.groupName;
      if (s.description && !document.getElementById('newToolDesc').value) document.getElementById('newToolDesc').value = s.description;
      statusEl.textContent = '✨ AI auto-filled details! Ready to publish.';
    } catch (e) {
      statusEl.textContent = fName ? `Loaded: ${fName}` : 'HTML ready';
    }
  };

  document.getElementById('newHtmlInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    newHtmlFileName = file.name;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      newHtmlRaw = ev.target.result;
      document.getElementById('newHtmlPasteInput').value = newHtmlRaw;
      await runAutoAiScan(newHtmlRaw, newHtmlFileName);
    };
    reader.readAsText(file);
  });

  document.getElementById('newHtmlPasteInput').addEventListener('blur', async (e) => {
    const pasted = e.target.value.trim();
    if (pasted && pasted !== newHtmlRaw) {
      newHtmlRaw = pasted;
      await runAutoAiScan(newHtmlRaw, 'pasted-tool.html');
    }
  });

  document.getElementById('addToolForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const htmlCode = document.getElementById('newHtmlPasteInput').value.trim() || newHtmlRaw;
    if (!htmlCode) return showToast('Please choose an .html file or paste code.', true);

    const btn = document.getElementById('createToolSubmitBtn');
    setBtnLoading(btn, true, 'Publishing...', 'Create & Publish Link');
    try {
      const groupName = document.getElementById('newToolGroup').value.trim() || 'General';
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      const res = await apiCall('saveTool', {
        name: document.getElementById('newToolName').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        visibility: document.getElementById('newToolVisibility').value,
        status: 'Live',
        password: document.getElementById('newToolPassword').value.trim(),
        description: document.getElementById('newToolDesc').value.trim(),
        htmlContent: htmlCode
      }, true);

      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
      showToast(`Published! /t/${res.tool.toolId}`);
      AppState.activePortalTab = 'STUDIO';
      await loadDashboardData(false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', 'Create & Publish Link');
    }
  });

  // 2. Manage Studio Navigation Tabs
  document.getElementById('backToStudioBtn').addEventListener('click', () => window.closeManagePage(true));

  document.querySelectorAll('.mp-nav-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchManageSubTab(btn.dataset.mptab));
  });

  document.getElementById('mpCopyLinkBtn').addEventListener('click', async () => {
    if (!managedToolId) return;
    const url = `${window.location.origin}/t/${managedToolId}`;
    await navigator.clipboard.writeText(url);
    showToast(`Copied: ${url}`);
  });

  document.getElementById('mpLaunchBtn').addEventListener('click', () => {
    if (managedToolId) launchTool(managedToolId, false);
  });

  // Unlock HTML Editor (Requires Confirmation)
  document.getElementById('mpUnlockEditorBtn').addEventListener('click', async () => {
    const ok = await askConfirmation(
      'Unlock HTML Source Editor?',
      'This will load the live HTML code into the syntax-highlighted editor so you can modify or replace it.',
      'Yes, Unlock Editor',
      false
    );
    if (!ok) return;

    isCodeUnlocked = true;
    document.getElementById('mpUnlockEditorBtn').classList.add('hidden');
    document.getElementById('mpUploadFileLabel').classList.remove('hidden');
    document.getElementById('mpCodeLockedBox').classList.add('hidden');
    document.getElementById('mpCodeEditorWrap').classList.remove('hidden');
    document.getElementById('mpCodeStatus').textContent = 'Editor unlocked • Syntax highlighting active';

    const textarea = document.getElementById('mpCodeEditor');
    if (!codeMirrorInstance && window.CodeMirror) {
      codeMirrorInstance = CodeMirror.fromTextArea(textarea, {
        mode: 'htmlmixed',
        theme: 'dracula',
        lineNumbers: true,
        lineWrapping: true
      });
    }

    if (codeMirrorInstance) {
      codeMirrorInstance.setValue(loadedHtmlSource || '');
      setTimeout(() => codeMirrorInstance.refresh(), 50);
    } else {
      textarea.value = loadedHtmlSource || '';
    }
  });

  // Replace .html File (Requires Confirmation)
  document.getElementById('mpHtmlInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const ok = await askConfirmation(
        'Load Replacement HTML File?',
        `Replace current editor code with "${file.name}" (${Math.round(file.size / 1024)} KB)?`,
        'Load File',
        false
      );
      if (!ok) {
        e.target.value = '';
        return;
      }
      if (codeMirrorInstance) {
        codeMirrorInstance.setValue(ev.target.result);
      } else {
        document.getElementById('mpCodeEditor').value = ev.target.result;
      }
      document.getElementById('mpCodeStatus').textContent = `Loaded "${file.name}" — click Save & Publish New Version`;
    };
    reader.readAsText(file);
  });

  // Save & Publish New Version (Requires Confirmation)
  document.getElementById('mpSaveCodeBtn').addEventListener('click', async () => {
    if (!managedToolId) return;
    const tool = AppState.myTools.find((t) => t.toolId === managedToolId);
    const editedHtml = codeMirrorInstance ? codeMirrorInstance.getValue().trim() : document.getElementById('mpCodeEditor').value.trim();
    if (!tool || !editedHtml) return showToast('HTML code cannot be empty.', true);

    const ok = await askConfirmation(
      'Publish New Version?',
      `This will update "${tool.name}" live and bump its version number.`,
      'Publish Now',
      false
    );
    if (!ok) return;

    const btn = document.getElementById('mpSaveCodeBtn');
    setBtnLoading(btn, true, 'Publishing...', 'Save & Publish New Version');
    try {
      await apiCall('saveTool', {
        toolId: managedToolId,
        name: tool.name,
        groupId: tool.groupId,
        groupName: tool.groupName,
        visibility: tool.visibility,
        status: tool.status,
        description: tool.description,
        note: document.getElementById('mpReleaseNote').value.trim(),
        htmlContent: editedHtml
      }, true);

      loadedHtmlSource = editedHtml;
      showToast('New version published!');
      await loadDashboardData(false);
      renderManageViewFromState(managedToolId, 'tabCode');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', 'Save & Publish New Version');
    }
  });

  // Save Tool Details (Requires Confirmation)
  document.getElementById('mpSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!managedToolId) return;

    const ok = await askConfirmation(
      'Save Tool Details?',
      'Apply these updated name, group, visibility, or password settings?',
      'Save Changes',
      false
    );
    if (!ok) return;

    const btn = document.getElementById('mpSaveBtn');
    setBtnLoading(btn, true, 'Saving...', 'Save Details');
    try {
      const groupName = document.getElementById('mpGroupInput').value.trim() || 'General';
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      await apiCall('saveTool', {
        toolId: managedToolId,
        name: document.getElementById('mpNameInput').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        visibility: document.getElementById('mpVisibilityInput').value,
        status: 'Live',
        password: document.getElementById('mpPasswordInput').value.trim(),
        clearPassword: document.getElementById('mpClearPassCheck').checked,
        passExpiryHours: document.getElementById('mpPassExpiryInput').value,
        description: document.getElementById('mpDescInput').value.trim()
      }, true);

      showToast('Details updated!');
      await loadDashboardData(false);
      renderManageViewFromState(managedToolId, 'tabDetails');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', 'Save Details');
    }
  });

  // Fast Add Bug in Tab 3 (With Spinner + Instant Local Update)
  const addBugItem = async () => {
    const input = document.getElementById('mpBugInput');
    const note = input.value.trim();
    if (!note || !managedToolId) return;
    const btn = document.getElementById('mpAddBugBtn');
    setBtnLoading(btn, true, 'Adding...', '+ Add Bug');
    try {
      const res = await apiCall('logBug', { toolId: managedToolId, type: 'Bug', note, reportedBy: 'Owner' }, true);
      if (res.ticket) {
        AppState.bugs.unshift(res.ticket);
        syncLocalSnapshotCache();
      }
      input.value = '';
      showToast('Bug logged');
      renderManageViewFromState(managedToolId, 'tabBugs');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', '+ Add Bug');
    }
  };
  document.getElementById('mpAddBugBtn').addEventListener('click', addBugItem);
  document.getElementById('mpBugInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addBugItem(); }
  });

  // Fast Add Improvement in Tab 4 (With Spinner + Instant Local Update)
  const addIdeaItem = async () => {
    const input = document.getElementById('mpIdeaInput');
    const note = input.value.trim();
    if (!note || !managedToolId) return;
    const btn = document.getElementById('mpAddIdeaBtn');
    setBtnLoading(btn, true, 'Adding...', '+ Add Idea');
    try {
      const res = await apiCall('logBug', { toolId: managedToolId, type: 'Improvement', note, reportedBy: 'Owner' }, true);
      if (res.ticket) {
        AppState.bugs.unshift(res.ticket);
        syncLocalSnapshotCache();
      }
      input.value = '';
      showToast('Improvement added');
      renderManageViewFromState(managedToolId, 'tabIdeas');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', '+ Add Idea');
    }
  };
  document.getElementById('mpAddIdeaBtn').addEventListener('click', addIdeaItem);
  document.getElementById('mpIdeaInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addIdeaItem(); }
  });

  // Delete Entire Tool with Confirmation
  document.getElementById('mpDeleteToolBtn').addEventListener('click', async () => {
    const tool = AppState.myTools.find((t) => t.toolId === managedToolId);
    if (!tool) return;
    const ok = await askConfirmation(
      'Delete Tool Permanently?',
      `Are you sure you want to delete "${tool.name}" (/t/${tool.toolId})? All versions and notes will be removed permanently.`,
      'Yes, Delete Forever',
      true
    );
    if (!ok) return;

    const btn = document.getElementById('mpDeleteToolBtn');
    setBtnLoading(btn, true, 'Deleting...', 'Delete Tool');
    try {
      await apiCall('deleteTool', { toolId: managedToolId }, true);
      showToast('Tool deleted.');
      window.closeManagePage(true);
      await loadDashboardData(false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      setBtnLoading(btn, false, '', 'Delete Tool');
    }
  });

  // 3. Super-Admin Portal (/admin)
  const unlockAdmin = async () => {
    const pwd = document.getElementById('saMasterPassInput').value.trim();
    const errEl = document.getElementById('saPassError');
    if (!pwd) return;
    errEl.classList.add('hidden');
    const btn = document.getElementById('saUnlockSubmitBtn');
    setBtnLoading(btn, true, 'Verifying...', 'Unlock Control Center');
    try {
      const res = await apiCall('adminUnlock', { adminPassword: pwd }, true);
      AppState.adminToken = res.adminToken;
      sessionStorage.setItem('tt_super_admin_token', res.adminToken);
      document.getElementById('saMasterPassInput').value = '';
      await window.loadSuperAdminPortal();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      setBtnLoading(btn, false, '', 'Unlock Control Center');
    }
  };
  document.getElementById('saUnlockSubmitBtn').addEventListener('click', unlockAdmin);
  document.getElementById('saMasterPassInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') unlockAdmin();
  });

  document.getElementById('saRefreshBtn').addEventListener('click', () => window.loadSuperAdminPortal());
  document.getElementById('saLockBtn').addEventListener('click', () => {
    AppState.adminToken = '';
    sessionStorage.removeItem('tt_super_admin_token');
    document.getElementById('saWorkspace').classList.add('hidden');
    document.getElementById('saPasswordGate').classList.remove('hidden');
    showToast('Admin Locked');
  });
});

window.refreshGroupsDatalist = function () {
  const dl = document.getElementById('groupsDatalist');
  if (dl) dl.innerHTML = AppState.groups.map((g) => `<option value="${escapeHtml(g.groupName)}">`).join('');
};

function switchManageSubTab(tabId) {
  document.querySelectorAll('.mp-nav-tab').forEach((btn) => {
    const active = btn.dataset.mptab === tabId;
    btn.className = active
      ? 'mp-nav-tab flex-1 rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white transition whitespace-nowrap'
      : 'mp-nav-tab flex-1 rounded-xl px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition whitespace-nowrap';
  });
  document.querySelectorAll('.mp-tab-panel').forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== tabId);
  });
  if (tabId === 'tabCode' && codeMirrorInstance && isCodeUnlocked) {
    setTimeout(() => codeMirrorInstance.refresh(), 40);
  }
}

function renderManageViewFromState(toolId, activeTab) {
  const tool = AppState.myTools.find((t) => t.toolId === toolId);
  if (!tool) return;

  const directUrl = `${window.location.origin}/t/${tool.toolId}`;
  document.getElementById('mpTitle').textContent = tool.name;
  document.getElementById('mpVersion').textContent = tool.version;
  document.getElementById('mpUrlPreview').textContent = directUrl;
  document.getElementById('mpDirectUrlBox').textContent = directUrl;

  document.getElementById('mpNameInput').value = tool.name;
  document.getElementById('mpGroupInput').value = tool.groupName;
  document.getElementById('mpVisibilityInput').value = tool.visibility || 'Public';
  document.getElementById('mpDescInput').value = tool.description || '';
  document.getElementById('mpPasswordInput').value = '';
  document.getElementById('mpPassExpiryInput').value = String(tool.passExpiryHours || 24);
  document.getElementById('mpClearPassCheck').checked = false;
  document.getElementById('mpClearPassWrap').classList.toggle('hidden', !tool.hasPassword);
  document.getElementById('mpPassBadge').textContent = tool.hasPassword ? `Active (${tool.passExpiryHours || 24}h)` : 'Off';
  document.getElementById('mpReleaseNote').value = '';
  document.getElementById('mpHtmlInput').value = '';

  const allTickets = AppState.bugs.filter((b) => b.toolId === toolId);
  const bugs = allTickets.filter((b) => b.type === 'Bug');
  const ideas = allTickets.filter((b) => b.type !== 'Bug');

  const openBugsCount = bugs.filter((b) => b.status !== 'Resolved').length;
  const openIdeasCount = ideas.filter((b) => b.status !== 'Resolved').length;

  document.getElementById('tabBugsBadge').textContent = openBugsCount;
  document.getElementById('tabIdeasBadge').textContent = openIdeasCount;

  const summaryPill = document.getElementById('mpPendingSummaryPill');
  if (openBugsCount + openIdeasCount > 0) {
    summaryPill.textContent = `${openBugsCount} Bug${openBugsCount === 1 ? '' : 's'} • ${openIdeasCount} Improvement${openIdeasCount === 1 ? '' : 's'}`;
    summaryPill.classList.remove('hidden');
  } else {
    summaryPill.classList.add('hidden');
  }

  renderTicketList('mpBugsList', bugs, tool, 'tabBugs', 'No bugs logged yet.');
  renderTicketList('mpIdeasList', ideas, tool, 'tabIdeas', 'No improvement ideas logged yet.');

  const logs = AppState.versions.filter((v) => v.toolId === toolId).slice(0, 5);
  const verBox = document.getElementById('mpVersionList');
  verBox.innerHTML = logs.length
    ? logs.map((v, idx) => `
        <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
          <div class="min-w-0">
            <span class="font-mono font-bold text-teal-700">${escapeHtml(v.version)}</span>
            <span class="ml-2 text-slate-700">${escapeHtml(v.summary)}</span>
            <div class="text-[10px] text-slate-400">${escapeHtml(v.updatedAt)}</div>
          </div>
          ${idx > 0 && v.hasSnapshot
            ? `<button data-log-id="${escapeHtml(v.logId)}" data-ver="${escapeHtml(v.version)}" class="mp-restore-btn shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-400 hover:text-teal-800">Restore</button>`
            : (idx === 0 ? '<span class="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Live</span>' : '')}
        </div>
      `).join('')
    : '<p class="text-xs text-slate-400">No version history yet.</p>';

  verBox.querySelectorAll('.mp-restore-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await askConfirmation(
        `Restore ${btn.dataset.ver}?`,
        `This will roll back "${tool.name}" to ${btn.dataset.ver} and publish it as the active live version.`,
        'Yes, Restore',
        false
      );
      if (!ok) return;

      setBtnLoading(btn, true, 'Restoring...', 'Restore');
      try {
        const res = await apiCall('restoreVersion', { toolId, logId: btn.dataset.logId }, true);
        if (res.tool && res.tool.html) loadedHtmlSource = res.tool.html;
        showToast('Version restored!');
        await loadDashboardData(false);
        renderManageViewFromState(toolId, 'tabCode');
      } catch (err) {
        showToast(err.message, true);
        setBtnLoading(btn, false, '', 'Restore');
      }
    });
  });

  if (activeTab) switchManageSubTab(activeTab);
}

window.openManagePage = async function (toolId, pushUrl = true, defaultTab = 'tabDetails') {
  const tool = AppState.myTools.find((t) => t.toolId === toolId);
  if (!tool) {
    showToast('Tool not found.', true);
    history.replaceState({}, '', '/');
    return;
  }

  managedToolId = toolId;
  isCodeUnlocked = false;
  loadedHtmlSource = '';

  document.getElementById('mpUnlockEditorBtn').classList.remove('hidden');
  document.getElementById('mpUploadFileLabel').classList.add('hidden');
  document.getElementById('mpCodeLockedBox').classList.remove('hidden');
  document.getElementById('mpCodeEditorWrap').classList.add('hidden');
  document.getElementById('mpCodeStatus').textContent = 'Code is locked to prevent accidental edits';

  if (pushUrl && window.location.pathname !== `/manage/${toolId}`) {
    history.pushState({ manageId: toolId }, '', `/manage/${toolId}`);
  }

  document.getElementById('searchSubBar').classList.add('hidden');
  document.getElementById('gridViewMain').classList.add('hidden');
  document.getElementById('managePageMain').classList.remove('hidden');

  renderManageViewFromState(toolId, defaultTab);

  // Pre-fetch HTML source quietly in background without inflating view count
  try {
    const res = await apiCall('getToolHtml', { toolId, skipViewCount: true }, true);
    loadedHtmlSource = res.html || '';
  } catch (e) {}
};

function renderTicketList(containerId, items, tool, returnTab, emptyMsg) {
  const box = document.getElementById(containerId);
  if (!items.length) {
    box.innerHTML = `<p class="py-4 text-center text-xs text-slate-400">${emptyMsg}</p>`;
    return;
  }

  const sorted = [...items].sort((a, b) => (a.status === 'Resolved') - (b.status === 'Resolved'));
  box.innerHTML = sorted.map((b) => {
    const done = b.status === 'Resolved';
    return `
      <div class="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 p-3 text-xs ${done ? 'bg-slate-50 opacity-65' : 'bg-white'}">
        <div class="min-w-0 flex-1">
          <p class="text-slate-800 ${done ? 'line-through' : ''}">${escapeHtml(b.note)}</p>
          <div class="mt-1 text-[10px] text-slate-400">
            ${escapeHtml(b.createdAt)} ${b.resolvedVersion ? `• Resolved in ${escapeHtml(b.resolvedVersion)}` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          ${done
            ? '<span class="text-[11px] font-semibold text-emerald-600 px-1.5">✓ Done</span>'
            : `<button data-res-id="${escapeHtml(b.ticketId)}" class="mp-ticket-done rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">Resolve</button>`}
          <button data-del-ticket="${escapeHtml(b.ticketId)}" title="Delete item" class="mp-ticket-del rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-400 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600">
            <svg class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/>
            </svg>
          </button>
        </div>
      </div>
    `;
  }).join('');

  // Resolve with Spinner + Instant State Update
  box.querySelectorAll('.mp-ticket-done').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.resId;
      setBtnLoading(btn, true, 'Saving...', 'Resolve');
      try {
        await apiCall('updateBug', { ticketId: id, status: 'Resolved', resolvedVersion: tool.version }, true);
        const target = AppState.bugs.find((t) => t.ticketId === id);
        if (target) {
          target.status = 'Resolved';
          target.resolvedVersion = tool.version;
          syncLocalSnapshotCache();
        }
        showToast('Marked resolved!');
        renderManageViewFromState(tool.toolId, returnTab);
      } catch (err) {
        showToast(err.message, true);
        setBtnLoading(btn, false, '', 'Resolve');
      }
    });
  });

  // Delete Ticket with Confirmation + Spinner + Instant State Update
  box.querySelectorAll('.mp-ticket-del').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delTicket;
      const ok = await askConfirmation(
        'Delete This Item?',
        'Remove this bug/improvement note permanently from the list?',
        'Yes, Delete',
        true
      );
      if (!ok) return;

      btn.disabled = true;
      btn.innerHTML = SPIN_ICON_HTML;
      try {
        await apiCall('deleteBug', { ticketId: id }, true);
        AppState.bugs = AppState.bugs.filter((t) => t.ticketId !== id);
        syncLocalSnapshotCache();
        showToast('Deleted!');
        renderManageViewFromState(tool.toolId, returnTab);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

window.closeManagePage = function (pushUrl = true) {
  managedToolId = null;
  isCodeUnlocked = false;
  document.getElementById('managePageMain').classList.add('hidden');
  document.getElementById('searchSubBar').classList.remove('hidden');
  document.getElementById('gridViewMain').classList.remove('hidden');
  if (pushUrl && window.location.pathname !== '/') {
    history.pushState({}, '', '/');
  }
  renderSidebar();
  renderTools();
};

window.loadSuperAdminPortal = async function () {
  const data = await apiCall('adminInit', { adminToken: AppState.adminToken });
  document.getElementById('authGate').classList.add('hidden');
  const saShell = document.getElementById('superAdminShell');
  saShell.classList.remove('hidden');
  saShell.classList.add('flex');

  document.getElementById('saAccountLabel').textContent = `Signed in as ${data.user.email}`;

  if (data.adminLocked) {
    document.getElementById('saPasswordGate').classList.remove('hidden');
    document.getElementById('saWorkspace').classList.add('hidden');
    setTimeout(() => document.getElementById('saMasterPassInput')?.focus(), 50);
    return;
  }

  document.getElementById('saPasswordGate').classList.add('hidden');
  document.getElementById('saWorkspace').classList.remove('hidden');
  document.getElementById('saModeSubtitle').textContent = `Mode: ${data.appMode} • ${data.user.email}`;

  const users = data.users || [];
  const tools = data.allTools || [];
  document.getElementById('saUserStats').textContent = `${users.length} total • ${users.filter(u => u.status === 'Pending').length} pending`;
  document.getElementById('saToolStats').textContent = `${tools.length} tools`;

  document.getElementById('saUsersList').innerHTML = users.map((u) => `
    <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs">
      <div class="min-w-0">
        <div class="font-bold text-slate-900">${escapeHtml(u.name)} <span class="text-[10px] font-normal text-slate-400">(${escapeHtml(u.role)})</span></div>
        <div class="text-[11px] text-slate-500">${escapeHtml(u.email)}</div>
      </div>
      <div class="flex items-center gap-1.5">
        <span class="rounded px-2 py-0.5 text-[10px] font-semibold ${
          u.status === 'Approved' ? 'bg-emerald-50 text-emerald-700' : u.status === 'Pending' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'
        }">${escapeHtml(u.status)}</span>
        ${u.role !== 'Admin' && u.status !== 'Approved' ? `<button data-uemail="${escapeHtml(u.email)}" data-ustatus="Approved" class="sa-u-btn rounded-lg bg-teal-600 px-2.5 py-1 text-white font-semibold">Approve</button>` : ''}
        ${u.role !== 'Admin' && u.status === 'Approved' ? `<button data-uemail="${escapeHtml(u.email)}" data-ustatus="Blocked" class="sa-u-btn rounded-lg bg-rose-50 px-2.5 py-1 text-rose-700 font-semibold">Block</button>` : ''}
      </div>
    </div>
  `).join('');

  document.querySelectorAll('.sa-u-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      setBtnLoading(btn, true, '...', btn.textContent);
      await apiCall('updateUserStatus', { email: btn.dataset.uemail, status: btn.dataset.ustatus }, true);
      showToast(`User ${btn.dataset.ustatus}`);
      await window.loadSuperAdminPortal();
    });
  });

  document.getElementById('saToolsList').innerHTML = tools.map((t) => `
    <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-xs">
      <div class="min-w-0">
        <div class="font-bold text-slate-900">${escapeHtml(t.name)} <span class="font-mono text-[10px] text-slate-400">(${escapeHtml(t.toolId)})</span></div>
        <div class="text-[11px] text-slate-500">Owner: ${escapeHtml(t.ownerEmail || 'Unknown')} • ${escapeHtml(t.visibility)} • ${t.views} views</div>
      </div>
      <div class="flex items-center gap-1.5">
        ${t.visibility === 'Public' ? `<button data-tid="${escapeHtml(t.toolId)}" class="sa-unlist-btn rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-800 hover:bg-amber-100">Force Unlist</button>` : '<span class="text-[11px] text-slate-400">Not Public</span>'}
      </div>
    </div>
  `).join('');

  document.querySelectorAll('.sa-unlist-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      setBtnLoading(btn, true, '...', 'Force Unlist');
      await apiCall('adminModerateTool', { toolId: btn.dataset.tid, visibility: 'Unlisted' }, true);
      showToast('Tool unlisted');
      await window.loadSuperAdminPortal();
    });
  });
};
