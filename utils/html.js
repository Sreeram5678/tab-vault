// Tab Time Capsule HTML Utility Module
(function (global) {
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

  global.escapeHtml = escapeHtml;
})(typeof self !== "undefined" ? self : this);
