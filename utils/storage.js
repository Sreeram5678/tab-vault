// Tab Time Capsule Storage Utility Module
(function (global) {
  const DEFAULT_SETTINGS = {
    autoCloseOnSave: true,
    includePinnedTabs: false
  };

  const Storage = {
    async getSettings() {
      const data = await chrome.storage.local.get("capsuleSettings");
      return { ...DEFAULT_SETTINGS, ...(data.capsuleSettings || {}) };
    },

    async saveSettings(newSettings) {
      const current = await this.getSettings();
      const updated = { ...current, ...newSettings };
      await chrome.storage.local.set({ capsuleSettings: updated });
      return updated;
    },

    async getCapsules() {
      const data = await chrome.storage.local.get("timeCapsules");
      return data.timeCapsules || [];
    },

    async saveCapsule(capsule) {
      const capsules = await this.getCapsules();
      const newEntry = {
        id: "cap_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
        title: capsule.title || ("Workspace Capsule - " + new Date().toLocaleDateString()),
        createdMs: Date.now(),
        createdDateStr: new Date().toLocaleDateString() + " at " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        tabCount: capsule.tabs.length,
        tags: capsule.tags || ["Workspace"],
        tabs: capsule.tabs.map(t => ({
          title: t.title || t.url || 'Untitled Tab',
          url: t.url,
          favIconUrl: t.favIconUrl || '',
          pinned: !!t.pinned
        }))
      };

      capsules.unshift(newEntry);
      await chrome.storage.local.set({ timeCapsules: capsules });
      return newEntry;
    },

    async deleteCapsule(id) {
      const capsules = await this.getCapsules();
      const filtered = capsules.filter(c => c.id !== id);
      await chrome.storage.local.set({ timeCapsules: filtered });
      return filtered;
    },

    async removeTabsFromCapsule(capsuleId, tabIndices) {
      const capsules = await this.getCapsules();
      const targetIndex = capsules.findIndex(c => c.id === capsuleId);
      if (targetIndex === -1) return null;

      const targetCapsule = capsules[targetIndex];
      const indexSet = new Set(tabIndices);
      targetCapsule.tabs = targetCapsule.tabs.filter((_, idx) => !indexSet.has(idx));
      targetCapsule.tabCount = targetCapsule.tabs.length;

      if (targetCapsule.tabCount === 0) {
        capsules.splice(targetIndex, 1);
      } else {
        capsules[targetIndex] = targetCapsule;
      }

      await chrome.storage.local.set({ timeCapsules: capsules });
      return capsules;
    },

    async exportCapsules() {
      const capsules = await this.getCapsules();
      return JSON.stringify(capsules, null, 2);
    },

    async importCapsules(jsonStr) {
      try {
        const parsed = JSON.parse(jsonStr);
        if (!Array.isArray(parsed)) throw new Error("Import data must be a JSON array of capsules.");

        const isPlainObject = (val) => val !== null && typeof val === "object" && !Array.isArray(val);
        const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
        const usedIds = new Set();

        const validated = parsed.map((item, idx) => {
          if (!isPlainObject(item)) {
            throw new Error(`Invalid capsule at index ${idx}: expected an object.`);
          }
          if (typeof item.title !== "string") {
            throw new Error(`Invalid capsule at index ${idx}: title must be a string.`);
          }
          if (typeof item.createdDateStr !== "string") {
            throw new Error(`Invalid capsule at index ${idx}: createdDateStr must be a string.`);
          }
          if (!Array.isArray(item.tags) || !item.tags.every(t => typeof t === "string")) {
            throw new Error(`Invalid capsule at index ${idx}: tags must be an array of strings.`);
          }
          if (!Array.isArray(item.tabs)) {
            throw new Error(`Invalid capsule at index ${idx}: tabs must be an array.`);
          }

          const normalizedTabs = item.tabs.map((t, tabIdx) => {
            if (!isPlainObject(t)) {
              throw new Error(`Invalid tab at capsule ${idx}, tab ${tabIdx}: expected an object.`);
            }
            if (typeof t.url !== "string") {
              throw new Error(`Invalid tab at capsule ${idx}, tab ${tabIdx}: url must be a string.`);
            }
            if (t.title !== undefined && typeof t.title !== "string") {
              throw new Error(`Invalid tab at capsule ${idx}, tab ${tabIdx}: title must be a string.`);
            }
            if (t.favIconUrl !== undefined && typeof t.favIconUrl !== "string") {
              throw new Error(`Invalid tab at capsule ${idx}, tab ${tabIdx}: favIconUrl must be a string.`);
            }
            return {
              title: t.title || t.url || 'Untitled Tab',
              url: t.url,
              favIconUrl: t.favIconUrl || '',
              pinned: !!t.pinned
            };
          });

          let safeId;
          if (typeof item.id === "string" && SAFE_ID_RE.test(item.id) && !usedIds.has(item.id)) {
            safeId = item.id;
          } else {
            safeId = "cap_" + Date.now() + "_" + idx + "_" + Math.random().toString(36).substring(2, 7);
          }
          usedIds.add(safeId);

          return {
            id: safeId,
            title: item.title,
            createdMs: (typeof item.createdMs === "number" && Number.isFinite(item.createdMs)) ? item.createdMs : Date.now(),
            createdDateStr: item.createdDateStr,
            tabCount: normalizedTabs.length,
            tags: item.tags.slice(),
            tabs: normalizedTabs
          };
        });

        const existing = await this.getCapsules();
        const combined = [...validated, ...existing];
        await chrome.storage.local.set({ timeCapsules: combined });
        return { success: true, count: validated.length };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  };

  global.CapsuleStorage = Storage;
})(typeof self !== "undefined" ? self : this);
