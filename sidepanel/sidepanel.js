// Tab Vault Side Panel Manager Script
document.addEventListener('DOMContentLoaded', async () => {
  const capsuleList = document.getElementById('capsule-list');
  const searchInput = document.getElementById('search-input');
  const footerStats = document.getElementById('footer-stats');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file-input');
  const statusBanner = document.getElementById('status-banner');
  const statusBannerIcon = document.getElementById('status-banner-icon');
  const statusBannerTitle = document.getElementById('status-banner-title');
  const statusBannerMessage = document.getElementById('status-banner-message');
  const statusBannerActions = document.getElementById('status-banner-actions');

  let allCapsules = [];
  let corruptedStorageCount = 0;
  let storageWasInvalid = false;
  let lastRenderFailureCount = 0;
  let recoveryBannerDismissed = false;
  let transientBanner = null;

  const ALERT_ICON_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/>
      <line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  `;

  const CHECK_ICON_SVG = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
      <polyline points="22 4 12 14.01 9 11.01"/>
    </svg>
  `;

  // Initial Load
  await loadCapsules();

  // Reactive Storage Sync — auto refresh sidepanel on any storage changes
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.timeCapsules || changes.capsuleSettings)) {
      loadCapsules();
    }
  });

  // Search Filter Handler
  searchInput.addEventListener('input', () => {
    const query = searchInput.value.trim().toLowerCase();
    renderCapsules(query);
    updateStatusBanner();
  });

  // Export JSON Handler (Data URL for 100% reliable download in side panels)
  exportBtn.addEventListener('click', async () => {
    const jsonStr = await CapsuleStorage.exportCapsules();
    if (!jsonStr || jsonStr === '[]') {
      transientBanner = {
        tone: 'error',
        title: 'Nothing to export',
        message: 'No valid vaults are available to export.'
      };
      updateStatusBanner();
      return;
    }
    const dataUrl = 'data:application/json;charset=utf-8,' + encodeURIComponent(jsonStr);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `tab-vaults-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  });

  // Import JSON Handler
  importBtn.addEventListener('click', () => {
    importFileInput.value = '';
    importFileInput.click();
  });

  importFileInput.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onerror = () => {
      transientBanner = {
        tone: 'error',
        title: 'Import failed',
        message: 'Could not read the selected file.'
      };
      updateStatusBanner();
    };
    reader.onload = async (event) => {
      const result = await CapsuleStorage.importCapsules(event.target.result);
      if (result.success) {
        if (result.skipped > 0) {
          transientBanner = {
            tone: 'warning',
            title: 'Import completed with skipped entries',
            message: `Imported ${result.count} valid ${result.count === 1 ? 'vault' : 'vaults'}. ${result.skipped} malformed ${result.skipped === 1 ? 'entry was' : 'entries were'} skipped.`
          };
        } else {
          transientBanner = {
            tone: 'success',
            title: 'Vaults imported',
            message: `Successfully imported ${result.count} ${result.count === 1 ? 'vault' : 'vaults'}.`
          };
        }
        await loadCapsules();
      } else {
        transientBanner = {
          tone: 'error',
          title: 'Import rejected',
          message: result.error || 'Import file does not contain any valid vaults.'
        };
        updateStatusBanner();
      }
    };
    reader.readAsText(file);
  });

  function updateStatusBanner() {
    if (!statusBanner) return;

    statusBannerActions.innerHTML = '';

    if (transientBanner) {
      const isSuccess = transientBanner.tone === 'success';
      statusBanner.classList.remove('hidden');
      statusBanner.classList.toggle('status-banner--success', isSuccess);
      statusBannerIcon.innerHTML = isSuccess ? CHECK_ICON_SVG : ALERT_ICON_SVG;
      statusBannerTitle.textContent = transientBanner.title;
      statusBannerMessage.textContent = transientBanner.message;

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'status-banner-btn-dismiss';
      dismissBtn.id = 'btn-dismiss-banner';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', () => {
        transientBanner = null;
        updateStatusBanner();
      });
      statusBannerActions.appendChild(dismissBtn);
      return;
    }

    const totalHidden = corruptedStorageCount + lastRenderFailureCount;
    if (totalHidden > 0 && !recoveryBannerDismissed) {
      statusBanner.classList.remove('hidden');
      statusBanner.classList.remove('status-banner--success');
      statusBannerIcon.innerHTML = ALERT_ICON_SVG;
      statusBannerTitle.textContent = 'Corrupted import data hidden';

      if (storageWasInvalid) {
        statusBannerMessage.textContent = 'Stored vault data was corrupted and skipped so Tab Vault stays accessible.';
      } else {
        statusBannerMessage.textContent = `${totalHidden} malformed vault ${totalHidden === 1 ? 'entry was' : 'entries were'} skipped so your saved vaults stay accessible.`;
      }

      if (corruptedStorageCount > 0) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'status-banner-btn-primary';
        removeBtn.id = 'btn-remove-corrupted';
        removeBtn.textContent = 'Remove Corrupted Entries';
        removeBtn.addEventListener('click', async () => {
          removeBtn.disabled = true;
          await CapsuleStorage.cleanCorruptedCapsules();
          recoveryBannerDismissed = false;
          transientBanner = null;
          await loadCapsules();
        });
        statusBannerActions.appendChild(removeBtn);
      }

      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'status-banner-btn-dismiss';
      dismissBtn.id = 'btn-dismiss-banner';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', () => {
        recoveryBannerDismissed = true;
        updateStatusBanner();
      });
      statusBannerActions.appendChild(dismissBtn);
      return;
    }

    statusBanner.classList.add('hidden');
  }

  // Load & Render Capsules
  async function loadCapsules() {
    const diagnostics = await CapsuleStorage.getCapsulesWithDiagnostics();
    const prevCorruptedCount = corruptedStorageCount;
    allCapsules = Array.isArray(diagnostics.capsules) ? diagnostics.capsules : [];
    corruptedStorageCount = diagnostics.corruptedCount || 0;
    storageWasInvalid = !!diagnostics.storageInvalid;

    if (corruptedStorageCount === 0 || corruptedStorageCount > prevCorruptedCount) {
      recoveryBannerDismissed = false;
    }

    renderCapsules(searchInput.value.trim().toLowerCase());
    updateStatusBanner();
  }

  function renderCapsules(filterQuery = '') {
    capsuleList.innerHTML = '';
    lastRenderFailureCount = 0;

    let filtered = allCapsules;
    if (filterQuery) {
      filtered = allCapsules.filter(cap => {
        try {
          const title = typeof cap?.title === 'string' ? cap.title.toLowerCase() : '';
          const tags = Array.isArray(cap?.tags) ? cap.tags : [];
          const tabs = Array.isArray(cap?.tabs) ? cap.tabs : [];

          const titleMatch = title.includes(filterQuery);
          const tagMatch = tags.some(t => typeof t === 'string' && t.toLowerCase().includes(filterQuery));
          const urlMatch = tabs.some(t =>
            (typeof t?.url === 'string' && t.url.toLowerCase().includes(filterQuery)) ||
            (typeof t?.title === 'string' && t.title.toLowerCase().includes(filterQuery))
          );
          return titleMatch || tagMatch || urlMatch;
        } catch (_) {
          return false;
        }
      });
    }

    // Update Footer Stats
    const totalTabs = allCapsules.reduce((sum, c) => {
      try {
        const count = Array.isArray(c?.tabs) ? c.tabs.length : (Number(c?.tabCount) || 0);
        return sum + count;
      } catch (_) {
        return sum;
      }
    }, 0);
    footerStats.textContent = `${allCapsules.length} Vaults · ${totalTabs} Saved Tabs`;

    if (filtered.length === 0) {
      capsuleList.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          </div>
          <div class="empty-state-title">${filterQuery ? 'No matching vaults' : 'No vaults saved yet'}</div>
          <div class="empty-state-sub">${filterQuery ? 'Try searching for a different keyword or URL.' : 'Click "Vault Active Window" in the extension popup to create one.'}</div>
        </div>
      `;
      return;
    }

    let renderedCount = 0;

    filtered.forEach(cap => {
      try {
        if (!cap || typeof cap !== 'object' || !Array.isArray(cap.tabs) || cap.tabs.length === 0) {
          throw new Error('Malformed capsule entry');
        }

        const safeTags = Array.isArray(cap.tags) ? cap.tags.filter(t => typeof t === 'string' && t.trim()) : [];
        const safeTabs = cap.tabs;
        const safeTabCount = safeTabs.length;
        const safeTitle = typeof cap.title === 'string' && cap.title.trim() ? cap.title : 'Untitled Vault';
        const safeDateStr = typeof cap.createdDateStr === 'string' ? cap.createdDateStr : '';

        const card = document.createElement('div');
        card.className = 'capsule-card';

        card.innerHTML = `
          <div class="capsule-header">
            <div>
              <div class="capsule-title">${escapeHtml(safeTitle)}</div>
              <div class="capsule-date">${escapeHtml(safeDateStr)}</div>
            </div>
            <button class="btn-danger-text delete-cap-btn" title="Delete Vault">Delete</button>
          </div>

          <div class="capsule-meta">
            ${safeTags.map(t => `<span class="tag-badge">${escapeHtml(t)}</span>`).join('')}
            <span class="tab-count-text">${safeTabCount} tabs</span>
          </div>

          <div class="capsule-actions">
            <button class="tab-items-toggle">▼ View ${safeTabCount} Tabs</button>
            <button class="btn btn-primary restore-win-btn">Restore Window ↗</button>
          </div>

          <div class="tabs-container">
            <div class="tab-selection-bar">
              <label class="select-all-label">
                <input type="checkbox" class="select-all-checkbox"> Select All
              </label>
              <div class="selection-actions">
                <button class="btn-subtle-action restore-selected-btn" disabled>Restore (0) ↗</button>
                <button class="btn-subtle-danger remove-selected-btn" disabled>Remove (0)</button>
              </div>
            </div>
            <div class="tab-rows-wrapper">
              ${safeTabs.map((t, idx) => `
                <div class="tab-row" data-index="${idx}">
                  <input type="checkbox" class="tab-select-checkbox" data-index="${idx}" data-url="${escapeHtml(t.url)}">
                  <div class="tab-info">
                    ${t.favIconUrl ? `<img src="${escapeHtml(t.favIconUrl)}" class="tab-favicon" onerror="this.style.display='none'">` : '🌐'}
                    <a href="${escapeHtml(t.url)}" target="_blank" class="tab-link" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</a>
                  </div>
                  <div class="tab-row-actions">
                    <button class="tab-restore-single" data-url="${escapeHtml(t.url)}" title="Open Tab">↗</button>
                    <button class="tab-delete-single" data-index="${idx}" title="Remove Tab">✕</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;

        // Elements
        const toggleBtn = card.querySelector('.tab-items-toggle');
        const tabsContainer = card.querySelector('.tabs-container');
        const restoreWinBtn = card.querySelector('.restore-win-btn');
        const deleteCapBtn = card.querySelector('.delete-cap-btn');
        const selectAllCheckbox = card.querySelector('.select-all-checkbox');
        const tabCheckboxes = card.querySelectorAll('.tab-select-checkbox');
        const restoreSelectedBtn = card.querySelector('.restore-selected-btn');
        const removeSelectedBtn = card.querySelector('.remove-selected-btn');

        // Toggle Tab List
        toggleBtn.addEventListener('click', () => {
          tabsContainer.classList.toggle('open');
          toggleBtn.textContent = tabsContainer.classList.contains('open') ? `▲ Hide Tabs` : `▼ View ${safeTabCount} Tabs`;
        });

        // Selection State Helper
        const updateSelectionState = () => {
          const checkedBoxes = Array.from(tabCheckboxes).filter(cb => cb.checked);
          const count = checkedBoxes.length;

          restoreSelectedBtn.disabled = count === 0;
          restoreSelectedBtn.textContent = `Restore (${count}) ↗`;

          removeSelectedBtn.disabled = count === 0;
          removeSelectedBtn.textContent = `Remove (${count})`;

          if (count === 0) {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = false;
          } else if (count === tabCheckboxes.length) {
            selectAllCheckbox.checked = true;
            selectAllCheckbox.indeterminate = false;
          } else {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = true;
          }
        };

        // Select All Toggle
        selectAllCheckbox.addEventListener('change', () => {
          tabCheckboxes.forEach(cb => { cb.checked = selectAllCheckbox.checked; });
          updateSelectionState();
        });

        // Individual Checkbox Toggle
        tabCheckboxes.forEach(cb => {
          cb.addEventListener('change', updateSelectionState);
        });

        // Restore Selected Tabs
        restoreSelectedBtn.addEventListener('click', async () => {
          const checkedBoxes = Array.from(tabCheckboxes).filter(cb => cb.checked);
          const urls = checkedBoxes.map(cb => cb.getAttribute('data-url')).filter(u => u && (u.startsWith('http://') || u.startsWith('https://')));

          if (urls.length === 0) return;

          for (let i = 0; i < urls.length; i++) {
            await chrome.tabs.create({ url: urls[i], active: i === urls.length - 1 });
          }
        });

        // Remove Selected Tabs (Batch)
        removeSelectedBtn.addEventListener('click', async () => {
          const checkedIndices = Array.from(tabCheckboxes)
            .filter(cb => cb.checked)
            .map(cb => parseInt(cb.getAttribute('data-index'), 10));

          if (checkedIndices.length === 0) return;

          await CapsuleStorage.removeTabsFromCapsule(cap.id, checkedIndices);
          await loadCapsules();
        });

        // Restore Full Window
        restoreWinBtn.addEventListener('click', async () => {
          restoreWinBtn.disabled = true;
          restoreWinBtn.textContent = 'Restoring...';

          const response = await chrome.runtime.sendMessage({
            type: 'RESTORE_CAPSULE_WINDOW',
            capsuleId: cap.id
          });

          if (!response || !response.success) {
            transientBanner = {
              tone: 'error',
              title: 'Failed to restore vault',
              message: response && response.error ? response.error : 'Unknown error'
            };
            updateStatusBanner();
          }

          restoreWinBtn.disabled = false;
          restoreWinBtn.textContent = 'Restore Window ↗';
        });

        // Two-click inline delete for whole vault
        let deleteConfirmState = false;
        deleteCapBtn.addEventListener('click', async () => {
          if (!deleteConfirmState) {
            deleteConfirmState = true;
            deleteCapBtn.textContent = 'Confirm Delete?';
            deleteCapBtn.style.color = '#ef4444';
            setTimeout(() => {
              deleteConfirmState = false;
              deleteCapBtn.textContent = 'Delete';
              deleteCapBtn.style.color = '';
            }, 3000);
          } else {
            await CapsuleStorage.deleteCapsule(cap.id);
            await loadCapsules();
          }
        });

        // Single Tab Open
        card.querySelectorAll('.tab-restore-single').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            e.preventDefault();
            const url = btn.getAttribute('data-url');
            if (url && (url.startsWith('http://') || url.startsWith('https://'))) {
              await chrome.tabs.create({ url, active: true });
            }
          });
        });

        // Single Tab Delete
        card.querySelectorAll('.tab-delete-single').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            e.preventDefault();
            const index = parseInt(btn.getAttribute('data-index'), 10);
            await CapsuleStorage.removeTabsFromCapsule(cap.id, [index]);
            await loadCapsules();
          });
        });

        capsuleList.appendChild(card);
        renderedCount++;
      } catch (err) {
        lastRenderFailureCount++;
        console.error('Skipped malformed vault card during render:', err);
      }
    });

    if (renderedCount === 0 && lastRenderFailureCount > 0) {
      capsuleList.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
          </div>
          <div class="empty-state-title">No valid vaults to display</div>
          <div class="empty-state-sub">Malformed entries were skipped. Use the banner above to clean corrupted data.</div>
        </div>
      `;
    }
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, (m) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    }[m]));
  }
});
