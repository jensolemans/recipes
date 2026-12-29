// The editor (#/edit/<path>, #/new): the .cook text with a live preview,
// snippets, a folder suggested from the course and tags, photos (paste, pick
// or a link) and a draft kept on the device. Also the photos themselves:
// Change photo and the Step photos sheet. Saves straight to Drive.
// Loaded when first opened.

import * as drive from './drive.js';
import { initParser, parseRecipe, readFrontmatter } from './cooklang.js';
import { openPhotoChoice } from './choose.js';
import { CLEAR_ICON, CLOSE_ICON, PASTE_ICON, PLUS_ICON } from './icons.js';
import { goLive } from './live.js';
import { go, parseHash, renderAccount, route, signInFlow, watchSession } from './app.js';
import { loadStepPhoto, stepList } from './photos.js';
import { followSteps, photoKey } from './steps.js';
import { factsList, recipeBody, refPath } from './recipe.js';
import { S, makeEntry } from './state.js';
import { ask, askText, toast } from './ui.js';
import { $, $$, SKIP_TOP, chapterLabel, debounce, encPath, esc, fold, folderLabel, saved, slugify, wideBrowse } from './util.js';

const TEMPLATE = (author) => `---
title:
description:
author: ${author}
source:
course:
cuisine:
diet:
difficulty: easy
servings: 4
time:
prep time:
cook time:
tags: []
---

`;

const SNIPPETS = {
  ingredient: { label: 'Ingredient', sym: '@', text: '@ingredient{100%g}', select: [1, 11] },
  cookware: { label: 'Equipment', sym: '#', text: '#pan{}', select: [1, 4] },
  timer: { label: 'Timer', sym: '~', text: '~{10%minutes}', select: [2, 4] },
  section: { label: 'Section', sym: '==', text: '\n== Section ==\n', select: [4, 11] },
  note: { label: 'Note', sym: '>', text: '\n> ', select: [3, 3] },
};

function resizeImage(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not read this photo.'))), 'image/jpeg', 0.85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this photo.')); };
    img.src = url;
  });
}

/**
 * Takes the recipe out of a pasted Claude reply: the code block that holds
 * it, or everything from the frontmatter on when there is text before it.
 * Returns null when the text is not a reply around a recipe.
 */
function recipeFromReply(text) {
  const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  const block = blocks.find((b) => /^---\s*$/m.test(b) && /^title\s*:/mi.test(b)) || blocks.find((b) => /@[\p{L}]/u.test(b));
  if (block) return `${block.replace(/\s+$/, '')}\n`;
  const at = text.search(/^---\s*$/m);
  if (at > 0 && /^title\s*:/mi.test(text.slice(at))) return text.slice(at);
  return null;
}

// Words in a recipe that point at a folder with another name.
const FOLDER_WORDS = {
  bread: 'baking', vegan: 'vegetarian', pescatarian: 'seafood', fish: 'seafood', prawn: 'seafood',
  shrimp: 'seafood', salmon: 'seafood', chicken: 'poultry', turkey: 'poultry', duck: 'poultry',
  beef: 'meat', pork: 'meat', lamb: 'meat', noodle: 'pasta', risotto: 'rice', cake: 'cake', cookie: 'cookie',
};
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

/**
 * The best folder for a recipe: the category named after its course, then
 * the subfolder that matches its title and tags best (or its diet). Null
 * when the course matches no category.
 */
function suggestFolder(fm, folders) {
  const words = (s) => fold(s).split(/[^a-z0-9]+/).filter(Boolean).map(stem);
  const both = (ws) => ws.flatMap((w) => [w, FOLDER_WORDS[w]].filter(Boolean));
  const tags = Array.isArray(fm.tags) ? fm.tags : String(fm.tags || '').split(',');
  const course = new Set(both(words(fm.course)));
  const strong = new Set(both([...words(fm.title), ...tags.flatMap(words)]));
  const weak = new Set(both([...words(fm.diet), ...words(fm.cuisine)]));
  const label = (f) => words(chapterLabel(f.split('/').pop())).filter((w) => w !== 'and');
  const top = folders.find((f) => !f.includes('/') && label(f).some((w) => course.has(w)));
  if (!top) return null;
  let best = top, bestScore = 0;
  for (const f of folders.filter((x) => x.startsWith(`${top}/`) && x.split('/').length === 2)) {
    const score = label(f).reduce((n, w) => n + (course.has(w) ? 3 : strong.has(w) ? 2 : weak.has(w) ? 1 : 0), 0);
    if (score > bestScore) { best = f; bestScore = score; }
  }
  return best;
}

/** Downloads a photo from its web address. Throws a message that says what to do instead. */
async function photoFromLink(url) {
  let res;
  try {
    res = await fetch(url, { mode: 'cors' });
  } catch {
    throw new Error("That site doesn't let other sites download its photos. Copy the photo and use Paste photo instead.");
  }
  if (!res.ok) throw new Error(`That photo could not be downloaded (${res.status}).`);
  const blob = await res.blob();
  if (!blob.type.startsWith('image/')) throw new Error("That's a page, not a photo. Right-click or long-press the photo and copy the image address.");
  return blob;
}

