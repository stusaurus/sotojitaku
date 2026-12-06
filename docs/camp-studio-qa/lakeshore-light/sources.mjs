import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { chromium, webkit } from "playwright";

const engine = process.env.STUDIO_ENGINE || "chromium";
const roots = {before: process.env.PLACEMENT_BASELINE, after: process.env.CAMP_BASE};
const out = process.env.PROOF_DIR || "browser-proof/lakeshore-light";
const browser = await ({chromium, webkit}[engine]).launch({
  executablePath: process.env.BROWSER_BINARY || undefined
});

async function verify(origin, width, revision) {
  const touch = width === 390;
  const context = await browser.newContext({
    viewport: {width, height: touch ? 844 : 900}, hasTouch: touch,
    reducedMotion: "no-preference", locale: "ja-JP"
  });
  try {
    const root = new URL(origin).origin;
    await context.route("**/*", route => new URL(route.request().url()).origin === root
      ? route.continue() : route.abort());
    const dir = path.join(out, engine, String(width), revision);
    await fs.mkdir(dir, {recursive:true});
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const camp = new URL("camp/?test=1", origin).href;
    const camera = page.locator(".sim-visual .world-frame");
    const scene = page.locator(".sim-visual .studio-scene");
    const fire = '[data-place-experience="bonfire"]';
    const press = async selector => {
      const el = page.locator(selector).first();
      if (touch) await el.tap();
      else await el.click();
    };
    const next = () => press("[data-next]");
    await page.goto(camp);
    await press("#main [data-start]");
    await press(".world-party summary");
    await press('[data-place-party="family"]');
    await next(); await next();
    await press('[data-answer="autumn"]'); await next();
    await press('[data-answer="one_night"]'); await next();
    await press('[data-answer="no_car"]'); await next();
    await press('[data-place-experience="coffee"]');
    await press(fire);
    async function night() {
      await press('[data-scene-preview="night"]');
      await page.evaluate(() => scrollTo({top:0, behavior:"instant"}));
      await camera.locator("img").evaluateAll(imgs => Promise.all(imgs.map(img => img.decode())));
      await page.waitForTimeout(820);
      assert.equal(await scene.getAttribute("data-studio-time"), "night");
    }
    async function gearStatus(id, value) {
      await page.goto(camp + "#gear");
      const select = page.locator('[data-status="' + id + '"]');
      await select.selectOption(value);
      assert.equal(await select.inputValue(), value);
      await page.goto(camp + "#question");
      await night();
    }
    const spills = () => camera.locator(".world-fire-spill,.world-lantern-spill").evaluateAll(
      nodes => nodes.map(el => +getComputedStyle(el).opacity)
    );
    const states = {};
    async function capture(label, flames, lamp) {
      await night();
      assert.equal(await camera.getAttribute("data-fire-glow"), String(flames));
      assert.equal(await camera.getAttribute("data-lantern-glow"), String(lamp));
      assert.equal(await camera.locator('button[data-inspect="fire_pit"]').count(), Number(flames));
      assert.equal(await camera.locator('button[data-inspect="led_lantern"]').count(), Number(lamp));
      const power = await spills();
      assert.deepEqual(power.map(v => v > 0), [flames, lamp]);
      await camera.screenshot({path:path.join(dir, label + ".png")});
      states[label] = {flames, lamp, spillOpacity:power};
    }

    // Sample withdrawal and placement during real input at the sixth question.
    await night();
    assert(await camera.locator('button[data-inspect="fire_pit"]').evaluate(prop => {
      const bowl = prop.querySelector(".world-surface") || prop.querySelector("img");
      return getComputedStyle(bowl).clipPath !== "none" &&
        getComputedStyle(prop.querySelector(".world-flame-tip")).display !== "none";
    }), "the moving flame and the photographed bowl have separate visible regions");
    const trace = [];
    for (const active of [false, true]) {
      await camera.evaluate(frame => {
        const samples = [];
        window.lightFrames = samples;
        const observer = new MutationObserver(() => {
          observer.disconnect();
          const start = performance.now();
          const spill = frame.querySelector(".world-fire-spill");
          function sample() {
            const ms = performance.now() - start;
            samples.push({
              ms:Math.round(ms), opacity:+getComputedStyle(spill).opacity,
              fire:!!frame.querySelector('button[data-inspect="fire_pit"]'),
              withdrawing:!!frame.querySelector('[data-departing][data-mini-role="fire_pit"]')
            });
            if (ms < 730) requestAnimationFrame(sample);
          }
          sample();
        });
        observer.observe(frame, {attributes:true, attributeFilter:["data-fire-glow"]});
      });
      await press(fire);
      await page.waitForFunction(() => window.lightFrames.at(-1)?.ms >= 730);
      const frames = await page.evaluate(() => window.lightFrames);
      assert.equal(frames[0].fire, active);
      assert.equal(frames.at(-1).fire, active);
      assert.equal(frames.at(-1).opacity > .5, active);
      assert.equal(frames.at(-1).withdrawing, false);
      const endpoints = [frames[0].opacity, frames.at(-1).opacity];
      assert(frames.some(f => f.opacity > Math.min(...endpoints) + .01 &&
        f.opacity < Math.max(...endpoints) - .01), "the ground light follows the placement fade");
      trace.push({active, frames});
    }

    // Fix the existing wind and fire motion while comparing the illumination of each source.
    await page.emulateMedia({reducedMotion:"reduce"});
    await capture("both", true, true);
    await press(fire);
    await capture("lantern", false, true);
    await gearStatus("led_lantern", "skip");
    await capture("unlit", false, false);
    await press(fire);
    await capture("fire", true, false);
    await gearStatus("led_lantern", "buy");
    await capture("restored", true, true);
    await gearStatus("fuel", "skip");
    await capture("blocked", false, true);
    assert.equal(await page.locator(fire).getAttribute("aria-pressed"), "true");

    const names = el => el.evaluate(frame => frame.getAnimations({subtree:true})
      .filter(a => a.playState === "running").map(a => a.animationName || a.id));
    assert.deepEqual(await names(camera), []);
    await gearStatus("fuel", "buy");
    await next();
    await press('[data-answer="30000"]');
    await next();
    for (const step of ["owned", "gear", "cooking", "budget"]) await press('[data-go="' + step + '"]');
    await press("[data-complete]");
    const finished = page.locator(".finished-world .world-frame");
    await press('[data-scene-preview="night"]');
    await finished.scrollIntoViewIfNeeded();
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.waitForFunction(() => document.querySelector(".studio-scene").dataset.shorePlay === "running");
    // The desktop questionnaire deliberately keeps the camera sticky. The full plan has a scrolling camera.
    await page.evaluate(() => scrollTo({top:document.documentElement.scrollHeight, behavior:"instant"}));
    await page.waitForFunction(() => document.querySelector(".finished-world .world-frame").getBoundingClientRect().bottom < 0 &&
      document.querySelector(".finished-world .studio-scene").dataset.inView === "false");
    await page.waitForTimeout(750);
    assert.deepEqual(await names(finished), []);
    await finished.scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector(".finished-world .world-landscape").getAnimations()
      .some(a => a.animationName === "shore-clock" && a.playState === "running"));
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(dir, "sources.json"), JSON.stringify({
      engine, version: browser.version(), width, revision, states, trace,
      reducedRunning:0, offscreenRunning:0, shoreResumed:true
    }, null, 2));
    console.log(engine, width, revision, "source states, placement, safety and motion passed");
  } finally {
    await context.close();
  }
}

try {
  assert(roots.before && roots.after, "Supply both PLACEMENT_BASELINE and CAMP_BASE");
  for (const width of [390, 1440]) {
    for (const [revision, origin] of Object.entries(roots)) await verify(origin, width, revision);
  }
} finally {
  await browser.close();
}
