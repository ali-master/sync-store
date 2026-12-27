import assert from "node:assert/strict";
import { chromium } from "playwright";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const temp = mkdtempSync(join(tmpdir(), "sync-store-devtools-"));
const file = join(temp, "test.synctrace");
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1380, height: 1090 } });
  const errors = [];
  p.setDefaultTimeout(15000);
  p.on("pageerror", (e) => errors.push(e.message));
  const q = (s) => p.locator("[data-sync-devtools]").locator(s);
  const url = process.env.PLAYGROUND_URL || "http://127.0.0.1:5187/?devtools";
  await p.goto(url, { waitUntil: "networkidle" });
  const trigger = p.locator(".demo-trigger");
  const dock = q(".dock");
  await dock.waitFor();
  assert.ok(await trigger.isVisible());
  assert.equal(await dock.evaluate((el) => getComputedStyle(el).position), "fixed");
  const grip = q(".grip");
  const height = () => grip.getAttribute("aria-valuenow");
  await grip.press("ArrowUp");
  assert.equal(await height(), "60");
  await q(".expand").click();
  assert.equal(await height(), "96");
  await q(".expand").click();
  assert.equal(await height(), "60");
  const rect = await grip.boundingBox();
  await p.mouse.move(rect.x + rect.width / 2, rect.y + 6);
  await p.mouse.down();
  await p.mouse.move(rect.x + rect.width / 2, rect.y + 60);
  await p.mouse.up();
  assert.ok(Number(await height()) < 60);
  const launcher = q(".launcher");
  const guide = q(".launcher-guide");
  const move = q(".move");
  const place = () => dock.getAttribute("data-place");
  const box = async () => {
    await dock.evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)));
    return dock.boundingBox();
  };
  async function drag(handle, x, y, preview, cancel = false) {
    await box();
    const r = await handle.boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.mouse.down();
    await p.mouse.move(x, y, { steps: 6 });
    if (handle === launcher) {
      assert.equal(await guide.getAttribute("data-edge"), preview);
      assert.ok(await guide.isVisible());
    } else if (preview) {
      assert.equal(await q(".dock-guides").getAttribute("data-place"), preview);
      assert.ok(await q(".landing").isVisible());
    }
    if (cancel) await p.keyboard.press("Escape");
    await p.mouse.up();
    assert.ok(await q(".landing").isHidden());
    assert.ok(await guide.isHidden());
  }
  const bottomHeight = await height();
  await drag(move, 8, 412, "left");
  assert.equal(await place(), "left");
  const left = await box();
  await drag(grip, left.x + left.width + 60, 560);
  const resized = await box();
  assert.ok(resized.width > left.width);
  assert.ok((await p.locator("#root").boundingBox()).x >= resized.x + resized.width);
  await drag(move, 1370, 412, "right");
  assert.equal(await place(), "right");
  await grip.press("ArrowLeft");
  const right = await box();
  await drag(move, 390, 220, "floating");
  assert.equal(await place(), "floating");
  const floating = await box();
  await drag(grip, floating.x + floating.width - 92, floating.y + floating.height + 45);
  await move.press("ArrowRight");
  const changed = await box();
  assert.ok(
    changed.width < floating.width && changed.height > floating.height && changed.x > floating.x,
  );
  await drag(move, 8, 440, "left", true);
  assert.deepEqual(await box(), changed);
  await p.reload({ waitUntil: "domcontentloaded" });
  await dock.waitFor();
  assert.deepEqual(await box(), changed);
  await p.setViewportSize({ width: 390, height: 640 });
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  const compact = await box();
  assert.ok(
    compact.x >= 0 &&
      compact.y >= 0 &&
      compact.x + compact.width <= 390 &&
      compact.y + compact.height <= 640,
  );
  await p.setViewportSize({ width: 1380, height: 1090 });
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  assert.deepEqual(await box(), changed);
  for (const [side, expected] of [
    ["left", resized],
    ["right", right],
    ["floating", changed],
  ]) {
    await move.click();
    await q('.placements [data-place="' + side + '"]').click();
    assert.deepEqual(await box(), expected);
  }
  await drag(move, 600, 1085, "bottom");
  assert.equal(await place(), "bottom");
  assert.equal(await height(), bottomHeight);
  await q(".prev").click();
  await q(".close").click();
  assert.ok(await dock.isHidden());
  async function launcherBox() {
    await launcher.evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)));
    return launcher.boundingBox();
  }
  for (const [x, y, edge] of [
    [320, 100, "top"],
    [1170, 480, "right"],
    [690, 880, "bottom"],
    [250, 520, "left"],
  ]) {
    await drag(launcher, x, y, edge);
    const rect = await launcherBox();
    assert.ok(await dock.isHidden());
    assert.equal(await launcher.getAttribute("data-edge"), edge);
    const gaps = {
      left: rect.x,
      top: rect.y,
      right: 1380 - rect.x - rect.width,
      bottom: 1090 - rect.y - rect.height,
    };
    assert.ok(Math.abs(gaps[edge] - 12) < 1);
  }
  const anchored = await launcherBox();
  await drag(launcher, 710, 90, "top", true);
  assert.deepEqual(await launcherBox(), anchored);
  await launcher.click();
  assert.equal(await place(), "bottom");
  assert.equal(await q(".position").textContent(), "28 / 29");
  await grip.press("Escape");
  assert.equal(await trigger.getAttribute("aria-expanded"), "false");
  await p.reload({ waitUntil: "domcontentloaded" });
  await q(".close").click();
  assert.deepEqual(await launcherBox(), anchored);
  await p.setViewportSize({ width: 320, height: 680 });
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  const narrow = await launcherBox();
  assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 320);
  assert.ok(
    Math.abs(
      (narrow.y - 5) / (680 - narrow.height - 10) -
        (anchored.y - 12) / (1090 - anchored.height - 24),
    ) < 0.003,
  );
  await p.setViewportSize({ width: 1380, height: 1090 });
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  assert.deepEqual(await launcherBox(), anchored);
  await launcher.press("ArrowDown");
  assert.equal((await launcherBox()).y, anchored.y + 16);
  await launcher.press("ArrowRight");
  await launcherBox();
  assert.equal(await launcher.getAttribute("data-edge"), "right");
  await trigger.click();
  await q(".latest").click();
  const click = (label) =>
    p.locator("nav.tools").getByRole("button", { name: label, exact: true }).click();

  async function choose(label, option) {
    await p.getByRole("combobox", { name: label }).click();
    await p.getByRole("option", { name: option, exact: true }).click();
    assert.equal(await p.getByRole("combobox", { name: label }).textContent(), option);
  }
  await click("JSON X-Ray");
  const diff = q(".jx-diff").first();
  assert.ok(await diff.locator(".jx-changed").count());
  assert.equal(await diff.locator(".jx-added").count(), 1);
  assert.equal(await diff.locator(".jx-removed").count(), 1);
  const changes = diff.getByRole("checkbox");
  await changes.press("Space");
  assert.equal(await diff.locator(".jx-same").first().isVisible(), false);
  await changes.uncheck();
  await diff.getByRole("radio", { name: "Split" }).press("ArrowRight");
  assert.ok(await diff.getByRole("radio", { name: "Inline" }).isChecked());
  assert.ok(await diff.locator(".jx-changed .jx-link").first().isHidden());
  await diff.getByRole("radio", { name: "Split" }).check();
  await diff.locator(".jx-group summary").first().click();
  assert.ok(await diff.locator(".jx-changed").first().isHidden());
  await diff.locator(".jx-group summary").first().click();
  await q(".history>details>summary").first().click();
  await q(".history .jx-diff").first().waitFor();
  await q("[aria-label=JSONPath]").fill("$.theme");
  await q(".query").click();
  assert.match(await q(".result").innerText(), /midnight/);
  assert.ok(await q(".result .jx-string").count());
  await click("Sync DNA");
  assert.ok((await q(".strand").count()) >= 3);
  await click("Health");
  assert.match(await q(".studio").innerText(), /Concurrent versions/);
  await click("Profiler");
  assert.ok((await q(".span").count()) > 0);
  await click("Universe");
  await q(".studio canvas").waitFor();
  await choose("Focus key", "draft");
  await click("Lab");
  await choose("Scenario", "Black Friday");
  assert.ok(await q(".jx-overlay .jx-boolean").count());
  assert.ok(await q(".studio pre .jx-key").count());
  await choose("Scenario", "Clean network");
  await q(".studio .reset").click();
  await q(".studio .step").click();
  assert.match(await q(".progress").innerText(), /Step 1 /);
  await q(".break").fill('{"pendingAbove":2}');
  await q(".until").click();
  assert.match(await q(".progress").innerText(), /Paused/);
  await q(".studio .name").fill("branch-a");
  await q(".studio .save").click();
  await q(".policies").click();
  assert.match(await q(".studio pre").innerText(), /merge/);
  await click("Sessions");
  await q(".note").fill("Regression");
  await q(".mark").click();
  assert.match(await q(".studio").innerText(), /Regression/);
  const download = p.waitForEvent("download");
  await q(".studio .save").click();
  await (await download).saveAs(file);
  await q(".compare").click();
  await q("[type=file]").setInputFiles(file);
  await p.getByText("Current vs imported").waitFor();
  await q(".open").click();
  await q("[type=file]").setInputFiles(file);
  await q(".workspace").waitFor({ state: "visible" });
  await p.keyboard.press("Control+k");
  await q("dialog input").fill("Tests");
  await p.keyboard.press("Enter");
  await choose("Runner", "jest");
  assert.match(await q(".studio pre").innerText(), /@jest/);
  await p.reload({ waitUntil: "networkidle" });
  await q(".issues").click();
  assert.match(await q(".detail").innerText(), /conflict/);
  await q(".related").click();
  assert.match(await q(".detail").innerText(), /ack/);
  await q(".related").click();
  assert.match(await q(".detail").innerText(), /remote/);
  await q("[type=search]").fill("draft");
  assert.ok((await q(".rows button").count()) >= 3);
  await q("[type=search]").fill("");
  await choose("Playback speed", "4×");
  await q(".latest").click();
  await q(".play").click();
  await p.waitForFunction(
    () =>
      document.querySelector("[data-sync-devtools]").shadowRoot.querySelector(".mode")
        .textContent === "Replay",
  );
  await q(".play").click();
  await q("input[type=range]").press("End");
  assert.equal(await q(".position").textContent(), "29 / 29");
  const report = p.waitForEvent("download");
  await q(".export").click();
  const html = join(temp, "report.html");
  await (await report).saveAs(html);
  const tab = await browser.newPage();
  await tab.goto(new URL("file://" + html).href);
  assert.equal(await tab.locator("details").count(), 29);
  await tab.close();

  for (const width of [320, 390, 768, 1024, 1440]) {
    await p.setViewportSize({ width, height: 900 });
    for (const name of [
      "Timeline",
      "JSON X-Ray",
      "Profiler",
      "Health",
      "Lab",
      "Sessions",
      "Tests",
    ]) {
      await click(name);
      assert.equal(
        await p.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        "overflow at " + width + " " + name,
      );
    }
  }
  await p.emulateMedia({ reducedMotion: "reduce" });
  await click("JSON X-Ray");
  assert.equal(
    await diff
      .locator(".jx-pair")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await p.goto(new URL("/", url).href, { waitUntil: "domcontentloaded" });
  const editor = p.locator("#json-value");
  await editor.fill('{"key": "<img src=x>", "enabled": false}');
  assert.equal(await p.locator(".jx-overlay .jx-boolean").innerText(), "false");
  assert.equal(await p.locator(".jx-overlay img").count(), 0);
  const before = p.url();
  await trigger.click();
  await dock.waitFor();
  assert.equal(p.url(), before);
  await trigger.click();
  assert.ok(await dock.isHidden());
  assert.equal(await editor.inputValue(), '{"key": "<img src=x>", "enabled": false}');
  await p.setViewportSize({ width: 1380, height: 1090 });
  await p.route("http://playground.test/**", (route) => route.fulfill({ json: [] }));
  await p.getByLabel("Server URL").fill("http://playground.test");
  await p.getByLabel("API key").fill("demo-test-key");
  await choose("Transport", "HTTP · polling");
  await trigger.click();
  await grip.press("Home");
  await p.getByRole("button", { name: /Connect clients/ }).click();
  await p.getByRole("button", { name: "End session" }).waitFor();
  await q(".launcher").click();
  assert.equal(await p.locator("[data-sync-devtools]").count(), 1);
  assert.equal(await q(".dock-badge").count(), 0);
  assert.equal(await q(".mode").innerText(), "LIVE");
  await q(".close").click();
  await p.getByRole("button", { name: "End session" }).click();
  await trigger.click();
  await dock.waitFor();
  assert.equal(await q(".position").textContent(), "29 / 29");
  await p.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
  });
  await p.goto(url, { waitUntil: "domcontentloaded" });
  await dock.waitFor();
  assert.equal(await place(), "bottom");
  await move.press("Enter");
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  assert.equal(await place(), "right");
  assert.equal(await dock.evaluate((el) => el.getAnimations().length), 0);
  await q(".close").click();
  await drag(launcher, 690, 120, "top");
  assert.equal(await launcher.evaluate((el) => el.getAnimations().length), 0);
  await launcher.press("Enter");
  assert.ok(await dock.isVisible());
  console.log("Passed studio controls", errors);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
