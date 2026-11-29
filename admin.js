let newHtmlRaw = '';
let newHtmlFileName = '';
let mpHtmlRaw = '';
let managedToolId = null;
let mpQuickType = 'Bug';

document.addEventListener('DOMContentLoaded', () => {
  // 1. Add New Tool Modal (Creator Studio)
  const addModal = document.getElementById('addToolModal');
  const openAddModal = () => {
    newHtmlRaw = '';
    newHtmlFileName = '';
    document.getElementById('addToolForm').reset();
    document.getElementById('newHtmlStatus').textContent = 'Generates unique 12-char link automatically';
    document.getElementById('aiAutoFillBtn').classList.add('hidden');
    addModal.classList.remove('hidden');
    addModal.classList.add('flex');
  };
  document.getElementById('openAddToolBtn').addEventListener('click', openAddModal);
  document.getElementById('emptyAddToolBtn').addEventListener('click', openAddModal);
  document.getElementById('closeAddToolBtn').addEventListener('click', () => {
    addModal.classList.add('hidden');
    addModal.classList.remove('flex');
  });

  document.getElementById('newHtmlInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    newHtmlFileName = file.name;
    const reader = new FileReader();
    reader.onload = (ev) => {
      newHtmlRaw = ev.target.result;
      document.getElementById('newHtmlStatus').textContent = `Selected: ${file.name} (${Math.round(file.size / 1024)} KB)`;
      document.getElementById('aiAutoFillBtn').classList.remove('hidden');
    };
    reader.readAsText(file);
  });

  document.getElementById('aiAutoFillBtn').addEventListener('click', async () => {
    if (!newHtmlRaw) return showToast('Select an .html file first.', true);
    const btn = document.getElementById('aiAutoFillBtn');
    btn.disabled = true;
    btn.textContent = '✨ Analyzing...';
    try {
      const res = await apiCall('aiAnalyzeHtml', { htmlContent: newHtmlRaw, fileName: newHtmlFileName }, true);
      const s = res.suggestion || {};
      if (s.name) document.getElementById('newToolName').value = s.name;
      if (s.groupName) document.getElementById('newToolGroup').value = s.groupName;
      if (s.tags) document.getElementById('newToolTags').value = s.tags;
      if (s.description) document.getElementById('newToolDesc').value = s.description;
      showToast('AI filled tool details!');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI Auto-Fill';
    }
  });

  document.getElementById('addToolForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('createToolSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Deploying...';
    try {
      const groupName = document.getElementById('newToolGroup').value.trim();
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      const res = await apiCall('saveTool', {
        name: document.getElementById('newToolName').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        visibility: document.getElementById('newToolVisibility').value,
        status: document.getElementById('newToolStatus').value,
        password: document.getElementById('newToolPassword').value.trim(),
        passExpiryHours: document.getElementById('newToolPassExpiry').value,
        isPinned: document.getElementById('newToolPinned').checked,
        tags: document.getElementById('newToolTags').value.trim(),
        description: document.getElementById('newToolDesc').value.trim(),
        htmlContent: newHtmlRaw
      }, true);

      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
      showToast(`Created! Link: /t/${res.tool.toolId}`);
      AppState.activePortalTab = 'STUDIO';
      await loadDashboardData();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Add & Deploy Tool';
    }
  });

  // 2. Create Group Modal
  const grpModal = document.getElementById('groupModal');
  document.getElementById('openNewGroupBtn').addEventListener('click', () => {
    document.getElementById('groupNameInput').value = '';
    document.getElementById('groupDescInput').value = '';
    grpModal.classList.remove('hidden');
    grpModal.classList.add('flex');
  });
  document.getElementById('cancelGroupBtn').addEventListener('click', () => {
    grpModal.classList.add('hidden');
    grpModal.classList.remove('flex');
  });
  document.getElementById('saveGroupBtn').addEventListener('click', async () => {
    const groupName = document.getElementById('groupNameInput').value.trim();
    if (!groupName) return showToast('Enter group name.', true);
    const btn = document.getElementById('saveGroupBtn');
    btn.disabled = true;
    try {
      await apiCall('createGroup', { groupName, description: document.getElementById('groupDescInput').value.trim() }, true);
      grpModal.classList.add('hidden');
      grpModal.classList.remove('flex');
      showToast(`Group "${groupName}" created!`);
      await loadDashboardData();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  // 3. Creator Tool Command Center (/manage/<toolId>)
  document.getElementById('backToStudioBtn').addEventListener('click', () => window.closeManagePage(true));

  document.getElementById('mpCopyLinkBtn').addEventListener('click', async () => {
    if (!managedToolId) return;
    const url = `${window.location.origin}/t/${managedToolId}`;
    await navigator.clipboard.writeText(url);
    showToast(`Copied: ${url}`);
  });

  document.getElementById('mpLaunchBtn').addEventListener('click', () => {
    if (managedToolId) launchTool(managedToolId, false);
  });

  document.getElementById('mpBuildPromptBtn').addEventListener('click', async () => {
    const tool = AppState.myTools.find((t) => t.toolId === managedToolId);
    if (!tool) return;
    const openItems = AppState.bugs.filter((b) => b.toolId === managedToolId && b.status !== 'Resolved');
    const lines = openItems.length
      ? openItems.map((b, idx) => `${idx + 1}. [${b.type} | Impact ${b.aiImpactScore}/10] ${b.note}`).join('\n')
      : 'No open bugs — optimize mobile responsiveness and UI polish.';

    const promptText = `Update my single-file HTML tool "${tool.name}" (current version ${tool.version}).\n\nPending fixes & upgrades to implement:\n${lines}\n\nKeep everything in one clean, self-contained HTML file with no external build step.`;
    await navigator.clipboard.writeText(promptText);
    showToast('AI Fix Prompt copied to clipboard!');
  });

  document.querySelectorAll('.mp-qtype-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mpQuickType = btn.dataset.qtype;
      document.querySelectorAll('.mp-qtype-btn').forEach((b) => {
        b.className = 'mp-qtype-btn rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600';
      });
      btn.className = 'mp-qtype-btn rounded-lg border border-teal-500 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800';
    });
  });

  const submitQuickCapture = async () => {
    const input = document.getElementById('mpQuickInput');
    const note = input.value.trim();
    if (!note || !managedToolId) return;
    const btn = document.getElementById('mpQuickAddBtn');
    btn.disabled = true;
    try {
      await apiCall('logBug', {
        toolId: managedToolId,
        type: mpQuickType,
        note,
        reportedBy: 'Creator'
      }, true);
      input.value = '';
      showToast(`${mpQuickType} added!`);
      await loadDashboardData();
      window.openManagePage(managedToolId, false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  };
  document.getElementById('mpQuickAddBtn').addEventListener('click', submitQuickCapture);
  document.getElementById('mpQuickInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitQuickCapture(); }
  });

  document.getElementById('mpToggleResolvedBtn').addEventListener('click', () => {
    document.getElementById('mpResolvedList').classList.toggle('hidden');
  });

  document.getElementById('mpAiScoreBtn').addEventListener('click', async () => {
    if (!managedToolId) return;
    const btn = document.getElementById('mpAiScoreBtn');
    btn.disabled = true;
    btn.textContent = '✨ Scoring...';
    try {
      await apiCall('aiPrioritizeTool', { toolId: managedToolId }, true);
      showToast('AI scored pending queue!');
      await loadDashboardData();
      window.openManagePage(managedToolId, false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI Priority Score';
    }
  });

  document.getElementById('mpHtmlInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      mpHtmlRaw = ev.target.result;
      document.getElementById('mpHtmlStatus').textContent = `Ready: ${file.name} (${Math.round(file.size / 1024)} KB)`;
    };
    reader.readAsText(file);
  });

  document.getElementById('mpSettingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!managedToolId) return;
    const btn = document.getElementById('mpSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Saving & Deploying...';
    try {
      const groupName = document.getElementById('mpGroupInput').value.trim();
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      await apiCall('saveTool', {
        toolId: managedToolId,
        name: document.getElementById('mpNameInput').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        visibility: document.getElementById('mpVisibilityInput').value,
        status: document.getElementById('mpStatusInput').value,
        password: document.getElementById('mpPasswordInput').value.trim(),
        clearPassword: document.getElementById('mpClearPassCheck').checked,
        passExpiryHours: document.getElementById('mpPassExpiryInput').value,
        isPinned: document.getElementById('mpPinnedInput').checked,
        tags: document.getElementById('mpTagsInput').value.trim(),
        description: document.getElementById('mpDescInput').value.trim(),
        note: document.getElementById('mpReleaseNote').value.trim(),
        htmlContent: mpHtmlRaw
      }, true);

      mpHtmlRaw = '';
      showToast('Saved & Deployed!');
      await loadDashboardData();
      window.openManagePage(managedToolId, false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save & Deploy Changes';
    }
  });

  // 4. Isolated Super-Admin (/admin) Events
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
    showToast('Admin Portal Locked');
  });
});

