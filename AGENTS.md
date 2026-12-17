# Agent & Contributor Guidelines

`tab-vault` is a plain Manifest V3 Chrome extension loaded directly as an unpacked extension in `chrome://extensions` with no bundler or `npm` build step.

## Verification

Before committing or pushing changes, run the exact same Node.js checks executed by `.github/workflows/ci.yml` (Node `22.x`).

### 1. Validate `manifest.json` and declared assets

```bash
node -e '
const fs = require("node:fs");
const assert = require("node:assert");
const manifest = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
assert.strictEqual(manifest.manifest_version, 3, "Expected manifest_version to be 3");
assert.ok(typeof manifest.name === "string" && manifest.name.trim().length > 0, "Expected non-empty manifest name");
assert.ok(typeof manifest.version === "string" && manifest.version.trim().length > 0, "Expected non-empty manifest version");
const declaredFiles = [
  ...Object.values(manifest.icons ?? {}),
  manifest.action?.default_popup,
  ...(typeof manifest.action?.default_icon === "string"
    ? [manifest.action.default_icon]
    : Object.values(manifest.action?.default_icon ?? {})),
  manifest.side_panel?.default_path,
  manifest.background?.service_worker,
  manifest.options_page,
  manifest.options_ui?.page,
  ...(manifest.content_scripts ?? []).flatMap((cs) => [...(cs.js ?? []), ...(cs.css ?? [])]),
].filter(Boolean);
assert.ok(declaredFiles.length > 0, "Expected manifest.json to declare extension files");
for (const file of declaredFiles) {
  assert.ok(fs.existsSync(file) && fs.statSync(file).isFile(), `Missing declared file: ${file}`);
}
console.log(`Validated manifest.json (MV3) and ${declaredFiles.length} declared files.`);
'
```

### 2. Check JavaScript syntax across the repository

```bash
node -e '
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const ignoredDirs = new Set([".git", "node_modules"]);
const jsFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirs.has(entry.name)) walk(path.join(dir, entry.name));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      jsFiles.push(path.join(dir, entry.name));
    }
  }
}
walk(".");
jsFiles.sort();
if (jsFiles.length === 0) {
  throw new Error("No JavaScript files found to check");
}
for (const file of jsFiles) {
  execFileSync(process.execPath, ["--check", file], { stdio: "inherit" });
}
console.log(`Syntax-checked ${jsFiles.length} JavaScript files: ${jsFiles.join(", ")}`);
'
```
