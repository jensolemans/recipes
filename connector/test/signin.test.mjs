// The site's sign-in through the Worker: start, Google, back to the
// site with a one-time code, redeem it with the secret for a pass, trade that
// for tokens, sign out one device or all, and who is refused. Run through run.mjs.
const W = 'http://127.0.0.1:8787', O = 'http://localhost:8000';
import crypto from 'crypto';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
const rid = () => crypto.randomBytes(32).toString('base64url');
let fails = 0; const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) fails++; };
const post = (p, b, origin = O) => fetch(W + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(b) });
const sha = (s) => crypto.createHash('sha256').update(s).digest('base64url');
const startUrl = (challenge, origin = O) => `${W}/auth/start?challenge=${challenge}&origin=${encodeURIComponent(origin)}`;

/** Goes through the window: start, Google, callback. Returns what the site's page is given. */
async function signIn(email, secret = rid()) {
  await fetch(`http://localhost:8799/set-email?e=${email}`);
  let r = await fetch(startUrl(sha(secret)), { redirect: 'manual' });
  const g = r.headers.get('location');
  ok(r.status === 302 && g.startsWith('http://localhost:8799/auth'), 'start sends to Google');
  ok(new URL(g).searchParams.get('access_type') === 'offline', 'asks for a refresh token');
  r = await fetch(g, { redirect: 'manual' });
  const callback = r.headers.get('location');
  r = await fetch(callback, { redirect: 'manual' });
  const back = r.headers.get('location') || '';
  const q = new URLSearchParams(back.split('?')[1] || '');
  return { secret, callback, back, code: q.get('code'), challenge: q.get('challenge'), status: r.status, html: await r.text() };
}
async function device(email) {
  const s = await signIn(email);
  return (await (await post('/auth/redeem', { secret: s.secret, code: s.code })).json()).pass;
}
const works = async (pass) => (await post('/auth/token', { pass })).status === 200;

