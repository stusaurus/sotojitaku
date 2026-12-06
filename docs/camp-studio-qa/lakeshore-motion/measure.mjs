import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium, webkit } from "playwright";

// Serve each revision separately, then run with both origins (see README).
const engine = process.env.STUDIO_ENGINE || "chromium";
const lighting = process.env.STUDIO_TIME || "morning";
assert(["morning", "evening", "night"].includes(lighting), "Unknown lighting preview");
const urls = {before: process.env.PLACEMENT_BASELINE, after: process.env.CAMP_BASE};
const revisions = Object.keys(urls).filter(key => urls[key]);
assert(revisions.length, "Set CAMP_BASE or PLACEMENT_BASELINE");
const out = process.env.PROOF_DIR || "browser-proof/lakeshore-motion";
const repeats = Number(process.env.REPEATS || 5);
const compoundOnly = process.env.COMPOUND_ONLY === "1";
const widths = (process.env.WIDTHS || "390,1440").split(",").map(Number);
fs.mkdirSync(out, {recursive:true});
const browser = await ({chromium, webkit}[engine]).launch({executablePath:process.env.BROWSER_BINARY || undefined});
const results = [];

async function visit(revision, width, round) {
  const touch = width === 390;
  const context = await browser.newContext({viewport:{width,height:touch ? 844 : 900}, hasTouch:touch,
    locale:"ja-JP", reducedMotion:"no-preference"});
  try {
    await context.route(/googletagmanager|google-analytics|fonts\.googleapis|fonts\.gstatic/, route => route.abort());
    const page = await context.newPage();
    await page.addInitScript(() => {
      window.draws = [];
      const inputs = new WeakMap();
      document.addEventListener("click", e => {
        const control = e.target.closest("[data-place-experience]");
        if (!control) return;
        const start = performance.now();
        const sample = {id:control.dataset.placeExperience,start};
        window.draws.push(sample);
        inputs.set(e,sample);
        requestAnimationFrame(() => requestAnimationFrame(() => {sample.ms = performance.now() - start;}));
      }, true);
      window.addEventListener("click",e=>{
        const sample = inputs.get(e);
        if (sample) sample.dispatch = performance.now() - sample.start;
      });
    });
    const url = new URL("camp/?test=1", urls[revision]).href;
    await page.goto(url);
    async function press(selector) {
      const p = await page.locator(selector).first().evaluate(el => {
        const r = el.getBoundingClientRect();
        let x = r.x + r.width / 2, y = r.y + r.height / 2;
        if (!el.contains(document.elementFromPoint(x,y))) {
          el.scrollIntoView({block:"center",behavior:"instant"});
          const s = el.getBoundingClientRect();
          x = s.x + s.width / 2; y = s.y + s.height / 2;
        }
        if (el.disabled || !el.contains(document.elementFromPoint(x,y))) throw Error("Control is covered: " + el.outerHTML);
        return {x,y};
      });
      if (touch) await page.touchscreen.tap(p.x,p.y);
      else await page.mouse.click(p.x,p.y);
    }
    const marker = id => '[data-place-experience="' + id + '"]';
    const time = '[data-scene-preview="' + lighting + '"]';
    await press("#main [data-start]");
    await press('[data-answer="family"]');
    await press("[data-next]"); await press("[data-next]");
    await press('[data-answer="autumn"]'); await press("[data-next]");
    await press('[data-answer="one_night"]'); await press("[data-next]");
    await press('[data-answer="no_car"]'); await press("[data-next]");
    await press(marker("coffee")); await press(marker("bonfire"));
    const save = await page.evaluate(() => localStorage.getItem("sotojitaku_camp_v1"));
    assert.deepEqual(JSON.parse(save).answers.experiences.filter(id => ["coffee","bonfire"].includes(id)).sort(), ["bonfire","coffee"]);
    const samples = {};
    for (const mode of compoundOnly ? ["restored","compound"] : ["restored","compound","snapshot"]) {
      await page.evaluate(s => localStorage.setItem("sotojitaku_camp_v1",s), save);
      await page.reload();
      await press(time);
      await press(marker("coffee")); await press(marker("bonfire"));
      if (mode !== "restored") {
        await press(time);
        if (mode === "compound") {
          // Repeat the established placement test's scroll and capture preparation.
          await page.evaluate(() => scrollTo({top:0,behavior:"instant"}));
          await page.waitForFunction(() => [...document.querySelectorAll(".sim-visual .world-frame img")]
            .every(img => img.complete && img.naturalWidth > 0), null, {polling:50});
        } else {
          // Deliberately overlap a full viewport PNG with the gesture as a stress case.
          await page.screenshot();
        }
      }
      await page.waitForFunction(() => window.draws.length === 2 && window.draws.every(e => Number.isFinite(e.ms)));
      samples[mode] = await page.evaluate(() => window.draws.map(e => Math.round(e.ms)));
      if (mode === "compound") samples.dispatch = await page.evaluate(() => window.draws.map(e => +e.dispatch.toFixed(2)));
      assert.equal(await page.locator('.sim-visual [data-inspect="kettle"],.sim-visual [data-inspect="fire_pit"]').count(), 0);
    }
    if (compoundOnly) {
      record({engine,version:browser.version(),width,round,revision,...samples});
      return;
    }
    // Also sample input from a resting scene where the ambient motion is already playing.
    const settled = [];
    for (const id of ["coffee","coffee","bonfire","bonfire"]) {
      await page.waitForTimeout(1000);
      const count = await page.evaluate(() => window.draws.length);
      await press(marker(id));
      await page.waitForFunction(i => Number.isFinite(window.draws[i]?.ms),count);
      settled.push(await page.evaluate(i => Math.round(window.draws[i].ms),count));
    }
    await page.evaluate(() => scrollTo({top:0,behavior:"instant"}));
    await page.waitForTimeout(900);
    assert.equal(await page.locator(".studio-scene").getAttribute("data-motion-quality"), "normal", "Measure full motion");
    const frameMs = await page.evaluate(() => new Promise(resolve => {
      const times = [];
      function frame(t) {
        times.push(t);
        if (t - times[0] < 1500) requestAnimationFrame(frame);
        else resolve(times.slice(1).map((v,i) => +(v-times[i]).toFixed(2)));
      }
      requestAnimationFrame(frame);
    }));
    const assets = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter(e => e.name.includes("/camp/world/")).map(e => [e.name.split("/").pop(),e.encodedBodySize]));
    const row = {engine,version:browser.version(),width,round,revision,...samples,settled,frameMs,assets};
    record(row);
  } finally { await context.close(); }
}

function record(row) {
  results.push(row);
  console.log(row.engine, row.width, row.round, row.revision, row.compound);
  fs.writeFileSync(out + "/" + engine + ".json",JSON.stringify(results) + "\n");
}

try {
  for (const width of widths) {
    for (let i = 0; i < repeats; i++) {
      const order = i % 2 ? [...revisions].reverse() : revisions;
      for (const revision of order) await visit(revision,width,i + 1);
    }
  }
} finally { await browser.close(); }
