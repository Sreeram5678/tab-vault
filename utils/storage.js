// Tab Time Capsule Storage Utility Module
(function (global) {
  const DEFAULT_SETTINGS = {
    autoCloseOnSave: true,
    includePinnedTabs: false
  };

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function isValidHttpUrl(value) {
    if (typeof value !== "string") return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch (_) {
      return false;
    }
  }

  function sanitizeFavIconUrl(value) {
    if (typeof value !== "string") return "";
    const trimmed = value.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("data:image/")) return trimmed;
    return isValidHttpUrl(trimmed) ? trimmed : "";
  }

  function generateCapsuleId(usedIds) {
    let candidate;
    do {
      candidate = "cap_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);
    } while (usedIds && usedIds.has(candidate));
    return candidate;
  }

  function formatCapsuleDate(ms) {
    const date = new Date(ms);
    return date.toLocaleDateString() + " at " + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function normalizeCapsule(raw, usedIds) {
    if (!isPlainObject(raw) || !Array.isArray(raw.tabs)) {
      return null;
    }

    const validTabs = [];
    for (const tab of raw.tabs) {
      if (!isPlainObject(tab) || !isValidHttpUrl(tab.url)) {
        continue;
      }
      const cleanUrl = tab.url.trim();
      const cleanTitle = typeof tab.title === "string" && tab.title.trim()
        ? tab.title.trim()
        : (cleanUrl || "Untitled Tab");
      validTabs.push({
        title: cleanTitle,
        url: cleanUrl,
        favIconUrl: sanitizeFavIconUrl(tab.favIconUrl),
        pinned: !!tab.pinned
      });
    }

    if (validTabs.length === 0) {
      return null;
    }

    const createdMs = typeof raw.createdMs === "number" && Number.isFinite(raw.createdMs) && raw.createdMs > 0
      ? raw.createdMs
      : Date.now();

    const createdDateStr = typeof raw.createdDateStr === "string" && raw.createdDateStr.trim()
      ? raw.createdDateStr.trim()
      : formatCapsuleDate(createdMs);

    let id = typeof raw.id === "string" && raw.id.trim()
      ? raw.id.trim()
      : generateCapsuleId(usedIds);

    if (usedIds && usedIds.has(id)) {
      id = generateCapsuleId(usedIds);
    }
    if (usedIds) {
      usedIds.add(id);
    }

    const title = typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim()
      : ("Workspace Capsule - " + new Date(createdMs).toLocaleDateString());

    const rawTags = Array.isArray(raw.tags)
      ? raw.tags
          .filter(tag => typeof tag === "string" && tag.trim().length > 0)
          .map(tag => tag.trim())
      : [];
    const tags = rawTags.length > 0 ? rawTags : ["Workspace"];

    return {
      id,
      title,
      createdMs,
      createdDateStr,
      tabCount: validTabs.length,
      tags,
      tabs: validTabs
    };
  }

  const Storage = {
    normalizeCapsule,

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

    async getCapsulesWithDiagnostics() {
      const data = await chrome.storage.local.get("timeCapsules");
      const rawList = data.timeCapsules;

      if (typeof rawList === "undefined") {
        return { capsules: [], corruptedCount: 0, storageInvalid: false };
      }

      if (!Array.isArray(rawList)) {
        return { capsules: [], corruptedCount: 1, storageInvalid: true };
      }

      const capsules = [];
      const usedIds = new Set();
      let corruptedCount = 0;

      for (const item of rawList) {
        const normalized = normalizeCapsule(item, usedIds);
        if (normalized) {
          capsules.push(normalized);
        } else {
          corruptedCount++;
        }
      }

      return { capsules, corruptedCount, storageInvalid: false };
    },

    async getCapsules() {
      const { capsules } = await this.getCapsulesWithDiagnostics();
      return capsules;
    },

    async cleanCorruptedCapsules() {
      const { capsules, corruptedCount, storageInvalid } = await this.getCapsulesWithDiagnostics();
      await chrome.storage.local.set({ timeCapsules: capsules });
      return {
        removedCount: corruptedCount,
        remainingCount: capsules.length,
        storageInvalid
      };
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
        if (typeof jsonStr !== "string") {
          return {
            success: false,
            count: 0,
            skipped: 0,
            error: "Import data must be a valid JSON string."
          };
        }

        const parsed = JSON.parse(jsonStr);
        if (!Array.isArray(parsed)) {
          return {
            success: false,
            count: 0,
            skipped: 0,
            error: "Import data must be a JSON array of vaults."
          };
        }

        if (parsed.length === 0) {
          return {
            success: false,
            count: 0,
            skipped: 0,
            error: "Import file contains no vaults."
          };
        }

        const existing = await this.getCapsules();
        const usedIds = new Set(existing.map(c => c.id));
        const validImported = [];
        let skipped = 0;

        for (const entry of parsed) {
          const normalized = normalizeCapsule(entry, usedIds);
          if (normalized) {
            validImported.push(normalized);
          } else {
            skipped++;
          }
        }

        if (validImported.length === 0) {
          return {
            success: false,
            count: 0,
            skipped,
            error: "No valid vaults found in import file. Each vault must include at least one valid http:// or https:// tab."
          };
        }

        const combined = [...validImported, ...existing];
        await chrome.storage.local.set({ timeCapsules: combined });
        return {
          success: true,
          count: validImported.length,
          skipped,
          error: null
        };
      } catch (err) {
        return {
          success: false,
          count: 0,
          skipped: 0,
          error: err && err.message ? err.message : "Failed to parse import JSON."
        };
      }
    }
  };

  global.CapsuleStorage = Storage;
})(typeof self !== "undefined" ? self : this);
