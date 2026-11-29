let newHtmlRaw = '';
let newHtmlFileName = '';
let managedToolId = null;
let codeMirrorInstance = null;
let isCodeUnlocked = false;
let loadedHtmlSource = '';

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
    statusEl.textContent = '✨ AI scanning HTML to auto-fill details...';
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
    btn.disabled = true;
    btn.textContent = 'Publishing...';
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
      btn.disabled = false;
      btn.textContent = 'Create & Publish Link';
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

  // Unlock HTML Editor (Requires Confirmation First!)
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

  // Replace .html File (Requires Confirmation!)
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

  // Save & Publish New Version (Requires Confirmation!)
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
    btn.disabled = true;
    btn.textContent = 'Publishing...';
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

      showToast('New version published!');
      await loadDashboardData(false);
      await window.openManagePage(managedToolId, false, 'tabCode');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save & Publish New Version';
    }
  });

  // Save Tool Details (Requires Confirmation!)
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
    btn.disabled = true;
    btn.textContent = 'Saving...';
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
      await window.openManagePage(managedToolId, false, 'tabDetails');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save Details';
    }
  });

  // Add Bug in Tab 3
  const addBugItem = async () => {
    const input = document.getElementById('mpBugInput');
    const note = input.value.trim();
    if (!note || !managedToolId) return;
    const btn = document.getElementById('mpAddBugBtn');
    btn.disabled = true;
    try {
      await apiCall('logBug', { toolId: managedToolId, type: 'Bug', note, reportedBy: 'Owner' }, true);
      input.value = '';
      showToast('Bug logged');
      await loadDashboardData(false);
      await window.openManagePage(managedToolId, false, 'tabBugs');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('mpAddBugBtn').addEventListener('click', addBugItem);
  document.getElementById('mpBugInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addBugItem(); }
  });

  // Add Improvement in Tab 4
  const addIdeaItem = async () => {
    const input = document.getElementById('mpIdeaInput');
    const note = input.value.trim();
    if (!note || !managedToolId) return;
    const btn = document.getElementById('mpAddIdeaBtn');
    btn.disabled = true;
    try {
      await apiCall('logBug', { toolId: managedToolId, type: 'Improvement', note, reportedBy: 'Owner' }, true);
      input.value = '';
      showToast('Improvement added');
      await loadDashboardData(false);
      await window.openManagePage(managedToolId, false, 'tabIdeas');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('mpAddIdeaBtn').addEventListener('click', addIdeaItem);
  document.getElementById('mpIdeaInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addIdeaItem(); }
  });

  // Delete Tool with Confirmation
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
    btn.disabled = true;
    btn.textContent = 'Deleting...';
    try {
      await apiCall('deleteTool', { toolId: managedToolId }, true);
      showToast('Tool deleted.');
      window.closeManagePage(true);
      await loadDashboardData(false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Delete Tool';
    }
  });

  // 3. Super-Admin Portal (/admin)
  const unlockAdmin = async () => {
    const pwd = document.getElementById('saMasterPassInput').value.trim();
    const errEl = document.getElementById('saPassError');
    if (!pwd) return;
    errEl.classList.add('hidden');
    const btn = document.getElementById('saUnlockSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Verifying...';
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
      btn.disabled = false;
      btn.textContent = 'Unlock Control Center';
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

  // Reset Code Editor back to Locked state on every open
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

  // Split Bugs vs Improvements cleanly into their separate tabs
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

  // Render Up to 5 Recent Versions with 1-Click Confirmed Restore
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

      btn.disabled = true;
      btn.textContent = 'Restoring...';
      try {
        await apiCall('restoreVersion', { toolId, logId: btn.dataset.logId }, true);
        showToast('Version restored!');
        await loadDashboardData(false);
        await window.openManagePage(toolId, false, 'tabCode');
      } catch (err) {
        showToast(err.message, true);
        btn.disabled = false;
        btn.textContent = 'Restore';
      }
    });
  });

  switchManageSubTab(defaultTab);

  // Pre-fetch HTML source quietly in background (stays hidden until Unlock & Edit is confirmed)
  try {
    const res = await apiCall('getToolHtml', { toolId }, true);
    loadedHtmlSource = res.html || '';
  } catch (e) {}
};

function renderTicketList(containerId, items, tool, returnTab, emptyMsg) {
  const box = document.getElementById(containerId);
  if (!items.length) {
    box.innerHTML = `<p class="py-4 text-center text-xs text-slate-400">${emptyMsg}</p>`;
    return;
  }

  // Show pending items first, resolved items neatly muted below
  const sorted = [...items].sort((a, b) => (a.status === 'Resolved') - (b.status === 'Resolved'));
  box.innerHTML = sorted.map((b) => {
    const done = b.status === 'Resolved';
    return `
      <div class="flex items-start justify-between gap-2.5 rounded-xl border border-slate-200 p-3 text-xs ${done ? 'bg-slate-50 opacity-60' : 'bg-white'}">
        <div class="min-w-0">
          <p class="text-slate-800 ${done ? 'line-through' : ''}">${escapeHtml(b.note)}</p>
          <div class="mt-1 text-[10px] text-slate-400">
            ${escapeHtml(b.createdAt)} ${b.resolvedVersion ? `• Resolved in ${escapeHtml(b.resolvedVersion)}` : ''}
          </div>
        </div>
        ${done
          ? '<span class="shrink-0 text-[11px] font-semibold text-emerald-600">✓ Done</span>'
          : `<button data-res-id="${escapeHtml(b.ticketId)}" class="mp-ticket-done shrink-0 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">Resolve</button>`}
      </div>
    `;
  }).join('');

  box.querySelectorAll('.mp-ticket-done').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await apiCall('updateBug', { ticketId: btn.dataset.resId, status: 'Resolved', resolvedVersion: tool.version }, true);
      showToast('Marked resolved!');
      await loadDashboardData(false);
      await window.openManagePage(tool.toolId, false, returnTab);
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
      btn.disabled = true;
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
      btn.disabled = true;
      await apiCall('adminModerateTool', { toolId: btn.dataset.tid, visibility: 'Unlisted' }, true);
      showToast('Tool unlisted');
      await window.loadSuperAdminPortal();
    });
  });
};
