// Which photo goes with which step of a recipe. Step photos are files next to
// the recipe, named the way the Cooklang apps do: <file>.S.N.jpg is step N of
// section S, both from 1. <file>.N.jpg, step N counted over the whole recipe,
// is read too. Also follows the steps through an edit. No page and no imports
// here: the connector (connector/src/) uses this file as well.

/**
 * A step: number `n` in section `s`, `flat` counted over the whole recipe.
 * @typedef {{ s: number, n: number, flat: number, section: string, text: string }} Step
 */

const NAME = /^(.+?)\.([1-9]\d*(?:\.[1-9]\d*)?)\.(jpe?g|png|webp)$/i;

/** The step photos in a Drive listing: recipe path -> { '3.2': file }. */
export function stepPhotoFiles(files) {
  const out = new Map();
  for (const [p, f] of files) {
    const m = p.match(NAME);
    // Only next to a recipe with that name, so other files are left alone.
    if (!m || !files.has(`${m[1]}.cook`)) continue;
    if (!out.has(m[1])) out.set(m[1], {});
    const at = out.get(m[1]);
    if (!at[m[2]] || /^jpe?g$/i.test(m[3])) at[m[2]] = f;
  }
  return out;
}

/** Which photo goes with a step: its key, or null. */
export const photoKey = (e, { s, n, flat }) => [`${s}.${n}`, String(flat)].find((k) => e.stepPhotos?.[k]) || null;

const words = (text) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
/** How much two steps have in common, from 0 to 1. */
function alike(a, b) {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return (2 * both) / (a.size + b.size);
}

/**
 * Which step each old step became after an edit: the same text first, then
 * the most alike, then the same place when no step was added or removed.
 * Steps that are gone are not in it.
 * @param {Step[]} before @param {Step[]} after @returns {Map<Step, Step>}
 */
export function matchSteps(before, after) {
  const to = new Map();
  const taken = new Set();
  const pair = (a, b) => { to.set(a, b); taken.add(b); };
  const near = (a, list) => list.sort((x, y) => Math.abs(x.flat - a.flat) - Math.abs(y.flat - a.flat))[0];
  for (const a of before) {
    const b = near(a, after.filter((x) => !taken.has(x) && x.text === a.text));
    if (b) pair(a, b);
  }
  const wa = new Map(before.map((x) => [x, words(x.text)]));
  const wb = new Map(after.map((x) => [x, words(x.text)]));
  const pairs = [];
  for (const a of before) {
    if (to.has(a)) continue;
    for (const b of after) {
      if (taken.has(b)) continue;
      const score = alike(wa.get(a), wb.get(b));
      if (score >= 0.5) pairs.push({ a, b, score, off: Math.abs(a.flat - b.flat) });
    }
  }
  pairs.sort((x, y) => y.score - x.score || x.off - y.off);
  for (const { a, b } of pairs) if (!to.has(a) && !taken.has(b)) pair(a, b);
  if (before.length === after.length) {
    for (const a of before) {
      const b = after[a.flat - 1];
      if (!to.has(a) && !taken.has(b)) pair(a, b);
    }
  }
  return to;
}

/**
 * What an edit does to the step photos: `keep` is [old key, new key] for
 * every photo that stays, `lost` the ones whose step is gone. A photo that
 * was on no step at all stays as it is, unless another one needs its place.
 * @param {Step[]} before @param {Step[]} after
 */
export function followSteps(e, before, after) {
  const to = matchSteps(before, after);
  const keep = [], lost = [];
  const placed = new Set();
  const loose = new Set(Object.keys(e.stepPhotos || {}));
  for (const a of before) {
    const key = photoKey(e, a);
    if (!key) continue;
    loose.delete(key);
    const b = to.get(a);
    if (!b) { lost.push({ key, step: a }); continue; }
    // A photo that does not move keeps its name, also the short form.
    const next = b.s === a.s && b.n === a.n && b.flat === a.flat ? key : `${b.s}.${b.n}`;
    keep.push([key, next]);
    placed.add(next);
  }
  for (const key of loose) placed.has(key) ? lost.push({ key, step: null }) : keep.push([key, key]);
  return { keep, lost };
}