// The Worker's storage, read and changed from outside.
const CONNECTOR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function kv(...args) {
  const p = spawnSync(process.execPath, [path.join(CONNECTOR, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'kv', 'key', ...args,
    '--binding', 'AUTH', '--local', '--persist-to', process.env.KV_STORE], { cwd: CONNECTOR, encoding: 'utf8' });
  if (p.status !== 0) throw new Error(`wrangler kv: ${p.stderr || p.stdout}`);
  return p.stdout;
}
const keys = (prefix) => JSON.parse(kv('list', '--prefix', prefix));
const daysLeft = (k) => (k.expiration - Date.now() / 1000) / 86400;

let s = await signIn('jens.olemans@gmail.com');
ok(s.status === 302 && s.back.startsWith(`${O}/#/signed-in?`), 'the window goes back to the site, the code after the #');
ok(/^[2-9A-HJ-NP-Z]{8}$/.test(s.code) && s.challenge === sha(s.secret), 'with a one-time code, for the sign-in that started');
ok(!/pass|secret/.test(s.back), 'and no pass');
ok(keys('device:').length === 0, 'no pass exists before the code is traded in');
const codes = keys('code:');
ok(codes.length === 1 && daysLeft(codes[0]) * 1440 <= 10, 'the code runs out within 10 minutes');
let r = await post('/auth/redeem', { code: s.code }); ok(r.status === 400, 'the code alone gets nothing');
r = await post('/auth/redeem', { secret: s.secret }); ok(r.status === 400, 'the secret alone gets nothing');
r = await post('/auth/redeem', { secret: rid(), code: s.code }); ok(r.status === 400, 'the code with another secret gets nothing');
r = await post('/auth/redeem', { secret: s.secret, code: s.code === 'ABCDEFGH' ? 'HGFEDCBA' : 'ABCDEFGH' }); ok(r.status === 400, 'a wrong code gets nothing');
r = await post('/auth/redeem', { secret: s.challenge, code: s.code }); ok(r.status === 400, 'the challenge is not the secret');
r = await post('/auth/redeem', { login: s.secret }); ok(r.status === 400, 'the old way of asking gets nothing');
r = await post('/auth/redeem', { secret: s.secret, code: s.code }); const got = await r.json();
ok(r.status === 200 && got.pass && got.email === 'jens.olemans@gmail.com', 'secret and code together get the pass');
ok(r.headers.get('access-control-allow-origin') === O, 'CORS for the site');
r = await post('/auth/redeem', { secret: s.secret, code: s.code }); ok(r.status === 400, 'only once');
r = await fetch(s.callback, { redirect: 'manual' }); ok(r.status === 400, 'the callback works only once');

r = await post('/auth/token', { pass: got.pass }); let t = await r.json();
ok(r.status === 200 && t.access_token?.startsWith('fresh') && t.name === 'Jens Olemans', 'token from pass');
r = await post('/auth/token', { pass: got.pass }); let t2 = await r.json();
ok(t2.access_token !== t.access_token, 'each call gets a fresh token');
r = await post('/auth/token', { pass: rid() }); ok(r.status === 401, 'unknown pass refused');
r = await post('/auth/token', { pass: got.pass }, 'https://evil.example'); ok(!r.headers.get('access-control-allow-origin'), 'no CORS for other sites');
r = await fetch(startUrl(sha(rid()), 'https://evil.example'), { redirect: 'manual' }); ok(r.status === 400, 'start refuses other sites');
r = await fetch(`${W}/auth/start?login=${rid()}&origin=${encodeURIComponent(O)}`, { redirect: 'manual' });
ok(r.status === 400 && (await r.text()).includes('Reload'), 'an old copy of the site is told to reload');

const publishes = () => fetch('http://localhost:8799/publishes').then((x) => x.json());
r = await post('/publish', { pass: rid() }); ok(r.status === 401 && await publishes() === 0, 'publish needs a pass');
r = await post('/publish', { pass: got.pass }); ok((await r.json()).started === true && await publishes() === 1, 'a save on the site starts a publish');

// Passes end when unused, and use keeps them going.
const name = `device:${sha(got.pass)}`;
let k = keys(name)[0];
ok(k && daysLeft(k) > 179 && daysLeft(k) <= 180, 'a pass runs out after 180 days');
const old = JSON.parse(kv('get', name, '--text'));
kv('put', name, JSON.stringify({ ...old, used: Date.now() - 5 * 86400_000 }), '--ttl', String(10 * 86400));
ok(await works(got.pass), 'a pass not used for days still works');
k = keys(name)[0];
ok(daysLeft(k) > 179, 'and using it gives it 180 days again');
kv('put', `pass:${sha('o'.repeat(43))}`, JSON.stringify({ email: 'jens.olemans@gmail.com', name: 'Jens Olemans', created: Date.now() }));
ok(!(await works('o'.repeat(43))), 'passes from before the new handover no longer work');

// Signing out: one device, or all of one account.
const phone = await device('jens.olemans@gmail.com');
const friend = await device('friend@gmail.com');
r = await post('/auth/signout', { pass: got.pass }); ok(r.status === 200, 'sign out');
ok(!(await works(got.pass)), 'pass dead after sign out');
ok(await works(phone), 'other devices stay signed in');
r = await post('/auth/signout', { pass: got.pass, all: true }); ok(r.status === 401, 'a dead pass cannot sign out all devices');
ok(await works(phone), 'and changes nothing');
const tablet = await device('jens.olemans@gmail.com');
const open = await signIn('jens.olemans@gmail.com');
r = await post('/auth/signout', { pass: tablet, all: true }); ok(r.status === 200, 'sign out all devices');
ok(!(await works(tablet)) && !(await works(phone)), 'every device of the account is signed out');
ok(await works(friend), 'other accounts are not');
r = await post('/auth/redeem', { secret: open.secret, code: open.code });
ok(r.status === 400 || !(await works((await r.json()).pass)), 'a sign-in from before then does not count either');
ok(await works(await device('jens.olemans@gmail.com')), 'signing in again works straight away');

s = await signIn('friend@gmail.com');
ok(s.status === 302 && s.code, 'a friend the folder is shared with can sign in');
s = await signIn('reader@gmail.com');
ok(s.status === 403 && !s.code && s.html.includes('Not allowed'), 'view-only sharing is not enough');
s = await signIn('someone.else@gmail.com');
ok(s.status === 403 && !s.code && s.html.includes('Not allowed'), 'other Google accounts refused');
r = await fetch(`${W}/auth/callback?state=${rid()}&code=x`); ok(r.status === 400, 'callback with unknown state refused');
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
