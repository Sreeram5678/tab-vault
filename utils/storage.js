// Tab Time Capsule Storage Utility Module
(function (global) {
  const DEFAULT_SETTINGS = {
    autoCloseOnSave: true,
    includePinnedTabs: false
  };

  const Storage = {
    isSafeWebUrl(url) {
      if (typeof url !== "string" || !url.trim()) return false;
      try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },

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

        const sanitized = [];
        for (const cap of parsed) {
          if (!cap || typeof cap !== "object" || Array.isArray(cap) || !Array.isArray(cap.tabs)) {
            continue;
          }

          const safeTabs = cap.tabs
            .filter(t => t && typeof t === "object" && this.isSafeWebUrl(t.url))
            .map(t => {
              const cleanUrl = t.url.trim();
              return {
                title: (typeof t.title === "string" && t.title) ? t.title : cleanUrl,
                url: cleanUrl,
                favIconUrl: (typeof t.favIconUrl === "string" && this.isSafeWebUrl(t.favIconUrl)) ? t.favIconUrl.trim() : "",
                pinned: !!t.pinned
              };
            });

          if (safeTabs.length === 0) continue;

          const createdMs = typeof cap.createdMs === "number" && Number.isFinite(cap.createdMs)
            ? cap.createdMs
            : Date.now();
          const createdDateStr = (typeof cap.createdDateStr === "string" && cap.createdDateStr)
            ? cap.createdDateStr
            : new Date(createdMs).toLocaleDateString() + " at " + new Date(createdMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          const tags = Array.isArray(cap.tags)
            ? cap.tags.filter(tag => typeof tag === "string" && tag.trim()).map(tag => tag.trim())
            : ["Workspace"];

          sanitized.push({
            id: (typeof cap.id === "string" && cap.id.trim())
              ? cap.id.trim()
              : "cap_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
            title: (typeof cap.title === "string" && cap.title.trim())
              ? cap.title.trim()
              : "Imported Vault",
            createdMs,
            createdDateStr,
            tabCount: safeTabs.length,
            tags: tags.length > 0 ? tags : ["Workspace"],
            tabs: safeTabs
          });
        }

        if (sanitized.length === 0) {
          throw new Error("No valid vaults with HTTP(S) tabs found in import data.");
        }

        const existing = await this.getCapsules();
        const combined = [...sanitized, ...existing];
        await chrome.storage.local.set({ timeCapsules: combined });
        return { success: true, count: sanitized.length };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  };

  global.CapsuleStorage = Storage;
})(typeof self !== "undefined" ? self : this);