/** The photo on the clipboard, or null when there is none. Throws when the browser cannot read it. */
async function clipboardPhoto() {
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type) return item.getType(type);
  }
  return null;
}

/**
 * Asks for a photo: picked or taken, pasted, or from a link. Resolves with
 * it, null, or 'remove' (offered when `canRemove`). `say` shows what went wrong.
 * @returns {Promise<Blob | null | 'remove'>}
 */
function choosePhoto(title, anchor, { canRemove = false, say = toast } = {}) {
  const dlg = $('#choose');
  let photo = null, link = false;
  const take = (blob) => { photo = blob; dlg.close(); };
  return new Promise((resolve) => {
    openPhotoChoice(anchor, title, {
      file: take,
      remove: canRemove ? () => take('remove') : null,
      paste: async () => {
        let blob;
        try { blob = await clipboardPhoto(); } catch { blob = undefined; }
        if (blob) { take(blob); return; }
        dlg.close();
        say(blob === null
          ? 'There is no photo on the clipboard. Right-click or long-press the photo on the recipe site and copy it first.'
          : 'This browser cannot read photos from the clipboard here. Press Ctrl+V while this window is open instead.');
      },
      link: () => { link = true; dlg.close(); },
      closed: async () => {
        if (!link) { resolve(photo); return; }
        const url = await askText({ title: 'Photo link', body: 'Paste the web address of the photo. Right-click or long-press the photo on the recipe site and copy the image address.', label: 'Photo address', placeholder: 'https://' });
        if (!url) { resolve(null); return; }
        try { resolve(await photoFromLink(url)); } catch (err) { say(err.message); resolve(null); }
      },
    });
  });
}

/** Shows the picked photo dimmed on the recipe page, with a spinner, while it saves. */
function showSaving(e, url) {
  const top = parseHash().path === `/r/${e.path}` && $('.recipe-top');
  if (!top) return;
  let fig = $('.hero', top);
  if (!fig) { top.insertAdjacentHTML('afterbegin', '<figure class="hero"></figure>'); fig = $('.hero', top); }
  top.classList.add('has-img');
  fig.classList.remove('skeleton');
  fig.classList.add('is-saving');
  fig.innerHTML = `<img src="${url}" alt=""><span class="hero-saving" role="status">Saving photo</span>`;
}

/** Change photo under the recipe's Edit: saves the photo next to the recipe in Drive. */
export async function changePhoto(e, anchor) {
  const picked = await choosePhoto(e.driveImage ? 'Change photo' : 'Add photo', anchor);
  if (!picked || picked === 'remove') return;
  const preview = URL.createObjectURL(picked);
  showSaving(e, preview);
  try {
    const blob = await resizeImage(picked);
    await drive.renewIfNeeded();
    const folderId = S.drive.folders.get(e.folder);
    const old = e.driveImage;
    let img;
    if (old) {
      img = await drive.updateContent(old.id, blob, 'image/jpeg');
      if (img.name !== `${e.file}.jpg`) img = await drive.moveRename(img.id, { name: `${e.file}.jpg` });
      S.drive.files.delete(`${e.folder}/${old.name}`);
    } else {
      img = await drive.create(`${e.file}.jpg`, folderId, blob, 'image/jpeg');
    }
    S.drive.files.set(`${e.path}.jpg`, img);
    if (e.imageUrl?.startsWith('blob:')) URL.revokeObjectURL(e.imageUrl);
    e.imageUrl = URL.createObjectURL(blob);
    e.thumbUrl = e.imageUrl;
    e.fullPending = null; e.photoLoading = false;
    e.image = undefined;
    e.imageMd5 = img.md5Checksum;
    e.driveImage = img;
    toast('Photo saved to Google Drive.');
    drive.publish();
  } catch (err) {
    toast(err.message || 'The photo could not be saved.');
    renderAccount();
  }
  // Draws the saved photo, or the old one back.
  if (parseHash().path === `/r/${e.path}`) route();
  URL.revokeObjectURL(preview);
}

// ---------- step photos ----------

const extOf = (name) => name.slice(name.lastIndexOf('.'));
const dropUrl = (p) => { if (p?.url?.startsWith('blob:')) URL.revokeObjectURL(p.url); };

/** Saves a photo for one step, in place of the one it had. */
async function saveStepPhoto(e, step, blob) {
  const old = photoKey(e, step);
  const had = old && e.stepPhotos[old];
  const key = `${step.s}.${step.n}`;
  const name = `${e.file}.${key}.jpg`;
  let file;
  if (had?.file) {
    file = await drive.updateContent(had.file.id, blob, 'image/jpeg');
    if (file.name !== name) file = await drive.moveRename(file.id, { name });
    S.drive.files.delete(`${e.folder}/${had.file.name}`);
  } else {
    file = await drive.create(name, S.drive.folders.get(e.folder), blob, 'image/jpeg');
  }
  S.drive.files.set(`${e.folder}/${name}`, file);
  dropUrl(had);
  if (old) delete e.stepPhotos[old];
  const url = URL.createObjectURL(blob);
  e.stepPhotos[key] = { url, thumb: url, md5: file.md5Checksum, file };
}

