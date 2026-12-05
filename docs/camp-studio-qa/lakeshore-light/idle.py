"""Measure a completed plan with both lights on. Run with Python Playwright and psutil."""
import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import urljoin

import psutil
from playwright.sync_api import sync_playwright

# Use a real v1 export of localStorage["sotojitaku_camp_v1"] from the browser run.
plan = Path(sys.argv[1]).read_text()
assert json.loads(plan)["version"] == 1
origins = {"before": os.environ["PLACEMENT_BASELINE"], "after": os.environ["CAMP_BASE"]}
out = Path(os.environ.get("PROOF_DIR", "browser-proof/lakeshore-light"))
out.mkdir(parents=True, exist_ok=True)

def cpu_time():
    total = 0
    for process in psutil.Process().children(recursive=True):
        try:
            sample = process.cpu_times()
            total += sample.user + sample.system
        except psutil.NoSuchProcess:
            continue
    return total

def measure():
    # The sample itself issues no browser commands or animation frame callbacks.
    start = cpu_time()
    wall = time.monotonic()
    time.sleep(1.8)
    return round(1000 * (cpu_time() - start) / (time.monotonic() - wall))

results = []
with sync_playwright() as pw:
    for engine, binary in [("chromium", "CHROME_BINARY"), ("webkit", "WEBKIT_BINARY")]:
        browser = getattr(pw, engine).launch(executable_path=os.getenv(binary))
        for width in [390, 1440]:
            order = ["before", "after"] if width == 390 else ["after", "before"]
            for revision in order:
                ctx = browser.new_context(viewport={"width":width,"height":844 if width == 390 else 900},
                                          has_touch=width == 390, reduced_motion="no-preference", locale="ja-JP")
                ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origins[revision])
                          else route.abort())
                ctx.add_init_script('if(location.protocol.startsWith("http"))localStorage.setItem("sotojitaku_camp_v1",'
                                    + json.dumps(plan) + ')')
                page = ctx.new_page()
                page.goto(urljoin(origins[revision], "camp/?test=1#complete"))
                frame = page.locator(".finished-world .world-frame")
                page.locator('[data-scene-preview="night"]').click()
                page.evaluate('scrollTo({top:0,behavior:"instant"})')
                frame.locator("img").evaluate_all("(imgs)=>Promise.all(imgs.map(i=>i.decode()))")
                assert frame.get_attribute("data-fire-glow") == frame.get_attribute("data-lantern-glow") == "true"
                active = lambda: frame.evaluate("""el => el.getAnimations({subtree:true})
                    .filter(a => a.playState === 'running').map(a => a.animationName || a.id)""")
                page.wait_for_timeout(2700)
                assert active() == ["shore-clock"]
                cpu = {"visible":[measure() for _ in range(3)]}
                page.evaluate('scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"})')
                page.wait_for_function("""document.querySelector('.world-frame').getBoundingClientRect().bottom < 0 &&
                    document.querySelector('.studio-scene').dataset.inView === 'false'""")
                page.wait_for_timeout(750)
                assert active() == []
                cpu["offscreen"] = [measure() for _ in range(2)]
                frame.scroll_into_view_if_needed()
                page.emulate_media(reduced_motion="reduce")
                page.wait_for_timeout(1050)
                assert active() == []
                cpu["reduced"] = [measure() for _ in range(2)]
                a = frame.screenshot()
                page.wait_for_timeout(550)
                assert frame.screenshot() == a
                results.append({"engine":engine,"version":browser.version,"width":width,"revision":revision,
                                "cpuMsPerSecond":cpu,"stillFramesIdentical":True})
                (out/"idle.json").write_text(json.dumps(results, indent=2) + "\n")
                print(engine, width, revision, cpu, flush=True)
                ctx.close()
        browser.close()
