// Tab Vault Side Panel Manager Script
document.addEventListener('DOMContentLoaded', async () => {
  const capsuleList = document.getElementById('capsule-list');
  const searchInput = document.getElementById('search-input');
  const footerStats = document.getElementById('footer-stats');
  const exportBtn = document.getElementById('export-btn');
  const importBtn = document.getElementById('import-btn');
  const importFileInput = document.getElementById('import-file-input');

  let allCapsules = [];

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
  });

  // Export JSON Handler (Data URL for 100% reliable download in side panels)
  exportBtn.addEventListener('click', async () => {
    const jsonStr = await CapsuleStorage.exportCapsules();
    if (!jsonStr || jsonStr === '[]') {
      alert('No vaults available to export.');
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
    reader.onload = async (event) => {
      const result = await CapsuleStorage.importCapsules(event.target.result);
      if (result.success) {
        alert(`Successfully imported ${result.count} vaults!`);
        await loadCapsules();
      } else {
        alert(`Import failed: ${result.error}`);
      }
    };
    reader.readAsText(file);
  });

  // Load & Render Capsules
  async function loadCapsules() {
    allCapsules = await CapsuleStorage.getCapsules();
    renderCapsules(searchInput.value.trim().toLowerCase());
  }

  function renderCapsules(filterQuery = '') {
    capsuleList.innerHTML = '';
    
    let filtered = allCapsules;
    if (filterQuery) {
      filtered = allCapsules.filter(cap => {
        const titleMatch = cap.title.toLowerCase().includes(filterQuery);
        const tagMatch = cap.tags.some(t => t.toLowerCase().includes(filterQuery));
        const urlMatch = cap.tabs.some(t => (t.url && t.url.toLowerCase().includes(filterQuery)) || (t.title && t.title.toLowerCase().includes(filterQuery)));
        return titleMatch || tagMatch || urlMatch;
      });
    }

    // Update Footer Stats
    const totalTabs = allCapsules.reduce((sum, c) => sum + (c.tabCount || 0), 0);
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

    filtered.forEach(cap => {
      const card = document.createElement('div');
      card.className = 'capsule-card';

      card.innerHTML = `
        <div class="capsule-header">
          <div>
            <div class="capsule-title">${escapeHtml(cap.title)}</div>
            <div class="capsule-date">${escapeHtml(cap.createdDateStr)}</div>
          </div>
          <button class="btn-danger-text delete-cap-btn" title="Delete Vault">Delete</button>
        </div>

        <div class="capsule-meta">
          ${cap.tags.map(t => `<span class="tag-badge">${escapeHtml(t)}</span>`).join('')}
          <span class="tab-count-text">${cap.tabCount} tabs</span>
        </div>

        <div class="capsule-actions">
          <button class="tab-items-toggle">▼ View ${cap.tabCount} Tabs</button>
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
          <div class="tab-rows-wrapper"></div>
        </div>
      `;

      // Elements
      const toggleBtn = card.querySelector('.tab-items-toggle');
      const tabsContainer = card.querySelector('.tabs-container');
      const tabRowsWrapper = card.querySelector('.tab-rows-wrapper');
      const restoreWinBtn = card.querySelector('.restore-win-btn');
      const deleteCapBtn = card.querySelector('.delete-cap-btn');
      const selectAllCheckbox = card.querySelector('.select-all-checkbox');
      const restoreSelectedBtn = card.querySelector('.restore-selected-btn');
      const removeSelectedBtn = card.querySelector('.remove-selected-btn');

      // Build tab rows via DOM APIs (deferring favicon <img> creation until expansion)
      const faviconSlots = [];
      const tabs = Array.isArray(cap.tabs) ? cap.tabs : [];

      tabs.forEach((t, idx) => {
        const tabUrl = typeof t.url === 'string' ? t.url : '';
        const tabTitle = (typeof t.title === 'string' && t.title) ? t.title : (tabUrl || 'Untitled Tab');

        const row = document.createElement('div');
        row.className = 'tab-row';
        row.dataset.index = String(idx);

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'tab-select-checkbox';
        checkbox.dataset.index = String(idx);
        checkbox.dataset.url = tabUrl;

        const tabInfo = document.createElement('div');
        tabInfo.className = 'tab-info';

        const iconSlot = document.createElement('span');
        iconSlot.className = 'tab-favicon-slot';
        iconSlot.textContent = '🌐';
        faviconSlots.push({ slot: iconSlot, url: tabUrl });

        const link = document.createElement('a');
        link.className = 'tab-link';
        link.title = tabTitle;
        link.textContent = tabTitle;
        if (CapsuleStorage.isSafeHttpUrl(tabUrl)) {
          link.href = tabUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        }

        tabInfo.appendChild(iconSlot);
        tabInfo.appendChild(link);

        const rowActions = document.createElement('div');
        rowActions.className = 'tab-row-actions';

        const restoreSingleBtn = document.createElement('button');
        restoreSingleBtn.className = 'tab-restore-single';
        restoreSingleBtn.dataset.url = tabUrl;
        restoreSingleBtn.title = 'Open Tab';
        restoreSingleBtn.textContent = '↗';

        const deleteSingleBtn = document.createElement('button');
        deleteSingleBtn.className = 'tab-delete-single';
        deleteSingleBtn.dataset.index = String(idx);
        deleteSingleBtn.title = 'Remove Tab';
        deleteSingleBtn.textContent = '✕';

        rowActions.appendChild(restoreSingleBtn);
        rowActions.appendChild(deleteSingleBtn);

        row.appendChild(checkbox);
        row.appendChild(tabInfo);
        row.appendChild(rowActions);
        tabRowsWrapper.appendChild(row);
      });

      const tabCheckboxes = card.querySelectorAll('.tab-select-checkbox');

      // Toggle Tab List & Lazily Populate Cached Chrome Favicons
      let faviconsLoaded = false;
      toggleBtn.addEventListener('click', () => {
        const isOpen = tabsContainer.classList.toggle('open');
        toggleBtn.textContent = isOpen ? `▲ Hide Tabs` : `▼ View ${cap.tabCount} Tabs`;

        if (isOpen && !faviconsLoaded) {
          faviconsLoaded = true;
          faviconSlots.forEach(({ slot, url }) => {
            const cachedUrl = getCachedFaviconUrl(url);
            if (!cachedUrl) {
              return;
            }
            const img = document.createElement('img');
            img.className = 'tab-favicon';
            img.alt = '';
            img.addEventListener('error', () => {
              const fallback = document.createElement('span');
              fallback.className = 'tab-favicon-slot';
              fallback.textContent = '🌐';
              img.replaceWith(fallback);
            });
            img.src = cachedUrl;
            slot.replaceWith(img);
          });
        }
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
          alert('Failed to restore vault: ' + (response ? response.error : 'Unknown error'));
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
    });
  }

  function getCachedFaviconUrl(tabUrl) {
    if (!CapsuleStorage.isSafeHttpUrl(tabUrl)) {
      return null;
    }
    return chrome.runtime.getURL('/_favicon/?pageUrl=' + encodeURIComponent(tabUrl) + '&size=16');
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
