let newHtmlRaw = '';
let newHtmlFileName = '';
let updHtmlRaw = '';
let inspectedToolId = null;

document.addEventListener('DOMContentLoaded', () => {
  // 1. Add New Tool Modal
  const addModal = document.getElementById('addToolModal');
  const openAddModal = () => {
    newHtmlRaw = '';
    newHtmlFileName = '';
    document.getElementById('addToolForm').reset();
    document.getElementById('newHtmlStatus').textContent = 'Optional now — can deploy anytime';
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
      if (s.slug) document.getElementById('newToolSlug').value = s.slug;
      if (s.groupName) document.getElementById('newToolGroup').value = s.groupName;
      if (s.tags) document.getElementById('newToolTags').value = s.tags;
      if (s.description) document.getElementById('newToolDesc').value = s.description;
      if (s.initialNote) document.getElementById('newToolNote').value = s.initialNote;
      showToast('AI filled details & unique URL slug!');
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
    btn.textContent = 'Adding Tool...';
    try {
      const groupName = document.getElementById('newToolGroup').value.trim();
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      const res = await apiCall('saveTool', {
        name: document.getElementById('newToolName').value.trim(),
        slug: document.getElementById('newToolSlug').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        status: document.getElementById('newToolStatus').value,
        isPinned: document.getElementById('newToolPinned').checked,
        tags: document.getElementById('newToolTags').value.trim(),
        description: document.getElementById('newToolDesc').value.trim(),
        note: document.getElementById('newToolNote').value.trim(),
        htmlContent: newHtmlRaw
      }, true);

      addModal.classList.add('hidden');
      addModal.classList.remove('flex');
      showToast(`Deployed at /t/${res.tool.slug}`);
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

  // 3. Per-Tool Inspector Drawer
  const inspDrawer = document.getElementById('toolInspectorDrawer');
  document.getElementById('closeInspectorBtn').addEventListener('click', () => {
    inspDrawer.classList.add('hidden');
    inspDrawer.classList.remove('flex');
  });

  document.querySelectorAll('.insp-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchInspectorTab(tab.dataset.insptab));
  });

  document.getElementById('copyInspSlugBtn').addEventListener('click', async () => {
    const slug = document.getElementById('updToolSlug').value.trim();
    if (!slug) return;
    const url = `${window.location.origin}/t/${slug}`;
    await navigator.clipboard.writeText(url);
    showToast(`Copied: ${url}`);
  });

  document.getElementById('updHtmlInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      updHtmlRaw = ev.target.result;
      document.getElementById('updHtmlStatus').textContent = `Ready to overwrite: ${file.name}`;
    };
    reader.readAsText(file);
  });

  document.getElementById('updateToolForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!inspectedToolId) return;
    const btn = document.getElementById('updateToolSubmitBtn');
    btn.disabled = true;
    btn.textContent = 'Updating...';
    try {
      const groupName = document.getElementById('updToolGroup').value.trim();
      const matchedGrp = AppState.groups.find((g) => g.groupName.toLowerCase() === groupName.toLowerCase());
      await apiCall('saveTool', {
        toolId: inspectedToolId,
        name: document.getElementById('updToolName').value.trim(),
        slug: document.getElementById('updToolSlug').value.trim(),
        groupId: matchedGrp ? matchedGrp.groupId : '',
        groupName,
        status: document.getElementById('updToolStatus').value,
        isPinned: document.getElementById('updToolPinned').checked,
        tags: document.getElementById('updToolTags').value.trim(),
        description: document.getElementById('updToolDesc').value.trim(),
        note: document.getElementById('updChangeNote').value.trim(),
        htmlContent: updHtmlRaw
      }, true);

      updHtmlRaw = '';
      showToast('Tool updated!');
      await loadDashboardData();
      window.openToolInspector(inspectedToolId, 'inspUpdateTab');
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Update & Deploy';
    }
  });

  document.querySelectorAll('.bug-type-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      AppState.selectedBugType = btn.dataset.bugtype;
      document.querySelectorAll('.bug-type-btn').forEach((b) => {
        b.className = 'bug-type-btn flex-1 rounded-lg border border-slate-200 bg-white py-1.5 text-xs font-semibold text-slate-600';
      });
      btn.className = 'bug-type-btn flex-1 rounded-lg border border-teal-500 bg-teal-50 py-1.5 text-xs font-semibold text-teal-800';
    });
  });

  document.getElementById('saveInspBugBtn').addEventListener('click', async () => {
    const note = document.getElementById('inspBugNote').value.trim();
    if (!note || !inspectedToolId) return showToast('Enter a note first.', true);
    const btn = document.getElementById('saveInspBugBtn');
    btn.disabled = true;
    try {
      await apiCall('logBug', {
        toolId: inspectedToolId,
        type: AppState.selectedBugType,
        note,
        reportedBy: AppState.user?.email || 'Admin'
      }, true);
      document.getElementById('inspBugNote').value = '';
      showToast('Added!');
      await loadDashboardData();
      renderToolSpecificBugs();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('aiScanToolBugsBtn').addEventListener('click', async () => {
    if (!inspectedToolId) return;
    const btn = document.getElementById('aiScanToolBugsBtn');
    btn.disabled = true;
    btn.textContent = '✨ Scoring...';
    try {
      await apiCall('aiPrioritizeTool', { toolId: inspectedToolId }, true);
      showToast('AI scored impact!');
      await loadDashboardData();
      renderToolSpecificBugs();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI Score Impact';
    }
  });

  // 4. User Approvals Modal
  const usersModal = document.getElementById('usersModal');
  document.getElementById('openUsersApprovalBtn').addEventListener('click', () => {
    renderUsersApprovalList();
    usersModal.classList.remove('hidden');
    usersModal.classList.add('flex');
  });
  document.getElementById('closeUsersModalBtn').addEventListener('click', () => {
    usersModal.classList.add('hidden');
    usersModal.classList.remove('flex');
  });
});

window.refreshGroupsDatalist = function () {
  const dl = document.getElementById('groupsDatalist');
  if (dl) dl.innerHTML = AppState.groups.map((g) => `<option value="${escapeHtml(g.groupName)}">`).join('');
};

window.openToolInspector = function (toolId, defaultTab = 'inspUpdateTab') {
  const tool = AppState.tools.find((t) => t.toolId === toolId);
  if (!tool) return;
  inspectedToolId = toolId;
  updHtmlRaw = '';

  document.getElementById('inspTitle').textContent = tool.name;
  document.getElementById('inspVersionBadge').textContent = tool.version;
  document.getElementById('inspMeta').textContent = `${tool.toolId} • /t/${tool.slug} • ${tool.status}`;

  document.getElementById('updToolName').value = tool.name;
  document.getElementById('updToolGroup').value = tool.groupName;
  document.getElementById('updToolSlug').value = tool.slug || '';
  document.getElementById('updToolStatus').value = tool.status;
  document.getElementById('updToolPinned').checked = tool.isPinned;
  document.getElementById('updToolTags').value = tool.tags;
  document.getElementById('updToolDesc').value = tool.description;
  document.getElementById('updChangeNote').value = '';
  document.getElementById('updHtmlInput').value = '';
  document.getElementById('updHtmlStatus').textContent = tool.driveFileId
    ? 'Drive HTML linked — upload new file to overwrite & bump version'
    : 'No HTML uploaded yet — upload .html to deploy';

  renderToolSpecificBugs();
  renderToolSpecificHistory();
  switchInspectorTab(defaultTab);

  const drawer = document.getElementById('toolInspectorDrawer');
  drawer.classList.remove('hidden');
  drawer.classList.add('flex');
};

function switchInspectorTab(tabId) {
  document.querySelectorAll('.insp-tab').forEach((t) => {
    const active = t.dataset.insptab === tabId;
    t.className = active
      ? 'insp-tab border-b-2 border-teal-600 py-3 px-4 text-teal-700'
      : 'insp-tab border-b-2 border-transparent py-3 px-4 text-slate-500';
  });
  ['updateToolForm', 'inspBugsTab', 'inspHistoryTab'].forEach((id) => {
    document.getElementById(id).classList.add('hidden');
  });
  document.getElementById(tabId === 'inspUpdateTab' ? 'updateToolForm' : tabId).classList.remove('hidden');
}

function renderToolSpecificBugs() {
  const box = document.getElementById('inspBugsList');
  const items = AppState.bugs.filter((b) => b.toolId === inspectedToolId);
  if (!items.length) {
    box.innerHTML = '<p class="text-xs text-slate-400 text-center py-4">No bugs or ideas logged for this tool yet.</p>';
    return;
  }
  box.innerHTML = items
    .map((b) => {
      const done = b.status === 'Resolved';
      return `
        <div class="rounded-xl border border-slate-200 bg-white p-3 ${done ? 'opacity-50' : ''}">
          <div class="flex items-center justify-between text-[11px]">
            <span class="font-semibold ${b.type === 'Bug' ? 'text-rose-600' : 'text-teal-700'}">${escapeHtml(b.ticketId)} • ${escapeHtml(b.type)}</span>
            <span class="rounded bg-purple-50 px-1.5 py-0.5 font-mono text-purple-700">Impact: ${b.aiImpactScore}/10</span>
          </div>
          <p class="mt-1.5 text-xs text-slate-800">${escapeHtml(b.note)}</p>
          <div class="mt-2 flex items-center justify-between text-[11px] text-slate-400">
            <span>${escapeHtml(b.createdAt)}</span>
            ${done ? '<span class="text-emerald-600 font-medium">✓ Resolved</span>' : `<button data-res-id="${escapeHtml(b.ticketId)}" class="res-bug-btn rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100">Resolve</button>`}
          </div>
        </div>
      `;
    })
    .join('');

  box.querySelectorAll('.res-bug-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await apiCall('updateBug', { ticketId: btn.dataset.resId, status: 'Resolved' }, true);
      showToast('Resolved!');
      await loadDashboardData();
      renderToolSpecificBugs();
    });
  });
}

