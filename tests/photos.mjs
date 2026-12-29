// Step photos: on the recipe page, in cook mode and full screen, adding and
// removing them, and following their step through edits, moves and deletes.
import { t, ok, until2, watch, shotsOn, newPage as anyPage, signedIn, files, byName, fakeConfig, PNG } from './lib.mjs';

const GOBI = '05%20Mains/Curry/aloo_gobi';
// A wait that fails says so soon: nothing here takes long.
const brisk = (page) => { page.setDefaultTimeout(8000); return page; };
const newPage = async (opts) => brisk(await anyPage(opts));
const loaded = (page, sel) => until2(page, () => page.$eval(sel, (i) => i.complete && i.naturalWidth > 1));

export default async function () {
  const { BASE } = t;
  const curry = byName(byName('ROOT', '05 Mains').id, 'Curry').id;
  const names = () => [...files.values()].filter((f) => !f.trashed && /^(aloo|gobi_test).*\.jpg$/.test(f.name)).map((f) => f.name).sort().join(' ');

  // which step an old step became
  {
    const page = await newPage();
    await page.goto(`${BASE}/#/`);
    const r = await page.evaluate(async () => {
      const { followSteps, stepPhotoFiles } = await import('./js/photos.js');
      const list = (secs) => { let flat = 0; return secs.flatMap((x, i) => x.map((text, k) => ({ s: i + 1, n: k + 1, flat: ++flat, section: '', text }))); };
      const run = (keys, a, b) => {
        const { keep, lost } = followSteps({ stepPhotos: Object.fromEntries(keys.map((k) => [k, {}])) }, list(a), list(b));
        return `${keep.map((k) => k.join('>')).join(' ')}|${lost.map((l) => l.key).join(' ')}`;
      };
      const A = 'Chop the onion very finely', B = 'Fold the dough in thirds', C = 'Bake until golden brown';
      return {
        same: run(['2'], [[A, B, C]], [[A, B, C]]),
        inserted: run(['1.2', '3'], [[A, B, C]], [[A, 'Rest an hour', B, C]]),
        swapped: run(['1.1', '1.2'], [[A, B]], [[B, A]]),
        reworded: run(['1.2'], [[A, B, C]], [[C, A, 'Fold the dough neatly in thirds']]),
        rewritten: run(['1.2'], [[A, B, C]], [[A, 'Something else entirely', C]]),
        gone: run(['1.2'], [[A, B, C]], [[A, C]]),
        section: run(['1.3'], [[A, B, C]], [[A], [B, C]]),
        loose: run(['1.9'], [[A, B]], [[A, B, C]]),
        files: Object.keys(stepPhotoFiles(new Map([['x/a.cook', 1], ['x/a.jpg', 1], ['x/a.2.png', 1], ['x/a.1.3.JPG', 1], ['x/a.0.jpg', 1], ['x/b.2.jpg', 1]])).get('x/a')).sort().join(' '),
      };
    });
    ok(r.same === '2>2|', `an unchanged recipe keeps its names (${r.same})`);
    ok(r.inserted === '1.2>1.3 3>1.4|', `a new step moves the photos after it (${r.inserted})`);
    ok(r.swapped === '1.1>1.2 1.2>1.1|', `swapped steps swap photos (${r.swapped})`);
    ok(r.reworded === '1.2>1.3|', `a reworded step that moved keeps its photo (${r.reworded})`);
    ok(r.rewritten === '1.2>1.2|', `a step rewritten in place keeps its photo (${r.rewritten})`);
    ok(r.gone === '|1.2', `a step that is gone gives its photo up (${r.gone})`);
    ok(r.section === '1.3>2.2|', `a new section counts (${r.section})`);
    ok(r.loose === '1.9>1.9|', `a photo of no step is left alone (${r.loose})`);
    ok(r.files === '1.3 2', `only names from 1 next to the recipe count (${r.files})`);
    await page.close();
  }

  // as a friend sees them
  {
    const page = await newPage();
    await page.goto(`${BASE}/#/r/${GOBI}`);
    await page.waitForSelector('.step-photo');
    ok(await page.$$eval('.step', (els) => els.findIndex((li) => li.querySelector('.step-photo'))) === 3 && await page.locator('.step-photo').count() === 1, 'aloo_gobi.2.1.jpg is on step 1 of section 2');
    await page.locator('.step-photo').scrollIntoViewIfNeeded();
    ok(await loaded(page, '.step-photo img'), 'and loads');
    const box = () => page.$eval('.step:has(.step-photo)', (li) => { const p = li.querySelector('p').getBoundingClientRect(), b = li.querySelector('.step-photo').getBoundingClientRect(); return { beside: b.left >= p.right, under: b.top >= p.bottom }; });
    ok((await box()).beside, 'beside the step on a laptop');

    await page.click('.step-photo');
    await page.waitForSelector('#viewer[open]');
    ok(await page.$eval('.step:has(.step-photo)', (li) => !li.classList.contains('is-done')), 'opening the photo does not tick the step');
    ok(await page.$eval('#viewer img', (i) => getComputedStyle(i).objectFit === 'contain'), 'full screen shows the whole photo');
    await page.mouse.click(400, 400);
    ok(await page.$eval('#viewer', (d) => d.classList.contains('is-zoomed')), 'a click zooms in');
    await page.waitForTimeout(300);
    const at = () => page.$eval('#viewer img', (i) => i.getBoundingClientRect().left);
    const before = await at();
    await page.mouse.move(600, 400); await page.mouse.down(); await page.mouse.move(500, 380, { steps: 4 }); await page.mouse.up();
    ok(Math.abs((await at()) - before + 100) < 3 && await page.$eval('#viewer', (d) => d.classList.contains('is-zoomed')), 'dragging moves it and stays zoomed');
    await page.keyboard.press('Escape');
    ok(await until2(page, () => page.$eval('#viewer', (d) => !d.open)), 'Escape closes it');

    await page.goto(`${BASE}/#/r/05%20Mains/Pasta/lasagna`);
    await page.waitForSelector('.recipe[data-path$="lasagna"] .step-photo');
    ok(await page.$$eval('.step', (els) => els.findIndex((li) => li.querySelector('.step-photo'))) === 1, 'the short name lasagna.2.jpg is on step 2');
    await page.setViewportSize({ width: 390, height: 844 });
    ok((await box()).under, 'under the step on a phone');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the phone');

    // cook mode
    await page.goto(`${BASE}/#/cook/${GOBI}?step=4`);
    await page.waitForSelector('.cook-card .step-photo');
    ok(await page.evaluate(() => document.querySelector('.cook-card .step-photo').getBoundingClientRect().bottom <= document.querySelector('.cook-text').getBoundingClientRect().top), 'cook mode shows the photo above the words on a phone');
    ok(await loaded(page, '.cook-card .step-photo img'), 'and it loads');
    await page.click('.cook-card .step-photo');
    await page.waitForSelector('#viewer[open]');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Escape');
    ok(await until2(page, () => page.$eval('#viewer', (d) => !d.open)) && (await page.textContent('.cook-where')).startsWith('4 of '), 'keys in the photo do not move cook mode, closing is back at the same step');
    await page.setViewportSize({ width: 1280, height: 800 });
    ok(await page.evaluate(() => document.querySelector('.cook-card .step-photo').getBoundingClientRect().left >= document.querySelector('.cook-text').getBoundingClientRect().right), 'and beside them on a laptop');
    await page.click('#cook-mode');
    await page.waitForSelector('.cook-flow .step-photo');
    ok(await page.$eval('.cf-step.is-now', (li) => li.dataset.at === '4' && Boolean(li.querySelector('.step-photo'))), 'all steps shows it too');
    await page.close();
  }

  // pinch and double tap
  {
    const page = await newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.goto(`${BASE}/#/cook/${GOBI}?step=4`);
    await page.waitForSelector('.cook-card .step-photo img');
    await page.tap('.cook-card .step-photo');
    await page.waitForSelector('#viewer[open]');
    const zoomed = () => page.$eval('#viewer', (d) => d.classList.contains('is-zoomed'));
    await page.touchscreen.tap(200, 400);
    ok(!(await zoomed()), 'one tap does not zoom on a phone');
    await page.touchscreen.tap(200, 400);
    ok(await until2(page, zoomed), 'a double tap does');
    await page.tap('.viewer-x');
    ok(await until2(page, () => page.$eval('#viewer', (d) => !d.open)), 'the cross closes it');
    await page.tap('.cook-card .step-photo');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    await touch('touchStart', [[180, 400], [220, 400]]);
    await touch('touchMove', [[140, 400], [260, 400]]);
    await touch('touchMove', [[100, 400], [300, 400]]);
    await touch('touchEnd', []);
    ok(await until2(page, zoomed), 'pinching zooms in');
    await page.close();
  }

  // signed in: add, replace, remove; edits, renames and deletes take them along
  {
    const ctx = await signedIn();
    await ctx.route('**/data/recipes.json', (r) => fakeConfig(r, { authUrl: 'https://connector.example.test' }));
    // With a connector, Edit asks how. The seeded sign-in is enough here.
    await ctx.route('https://connector.example.test/**', (r) => r.fulfill({ status: 200, body: 'ok' }));
    const page = brisk(await ctx.newPage());
    watch(page);
    // A photo put there by the Cooklang app since the last build.
    const fresh = byName(curry, 'aloo_gobi.2.1.jpg');
    const other = byName(byName(byName('ROOT', '05 Mains').id, 'Pasta').id, 'lasagna.2.jpg');
    files.set('app1', { ...fresh, id: 'app1', name: 'aloo_gobi.1.3.jpg', content: other.content });
    await page.goto(`${BASE}/#/r/${GOBI}`);
    await page.waitForSelector('#edit-btn', { timeout: 15000 });
    ok(await until2(page, async () => (await page.locator('.step-photo img').count()) === 2), 'a photo added by another app shows live from Drive');

    // On phones Edit is under the ⋯ menu.
    const open = async () => { await page.$eval('#edit-btn', (b) => b.click()); await page.click('#choose [data-pick="steps"]'); await page.waitForSelector('#steps[open]'); };
    await open();
    ok((await page.textContent('.stepset-list')).includes('for 3 minutes, then drain'), 'with the times in the text');
    ok(await page.locator('.stepset-slot.has-photo').count() === 2 && await page.locator('#steps h3').count() === 2, 'Step photos lists the steps by section, with their photos');
    await shotsOn(page)('step-photos');
    await page.click('#steps .item-x');
    await page.setViewportSize({ width: 390, height: 844 });
    await open();
    ok(await until2(page, () => page.$eval('#steps', (d) => d.scrollWidth <= d.clientWidth && Math.round(d.getBoundingClientRect().bottom) === innerHeight)), 'it fits a phone, as a sheet from the bottom');
    await page.waitForTimeout(300);
    await shotsOn(page)('step-photos-phone');
    await page.click('#steps .item-x');
    await page.setViewportSize({ width: 1280, height: 900 });
    await open();
    await page.click('.stepset-slot[data-i="0"]');
    ok(await page.locator('#choose [data-photo="remove"]').count() === 0, 'a step without a photo has none to remove');
    await page.setInputFiles('#pc-file', { name: 'a.png', mimeType: 'image/png', buffer: PNG });
    ok(await until2(page, () => page.$('.stepset-slot[data-i="0"].has-photo:not(.is-saving)')), 'a picked photo shows in its frame');
    const added = byName(curry, 'aloo_gobi.1.1.jpg');
    ok(added?.content[0] === 0xff && added.content[1] === 0xd8, 'and is saved as aloo_gobi.1.1.jpg');
    await page.click('.stepset-slot[data-i="2"]');
    await page.click('#choose [data-photo="remove"]');
    ok(await until2(page, () => page.$('.stepset-slot[data-i="2"]:not(.has-photo)')) && files.get('app1').trashed, 'Remove photo moves it to the trash');
    await page.click('#steps .item-x');
    ok(await until2(page, async () => (await page.$$eval('.step', (els) => els.map((li) => (li.querySelector('.step-photo') ? 1 : 0)).join('').slice(0, 4))) === '1001'), 'the recipe page shows the change');

    const edit = async (fn) => {
      await page.goto(`${BASE}/#/edit/${GOBI}`);
      await page.waitForSelector('#src');
      await page.fill('#src', fn(await page.inputValue('#src')));
      await page.click('#save');
    };
    await edit((s) => s.replace('Cut the @cauliflower', 'Put on an apron.\n\nCut the @cauliflower').replace('Heat @oil{2%tbsp}', 'Set out the spices.\n\nHeat @oil{3%tbsp}'));
    await page.waitForSelector('.recipe');
    ok(names() === 'aloo_gobi.1.2.jpg aloo_gobi.2.2.jpg', `new steps move the photos along (${names()})`);
    ok(byName(curry, 'aloo_gobi.2.2.jpg')?.id === fresh.id, 'each still with its own step');

    await edit((s) => s.replace(/Cut the @cauliflower.*\n\n/, ''));
    await page.waitForSelector('#modal[open]');
    ok((await page.textContent('#modal')).includes('A step with a photo is gone'), 'taking out a step with a photo asks first');
    await page.click('#modal button:has-text("Keep editing")');
    ok(names().includes('1.2') && await page.isVisible('#src'), 'Keep editing changes nothing');
    await page.click('#save');
    await page.click('#modal button:has-text("Save")');
    await page.waitForSelector('.recipe');
    ok(names() === 'aloo_gobi.2.2.jpg', `saving moves that photo to the trash (${names()})`);

    await page.goto(`${BASE}/#/edit/${GOBI}`);
    await page.waitForSelector('#src');
    await page.selectOption('#folder', '06 Sides');
    await page.fill('#file', 'gobi_test');
    await page.click('#save');
    await page.waitForSelector('.recipe[data-path="06 Sides/gobi_test"] .step-photo img');
    ok(Boolean(byName(byName('ROOT', '06 Sides').id, 'gobi_test.2.2.jpg')), 'moving and renaming a recipe takes its step photos along');
    await page.goto(`${BASE}/#/edit/06%20Sides/gobi_test`);
    await page.click('#del');
    await page.click('#modal button:has-text("Move to trash")');
    await page.waitForSelector('.home');
    ok(names() === '', 'deleting it moves them to the trash too');
    await ctx.close();
  }
}