window.refreshGroupsDatalist = function () {
  const dl = document.getElementById('groupsDatalist');
  if (dl) dl.innerHTML = AppState.groups.map((g) => `<option value="${escapeHtml(g.groupName)}">`).join('');
};

function formatDurationHuman(totalSec) {
  const s = Number(totalSec) || 0;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

window.openManagePage = function (toolId, pushUrl = true) {
  const tool = AppState.myTools.find((t) => t.toolId === toolId);
  if (!tool) {
    showToast('Tool not found in your studio.', true);
    history.replaceState({}, '', '/');
    return;
  }

  managedToolId = toolId;
  mpHtmlRaw = '';

  if (pushUrl && window.location.pathname !== `/manage/${toolId}`) {
    history.pushState({ manageId: toolId }, '', `/manage/${toolId}`);
  }

  document.getElementById('searchSubBar').classList.add('hidden');
  document.getElementById('gridViewMain').classList.add('hidden');
  document.getElementById('managePageMain').classList.remove('hidden');

  document.getElementById('mpTitle').textContent = tool.name;
  document.getElementById('mpVersion').textContent = tool.version;
  document.getElementById('mpVisBadge').textContent = `${tool.hasPassword ? '🔒 ' : ''}${tool.visibility}`;
  document.getElementById('mpUrlPreview').textContent = `${window.location.origin}/t/${tool.toolId}`;

  const allTickets = AppState.bugs.filter((b) => b.toolId === toolId);
  const pending = allTickets.filter((b) => b.status !== 'Resolved').sort((a, b) => b.aiImpactScore - a.aiImpactScore);
  const resolved = allTickets.filter((b) => b.status === 'Resolved');

  document.getElementById('mpStatViews').textContent = tool.views || 0;
  document.getElementById('mpStatTime').textContent = formatDurationHuman(tool.totalTimeSec);
  document.getElementById('mpStatOpen').textContent = pending.length;
  document.getElementById('mpStatLocs').textContent = tool.lastLocations || 'No location data yet';

  document.getElementById('mpNameInput').value = tool.name;
  document.getElementById('mpGroupInput').value = tool.groupName;
  document.getElementById('mpVisibilityInput').value = tool.visibility || 'Public';
  document.getElementById('mpStatusInput').value = tool.status || 'Live';
  document.getElementById('mpTagsInput').value = tool.tags || '';
  document.getElementById('mpDescInput').value = tool.description || '';
  document.getElementById('mpPinnedInput').checked = Boolean(tool.isPinned);
  document.getElementById('mpPasswordInput').value = '';
  document.getElementById('mpPassExpiryInput').value = String(tool.passExpiryHours || 24);
  document.getElementById('mpClearPassCheck').checked = false;
  document.getElementById('mpClearPassWrap').classList.toggle('hidden', !tool.hasPassword);
  document.getElementById('mpPassBadge').textContent = tool.hasPassword ? `Active (${tool.passExpiryHours || 24}h)` : 'Off';
  document.getElementById('mpReleaseNote').value = '';
  document.getElementById('mpHtmlInput').value = '';
  document.getElementById('mpHtmlStatus').textContent = tool.driveFileId
    ? 'Drive HTML linked — upload new file to bump version'
    : 'No HTML uploaded yet — upload .html to deploy';

  const pendingBox = document.getElementById('mpPendingList');
  if (!pending.length) {
    pendingBox.innerHTML = '<p class="rounded-xl bg-slate-50 py-5 text-center text-xs text-slate-400">Clean slate! Zero pending bugs or notes.</p>';
  } else {
    pendingBox.innerHTML = pending.map((b) => {
      const badgeColor = b.type === 'Bug' || b.type === 'Auto-Error'
        ? 'bg-rose-50 text-rose-700 border-rose-200'
        : b.type === 'Idea'
          ? 'bg-amber-50 text-amber-800 border-amber-200'
          : 'bg-slate-100 text-slate-700 border-slate-200';
      return `
        <div class="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3 text-xs">
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-1.5">
              <span class="rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badgeColor}">${escapeHtml(b.type)}</span>
              <span class="font-mono text-[10px] text-purple-700">Impact ${b.aiImpactScore}/10</span>
              <span class="text-[10px] text-slate-400">• ${escapeHtml(b.createdAt)}</span>
            </div>
            <p class="text-slate-800 leading-relaxed">${escapeHtml(b.note)}</p>
          </div>
          <button data-res-id="${escapeHtml(b.ticketId)}" class="mp-res-btn shrink-0 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100">
            ✓ Resolve
          </button>
        </div>
      `;
    }).join('');
  }

  pendingBox.querySelectorAll('.mp-res-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await apiCall('updateBug', {
        ticketId: btn.dataset.resId,
        status: 'Resolved',
        resolvedVersion: tool.version
      }, true);
      showToast(`Resolved in ${tool.version}`);
      await loadDashboardData();
      window.openManagePage(toolId, false);
    });
  });

  document.getElementById('mpToggleResolvedBtn').textContent = `Show Resolved (${resolved.length}) ▾`;
  const resBox = document.getElementById('mpResolvedList');
  resBox.innerHTML = resolved.length
    ? resolved.map((b) => `
        <div class="rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs text-slate-500">
          <span class="font-semibold">[${escapeHtml(b.type)}]</span> ${escapeHtml(b.note)}
          ${b.resolvedVersion ? `<span class="ml-1 font-mono text-[10px] text-emerald-700">(${escapeHtml(b.resolvedVersion)})</span>` : ''}
        </div>
      `).join('')
    : '<p class="text-xs text-slate-400">No resolved items yet.</p>';

  const logs = AppState.versions.filter((v) => v.toolId === toolId);
  document.getElementById('mpVersionList').innerHTML = logs.length
    ? logs.map((v) => `
        <div class="flex items-start justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 text-xs">
          <div>
            <span class="font-mono font-bold text-teal-700">${escapeHtml(v.version)}</span>
            <span class="ml-2 text-slate-700">${escapeHtml(v.summary)}</span>
          </div>
          <span class="shrink-0 text-[10px] text-slate-400">${escapeHtml(v.updatedAt)}</span>
        </div>
      `).join('')
    : '<p class="text-xs text-slate-400">No version logs yet.</p>';
};

window.closeManagePage = function (pushUrl = true) {
  managedToolId = null;
  document.getElementById('managePageMain').classList.add('hidden');
  document.getElementById('searchSubBar').classList.remove('hidden');
  document.getElementById('gridViewMain').classList.remove('hidden');
  if (pushUrl && window.location.pathname !== '/') {
    history.pushState({}, '', '/');
  }
  renderTools();
};

// Isolated Super-Admin Loader (/admin)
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
  document.getElementById('saToolStats').textContent = `${tools.length} tools across platform`;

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
        <div class="text-[11px] text-slate-500">Owner: ${escapeHtml(t.ownerEmail || 'Unknown')} • ${escapeHtml(t.visibility)} • ${escapeHtml(t.status)} • ${t.views} views</div>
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
      showToast('Tool unlisted from Explore Hub');
      await window.loadSuperAdminPortal();
    });
  });
};
