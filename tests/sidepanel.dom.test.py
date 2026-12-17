#!/usr/bin/env python3
"""Headless Chromium DOM tests for Tab Vault sidepanel validation and render isolation."""

import http.server
import json
import os
import socketserver
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(REPO_ROOT), **kwargs)

    def log_message(self, format, *args):
        pass


def start_server():
    server = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, port


def make_chrome_mock_script(initial_capsules):
    initial_json = json.dumps(initial_capsules)
    return f"""
    (() => {{
      const store = {{
        timeCapsules: {initial_json},
        capsuleSettings: {{ autoCloseOnSave: true, includePinnedTabs: false }}
      }};
      const listeners = [];
      window.__mockStore = store;
      window.__alerts = [];
      window.alert = (msg) => {{
        window.__alerts.push(String(msg));
      }};
      window.chrome = {{
        storage: {{
          local: {{
            async get(keys) {{
              if (typeof keys === 'string') return {{ [keys]: store[keys] }};
              if (Array.isArray(keys)) {{
                const out = {{}};
                for (const k of keys) out[k] = store[k];
                return out;
              }}
              return {{ ...store }};
            }},
            async set(obj) {{
              const changes = {{}};
              for (const [k, v] of Object.entries(obj)) {{
                changes[k] = {{ oldValue: store[k], newValue: v }};
                store[k] = v;
              }}
              for (const fn of listeners) {{
                fn(changes, 'local');
              }}
            }}
          }},
          onChanged: {{
            addListener(fn) {{
              listeners.push(fn);
            }}
          }}
        }},
        tabs: {{
          async create(opts) {{
            return {{ id: 1, ...opts }};
          }}
        }},
        runtime: {{
          async sendMessage() {{
            return {{ success: true }};
          }}
        }}
      }};
    }})();
    """


VALID_VAULT_1 = {
    "id": "cap_arch_review",
    "title": "Quarterly Product Architecture & Design Review Research Session",
    "createdMs": 1765823400000,
    "createdDateStr": "12/15/2026 at 10:30 AM",
    "tabCount": 3,
    "tags": ["Workspace", "Research"],
    "tabs": [
        {"title": "MDN Web Docs - Chrome Extensions", "url": "https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions", "favIconUrl": "", "pinned": False},
        {"title": "Product Design System Guidelines", "url": "https://design.example.com/guidelines", "favIconUrl": "", "pinned": False},
        {"title": "Q4 Roadmap & Architecture Notes", "url": "https://docs.example.com/q4-roadmap", "favIconUrl": "", "pinned": False},
    ],
}

VALID_VAULT_2 = {
    "id": "cap_standup",
    "title": "Daily Standup",
    "createdMs": 1765731600000,
    "createdDateStr": "12/14/2026 at 09:00 AM",
    "tabCount": 2,
    "tags": ["Workspace"],
    "tabs": [
        {"title": "Sprint Board", "url": "https://linear.example.com/sprint", "favIconUrl": "", "pinned": False},
        {"title": "Release Checklist", "url": "https://github.com/example/release", "favIconUrl": "", "pinned": False},
    ],
}


def upload_json(page, filename, content):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    try:
        page.set_input_files("#import-file-input", tmp_path)
        page.wait_for_timeout(150)
    finally:
        os.unlink(tmp_path)


