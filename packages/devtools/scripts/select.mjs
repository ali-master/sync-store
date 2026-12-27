import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";

const url = process.env.PLAYGROUND_URL || "http://127.0.0.1:5187/?devtools";
for (const engine of [chromium, firefox, webkit]) {
  const name = engine.name();
  const browser = await engine.launch({
    executablePath: process.env[name.toUpperCase() + "_PATH"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1240, height: 950 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    const select = (label) => page.getByRole("combobox", { name: label, exact: true });
    const option = (label) => page.getByRole("option", { name: label, exact: true });
    const tab = (label) =>
      page.locator("nav.tools").getByRole("button", { name: label, exact: true }).click();
    const open = async (label) => {
      await select(label).click();
      await page.getByRole("listbox", { name: label }).waitFor();
      assert.equal(await select(label).getAttribute("aria-expanded"), "true");
    };
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const trigger = page.locator(".demo-trigger");
    const dock = page.locator(".dock");
    await dock.waitFor();
    assert.ok(await trigger.isVisible());
    await dock.locator(".close").click();
    assert.ok(await dock.isHidden());
    const launcher = page.locator(".launcher");
    await launcher.hover();
    await page.mouse.down();
    await page.mouse.move(580, 190, { steps: 6 });
    await page.mouse.up();
    assert.equal(await launcher.getAttribute("data-edge"), "top");
    assert.ok(await dock.isHidden());
    await launcher.click();
    const move = dock.locator(".move");
    await move.hover();
    await page.mouse.down();
    await page.mouse.move(8, 400, { steps: 6 });
    await page.mouse.up();
    assert.equal(await dock.getAttribute("data-place"), "left");
    await move.click();
    await dock.locator('.placements [data-place="bottom"]').click();
    assert.equal(await dock.getAttribute("data-place"), "bottom");
    await tab("Lab");
    const scenario = select("Scenario");
    await open("Scenario");
    const menu = page.getByRole("listbox", { name: "Scenario" });
    await menu.evaluate((el) => Promise.all(el.getAnimations().map((anim) => anim.finished)));
    assert.equal(await menu.evaluate((el) => el.offsetWidth), 190);
    assert.equal(await scenario.evaluate((el) => el.offsetWidth), 146);
    assert.equal(await option("Clean network").getAttribute("aria-selected"), "true");
    await scenario.press("End");
    assert.equal(
      await scenario.getAttribute("aria-activedescendant"),
      await option("Zombie Client").getAttribute("id"),
    );
    await scenario.press("Escape");
    assert.equal(await scenario.textContent(), "Clean network");
    await scenario.press("ArrowDown");
    await page.keyboard.type("bla");
    await page.keyboard.press("Enter");
    assert.equal(await scenario.textContent(), "Black Friday");
    assert.match(await page.getByLabel("Fault settings").inputValue(), /duplicate/);
    await open("Scenario");
    await option("Subway Mode").click();
    assert.equal(await scenario.textContent(), "Subway Mode");
    await open("Scenario");
    await page.locator(".studio h2").click();
    assert.equal(await scenario.getAttribute("aria-expanded"), "false");
    await open("Playback speed");
    await option("0.5×").click();
    assert.equal(await select("Playback speed").textContent(), "0.5×");
    await tab("JSON X-Ray");
    await open("Property history");
    await select("Property history").press("End");
    await page.keyboard.press("Enter");
    assert.match(await select("Property history").textContent(), /revision/);
    await tab("Tests");
    await open("Runner");
    await option("vitest").click();
    assert.match(await page.locator(".studio pre").innerText(), /vitest/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 600 });
    await tab("Lab");
    await open("Scenario");
    const box = await page.getByRole("listbox", { name: "Scenario" }).boundingBox();
    assert.ok(
      box && box.x >= 0 && box.x + box.width <= 321 && box.y >= 0 && box.y + box.height <= 601,
      JSON.stringify(box),
    );
    assert.equal(
      await page
        .getByRole("listbox", { name: "Scenario" })
        .evaluate((el) => el.getAnimations().length),
      0,
    );
    await scenario.press("Tab");
    assert.equal(await scenario.getAttribute("aria-expanded"), "false");
    await page.goto(new URL("/", url).href, { waitUntil: "domcontentloaded" });
    await open("Transport");
    await option("HTTP · polling").click();
    assert.equal(await select("Transport").textContent(), "HTTP · polling");
    assert.equal(await page.locator("select").count(), 0);
    const touch = await browser.newPage({ viewport: { width: 390, height: 744 }, hasTouch: true });
    await touch.goto(url, { waitUntil: "domcontentloaded" });
    await touch.locator(".move").tap();
    await touch.locator('.placements [data-place="floating"]').tap();
    assert.equal(await touch.locator(".dock").getAttribute("data-place"), "floating");
    await touch.locator("nav.tools").getByRole("button", { name: "Lab", exact: true }).tap();
    const tapTrigger = touch.getByRole("combobox", { name: "Scenario" });
    await tapTrigger.tap();
    await touch.getByRole("option", { name: "Elevator Mode", exact: true }).tap();
    assert.equal(await tapTrigger.textContent(), "Elevator Mode");
    await touch.close();
    assert.deepEqual(errors, []);
    console.log(name, browser.version(), "SelectBox passed");
  } finally {
    await browser.close();
  }
}
