const vscode = require("vscode");
exports.activate = function (context) {
  context.subscriptions.push(
    vscode.commands.registerCommand("syncStore.openTrace", async (uri) => {
      const file =
        uri ??
        (
          await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: { "Sync Store": ["synctrace"] },
          })
        )?.[0];
      if (!file) return;
      if ((await vscode.workspace.fs.stat(file)).size > 16 * 1024 * 1024)
        return vscode.window.showErrorMessage("Trace exceeds 16 MiB.");
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(file));
      const panel = vscode.window.createWebviewPanel(
        "syncStore",
        "Sync Store DevTools",
        vscode.ViewColumn.Active,
        { enableScripts: true, localResourceRoots: [context.extensionUri] },
      );
      const webview = panel.webview;
      const src = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "viewer.js"));
      webview.onDidReceiveMessage((message) => {
        if (message === "ready") void webview.postMessage(text);
      });
      webview.html = `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${webview.cspSource}; style-src 'unsafe-inline'">
    <body><main id="root">Opening session…</main><script type="module" src="${src}"></script></body></html>`;
    }),
  );
};