def run_tests():
    server, port = start_server()
    base_url = f"http://127.0.0.1:{port}/sidepanel/sidepanel.html"
    screenshot_dir = os.environ.get("SCREENSHOT_DIR", "")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--no-sandbox"])

            # Scenario 1: Pre-existing corrupted storage entry + recovery banner + cleanup
            context = browser.new_context(viewport={"width": 390, "height": 844})
            page = context.new_page()
            page_errors = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.add_init_script(make_chrome_mock_script([VALID_VAULT_1, {}, VALID_VAULT_2]))
            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector(".capsule-card")

            assert len(page_errors) == 0, f"Unexpected page errors: {page_errors}"
            assert page.locator(".capsule-card").count() == 2
            assert page.locator("#status-banner").is_visible()
            assert "Corrupted import data hidden" in page.locator("#status-banner-title").inner_text()
            assert "1 malformed vault entry was skipped" in page.locator("#status-banner-message").inner_text()
            assert page.locator("#btn-remove-corrupted").is_visible()
            assert page.locator("#btn-dismiss-banner").is_visible()
            assert "2 Vaults · 5 Saved Tabs" in page.locator("#footer-stats").inner_text()

            if screenshot_dir:
                # Expand first vault to match Stitch mockup visual check
                page.locator(".capsule-card").first.locator(".tab-items-toggle").click()
                page.wait_for_timeout(100)
                page.screenshot(path=os.path.join(screenshot_dir, "sidepanel-recovery-banner.png"), full_page=True)

            # Dismiss hides banner
            page.locator("#btn-dismiss-banner").click()
            assert page.locator("#status-banner").is_hidden()

            # Reloading re-shows banner because storage still has corrupted entry
            page.reload(wait_until="networkidle")
            page.wait_for_selector("#status-banner:not(.hidden)")
            assert page.locator("#btn-remove-corrupted").is_visible()

            # Remove Corrupted Entries cleans storage and hides banner
            page.locator("#btn-remove-corrupted").click()
            page.wait_for_timeout(150)
            assert page.locator("#status-banner").is_hidden()
            assert page.locator(".capsule-card").count() == 2
            stored_len = page.evaluate("window.__mockStore.timeCapsules.length")
            assert stored_len == 2, f"Expected 2 cleaned entries in storage, got {stored_len}"

            if screenshot_dir:
                page.screenshot(path=os.path.join(screenshot_dir, "sidepanel-after-cleanup.png"), full_page=True)

            # Scenario 2: Import "[{}]" -> rejected inline, no alert(), storage untouched
            upload_json(page, "empty-obj.json", "[{}]")
            assert page.evaluate("window.__alerts.length") == 0, "Import should not use blocking alert()"
            assert page.locator("#status-banner").is_visible()
            assert "Import rejected" in page.locator("#status-banner-title").inner_text()
            assert page.locator(".capsule-card").count() == 2
            assert page.evaluate("window.__mockStore.timeCapsules.length") == 2

            # Scenario 3: Import malformed JSON syntax -> rejected inline, no alert()
            upload_json(page, "bad-syntax.json", "{not valid json")
            assert page.evaluate("window.__alerts.length") == 0
            assert page.locator("#status-banner").is_visible()
            assert "Import rejected" in page.locator("#status-banner-title").inner_text()
            assert page.locator(".capsule-card").count() == 2

            # Scenario 4: Mixed valid and invalid import -> saves valid only, reports skipped, deduplicates ID
            mixed_payload = json.dumps([
                {},
                {
                    "id": "cap_standup",
                    "title": "Imported Research",
                    "tabs": [{"url": "https://example.org/paper", "title": "Paper"}],
                },
                {"title": "Invalid Tabs", "tabs": [{"url": "javascript:alert(1)"}]},
            ])
            upload_json(page, "mixed.json", mixed_payload)
            assert page.evaluate("window.__alerts.length") == 0
            assert page.locator("#status-banner").is_visible()
            assert "skipped" in page.locator("#status-banner-title").inner_text().lower()
            assert "1 valid vault" in page.locator("#status-banner-message").inner_text()
            assert "2 malformed entries were skipped" in page.locator("#status-banner-message").inner_text()
            assert page.locator(".capsule-card").count() == 3
            unique_ids = page.evaluate("new Set(window.__mockStore.timeCapsules.map(c => c.id)).size")
            assert unique_ids == 3, "Colliding IDs must be deduplicated"

            # Scenario 5: Search filtering works safely without throwing
            page.fill("#search-input", "paper")
            page.wait_for_timeout(100)
            assert page.locator(".capsule-card").count() == 1
            page.fill("#search-input", "")
            page.wait_for_timeout(100)
            assert page.locator(".capsule-card").count() == 3

            assert len(page_errors) == 0, f"Unexpected page errors: {page_errors}"
            context.close()

            # Scenario 6: Card render isolation when one entry throws during render
            iso_context = browser.new_context(viewport={"width": 390, "height": 844})
            iso_page = iso_context.new_page()
            iso_errors = []
            iso_page.on("pageerror", lambda err: iso_errors.append(str(err)))
            iso_page.add_init_script(make_chrome_mock_script([VALID_VAULT_1]))
            iso_page.add_init_script("""
              window.addEventListener('DOMContentLoaded', () => {
                const orig = CapsuleStorage.getCapsulesWithDiagnostics.bind(CapsuleStorage);
                CapsuleStorage.getCapsulesWithDiagnostics = async () => {
                  const res = await orig();
                  const poisoned = {};
                  Object.defineProperty(poisoned, 'tabs', {
                    get() { throw new Error('Simulated getter crash'); }
                  });
                  return {
                    capsules: [poisoned, ...res.capsules],
                    corruptedCount: res.corruptedCount,
                    storageInvalid: false
                  };
                };
              }, { capture: true });
            """)
            iso_page.goto(base_url, wait_until="networkidle")
            iso_page.wait_for_selector(".capsule-card")

            assert len(iso_errors) == 0, f"Card crash should be isolated, got: {iso_errors}"
            assert iso_page.locator(".capsule-card").count() == 1
            assert iso_page.locator("#status-banner").is_visible()
            iso_context.close()

            browser.close()
    finally:
        server.shutdown()

    print("All sidepanel DOM tests passed!")


if __name__ == "__main__":
    run_tests()
