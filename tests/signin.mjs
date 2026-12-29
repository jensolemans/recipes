// Signing in: the one-hour Google sign-in that renews in place, and signed
// in for good through the recipes Worker (with Ask Claude for New and Edit).
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { t, ok, until2, untilOn, watch, newPage, signedIn, files, byName, driveRoute, fakeGis, fakeConfig, recipesJson, hashPath, PNG } from './lib.mjs';

export default async function () {
  const { BASE, RECIPES, browser } = t;
  const crepesFolder = byName('ROOT', '01 Breakfast').id;

  // 6. sign-in survives closing the tab, and renews in place when the hour ends
  {
    const ctx = await signedIn({ viewport: { width: 390, height: 844 } }, { once: true });
    const first = await ctx.newPage();
    await first.goto(`${BASE}/#/`);
    await first.waitForSelector('a[href="#/new"]', { timeout: 15000 });
    await first.close();

    const page = await ctx.newPage();
    watch(page);
    await page.goto(`${BASE}/#/edit/01%20Breakfast/crepes`);
    await page.waitForSelector('#src', { timeout: 15000 });
    ok(await page.isVisible('a[href="#/new"]'), 'sign-in survives closing the tab');

    // Let the hour run out while editing.
    await page.fill('#src', (await page.inputValue('#src')) + '\n> Saved after renewing\n');
    const expire = () => page.evaluate(async () => {
      const d = await import(new URL('js/drive.js', location.href).href);
      d.user().expires = Date.now() - 1;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expire();
    await page.waitForSelector('#signin:has-text("Renew sign-in")');
    ok((await page.textContent('#toast')).includes('changes are kept'), 'says the sign-in ran out and the changes are kept');
    ok((await page.inputValue('#src')).includes('Saved after renewing'), 'editor stays open with the changes');

    await page.click('#save');
    await page.waitForSelector('.recipe', { timeout: 8000 });
    ok(await page.evaluate(() => window.__gis.calls) === 1, 'Save renews the sign-in with one Google window');
    ok(await page.evaluate(() => window.__gis.prompt) === '', 'renewal skips the account picker');
    ok(byName(crepesFolder, 'crepes.cook').content.toString().includes('Saved after renewing'), 'save after renewing reaches Drive');

    await expire();
    await page.click('#signin:has-text("Renew sign-in")');
    await page.waitForSelector('summary.avatar');
    ok(page.url().includes('#/r/'), 'Renew sign-in keeps you on the same page');
    await ctx.close();
  }

  // 10. signed in for good through the recipes Worker
  {
    const AUTH = 'https://auth.test';
    const worker = { tokens: 0, redeems: [], signouts: [], publishes: 0, pass: 'p'.repeat(43), sameStorage: true };
    const CODE = 'K7QM2XPA';
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await ctx.route('https://www.googleapis.com/**', driveRoute);
    await ctx.route('https://accounts.google.com/gsi/client', fakeGis);
    await ctx.route('**/data/recipes.json', async (route) => {
      const res = await route.fetch();
      const data = await res.json();
      data.config = { ...data.config, folderId: 'ROOT', clientId: 'test-client', authUrl: AUTH };
      return route.fulfill({ response: res, json: data });
    });
    await ctx.route(`${AUTH}/**`, (route) => {
      const p = new URL(route.request().url()).pathname;
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(body) });
      // Straight back to the site, as the Worker does after Google. Without
      // shared storage the window does not know this sign-in.
      if (p === '/auth/start') {
        const challenge = worker.sameStorage ? new URL(route.request().url()).searchParams.get('challenge') : 'x'.repeat(43);
        return route.fulfill({ status: 200, contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(`${BASE}/#/signed-in?code=${CODE}&challenge=${challenge}`)})</script>` });
      }
      if (p === '/auth/redeem') {
        const asked = route.request().postDataJSON();
        worker.redeems.push(asked);
        return asked.code === CODE ? json({ pass: worker.pass, email: 'jens@example.com', name: 'Jens Olemans' }) : json({ error: 'code' }, 400);
      }
      if (p === '/auth/token') return json({ access_token: `w${++worker.tokens}`, expires_in: 3600, email: 'jens@example.com', name: 'Jens Olemans' });
      if (p === '/publish') { worker.publishes++; return json({ started: true }); }
      if (p === '/auth/signout') { worker.signouts.push(route.request().postDataJSON()); return worker.failSignout ? json({ error: 'server' }, 500) : json({ ok: true }); }
      return route.fulfill({ status: 404 });
    });
    const page = await ctx.newPage();
    watch(page);
    await page.goto(`${BASE}/#/`);
    await page.waitForSelector('#signin');
    let started = '';
    ctx.on('request', (q) => { if (q.url().startsWith(`${AUTH}/auth/start?`)) started = q.url(); });
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#signin')]);
    await page.waitForSelector('.btn-new', { timeout: 10000 });
    ok(await page.evaluate(() => localStorage.getItem('recipes.pass')) === worker.pass, 'signed in through the Worker, pass kept on this device');
    ok(worker.tokens === 1, 'one token after sign-in');
    ok(worker.redeems.length === 1, 'asks for the pass once, when the code is there');
    const hash = crypto.createHash('sha256').update(worker.redeems[0].secret).digest('base64url');
    ok(started.includes(`challenge=${hash}&`) && !started.includes(worker.redeems[0].secret), 'the window gets the hash of the secret, never the secret');
    ok(await until2(page, () => popup.isClosed()), 'the sign-in window closes');
    ok(await page.evaluate(() => !localStorage.getItem('recipes.signin') && !document.querySelector('dialog[open]')), 'nothing of the sign-in is left behind');

    // The hour runs out while the page is closed: it comes back signed in, no window.
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('recipes.session'));
      localStorage.setItem('recipes.session', JSON.stringify({ ...s, expires: Date.now() - 1000 }));
    });
    await page.reload();
    await page.waitForSelector('.btn-new', { timeout: 10000 });
    ok(worker.tokens === 2 && !(await page.$('#signin')), 'an hour later it renews quietly, no Renew sign-in');

    // With the connector, New and Edit ask how: Claude with the request typed in, or the editor.
    await page.click('.btn-new');
    await page.waitForSelector('#choose[open]');
    const newHref = await page.getAttribute('#choose [data-pick="claude"]', 'href');
    ok(newHref.startsWith('https://claude.ai/new?q=') && await page.getAttribute('#choose [data-pick="claude"]', 'target') === '_blank', 'New offers Claude in a new tab');
    ok(await page.$('#choose a[href="#/new"]'), 'New offers a blank recipe in the editor');
    await page.keyboard.press('Escape');
    await page.click('a.card');
    // Edit is in the row, or under ⋯ when the row is too narrow for it.
    // The row fits itself just after it is drawn, and is drawn again once Drive is read.
    const clickEdit = async () => {
      await page.waitForSelector('#add-list', { state: 'attached' });
      await page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
      if (await page.isVisible('#edit-btn')) await page.click('#edit-btn');
      else { await page.click('.recipe-more summary'); await page.click('.recipe-more [data-for="edit-btn"]'); }
    };
    await page.waitForSelector('#edit-btn', { state: 'attached' });
    const recipePath = decodeURIComponent(await page.evaluate(() => location.hash)).replace(/^#\/r\//, '').replace(/\?.*$/, '');
    await clickEdit();
    await page.waitForSelector('#choose[open]');
    const gap = await page.evaluate(() => document.querySelector('#choose').getBoundingClientRect().top - document.querySelector('#action-btns').getBoundingClientRect().bottom);
    ok(Math.abs(gap) < 24, `the Edit popup opens by the buttons, also from under ⋯ (${Math.round(gap)}px)`);
    ok(decodeURIComponent(await page.getAttribute('#choose [data-pick="claude"]', 'href')) === `https://claude.ai/new?q=Change my recipe ${recipePath}.cook: `, 'Edit offers Claude with the recipe path');
    // Change photo asks where the photo is in the same popup.
    await page.click('#choose [data-pick="photo"]');
    await page.waitForSelector('#choose[open] [data-photo="file"]');
    ok(await page.locator('#choose [data-photo] svg').count() === 3, 'Change photo offers three ways, each with an icon');
    await page.waitForTimeout(200);
    ok(await page.isVisible('#choose [data-photo="file"]'), 'and stays open');
    await page.click('#choose [data-photo="link"]');
    await page.waitForSelector('#modal[open] #ask-text');
    await page.click('#modal [value="cancel"]');
    await clickEdit();
    await page.click('#choose [data-pick="photo"]');
    await page.setInputFiles('#pc-file', { name: 'dish.png', mimeType: 'image/png', buffer: PNG });
    ok(await until2(page, () => page.textContent('#toast').then((s) => s.includes('Photo saved'))), 'a picked photo is saved to Drive');
    ok(await until2(page, () => worker.publishes === 1), 'and a publish starts, so friends see it soon');
    await page.waitForSelector('#edit-btn', { state: 'attached' });
    ok(decodeURIComponent(await page.getAttribute('.cooked a', 'href')).includes(`I just cooked my recipe ${recipePath}.cook.`), 'the end of the method asks what to change after cooking');

    // Finishing cook mode asks what to improve, with Just finish first.
    await page.goto(`${BASE}/#/cook/${recipePath.split('/').map(encodeURIComponent).join('/')}?step=999`);
    await page.waitForSelector('#cook-next');
    await page.click('#cook-next');
    await page.waitForSelector('#choose[open]');
    ok((await page.textContent('#choose .choose-opt.is-main')).includes('Just finish') && await page.$('#choose [data-pick="claude"]'), 'Finish asks how it went, Just finish first');
    await page.click('#choose [data-pick="done"]');
    await page.waitForFunction(() => location.hash.startsWith('#/r/'));
    ok(!(await page.isVisible('#choose')), 'Just finish goes back to the recipe');
    await page.waitForSelector('#edit-btn', { state: 'attached' });
    await page.context().setOffline(true);
    await clickEdit();
    await page.waitForSelector('#choose[open]');
    ok((await page.textContent('#choose .is-off')).includes("You're offline") && !(await page.$('#choose [data-pick="claude"]')), 'offline, Edit says why Claude is out');
    await page.click(`#choose a[href="#/edit/${recipePath.split('/').map(encodeURIComponent).join('/')}"]`);
    await page.waitForSelector('.editor');
    ok(!(await page.isVisible('#choose')), 'Edit the file opens the editor');
    await page.context().setOffline(false);
    await page.goto(`${BASE}/#/`);
    await page.waitForSelector('.btn-new', { timeout: 10000 });
    const pages = ctx.pages().length;
    await page.click('summary.avatar');
    await page.click('[data-action="signout"]');
    await page.waitForSelector('#signin');
    ok(worker.signouts.length === 1 && !worker.signouts[0].all && await page.evaluate(() => !localStorage.getItem('recipes.pass')), 'sign out forgets the pass on this device only');
    ok(ctx.pages().length === pages, 'no extra sign-in windows');

    // A home-screen app whose window has storage of its own: type the code.
    worker.sameStorage = false;
    worker.redeems.length = 0;
    await page.evaluate(() => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('standalone') ? { ...m(q), matches: true } : m(q)); });
    const [win] = await Promise.all([page.waitForEvent('popup'), page.click('#signin')]);
    await win.waitForSelector('.signin-code');
    ok((await win.textContent('.signin-code')) === 'K7QM-2XPA' && win.url().endsWith('#/'), 'a window that does not know the sign-in shows the code, and keeps it out of the history');
    ok(worker.redeems.length === 0 && await win.evaluate(() => !localStorage.getItem('recipes.pass')), 'and gets no pass itself');
    await page.waitForSelector('#signin-code');
    await page.fill('#signin-code', 'K7QM');
    await page.keyboard.press('Enter');
    ok((await page.textContent('.modal-error')).includes('8 letters'), 'a short code is explained');
    await page.fill('#signin-code', 'AAAA-AAAA');
    await page.keyboard.press('Enter');
    ok(await until2(page, () => page.textContent('.modal-error').then((s) => s.includes('not right'))), 'a wrong code can be tried again');
    await page.fill('#signin-code', 'k7qm 2xpa');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.btn-new', { timeout: 10000 });
    ok(!(await page.isVisible('#modal')) && await page.evaluate(() => localStorage.getItem('recipes.pass')) === worker.pass, 'typing the code signs in');

    // All devices: asks first, and only signs out here when it worked.
    const all = async () => { await page.click('summary.avatar'); await page.click('[data-action="signout-all"]'); await page.waitForSelector('#modal[open]'); };
    worker.signouts.length = 0;
    await all();
    await page.click('#modal button:has-text("Cancel")');
    ok(worker.signouts.length === 0, 'Sign out all devices asks first');
    worker.failSignout = true;
    await all();
    await page.click('#modal button:has-text("Sign out all")');
    ok(await until2(page, () => page.textContent('#toast').then((s) => s.includes('nothing was signed out'))) && await page.isVisible('summary.avatar'), 'says so when it did not work, and stays signed in');
    worker.failSignout = false;
    await all();
    await page.click('#modal button:has-text("Sign out all")');
    await page.waitForSelector('#signin');
    ok(worker.signouts.at(-1).all === true && await page.evaluate(() => !localStorage.getItem('recipes.pass')), 'signs out all devices, this one too');

    // Cancelling the wait puts everything back.
    await page.evaluate(() => { const m = window.matchMedia.bind(window); window.matchMedia = (q) => (q.includes('standalone') ? { ...m(q), matches: true } : m(q)); });
    await page.click('#signin');
    await page.click('#signin-cancel');
    ok(await until2(page, () => page.evaluate(() => !localStorage.getItem('recipes.signin'))) && await page.isVisible('#signin'), 'a cancelled sign-in can start again');
    await ctx.close();
  }
}