function renderToolSpecificHistory() {
  const box = document.getElementById('inspHistoryTab');
  const logs = AppState.versions.filter((v) => v.toolId === inspectedToolId);
  if (!logs.length) {
    box.innerHTML = '<p class="text-xs text-slate-400 text-center py-4">No version history yet.</p>';
    return;
  }
  box.innerHTML = logs
    .map((v) => `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
        <div class="flex items-center justify-between">
          <span class="font-mono font-bold text-teal-700">${escapeHtml(v.version)}</span>
          <span class="text-[11px] text-slate-400">${escapeHtml(v.updatedAt)}</span>
        </div>
        <p class="mt-1 text-slate-700">${escapeHtml(v.summary)}</p>
      </div>
    `)
    .join('');
}

function renderUsersApprovalList() {
  const box = document.getElementById('usersListBody');
  box.innerHTML = AppState.users
    .map((u) => `
      <div class="flex items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
        <div class="min-w-0">
          <div class="font-bold text-slate-900 truncate">${escapeHtml(u.name)} <span class="text-[10px] font-normal text-slate-400">(${escapeHtml(u.role)})</span></div>
          <div class="text-[11px] text-slate-500 truncate">${escapeHtml(u.email)}</div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="rounded px-2 py-0.5 text-[10px] font-semibold ${
            u.status === 'Approved' ? 'bg-emerald-50 text-emerald-700' : u.status === 'Pending' ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'
          }">${escapeHtml(u.status)}</span>
          ${u.role !== 'Admin' && u.status !== 'Approved' ? `<button data-uemail="${escapeHtml(u.email)}" data-ustatus="Approved" class="u-act-btn rounded bg-teal-600 px-2 py-1 text-white font-semibold">Approve</button>` : ''}
          ${u.role !== 'Admin' && u.status === 'Approved' ? `<button data-uemail="${escapeHtml(u.email)}" data-ustatus="Blocked" class="u-act-btn rounded bg-rose-50 px-2 py-1 text-rose-700 font-semibold">Block</button>` : ''}
        </div>
      </div>
    `)
    .join('');

  box.querySelectorAll('.u-act-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      await apiCall('updateUserStatus', { email: btn.dataset.uemail, status: btn.dataset.ustatus }, true);
      showToast(`User ${btn.dataset.ustatus}`);
      await loadDashboardData();
      renderUsersApprovalList();
    });
  });
}
