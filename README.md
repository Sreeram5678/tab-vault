# tab-vault

tab-vault is a Chrome extension that lets you stash current open tabs into organized vaults and restore them whenever you want. It includes a sidepanel interface so you can quickly drag or click tabs back into your workspace.

## Features

- Save your open tab group into a named vault session
- Sidepanel view for managing vaults without switching context
- Quick stash popup menu for fast saving
- Auto-syncs tab states using Chrome Storage API

## Architecture

```
+---------------------+     +-----------------------+     +-------------------+
| Chrome Tabs API     | --> | Service Worker        | --> | Sidepanel UI      |
| (active windows)    |     | (background/service-  |     | (sidepanel.js)    |
+---------------------+     +-----------------------+     +-------------------+
                                        |                           v
                                        +-----------------> +-----------------+
                                                            | Vault Storage   |
                                                            | (storage.js)    |
                                                            +-----------------+
```

## Directory layout

- `manifest.json`: Manifest V3 setup with sidePanel and storage permissions
- `background/service-worker.js`: Handles sidepanel action behavior and tab listeners
- `sidepanel/`: Sidepanel HTML, CSS, and JS logic
- `popup/`: Quick stash popup interface
- `utils/storage.js`: Storage wrapper for tab sets and session state

## Local setup

1. Clone repo:
   ```bash
   git clone https://github.com/Sreeram5678/tab-vault.git
   ```
2. Go to `chrome://extensions` in Google Chrome.
3. Turn on "Developer mode".
4. Click "Load unpacked" and pick the `tab-vault` directory.

## License

MIT
