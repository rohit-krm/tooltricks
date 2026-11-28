/**
 * admin.js
 * Studio drawer: .html file upload/overwrite to Drive, Bug/Idea manager & AI Priority Scan
 */
let uploadedHtmlRaw = '';

document.addEventListener('DOMContentLoaded', () => {
  const drawer = document.getElementById('adminDrawer');

  document.getElementById('openAdminBtn').addEventListener('click', () => {
    populateAdminSelects();
    renderAdminBugs();
    renderVersionHistory();
    drawer.classList.remove('hidden');
    drawer.classList.add('flex');
  });

  document.getElementById('closeAdminBtn').addEventListener('click', () => {
    drawer.classList.add('hidden');
    drawer.classList.remove('flex');
  });

  // Studio Tab switching
  document.querySelectorAll('.studio-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.studio-tab').forEach((t) => {
        t.className = 'studio-tab border-b-2 border-transparent py-3 px-5 text-slate-400 hover:text-white';
      });
      tab.className = 'studio-tab border-b-2 border-sky-400 py-3 px-5 text-sky-400';

      ['toolForm', 'bugsTab', 'historyTab'].forEach((id) => {
        document.getElementById(id).classList.add('hidden');
      });
      document.getElementById(tab.dataset.tab === 'uploadTab' ? 'toolForm' : tab.dataset.tab).classList.remove('hidden');
    });
  });

  // Select existing tool to pre-fill form
  document.getElementById('editToolSelect').addEventListener('change', (e) => {
    const id = e.target.value;
    uploadedHtmlRaw = '';
    document.getElementById('htmlFileInput').value = '';
    document.getElementById('htmlFileStatus').textContent = 'Upload new .html to overwrite & auto-bump version';

    if (!id) {
      document.getElementById('toolForm').reset();
      return;
    }
    const t = AppState.tools.find((x) => x.toolId === id);
    if (!t) return;
    document.getElementById('toolNameInput').value = t.name;
    document.getElementById('toolCategoryInput').value = t.category;
    document.getElementById('toolStatusInput').value = t.status;
    document.getElementById('toolPinnedInput').checked = t.isPinned;
    document.getElementById('toolTagsInput').value = t.tags;
    document.getElementById('toolDescInput').value = t.description;
  });

  // Read single-file HTML into memory
  document.getElementById('htmlFileInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      uploadedHtmlRaw = ev.target.result;
      const kb = Math.round(file.size / 1024);
      document.getElementById('htmlFileStatus').textContent = `Ready: ${file.name} (${kb} KB)`;
      if (!document.getElementById('toolNameInput').value.trim()) {
        document.getElementById('toolNameInput').value = file.name.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ');
      }
    };
    reader.readAsText(file);
  });

  // Save & Upload to Drive
  document.getElementById('toolForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('saveToolBtn');
    btn.disabled = true;
    btn.textContent = 'Deploying to Drive...';

    try {
      const payload = {
        toolId: document.getElementById('editToolSelect').value,
        name: document.getElementById('toolNameInput').value.trim(),
        category: document.getElementById('toolCategoryInput').value,
        status: document.getElementById('toolStatusInput').value,
        isPinned: document.getElementById('toolPinnedInput').checked,
        tags: document.getElementById('toolTagsInput').value.trim(),
        description: document.getElementById('toolDescInput').value.trim(),
        changeSummary: document.getElementById('toolChangeSummary').value.trim(),
        htmlContent: uploadedHtmlRaw
      };

      const res = await apiCall('saveTool', payload, true);
      uploadedHtmlRaw = '';
      document.getElementById('toolForm').reset();
      document.getElementById('htmlFileStatus').textContent = 'Upload .html file to host directly from Drive';
      showToast(`${res.tool.name} (${res.tool.version}) deployed!`);
      await loadDashboardData();
      populateAdminSelects();
      renderVersionHistory();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Save & Deploy to Drive';
    }
  });

  // AI Priority Scan
  document.getElementById('aiPrioritizeBtn').addEventListener('click', async () => {
    const btn = document.getElementById('aiPrioritizeBtn');
    btn.disabled = true;
    btn.textContent = 'Scanning with Gemini...';
    try {
      const res = await apiCall('aiPrioritize', {}, true);
      showToast(`AI scored ${res.updatedCount} open items!`);
      await loadDashboardData();
      renderAdminBugs();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = '✨ AI Priority Scan';
    }
  });
});

