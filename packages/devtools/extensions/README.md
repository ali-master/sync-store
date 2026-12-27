# Sync Store DevTools for Chrome and VS Code

Run `bun run build:extensions` in the DevTools package. Output lives in `dist-extensions/`.

In Chrome, use **Load unpacked** on the generated `chrome` directory. Open the Sync Store DevTools tab on a trusted local app. In development, call `exposeToExtension(tools)` from `@usex/sync-store-devtools/tabs` in the inspected app. Click **Connect to inspected app**. The bridge exposes a redacted snapshot to scripts on that page until you call the returned cleanup function.

In VS Code, choose **Extensions → Install from VSIX** and select the generated VSIX. Run **Sync Store: Open Trace** or use a .synctrace file's context menu. The extension reads the selected file locally.
