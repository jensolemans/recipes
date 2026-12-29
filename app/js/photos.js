// Step photos: photos that belong to one step of a recipe. They are files
// next to the recipe, named the way the Cooklang apps do: <file>.S.N.jpg is
// step N of section S, both from 1. <file>.N.jpg, step N counted over the
// whole recipe, is read too. Holds which photo goes with which step, loading
// them from Drive, following steps through an edit, and the full-screen view.

import { fmtQuantity } from './cooklang.js';
import * as drive from './drive.js';
import { CLOSE_ICON } from './icons.js';
import { $, $$, esc } from './util.js';

/**
 * A step photo. `url` is null while it still has to come from Drive.
 * @typedef {{ url: string | null, thumb: string | null, md5: string, file?: any, loading?: Promise<void> }} StepPhoto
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

/** The step photos in the built index: { '3.2': [photo id, md5] }. */
export function builtStepPhotos(steps) {
  return Object.fromEntries(Object.entries(steps || {}).map(([k, [id, md5]]) => [k, { url: `img/${id}.jpg`, thumb: `thumb/${id}.jpg`, md5 }]));
}

/** Puts the photos in Drive on the recipe; ones already here are not loaded again. */
export function useStepFiles(e, found = {}, before = e.stepPhotos) {
  const had = Object.values(before || {});
  e.stepPhotos = Object.fromEntries(Object.entries(found).map(([k, file]) => {
    const same = had.find((p) => p.md5 === file.md5Checksum);
    return [k, { url: same?.url || null, thumb: same?.thumb || null, md5: file.md5Checksum, file }];
  }));
}

/** Which photo goes with a step: its key, or null. */
export const photoKey = (e, { s, n, flat }) => [`${s}.${n}`, String(flat)].find((k) => e.stepPhotos?.[k]) || null;

/** Every step in order with its place and its plain text. */
export function stepList(recipe) {
  /** @type {Step[]} */
  const out = [];
  (recipe?.sections || []).forEach((sec, i) => {
    for (const c of sec.content || []) {
      if (c.type === 'text') continue;
      const text = (c.value.items || []).map((it) => {
        if (it.type === 'text') return it.value;
        if (it.type === 'timer') return fmtQuantity(recipe.timers[it.index]?.quantity);
        if (it.type === 'inlineQuantity') return fmtQuantity(recipe.inline_quantities?.[it.index]);
        const x = it.type === 'ingredient' ? recipe.ingredients[it.index] : it.type === 'cookware' ? recipe.cookware[it.index] : null;
        return x ? x.alias || x.name : '';
      }).join('').replace(/\s+/g, ' ').trim();
      out.push({ s: i + 1, n: c.value.number, flat: out.length + 1, section: sec.name || '', text });
    }
  });
  return out;
}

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

// ---------- on the page ----------

const place = (step) => `step ${step.n}${step.section ? ` of ${step.section}` : ''}`;
const imgHTML = (p, big) => `<img src="${esc(big ? p.url : p.thumb)}"${big || p.thumb === p.url ? '' : ` srcset="${esc(p.thumb)} 640w, ${esc(p.url)} 1600w" sizes="(min-width: 701px) 220px, 90vw"`} alt="" loading="lazy">`;

/** The photo of a step as a button that opens it full screen, or ''. */
export function stepPhoto(e, step, big = false) {
  const key = photoKey(e, step);
  if (!key) return '';
  const p = e.stepPhotos[key];
  return `<button type="button" class="step-photo${p.url ? '' : ' skeleton'}" data-photo="${key}"${big ? ' data-big' : ''} data-caption="${esc(`${e.title}, ${place(step)}`)}" aria-label="Photo of ${esc(place(step))}, open full screen">${p.url ? imgHTML(p, big) : ''}</button>`;
}

/** Loads a photo that so far is only a file in Drive. */
export function loadStepPhoto(p) {
  if (p.url || !p.file) return Promise.resolve();
  p.loading ||= drive.readPhotoUrl(p.file, 1600).then((url) => { p.url = p.thumb = url; }).finally(() => { p.loading = null; });
  return p.loading;
}

/** Makes the step photos in `root` open, and fills in the ones still in Drive. */
export function wireStepPhotos(root, e) {
  const watchImg = (b, p) => {
    const img = $('img', b);
    // Offline and not kept yet: the smaller one, else no photo at all.
    img.onerror = () => {
      if (img.srcset || img.getAttribute('src') !== p.thumb) { img.removeAttribute('srcset'); img.src = p.thumb; img.onerror = () => b.remove(); } else b.remove();
    };
  };
  $$('.step-photo', root).forEach((b) => {
    const p = e.stepPhotos?.[b.dataset.photo];
    if (!p) return;
    b.onclick = () => { if (p.url) openPhoto(p.url, b.dataset.caption); };
    if (p.url) { watchImg(b, p); return; }
    loadStepPhoto(p).then(() => {
      if (!b.isConnected) return; // drawn again meanwhile, and wired again
      b.classList.remove('skeleton');
      b.innerHTML = imgHTML(p, 'big' in b.dataset);
      watchImg(b, p);
    }, () => b.remove());
  });
}

