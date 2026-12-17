// Tab Time Capsule Storage Utility Module
(function (global) {
  const DEFAULT_SETTINGS = {
    autoCloseOnSave: true,
    includePinnedTabs: false
  };

  function isPrivateIpv4Octets(a, b) {
    if (a === 10) return true; // 10.0.0.0/8 (RFC1918)
    if (a === 127) return true; // 127.0.0.0/8 (loopback)
    if (a === 0) return true; // 0.0.0.0/8 (unspecified)
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918)
    return false;
  }

  function isPrivateOrLoopbackHost(hostname) {
    if (!hostname || typeof hostname !== "string") return true;

    let host = hostname.trim().toLowerCase().replace(/\.+$/, "");
    if (!host) return true;

    if (host.startsWith("[") && host.endsWith("]")) {
      host = host.slice(1, -1);
    }

    if (host === "localhost" || host.endsWith(".localhost")) {
      return true;
    }

    // Dotted-quad IPv4 (URL parser normalizes decimal/hex/octal/short IPv4 forms to dotted-quad)
    const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const octets = ipv4Match.slice(1).map(Number);
      if (octets.some(o => Number.isNaN(o) || o < 0 || o > 255)) return true;
      return isPrivateIpv4Octets(octets[0], octets[1]);
    }

    // IPv6 checks
    if (host.includes(":")) {
      if (host === "::1" || host === "::" || host === "0:0:0:0:0:0:0:1" || host === "0:0:0:0:0:0:0:0") {
        return true;
      }

      // IPv4-mapped IPv6 in hex form (e.g. ::ffff:7f00:1)
      const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
      if (mappedHex) {
        const hi = parseInt(mappedHex[1], 16);
        const lo = parseInt(mappedHex[2], 16);
        const a = (hi >> 8) & 0xff;
        const b = hi & 0xff;
        return isPrivateIpv4Octets(a, b);
      }

      // IPv4-mapped IPv6 in dotted form (e.g. ::ffff:127.0.0.1)
      const mappedDot = host.match(/^::ffff:(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i);
      if (mappedDot) {
        const a = Number(mappedDot[1]);
        const b = Number(mappedDot[2]);
        return isPrivateIpv4Octets(a, b);
      }

      // Link-local IPv6 (fe80::/10) and unique-local IPv6 (fc00::/7)
      if (/^fe[89ab][0-9a-f]:/i.test(host) || /^f[cd][0-9a-f]{2}:/i.test(host)) {
        return true;
      }
    }

    return false;
  }

  function isSafeHttpUrl(urlStr) {
    if (!urlStr || typeof urlStr !== "string") return false;
    try {
      const parsed = new URL(urlStr);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }

  function sanitizeFavIconUrl(favIconUrl, pageUrl) {
    if (!favIconUrl || typeof favIconUrl !== "string") return "";
    try {
      const parsedFav = new URL(favIconUrl);
      if (parsedFav.protocol !== "http:" && parsedFav.protocol !== "https:") {
        return "";
      }
      if (isPrivateOrLoopbackHost(parsedFav.hostname)) {
        return "";
      }
      if (pageUrl !== undefined && pageUrl !== null && pageUrl !== "") {
        if (typeof pageUrl !== "string") return "";
        const parsedPage = new URL(pageUrl);
        if (parsedPage.protocol !== "http:" && parsedPage.protocol !== "https:") {
          return "";
        }
        if (parsedFav.origin !== parsedPage.origin) {
          return "";
        }
      }
      return parsedFav.href;
    } catch {
      return "";
    }
  }

  function sanitizeTab(t) {
    const tab = (t && typeof t === "object") ? t : {};
    const url = typeof tab.url === "string" ? tab.url : "";
    return {
      title: (typeof tab.title === "string" && tab.title) ? tab.title : (url || "Untitled Tab"),
      url,
      favIconUrl: sanitizeFavIconUrl(tab.favIconUrl, url),
      pinned: !!tab.pinned
    };
  }

  function sanitizeCapsule(cap) {
    if (!cap || typeof cap !== "object") {
      throw new Error("Invalid capsule entry in import data.");
    }
    const rawTabs = Array.isArray(cap.tabs) ? cap.tabs : [];
    const sanitizedTabs = rawTabs.map(sanitizeTab);
    return {
      ...cap,
      id: (typeof cap.id === "string" && cap.id) ? cap.id : ("cap_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7)),
      title: (typeof cap.title === "string" && cap.title) ? cap.title : ("Workspace Capsule - " + new Date().toLocaleDateString()),
      createdMs: typeof cap.createdMs === "number" ? cap.createdMs : Date.now(),
      createdDateStr: (typeof cap.createdDateStr === "string" && cap.createdDateStr)
        ? cap.createdDateStr
        : (new Date().toLocaleDateString() + " at " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
      tabCount: sanitizedTabs.length,
      tags: Array.isArray(cap.tags) ? cap.tags.map(t => String(t)) : ["Workspace"],
      tabs: sanitizedTabs
    };
  }

  const Storage = {
    isSafeHttpUrl,
    isPrivateOrLoopbackHost,
    sanitizeFavIconUrl,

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
      const sanitizedTabs = (Array.isArray(capsule.tabs) ? capsule.tabs : []).map(sanitizeTab);
      const newEntry = {
        id: "cap_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7),
        title: capsule.title || ("Workspace Capsule - " + new Date().toLocaleDateString()),
        createdMs: Date.now(),
        createdDateStr: new Date().toLocaleDateString() + " at " + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        tabCount: sanitizedTabs.length,
        tags: capsule.tags || ["Workspace"],
        tabs: sanitizedTabs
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

        const sanitizedCapsules = parsed.map(sanitizeCapsule);
        const existing = await this.getCapsules();
        const combined = [...sanitizedCapsules, ...existing];
        await chrome.storage.local.set({ timeCapsules: combined });
        return { success: true, count: sanitizedCapsules.length };
      } catch (err) {
        return { success: false, error: err.message };
      }
    }
  };

  global.CapsuleStorage = Storage;
})(typeof self !== "undefined" ? self : this);
