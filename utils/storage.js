// Tab Time Capsule Storage Utility Module
(function (global) {
  const DEFAULT_SETTINGS = {
    autoCloseOnSave: true,
    includePinnedTabs: false
  };

  const MAX_IMPORT_CAPSULES = 1000;
  const MAX_TABS_PER_CAPSULE = 500;
  const ALLOWED_TAB_PROTOCOLS = new Set(["http:", "https:", "file:"]);

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function formatDateStr(ms) {
    const d = new Date(ms);
    return d.toLocaleDateString() + " at " + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function generateCapsuleId(index = 0) {
    return "cap_" + Date.now() + "_" + index + "_" + Math.random().toString(36).substring(2, 7);
  }

  function isValidTabUrl(url) {
    if (typeof url !== "string") return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    try {
      const parsed = new URL(trimmed);
      return ALLOWED_TAB_PROTOCOLS.has(parsed.protocol);
    } catch (_) {
      return false;
    }
  }

  function normalizeTab(tab, strict, capsuleIndex, tabIndex) {
    if (!isPlainObject(tab)) {
      if (strict) {
        throw new Error(`Vault #${capsuleIndex + 1}, tab #${tabIndex + 1} must be an object.`);
      }
      return null;
    }

    if (!isValidTabUrl(tab.url)) {
      if (strict) {
        throw new Error(`Vault #${capsuleIndex + 1}, tab #${tabIndex + 1} must have a valid http(s) or file URL.`);
      }
      return null;
    }

    const url = tab.url.trim();
    const title = typeof tab.title === "string" && tab.title.trim().length > 0
      ? tab.title
      : (url || "Untitled Tab");
    const favIconUrl = typeof tab.favIconUrl === "string" ? tab.favIconUrl : "";

    return {
      title,
      url,
      favIconUrl,
      pinned: Boolean(tab.pinned)
    };
  }

  function normalizeCapsule(capsule, { strict = false, index = 0 } = {}) {
    if (!isPlainObject(capsule)) {
      if (strict) {
        throw new Error(`Vault #${index + 1} must be a JSON object.`);
      }
      return null;
    }

    const hasValidTitle = typeof capsule.title === "string" && capsule.title.trim().length > 0;
    const hasTabsArray = Array.isArray(capsule.tabs);

    if (strict) {
      if (!hasValidTitle) {
        throw new Error(`Vault #${index + 1} must have a non-empty string title.`);
      }
      if (!hasTabsArray) {
        throw new Error(`Vault #${index + 1} must have a tabs array.`);
      }
      if (capsule.tabs.length > MAX_TABS_PER_CAPSULE) {
        throw new Error(`Vault #${index + 1} exceeds the maximum of ${MAX_TABS_PER_CAPSULE} tabs.`);
      }
      if (capsule.tags !== undefined) {
        if (!Array.isArray(capsule.tags) || !capsule.tags.every(t => typeof t === "string")) {
          throw new Error(`Vault #${index + 1} tags must be an array of strings.`);
        }
      }
    } else if (!hasValidTitle && !hasTabsArray) {
      return null;
    }

    const rawTabs = hasTabsArray ? capsule.tabs : [];
    const normalizedTabs = [];
    for (let i = 0; i < rawTabs.length; i++) {
      const normalizedTab = normalizeTab(rawTabs[i], strict, index, i);
      if (normalizedTab) {
        normalizedTabs.push(normalizedTab);
      }
    }

    const createdMs = typeof capsule.createdMs === "number" && Number.isFinite(capsule.createdMs)
      ? capsule.createdMs
      : Date.now();

    const createdDateStr = typeof capsule.createdDateStr === "string" && capsule.createdDateStr.trim().length > 0
      ? capsule.createdDateStr
      : formatDateStr(createdMs);

    const id = typeof capsule.id === "string" && capsule.id.trim().length > 0
      ? capsule.id
      : (strict ? generateCapsuleId(index) : `cap_legacy_${index}`);

    const tags = Array.isArray(capsule.tags)
      ? capsule.tags.filter(t => typeof t === "string")
      : [];

    return {
      id,
      title: hasValidTitle ? capsule.title : "Untitled Vault",
      createdMs,
      createdDateStr,
      tabCount: normalizedTabs.length,
      tags,
      tabs: normalizedTabs
    };
  }

  const Storage = {
    async getSettings() {
      const data = await chrome.storage.local.get("capsuleSettings");
      return { ...DEFAULT_SETTINGS, ...(isPlainObject(data.capsuleSettings) ? data.capsuleSettings : {}) };
    },

    async saveSettings(newSettings) {
      const current = await this.getSettings();
      const updated = { ...current, ...(isPlainObject(newSettings) ? newSettings : {}) };
      await chrome.storage.local.set({ capsuleSettings: updated });
      return updated;
    },

    async getCapsules() {
      const data = await chrome.storage.local.get("timeCapsules");
      if (!Array.isArray(data.timeCapsules)) {
        return [];
      }
      const normalized = [];
      for (let i = 0; i < data.timeCapsules.length; i++) {
        const entry = normalizeCapsule(data.timeCapsules[i], { strict: false, index: i });
        if (entry) {
          normalized.push(entry);
        }
      }
      return normalized;
    },

    async saveCapsule(capsule) {
      const capsules = await this.getCapsules();
      const safeCapsule = isPlainObject(capsule) ? capsule : {};
      const rawTabs = Array.isArray(safeCapsule.tabs) ? safeCapsule.tabs : [];
      const createdMs = Date.now();
      const normalizedTabs = rawTabs
        .filter(t => isPlainObject(t) && typeof t.url === "string" && t.url.trim().length > 0)
        .map(t => ({
          title: (typeof t.title === "string" && t.title) || t.url || 'Untitled Tab',
          url: t.url,
          favIconUrl: typeof t.favIconUrl === "string" ? t.favIconUrl : '',
          pinned: !!t.pinned
        }));

      const newEntry = {
        id: "cap_" + createdMs + "_" + Math.random().toString(36).substring(2, 7),
        title: (typeof safeCapsule.title === "string" && safeCapsule.title) || ("Workspace Capsule - " + new Date(createdMs).toLocaleDateString()),
        createdMs,
        createdDateStr: formatDateStr(createdMs),
        tabCount: normalizedTabs.length,
        tags: Array.isArray(safeCapsule.tags) ? safeCapsule.tags.filter(t => typeof t === "string") : ["Workspace"],
        tabs: normalizedTabs
      };

      capsules.unshift(newEntry);
      await chrome.storage.local.set({ timeCapsules: capsules });
      return newEntry;
    },

    async deleteCapsule(id) {
      const capsules = await this.getCapsules();
      const filtered = capsules.filter(c => isPlainObject(c) && c.id !== id);
      await chrome.storage.local.set({ timeCapsules: filtered });
      return filtered;
    },

    async removeTabsFromCapsule(capsuleId, tabIndices) {
      const capsules = await this.getCapsules();
      const targetIndex = capsules.findIndex(c => isPlainObject(c) && c.id === capsuleId);
      if (targetIndex === -1) return null;

      const targetCapsule = capsules[targetIndex];
      const currentTabs = Array.isArray(targetCapsule.tabs) ? targetCapsule.tabs : [];
      const indexSet = new Set(Array.isArray(tabIndices) ? tabIndices : []);
      targetCapsule.tabs = currentTabs.filter((_, idx) => !indexSet.has(idx));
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
        if (typeof jsonStr !== "string") {
          throw new Error("Import data must be a JSON string.");
        }
        const parsed = JSON.parse(jsonStr);
        if (!Array.isArray(parsed)) {
          throw new Error("Import data must be a JSON array of capsules.");
        }
        if (parsed.length > MAX_IMPORT_CAPSULES) {
          throw new Error(`Import exceeds the maximum of ${MAX_IMPORT_CAPSULES} vaults.`);
        }

        const validated = parsed.map((item, idx) =>
          normalizeCapsule(item, { strict: true, index: idx })
        );

        const existing = await this.getCapsules();
        const combined = [...validated, ...existing];
        await chrome.storage.local.set({ timeCapsules: combined });
        return { success: true, count: validated.length };
      } catch (err) {
        return { success: false, error: err && err.message ? err.message : "Invalid import file." };
      }
    }
  };

  global.CapsuleStorage = Storage;
})(typeof self !== "undefined" ? self : this);
