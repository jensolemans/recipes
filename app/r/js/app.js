// A rescue for shared links (r/<name>, made by build.py) on a device that still
// has the offline helper from before those pages. That one answers every page
// with index.html, which then looks for its script here instead of in js/.
// Goes on to the recipe. Can be removed once every device had a newer version.
const name = location.pathname.split('/').pop().replace(/\.html$/, '');
let hash = '#/';
try {
  const { recipes } = await fetch('../data/recipes.json').then((r) => r.json());
  const hit = recipes.find((r) => r.page === name) || recipes.find((r) => r.path.split('/').pop() === name);
  if (hit) hash = `#/r/${hit.path.split('/').map(encodeURIComponent).join('/')}${location.search}`;
} catch { /* then just the home page */ }
location.replace(`../${hash}`);
