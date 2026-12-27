import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const dir = "dist-extensions";
const data = readFileSync("test/fixtures/offline.synctrace", "utf8");
const errors = [];
try {
  for (const name of ["chrome", "vscode"]) {
    const p = await browser.newPage();
    p.setDefaultTimeout(5000);
    p.on("pageerror", (err) => {
      errors.push(err.message);
    });
    const html =
      name === "chrome"
        ? readFileSync(dir + "/chrome/panel.html", "utf8")
        : '<main id="root"></main><script type=module src="viewer.js"></script>';
    await p.route("http://localhost:6729/**", (r) =>
      r.request().url().endsWith("viewer.js")
        ? r.fulfill({ path: dir + "/" + name + "/viewer.js", contentType: "text/javascript" })
        : r.fulfill({ body: html, contentType: "text/html" }),
    );
    await p.addInitScript(
      ({ name, data }) => {
        if (name === "chrome")
          (window.chrome ??= {}).devtools = {
            inspectedWindow: { eval: (expression, callback) => callback(data) },
          };
        else window.acquireVsCodeApi = () => ({ postMessage: () => window.postMessage(data, "*") });
      },
      { name, data },
    );
    await p.goto("http://localhost:6729/");
    if (name === "chrome") await p.locator("#connect").click();
    await p.locator(".panel").waitFor();
    assert.equal(await p.locator(".rows button").count(), 29);
    await p.locator(".issues").click();
    assert.match(await p.locator(".detail").innerText(), /conflict/);
    if (name === "chrome") {
      await p.locator("#connect").click();
      assert.equal(await p.locator(".panel").count(), 0);
    }
    console.log(name, "bundled UI with simulated host messages passed");
  }
} finally {
  await browser.close();
}
assert.deepEqual(errors, []);
