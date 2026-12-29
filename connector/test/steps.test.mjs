// Checks that src/steps.js counts steps the way the site does, with the
// official Cooklang parser: on awkward made-up recipes and on every recipe in
// a folder. Usage: node steps.test.mjs [folder], default the fixture recipes.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { stepsOf } from '../src/steps.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VENDOR = path.join(ROOT, 'app', 'vendor', 'cooklang');
// The parser is an ES module the browser loads as is; Node needs a hint for .js.
const js = fs.readFileSync(path.join(VENDOR, 'cooklang_wasm_bg.js'), 'utf8');
const bg = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const { instance } = await WebAssembly.instantiate(fs.readFileSync(path.join(VENDOR, 'cooklang_wasm_bg.wasm')), { './cooklang_wasm_bg.js': bg });
bg.__wbg_set_wasm(instance.exports);
const parser = new bg.Parser();
parser.load_units = false;

const site = (src) => parser.parse(src, 1).recipe.sections.flatMap((sec, i) => sec.content.filter((c) => c.type !== 'text').map((c) => `${i + 1}.${c.value.number}`)).join(' ');
const ours = (src) => stepsOf(src).map((x) => `${x.s}.${x.n}`).join(' ');

let fails = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}${c ? '' : ` ${extra}`}`); if (!c) fails++; };
const FM = '---\ntitle: X\n---\n\n';
const cases = {
  'plain steps': 'One.\n\nTwo\nstill two.\n\n\nThree.\n',
  'no frontmatter blank line': 'One.\n\nTwo.',
  'sections': 'One.\n\n== A ==\n\nTwo.\n\n= B\n\nThree.\n\nFour.\n',
  'heading first': '== A ==\n\nOne.\n\n== B ==\nTwo.\n== C ==\nThree.\n',
  'empty section': '== A ==\n\n== B ==\n\nOne.\n',
  'notes': '> Tip first.\n\nOne.\n\n> Tip\n> more.\n\nTwo.\n\n== A ==\n\nThree.\n',
  'note before a heading': '> Tip.\n\n== A ==\n\nOne.\n',
  'line comment between': 'One.\n\n-- only a comment\n\nTwo. -- after\n',
  'line comment inside a step': 'One\n-- comment\nstill one.\n\nTwo.\n',
  'comment after half a step': 'One -- comment\nstill one.\n\nTwo.\n',
  'block comment on its own line': 'One\n[- x -]\nstill one?\n\nTwo.\n',
  'block comment over lines in a step': 'One [- x\n\ny -] still one.\n\nTwo.\n',
  'block comment': 'One.\n\n[- gone\n\ngone too -]\n\nTwo [- x -] more.\n',
  'step after a note line': '> Tip\nOne.\n\nTwo.\n',
  'note after a step line': 'One\n> Tip\n\nTwo.\n',
  'spaces only between': 'One.\n   \nTwo.\n',
  'comment before a heading': '-- note to self\n== A ==\n\nOne.\n',
};
for (const [name, body] of Object.entries(cases)) ok(site(FM + body) === ours(FM + body), name, `site "${site(FM + body)}" ours "${ours(FM + body)}"`);
ok(site('One.\n\nTwo.') === ours('One.\n\nTwo.'), 'no frontmatter');
ok(site((FM + cases.sections).replace(/\n/g, '\r\n')) === ours((FM + cases.sections).replace(/\n/g, '\r\n')), 'Windows line endings');
ok(stepsOf('Heat @olive oil{2%tbsp}(good) in a #pan{} for ~{3%minutes}, add @./sauces/pesto{1} and @salt.')[0].text === 'Heat olive oil in a pan for 3 minutes, add pesto and salt.', 'plain text of a step', stepsOf('Heat @olive oil{2%tbsp}(good) in a #pan{} for ~{3%minutes}, add @./sauces/pesto{1} and @salt.')[0].text);

const dir = process.argv[2] || path.join(ROOT, 'tests', 'fixtures', 'recipes');
const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.cook'));
const off = files.filter((f) => { const src = fs.readFileSync(path.join(dir, f), 'utf8'); return site(src) !== ours(src); });
ok(files.length > 0 && !off.length, `the same steps in ${files.length} recipes`, off.slice(0, 10).join(', '));
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