// ---------- full screen ----------

const MAX_ZOOM = 5;

/**
 * Shows a photo whole on black. Pinch, double tap, a click or the wheel
 * zooms, dragging moves it, Escape or the cross closes it.
 */
export function openPhoto(url, caption) {
  const dlg = $('#viewer');
  const touch = matchMedia('(pointer: coarse)').matches;
  dlg.setAttribute('aria-label', caption);
  dlg.innerHTML = `<div class="viewer-in"><img src="${esc(url)}" alt="${esc(caption)}" draggable="false"></div>
    <button class="viewer-x" type="button" aria-label="Close photo" title="Close (Esc)">${CLOSE_ICON}</button>
    <p class="viewer-cap">${esc(caption)}<small>${touch ? 'Pinch or double tap to zoom' : 'Click or scroll to zoom'}</small></p>`;
  const box = $('.viewer-in', dlg), img = $('img', dlg);
  let z = 1, x = 0, y = 0;
  const draw = () => {
    // The photo never leaves the screen: it moves as far as its own edges.
    const mx = Math.max(0, (img.offsetWidth * z - box.clientWidth) / 2);
    const my = Math.max(0, (img.offsetHeight * z - box.clientHeight) / 2);
    x = Math.min(mx, Math.max(-mx, x));
    y = Math.min(my, Math.max(-my, y));
    img.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    dlg.classList.toggle('is-zoomed', z > 1);
  };
  /** Zooms to `to`, keeping what is under (cx, cy) where it is. */
  const zoomAt = (to, cx, cy) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, to));
    const dx = cx - innerWidth / 2, dy = cy - innerHeight / 2;
    x = dx - ((dx - x) * next) / z;
    y = dy - ((dy - y) * next) / z;
    z = next;
    draw();
  };
  const toggle = (cx, cy) => { dlg.classList.add('is-easing'); zoomAt(z > 1 ? 1 : 2.5, cx, cy); };

  const down = new Map(); // finger or mouse -> where it is
  let moved = 0, lastTap = 0, fingers = 0;
  box.onpointerdown = (ev) => {
    if (ev.button) return;
    if (!down.size) { moved = 0; fingers = 0; }
    down.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    fingers = Math.max(fingers, down.size);
    box.setPointerCapture(ev.pointerId);
    dlg.classList.remove('is-easing');
  };
  box.onpointermove = (ev) => {
    const was = down.get(ev.pointerId);
    if (!was) return;
    const now = { x: ev.clientX, y: ev.clientY };
    const other = [...down].find(([id]) => id !== ev.pointerId)?.[1];
    moved += Math.hypot(now.x - was.x, now.y - was.y);
    down.set(ev.pointerId, now);
    if (other) {
      const gap = (a) => Math.hypot(a.x - other.x, a.y - other.y) || 1;
      x += (now.x - was.x) / 2; y += (now.y - was.y) / 2;
      zoomAt((z * gap(now)) / gap(was), (now.x + other.x) / 2, (now.y + other.y) / 2);
    } else if (z > 1) { x += now.x - was.x; y += now.y - was.y; draw(); }
  };
  box.onpointerup = box.onpointercancel = (ev) => {
    if (!down.delete(ev.pointerId) || down.size || ev.type !== 'pointerup' || moved > 10 || fingers > 1) return;
    if (ev.pointerType === 'mouse') { toggle(ev.clientX, ev.clientY); return; }
    if (ev.timeStamp - lastTap < 350) { lastTap = 0; toggle(ev.clientX, ev.clientY); } else lastTap = ev.timeStamp;
  };
  box.onwheel = (ev) => {
    ev.preventDefault();
    dlg.classList.remove('is-easing');
    zoomAt(z * Math.exp(-ev.deltaY * 0.002), ev.clientX, ev.clientY);
  };
  // Keys stay in here: cook mode behind it would go to another step.
  dlg.onkeydown = (ev) => {
    ev.stopPropagation();
    if (ev.key === '+' || ev.key === '=') zoomAt(z * 1.5, innerWidth / 2, innerHeight / 2);
    else if (ev.key === '-') zoomAt(z / 1.5, innerWidth / 2, innerHeight / 2);
  };
  $('.viewer-x', dlg).onclick = () => dlg.close();
  const close = () => dlg.close();
  addEventListener('hashchange', close);
  addEventListener('resize', draw);
  dlg.onclose = () => { removeEventListener('hashchange', close); removeEventListener('resize', draw); dlg.innerHTML = ''; };
  dlg.classList.remove('is-zoomed', 'is-easing');
  dlg.showModal();
}