window.populateAdminSelects = function () {
  const sel = document.getElementById('editToolSelect');
  if (!sel) return;
  const current = sel.value;
  sel.innerHTML =
    '<option value="">+ Create Brand New Tool</option>' +
    AppState.tools
      .map((t) => `<option value="${escapeHtml(t.toolId)}">${escapeHtml(t.toolId)} — ${escapeHtml(t.name)} (${escapeHtml(t.version)})</option>`)
      .join('');
  sel.value = current;
};

function renderAdminBugs() {
  const list = document.getElementById('bugsList');
  if (!AppState.bugs.length) {
    list.innerHTML = '<p class="text-xs text-slate-500">No bugs or ideas logged yet.</p>';
    return;
  }

  const toolNames = {};
  AppState.tools.forEach((t) => { toolNames[t.toolId] = t.name; });

  list.innerHTML = AppState.bugs
    .map((b) => {
      const resolved = b.status === 'Resolved';
      return `
        <div class="rounded-xl border border-border bg-bg p-3.5 ${resolved ? 'opacity-50' : ''}">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-xs">
              <span class="font-mono text-slate-400">${escapeHtml(b.ticketId)}</span>
              <span class="font-semibold text-sky-300">${escapeHtml(toolNames[b.toolId] || b.toolId)}</span>
              <span class="rounded px-1.5 py-0.5 text-[10px] ${
                b.type === 'Bug' ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'
              }">${escapeHtml(b.type)}</span>
            </div>
            <span class="rounded bg-purple-500/15 px-2 py-0.5 text-[10px] font-mono text-purple-300">Impact: ${b.aiImpactScore}/10</span>
          </div>
          <p class="mt-2 text-xs text-slate-200">${escapeHtml(b.note)}</p>
          <div class="mt-2.5 flex items-center justify-between text-[11px] text-slate-500">
            <span>${escapeHtml(b.createdAt)}</span>
            ${
              resolved
                ? '<span class="text-emerald-400">✓ Resolved</span>'
                : `<button data-resolve-id="${escapeHtml(b.ticketId)}" class="resolve-ticket-btn rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300 hover:bg-emerald-500/20">Mark Resolved</button>`
            }
          </div>
        </div>
      `;
    })
    .join('');

  list.querySelectorAll('.resolve-ticket-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await apiCall('updateBug', { ticketId: btn.dataset.resolveId, status: 'Resolved' }, true);
        showToast('Marked as Resolved');
        await loadDashboardData();
        renderAdminBugs();
      } catch (err) {
        showToast(err.message, true);
      }
    });
  });
}

function renderVersionHistory() {
  const box = document.getElementById('historyTab');
  if (!AppState.versions.length) {
    box.innerHTML = '<p class="text-xs text-slate-500">No version logs yet.</p>';
    return;
  }
  box.innerHTML = AppState.versions
    .map(
      (v) => `
      <div class="rounded-xl border border-border bg-bg p-3 text-xs">
        <div class="flex items-center justify-between">
          <span class="font-semibold text-white">${escapeHtml(v.toolName)} <span class="font-mono text-sky-400">${escapeHtml(v.version)}</span></span>
          <span class="text-[11px] text-slate-500">${escapeHtml(v.updatedAt)}</span>
        </div>
        <p class="mt-1 text-slate-400">${escapeHtml(v.summary)}</p>
      </div>
    `
    )
    .join('');
}
