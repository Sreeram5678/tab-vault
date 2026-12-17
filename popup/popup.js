// Tab Vault Popup Logic
document.addEventListener('DOMContentLoaded', async () => {
  const snapForm = document.getElementById('snap-form');
  const capsuleTitleInput = document.getElementById('capsule-title');
  const toggleAutoclose = document.getElementById('toggle-autoclose');
  const snapBtn = document.getElementById('snap-btn');
  const openSidepanelBtn = document.getElementById('open-sidepanel-btn');
  const capsulesCount = document.getElementById('capsules-count');
  const recentList = document.getElementById('recent-capsules-list');

  // Load Settings
  const settings = await CapsuleStorage.getSettings();
  toggleAutoclose.checked = settings.autoCloseOnSave;

  toggleAutoclose.addEventListener('change', async () => {
    await CapsuleStorage.saveSettings({ autoCloseOnSave: toggleAutoclose.checked });
  });

  // Open Side Panel directly inside click gesture handler
  openSidepanelBtn.addEventListener('click', async () => {
    try {
      const currentWin = await chrome.windows.getLastFocused();
      if (currentWin && currentWin.id) {
        await chrome.sidePanel.open({ windowId: currentWin.id });
        window.close();
      } else {
        await chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
        window.close();
      }
    } catch (err) {
      console.error('Failed to open side panel directly:', err);
      await chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
      window.close();
    }
  });

  // Handle Snapshot Form Submit
  snapForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = capsuleTitleInput.value.trim();
    if (!title) return;

    snapBtn.disabled = true;
    snapBtn.textContent = 'Vaulting...';

    const currentWin = await chrome.windows.getLastFocused();

    const response = await chrome.runtime.sendMessage({
      type: 'SNAPSHOT_WINDOW',
      title,
      windowId: currentWin ? currentWin.id : undefined
    });

    if (response && response.success) {
      capsuleTitleInput.value = '';
      snapBtn.textContent = '✓ Vault Saved!';
      setTimeout(() => {
        snapBtn.disabled = false;
        snapBtn.textContent = '🔒 Vault Active Window';
      }, 1500);
      await renderRecentCapsules();
    } else {
      alert('Failed to vault window: ' + (response ? response.error : 'No valid web pages found to vault.'));
      snapBtn.disabled = false;
      snapBtn.textContent = '🔒 Vault Active Window';
    }
  });

  // Render Recent Capsules
  async function renderRecentCapsules() {
    const rawCapsules = await CapsuleStorage.getCapsules();
    const capsules = Array.isArray(rawCapsules)
      ? rawCapsules.filter(cap => cap && typeof cap === 'object')
      : [];
    if (capsulesCount) capsulesCount.textContent = capsules.length;
    recentList.innerHTML = '';

    if (capsules.length === 0) {
      recentList.innerHTML = '<div style="color:var(--text-sub); font-size:11px; text-align:center; padding:12px;">No vaults saved yet.</div>';
      return;
    }

    capsules.slice(0, 3).forEach(cap => {
      const capId = typeof cap.id === 'string' ? cap.id : '';
      const capTitle = typeof cap.title === 'string' && cap.title ? cap.title : 'Untitled Vault';
      const capTabCount = Array.isArray(cap.tabs)
        ? cap.tabs.length
        : (typeof cap.tabCount === 'number' && Number.isFinite(cap.tabCount) ? cap.tabCount : 0);
      const capDate = typeof cap.createdDateStr === 'string' ? cap.createdDateStr : '';

      const card = document.createElement('div');
      card.className = 'mini-card';
      card.innerHTML = `
        <div>
          <div class="mini-title">${escapeHtml(capTitle)}</div>
          <div class="mini-meta">${capTabCount} tabs • ${escapeHtml(capDate)}</div>
        </div>
        <button class="restore-btn" data-id="${escapeHtml(capId)}">Restore</button>
      `;

      const restoreBtn = card.querySelector('.restore-btn');
      restoreBtn.addEventListener('click', async () => {
        restoreBtn.disabled = true;
        restoreBtn.textContent = 'Opening...';
        const response = await chrome.runtime.sendMessage({
          type: 'RESTORE_CAPSULE_WINDOW',
          capsuleId: capId
        });
        if (!response || !response.success) {
          alert('Failed to restore vault: ' + (response ? response.error : 'Unknown error'));
        }
        restoreBtn.disabled = false;
        restoreBtn.textContent = 'Restore';
      });

      recentList.appendChild(card);
    });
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

  await renderRecentCapsules();
});