async function removeStepPhoto(e, key) {
  const p = e.stepPhotos[key];
  if (p.file) {
    await drive.trash(p.file.id);
    S.drive.files.delete(`${e.folder}/${p.file.name}`);
  }
  dropUrl(p);
  delete e.stepPhotos[key];
}

/**
 * Renames the step photos after a save: to their step's new place (`keep`,
 * from followSteps) and to the recipe's new name and folder. Returns them
 * for the saved recipe. Goes by file ID, so two photos can swap names.
 */
async function moveStepPhotos(e, { keep, lost }, file, folder) {
  const from = S.drive.folders.get(e.folder), to = S.drive.folders.get(folder);
  const out = {}, listed = [];
  let failed = 0;
  for (const { key } of lost) await removeStepPhoto(e, key).catch(() => { failed++; });
  for (const [key, next] of keep) {
    const p = e.stepPhotos[key];
    out[next] = p;
    if (!p.file) continue;
    const name = `${file}.${next}${extOf(p.file.name)}`;
    if (name === p.file.name && folder === e.folder) continue;
    try {
      const moved = await drive.moveRename(p.file.id, { name, fromParent: from, toParent: to });
      S.drive.files.delete(`${e.folder}/${p.file.name}`);
      p.file = moved;
      listed.push([`${folder}/${name}`, moved]);
    } catch { failed++; }
  }
  for (const [path, f] of listed) S.drive.files.set(path, f);
  return { photos: out, failed };
}

/** Step photos under the recipe's Edit: every step with a frame for its photo. */
export async function openStepPhotos(e) {
  await initParser();
  const steps = stepList(parseRecipe(e.src, 1).recipe);
  const dlg = $('#steps');
  let changed = false;
  let busy = null; // the step whose photo is being saved, and its preview
  dlg.classList.toggle('is-wide', wideBrowse.matches);
  dlg.innerHTML = `<div class="sheet-grab" aria-hidden="true"></div>
    <button class="sheet-x item-x" aria-label="Close" title="Close">${CLOSE_ICON}</button>
    <h2>Step photos</h2>
    <p class="stepset-lede" id="stepset-say" role="status"></p>
    <div class="stepset-list"></div>`;
  const say = (msg = '') => {
    $('#stepset-say', dlg).textContent = msg || (steps.length ? 'Tap a frame to add a photo to that step.' : 'This recipe has no steps yet.');
    $('#stepset-say', dlg).classList.toggle('is-error', Boolean(msg));
  };
  const row = (step, i) => {
    const key = photoKey(e, step);
    const p = key && e.stepPhotos[key];
    const url = busy?.step === step ? busy.url : p?.thumb;
    return `<li><b>${step.n}</b><span>${esc(step.text)}</span>
      <button type="button" class="stepset-slot${p || url ? ' has-photo' : ''}${busy?.step === step ? ' is-saving' : ''}${p && !url ? ' skeleton' : ''}" data-i="${i}"${busy ? ' disabled' : ''}
        aria-label="${p ? 'Change' : 'Add'} the photo of step ${step.n}${step.section ? ` of ${esc(step.section)}` : ''}">${url ? `<img src="${esc(url)}" alt="">` : p ? '' : PLUS_ICON}</button></li>`;
  };
  const draw = () => {
    let section = null;
    const parts = [];
    steps.forEach((step, i) => {
      if (step.s !== section) parts.push(`${section === null ? '' : '</ol>'}${step.section ? `<h3>${esc(step.section)}</h3>` : ''}<ol>`);
      section = step.s;
      parts.push(row(step, i));
    });
    $('.stepset-list', dlg).innerHTML = parts.length ? `${parts.join('')}</ol>` : '';
    $$('.stepset-slot', dlg).forEach((b) => { b.onclick = () => change(steps[Number(b.dataset.i)], b); });
  };
  const change = async (step, slot) => {
    const key = photoKey(e, step);
    const picked = await choosePhoto(`Photo of step ${step.n}`, slot, { canRemove: Boolean(key), say });
    if (!picked || busy || !dlg.open) return;
    say();
    const remove = picked === 'remove';
    busy = { step, url: remove ? e.stepPhotos[key].thumb : URL.createObjectURL(picked) };
    draw();
    try {
      const blob = remove ? null : await resizeImage(picked);
      await drive.renewIfNeeded();
      if (remove) await removeStepPhoto(e, key); else await saveStepPhoto(e, step, blob);
      changed = true;
    } catch (err) {
      say(err.message || 'The photo could not be saved.');
      renderAccount();
    }
    if (!remove) URL.revokeObjectURL(busy.url);
    busy = null;
    if (dlg.open) {
      draw();
      /** @type {HTMLElement} */ ($(`[data-i="${steps.indexOf(step)}"]`, dlg))?.focus();
    } else redraw();
  };
  const redraw = () => {
    if (changed) drive.publish();
    if (changed && parseHash().path === `/r/${e.path}`) route();
    changed = false;
  };
  $('.item-x', dlg).onclick = () => dlg.close();
  dlg.onclick = (ev) => { if (ev.target === dlg) dlg.close(); };
  dlg.onclose = () => { if (!busy) redraw(); };
  say();
  draw();
  dlg.showModal();
  // The ones only in Drive so far.
  Object.values(e.stepPhotos).forEach((p) => { if (!p.url) loadStepPhoto(p).then(() => { if (dlg.open && !busy) draw(); }, () => {}); });
}

