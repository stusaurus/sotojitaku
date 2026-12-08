import assert from 'node:assert/strict';
import {chromium, webkit} from 'playwright';

const base = new URL('camp/?test=1#products', process.env.CAMP_BASE || 'http://127.0.0.1:4173/');
const catalog = await (await fetch(new URL('../data/products.json', base))).json();

for (const engine of [chromium, webkit]) {
  const browser = await engine.launch();
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}, locale:'ja-JP', reducedMotion:'reduce'});
    // Exercise a real catalog at the instant it was published, without requiring live sellers.
    await page.clock.setFixedTime(new Date(catalog.updatedAt));
    await page.route('https://**/*', route => route.abort());
    let catalogRequests = 0;
    page.on('request', request => {
      if (new URL(request.url()).pathname.endsWith('/data/products.json')) catalogRequests++;
    });
    const home = new URL(base);
    home.hash = 'home';
    await page.goto(home.href);
    await page.locator('#main [data-start]').first().waitFor();
    await page.locator('[data-nav="store"]').click();
    assert.equal(catalogRequests, 0);
    await page.locator('[data-dept="stay"]').click();
    const label = page.locator('.shop-conditions strong');
    assert.equal(await label.textContent(), '表示例の条件');
    assert.equal(catalogRequests, 1);
    const pick = page.locator('[data-select-product]').first();
    await pick.click();
    assert.equal(await page.evaluate(() => window.dataLayer.filter(x => x[1] === 'product_select').at(-1)[2].planned_buy), 0);
    await page.locator('#main [data-go="shopping"]').click();
    assert.equal(await page.locator('#main h1').innerText(), '保存した候補');
    await page.locator('.shopping-item [data-product]').click();
    await page.reload();
    assert.equal(await pick.getAttribute('aria-pressed'),'true');
    assert.equal(await label.textContent(),'表示例の条件');
    await page.locator('[data-shop-questions]').click();
    await page.locator('[data-answer="couple"]').click();
    await page.locator('[data-next]').click();
    await page.goBack();
    assert.equal(await label.textContent(),'入力途中の条件');
    await page.locator('[data-shop-questions]').click();
    assert.match(await page.locator('.progress').innerText(),/02/);
    for (let step=1; step<7; step++) await page.locator('[data-next]').click();
    await page.locator('#main [data-go="owned"]').click();
    await page.locator('.prep-stops [data-go="cooking"]').click();
    await page.locator('[data-meal="breakfast"]').click();
    await page.locator('[data-recipe="hot_sandwich"]').click();
    await page.locator('[data-kitchen-gear="hot_sandwich_maker"]').click();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.status),'hot_sandwich_maker');
    await page.locator('[data-product="tent"]').click();
    assert.equal(await label.textContent(),'あなたのプラン');
    assert.match(await page.locator('.shop-heading').innerText(),/12:00/);
    console.log(engine.name(), 'guest shortlist, partial resume, seven answers and meal equipment passed');
  } finally {
    await browser.close();
  }
}