export async function showEditor(rawPath) {
  document.body.dataset.view = 'editor';
  if (!drive.enabled()) { go('#/'); return; }
  // An ended sign-in does not block editing: Save renews it. Offline, the
  // editor works from the copy on this device and keeps a draft until Save works.
  const offline = S.live !== 'on' && !navigator.onLine && drive.wasSignedIn();
  if (S.live !== 'on' && !offline) {
    if (S.live === 'loading') { $('#main').innerHTML = '<p class="loading">Syncing with Google Drive…</p>'; return; }
    $('#main').innerHTML = `<div class="empty"><h1>Sign in to edit</h1><p>Editing changes the recipe files in Google Drive, so only the owner of the folder can do it.</p><button class="btn btn-primary" id="signin2">Sign in with Google</button></div>`;
    $('#signin2').onclick = () => signInFlow();
    return;
  }
  let isNew = rawPath == null; // until its text is in Drive
  let e = isNew ? null : S.recipes.get(rawPath);
  if (!isNew && (!e || (!e.driveId && !offline))) {
    $('#main').innerHTML = `<div class="empty"><h1>Recipe not found</h1><p>It may have been moved, renamed or deleted in Google Drive.</p><a class="btn btn-quiet" href="#/">All recipes</a></div>`;
    return;
  }
  await initParser();

  const folders = S.folders.filter((f) => !SKIP_TOP.test(f));
  const startFolder = isNew ? ([S.filters.chapter, S.filters.sub].filter(Boolean).join('/') || folders[0] || '') : e.folder;
  const author = drive.user()?.name || '';
  const st = {
    src: isNew ? TEMPLATE(author) : e.src,
    loadedMd5: isNew ? null : e.md5,
    folder: startFolder,
    file: isNew ? '' : e.file,
    fileTouched: !isNew,
    folderTouched: !isNew,
    photo: null, // Blob
    photoUrl: isNew ? null : e.imageUrl,
    saving: false,
  };
  S.dirty = false;
  // Unsaved work is kept on this device (not the photo), so a closed tab or
  // a save that fails offline loses nothing. Leaving without saving drops it.
  let draftKey = `draft.${isNew ? '/new' : e.path}`;
  const keepDraft = debounce(() => {
    if (S.dirty && ta.isConnected) saved.set(draftKey, { src: ta.value, folder: st.folder, file: st.file, md5: st.loadedMd5, at: Date.now() });
  }, 400);
  const dropDraft = () => { saved.set(draftKey, null); };
  S.dropDraft = dropDraft;
  const markDirty = () => { S.dirty = true; $('#save-state').textContent = 'Unsaved changes'; keepDraft(); };

  $('#main').innerHTML = `
    <section class="editor" data-tab="text">
      <div class="editor-bar">
        <h1>${isNew ? 'New recipe' : `Edit ${esc(e.title)}`}</h1>
        <div class="editor-tabs" role="tablist">
          <button role="tab" aria-selected="false" data-tab="details">Details</button>
          <button role="tab" aria-selected="true" data-tab="text">Text</button>
          <button role="tab" aria-selected="false" data-tab="preview">Preview</button>
        </div>
        <a class="sheet-x editor-x" href="${isNew ? '#/' : `#/r/${encPath(e.path)}`}" aria-label="Close" title="Close">${CLOSE_ICON}</a>
      </div>
      <div class="editor-head">
        <span class="photo-thumb" id="photo-thumb">${st.photoUrl ? `<img src="${esc(st.photoUrl)}" alt="">` : 'No photo'}</span>
        <div class="photo-btns">
          <label class="btn btn-quiet btn-sm">Choose<input type="file" id="photo" accept="image/*" hidden></label>
          <button class="btn btn-quiet btn-sm" id="paste-photo" title="Copy a photo on a recipe site first">Paste</button>
          <button class="btn btn-quiet btn-sm" id="photo-link" title="The web address of a photo">Link</button>
        </div>
        <div class="editor-fields">
          <label class="field"><span>Category</span>
            <select id="folder">${folders.map((f) => `<option value="${esc(f)}" ${f === st.folder ? 'selected' : ''}>${esc(folderLabel(f))}</option>`).join('')}</select>
          </label>
          <label class="field field-file"><span>File name</span>
            <span class="file-input"><input id="file" value="${esc(st.file)}" spellcheck="false" autocomplete="off" placeholder="from the title"><span>.cook</span></span>
          </label>
        </div>
      </div>
      <div class="toolbar" id="toolbar" aria-label="Insert">
        <span class="toolbar-label">Insert</span>
        ${Object.entries(SNIPPETS).map(([k, s]) => `<button class="tool-btn" data-snip="${k}"><span class="tool-sym">${esc(s.sym)}</span>${s.label}</button>`).join('')}
        <span class="toolbar-gap"></span>
        <button class="tool-btn" id="paste-recipe" title="Paste a recipe, or Claude\'s whole reply"><span class="tool-sym">${PASTE_ICON}</span>Paste recipe</button>
        <button class="tool-btn" id="clear-src" title="Empty the recipe text, ready to paste"><span class="tool-sym">${CLEAR_ICON}</span>Clear text</button>
      </div>
      <div class="editor-panes">
        <div class="pane pane-write">
          <textarea id="src" spellcheck="true" aria-label="Recipe in Cooklang"></textarea>
          <div class="issues" id="issues"></div>
        </div>
        <div class="pane pane-preview" id="preview"></div>
      </div>
      <div class="editor-save">
        ${isNew || offline ? '' : '<button class="btn btn-quiet btn-sm btn-danger" id="del">Delete recipe</button>'}
        <span class="save-state" id="save-state" aria-live="polite"></span>
        <button class="ins-btn" id="ins-btn" aria-label="Insert" aria-expanded="false" aria-controls="toolbar" title="Insert">@#</button>
        <button class="btn btn-primary" id="save">Save</button>
      </div>
    </section>`;

  const ta = $('#src');
  ta.value = st.src;

  // A draft left from last time comes back. It keeps the version it started
  // from, so saving still asks when the recipe changed in Drive since.
  const draft = saved.get(draftKey, null);
  if (draft && draft.src !== st.src) {
    const original = { ...st };
    ta.value = draft.src;
    st.folder = draft.folder || st.folder;
    st.file = draft.file ?? st.file;
    st.loadedMd5 = isNew ? null : draft.md5 ?? st.loadedMd5;
    st.fileTouched = st.folderTouched = true;
    $('#folder').value = st.folder;
    $('#file').value = st.file;
    S.dirty = true;
    $('#save-state').textContent = 'Unsaved changes';
    toast(`Your unsaved changes from ${new Date(draft.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} are back.`, {
      label: 'Discard',
      run: () => {
        Object.assign(st, original);
        ta.value = st.src;
        $('#folder').value = st.folder;
        $('#file').value = st.file;
        S.dirty = false;
        $('#save-state').textContent = '';
        dropDraft();
        updatePreview();
      },
    });
  }
  if (offline) $('#save-state').textContent = S.dirty ? 'Offline, unsaved changes' : 'Offline';

  const updatePreview = () => {
    if (!ta.isConnected) return; // left the editor before the debounce fired
    const p = parseRecipe(ta.value, 1);
    const fm = readFrontmatter(ta.value);
    const fake = makeEntry({ path: `${st.folder}/${st.file || 'new'}`, src: ta.value });
    $('#preview').innerHTML = `
      <div class="preview-head">
        ${st.photoUrl ? `<img src="${esc(st.photoUrl)}" alt="">` : ''}
        <h2>${esc(fm.title || 'Untitled recipe')}</h2>
        ${fm.description ? `<p class="lede">${esc(fm.description)}</p>` : ''}
        <dl class="facts">${factsList(fake, p, 1)}</dl>
      </div>
      <div class="recipe-body">${recipeBody(p, { interactive: false, path: '' })}</div>`;
    const errs = p.errors || [];
    const warns = (p.warnings || []).filter((w) => !/Time overriden|value for key: 'yield'/.test(w));
    const broken = (p.recipe?.ingredients || []).map(refPath).filter((r) => r && !S.recipes.has(r));
    $('#issues').innerHTML = [
      ...errs.map((m) => `<p class="issue issue-error">${esc(m)}</p>`),
      ...[...new Set(broken)].map((r) => `<p class="issue issue-error">Linked recipe not found: ${esc(r)}</p>`),
      ...warns.map((m) => `<p class="issue">${esc(m)}</p>`),
    ].join('');
    if (!st.fileTouched) {
      st.file = slugify(fm.title || '');
      $('#file').value = st.file;
    }
    // A new recipe goes where its course says, until a category is picked by hand.
    if (!st.folderTouched) {
      const f = suggestFolder(fm, folders);
      if (f && f !== st.folder) { st.folder = f; $('#folder').value = f; }
    }
  };
  const debounced = debounce(updatePreview, 200);
  updatePreview();

  ta.addEventListener('input', () => { markDirty(); debounced(); });
  ta.addEventListener('keydown', (ev) => {
    if (ev.key === 'Tab' && !ev.shiftKey) { ev.preventDefault(); insert('  ', 2, 2); }
  });
  // Ctrl+S anywhere in the editor, the recipe text included.
  document.onkeydown = (ev) => {
    if (document.body.dataset.view !== 'editor') return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); save(); }
  };

  function insert(text, selA, selB) {
    const a = ta.selectionStart, b = ta.selectionEnd;
    ta.setRangeText(text, a, b, 'end');
    ta.focus();
    ta.setSelectionRange(a + selA, a + selB);
    markDirty(); debounced();
  }
  $$('.tool-btn[data-snip]').forEach((b) => {
    b.onclick = () => { const s = SNIPPETS[b.dataset.snip]; insert(s.text, s.select[0], s.select[1]); setIns(false); };
  });

  // Phones: Details, Text and Preview are tabs.
  const sec = $('.editor');
  $$('.editor-tabs [data-tab]').forEach((b) => {
    b.onclick = () => {
      $$('.editor-tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', x === b));
      sec.dataset.tab = b.dataset.tab;
      setIns(false);
      if (b.dataset.tab === 'preview') updatePreview();
    };
  });

  // Phones: the toolbar is a menu behind the @# button. Tapping it or a
  // choice keeps the focus (and the keyboard) in the recipe text.
  const insBtn = $('#ins-btn');
  function setIns(open) {
    sec.classList.toggle('ins-open', open);
    insBtn.setAttribute('aria-expanded', open);
  }
  insBtn.onclick = () => setIns(!sec.classList.contains('ins-open'));
  $$('#ins-btn, #toolbar .tool-btn').forEach((b) => { b.onmousedown = (ev) => { if (document.activeElement === ta) ev.preventDefault(); }; });
  sec.addEventListener('click', (ev) => { if (!ev.target.closest('#toolbar, #ins-btn')) setIns(false); });
  sec.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && sec.classList.contains('ins-open')) { setIns(false); ta.focus(); } });

  // While the keyboard is open the Save bar steps aside and only @# stays,
  // just above the keyboard.
  const vv = window.visualViewport;
  if (vv) {
    const onViewport = () => {
      if (!sec.isConnected) { vv.removeEventListener('resize', onViewport); vv.removeEventListener('scroll', onViewport); return; }
      const kb = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
      const typing = kb > 120 && /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName || '');
      sec.style.setProperty('--kb', `${typing ? kb : 0}px`);
      sec.classList.toggle('kb-open', typing);
    };
    vv.addEventListener('resize', onViewport);
    vv.addEventListener('scroll', onViewport);
  }

  $('#folder').onchange = (ev) => { st.folder = ev.target.value; st.folderTouched = true; markDirty(); };
  $('#file').oninput = (ev) => {
    st.fileTouched = true;
    st.file = ev.target.value.trim().replace(/\.cook$/i, '');
    markDirty();
  };
  async function usePhoto(blob) {
    try {
      st.photo = await resizeImage(blob);
      // A photo picked earlier in this editor is no longer needed.
      if (st.photoUrl?.startsWith('blob:') && st.photoUrl !== e?.imageUrl) URL.revokeObjectURL(st.photoUrl);
      st.photoUrl = URL.createObjectURL(st.photo);
      $('#photo-thumb').innerHTML = `<img src="${st.photoUrl}" alt="">`;
      markDirty(); updatePreview();
      return true;
    } catch (err) { toast(err.message); return false; }
  }
  $('#photo').onchange = (ev) => { const f = ev.target.files?.[0]; if (f) usePhoto(f); };
  $('#paste-photo').onclick = async () => {
    let blob;
    try { blob = await clipboardPhoto(); } catch {
      toast('This browser cannot read photos from the clipboard here. Click in the recipe text and press Ctrl+V instead.');
      return;
    }
    if (blob) { usePhoto(blob); return; }
    toast('There is no photo on the clipboard. Right-click or long-press the photo on the recipe site and copy it first.');
  };
  $('#photo-link').onclick = async () => {
    const url = await askText({ title: 'Photo link', body: 'Paste the web address of the photo. Right-click or long-press the photo on the recipe site and copy the image address.', label: 'Photo address', placeholder: 'https://' });
    if (!url) return;
    try { if (await usePhoto(await photoFromLink(url))) toast('Photo added.'); } catch (err) { toast(err.message); }
  };

  // Pasting Claude's whole reply keeps only the recipe. Text that is empty or
  // still the template is replaced, not added to.
  const isBlank = () => !ta.value.trim() || ta.value.trim() === TEMPLATE(author).trim();
  function takeRecipe(text) {
    const rec = recipeFromReply(text);
    const plain = rec == null && isBlank() && /^\s*---/.test(text) ? text : null;
    if (rec == null && plain == null) return false;
    if (isBlank()) ta.value = rec ?? plain;
    else ta.setRangeText(rec, ta.selectionStart, ta.selectionEnd, 'end');
    markDirty(); updatePreview();
    if (rec != null && rec.trim() !== text.trim()) toast("Took the recipe out of Claude's reply.");
    // The recipe may name its photo; try it if there is none yet.
    const img = readFrontmatter(ta.value).image;
    if (!st.photo && typeof img === 'string' && /^https?:\/\//.test(img)) {
      photoFromLink(img).then(usePhoto).catch(() => toast('Recipe pasted. Add the photo with Paste photo or Photo link.'));
    }
    return true;
  }
  ta.addEventListener('paste', (ev) => {
    const dt = ev.clipboardData;
    const text = dt?.getData('text/plain') || '';
    const img = [...(dt?.files || [])].find((f) => f.type.startsWith('image/'));
    if (img && !text.trim()) { ev.preventDefault(); usePhoto(img); return; }
    if (takeRecipe(text)) ev.preventDefault();
  });
  // A photo pasted anywhere else in the editor becomes the recipe photo.
  document.onpaste = (ev) => {
    if (document.body.dataset.view !== 'editor' || ev.target === ta) return;
    const img = [...(ev.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
    if (img) { ev.preventDefault(); usePhoto(img); }
  };
  // Empties the text for pasting; done as an edit so Ctrl+Z brings it back.
  $('#clear-src').onclick = () => {
    setIns(false);
    ta.focus();
    ta.select();
    if (!document.execCommand('delete')) ta.value = '';
    markDirty(); updatePreview();
  };
  const pasteBtn = $('#paste-recipe');
  if (pasteBtn) pasteBtn.onclick = async () => {
    setIns(false);
    let text;
    try { text = await navigator.clipboard.readText(); } catch {
      toast('This browser cannot read the clipboard here. Tap in the recipe text and paste it there instead.');
      return;
    }
    if (!isBlank() && !(await ask({
      title: 'Replace the recipe text?',
      body: isNew ? 'What you typed so far is replaced by the pasted recipe.' : 'The recipe text is replaced by the pasted recipe. Nothing changes in Drive until you save.',
      actions: [{ label: 'Keep mine', value: false }, { label: 'Replace', value: true, danger: true }],
    }))) return;
    if (!isBlank()) ta.value = '';
    if (!takeRecipe(text)) toast('The clipboard has no recipe. Copy Claude\'s reply, or the recipe starting at ---, and try again.');
  };

  if (!isNew && !offline) {
    $('#del').onclick = async () => {
      const ok = await ask({
        title: `Delete ${e.title}?`,
        body: 'The recipe file and its photos move to the Google Drive trash. You can restore them from there for 30 days.',
        actions: [{ label: 'Keep recipe', value: false }, { label: 'Move to trash', value: true, danger: true }],
      });
      if (!ok) return;
      try {
        await drive.renewIfNeeded();
        await drive.trash(e.driveId);
        for (const f of [e.driveImage, ...Object.values(e.stepPhotos).map((p) => p.file)]) if (f) await drive.trash(f.id).catch(() => {});
        S.recipes.delete(e.path);
        S.dirty = false;
        dropDraft();
        toast(`${e.title} moved to the Google Drive trash.`);
        drive.publish();
        go('#/');
      } catch (err) { toast(err.message); renderAccount(); }
    };
  }

  $('#save').onclick = save;

  // One save at a time, also while the sign-in window or a question is open.
  async function save() {
    if (st.saving) return;
    st.saving = true;
    try { await saveNow(); } finally {
      st.saving = false;
      const b = $('#save'); if (b) b.disabled = false;
    }
  }

  async function saveNow() {
    const src = ta.value;
    const fm = readFrontmatter(src);
    const file = (st.file || slugify(fm.title || '')).replace(/[\\/:*?"<>|]+/g, '_').trim();
    if (!file) { toast('Give the recipe a title or a file name first.'); $('#file').focus(); return; }
    const p = parseRecipe(src, 1);
    if (p.errors?.length) {
      const goOn = await ask({
        title: 'This recipe has errors',
        body: `${p.errors[0]}. Save it anyway? The Cooklang app may not show it correctly.`,
        actions: [{ label: 'Keep editing', value: false }, { label: 'Save anyway', value: true }],
      });
      if (!goOn) return;
    }
    // Opened offline: get the Drive side first, now that there may be a connection.
    if (S.live !== 'on') {
      if (!navigator.onLine) { toast("You're offline. Your changes stay on this device: save again when you're back online."); return; }
      try { await drive.renewIfNeeded(); } catch (err) { toast(err.message); renderAccount(); return; }
      await goLive();
      if (S.live !== 'on') return;
      if (!isNew) e = S.recipes.get(e.path) || e;
    }
    if (!isNew && !e.driveId) { toast('This recipe is no longer in Google Drive. Copy your text before leaving.'); return; }
    const newPath = `${st.folder}/${file}`;
    if ((isNew || newPath !== e.path) && S.recipes.has(newPath)) {
      toast(`A recipe called ${file}.cook already exists in ${folderLabel(st.folder)}.`);
      return;
    }
    const folderId = S.drive.folders.get(st.folder);
    if (!folderId) { toast('That category no longer exists in Google Drive. Reload and try again.'); return; }

    // Step photos go by the step's number, so they follow their step. One
    // whose step is gone goes too, after asking.
    const follow = isNew ? { keep: [], lost: [] } : followSteps(e, stepList(parseRecipe(e.src, 1).recipe), stepList(p.recipe));
    if (follow.lost.length) {
      const n = follow.lost.length;
      const which = follow.lost.map(({ step }) => (step ? `"${step.text.length > 60 ? `${step.text.slice(0, 60).trim()}…` : step.text}"` : '')).filter(Boolean).join(' and ');
      const goOn = await ask({
        title: n === 1 ? 'A step with a photo is gone' : `${n} steps with a photo are gone`,
        body: `${which ? `It was: ${which} ` : ''}Saving moves ${n === 1 ? 'its photo' : 'their photos'} to the Google Drive trash.`,
        actions: [{ label: 'Keep editing', value: false }, { label: 'Save', value: true, primary: true }],
      });
      if (!goOn) return;
    }

    // Renew first, while we are still inside the tap, so the sign-in cannot
    // run out halfway through saving the recipe and its photo.
    try {
      await drive.renewIfNeeded();
    } catch (err) {
      toast(err.message);
      renderAccount();
      return;
    }
    watchSession();
    renderAccount();

    $('#save').disabled = true;
    $('#save-state').textContent = 'Saving…';
    let textSaved = false;
    try {
      // Every step that reached Drive is remembered at once, so saving again
      // after one that failed goes on from there.
      let meta;
      if (isNew) {
        meta = await drive.create(`${file}.cook`, folderId, src);
      } else {
        const current = await drive.getMeta(e.driveId);
        if (current.md5Checksum && current.md5Checksum !== st.loadedMd5) {
          const choice = await ask({
            title: 'This recipe changed in Google Drive',
            body: 'Someone (or the Cooklang app) saved a newer version after you opened it. Saving now replaces that version with yours.',
            actions: [{ label: 'Cancel', value: 'cancel' }, { label: 'Replace with mine', value: 'overwrite', danger: true }],
          });
          if (choice !== 'overwrite') throw Object.assign(new Error('Not saved.'), { quiet: true });
        }
        meta = await drive.updateContent(e.driveId, src);
        st.loadedMd5 = meta.md5Checksum;
        if (newPath !== e.path) {
          meta = await drive.moveRename(e.driveId, { name: `${file}.cook`, fromParent: S.drive.folders.get(e.folder), toParent: folderId });
        }
      }
      const stepsFailed = await textInDrive(meta, { src, file, newPath, follow });
      textSaved = true;
      await savePhoto(file, folderId);

      S.dirty = false;
      dropDraft();
      go(`#/r/${encPath(newPath)}`);
      const published = drive.publish();
      if (stepsFailed) toast('Saved, but not every step photo could be renamed. Check them under Edit, Step photos.');
      else published.then((soon) => toast(`Saved to Google Drive. Friends see it ${soon ? 'in a few minutes' : 'after the next update, within a day'}.`));
    } catch (err) {
      if (!err.quiet) toast(textSaved ? `The recipe is saved, but its photo is not. Save again to retry. ${err.message || ''}`.trim() : err.message || 'Saving failed.');
      if (err.code === 401) renderAccount();
      $('#save-state').textContent = S.dirty ? 'Unsaved changes' : '';
    }
  }

  /**
   * The text is in Drive under its name: from here on this editor is about
   * that recipe. The step photos follow; returns how many could not.
   */
  async function textInDrive(meta, { src, file, newPath, follow }) {
    const old = isNew ? null : e;
    const entry = makeEntry({
      path: newPath, src, md5: meta.md5Checksum, modified: Math.floor(Date.parse(meta.modifiedTime || new Date().toISOString()) / 1000),
      image: old?.image, imageMd5: old?.imageMd5,
    });
    entry.imageUrl = old?.imageUrl || null;
    entry.thumbUrl = old?.thumbUrl || null;
    entry.fullPending = old?.fullPending;
    entry.driveId = meta.id;
    entry.driveImage = old?.driveImage || null;
    if (old) S.recipes.delete(old.path);
    S.recipes.set(newPath, entry);
    S.drive.files.set(`${newPath}.cook`, meta);
    const moved = old && newPath !== old.path;
    if (moved) {
      S.drive.files.delete(`${old.path}.cook`);
      // The plan and the shopping list follow it.
      const op = { t: 'repath', from: old.path, to: newPath, title: entry.title };
      S.plan?.do(op);
      S.shop?.do(op);
    }
    e = entry;
    isNew = false;
    st.loadedMd5 = entry.md5;
    dropDraft();
    draftKey = `draft.${newPath}`;
    const steps = old ? await moveStepPhotos(old, follow, file, st.folder) : { photos: {}, failed: 0 };
    entry.stepPhotos = steps.photos;
    return steps.failed;
  }

  /** The dish photo: a new one is uploaded, and it gets the recipe's name and folder. */
  async function savePhoto(file, folderId) {
    const listed = (img) => {
      if (e.driveImage) for (const [p, f] of S.drive.files) if (f.id === e.driveImage.id) S.drive.files.delete(p);
      S.drive.files.set(`${e.folder}/${img.name}`, img);
      e.driveImage = img;
      if (e.fullPending) e.fullPending = img;
    };
    if (st.photo) {
      listed(e.driveImage
        ? await drive.updateContent(e.driveImage.id, st.photo, 'image/jpeg')
        : await drive.create(`${file}.jpg`, folderId, st.photo, 'image/jpeg'));
      e.imageUrl = e.thumbUrl = st.photoUrl;
      e.image = undefined;
      e.fullPending = null;
      e.imageMd5 = e.driveImage.md5Checksum;
    }
    const img = e.driveImage;
    if (!img) return;
    const name = `${file}${st.photo ? '.jpg' : extOf(img.name)}`;
    const parent = (img.parents || [])[0];
    if (img.name !== name || parent !== folderId) listed(await drive.moveRename(img.id, { name, fromParent: parent, toParent: folderId }));
  }
}
