// The steps of a recipe, for its step photos. The site counts them with the
// official Cooklang parser, which is too heavy for the free plan's CPU time,
// so this counts them with a few plain rules; test/steps.test.mjs checks that
// both agree. Which photo goes with which step is shared with the site.

/** Every step in order with its place and its plain text. */
export function stepsOf(source) {
  const body = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
    .replace(/^\s*---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/, '')
    .replace(/\[-[\s\S]*?(?:-\]|$)/g, '');
  /** @type {import('../../app/js/steps.js').Step[]} */
  const steps = [];
  let s = 1, n = 0, section = '';
  let used = false; // the section has a heading, a step or a note
  let block = []; // the lines of the paragraph so far
  const close = () => {
    const lines = block;
    block = [];
    if (!lines.length) return;
    used = true;
    if (lines[0].startsWith('>')) return; // a note
    steps.push({ s, n: ++n, flat: steps.length + 1, section, text: plain(lines.join(' ')) });
  };
  for (const raw of body.split('\n')) {
    const line = raw.replace(/--.*$/, '').trim();
    if (!line) { close(); continue; } // empty, or only a comment
    if (line.startsWith('>>')) { close(); continue; } // old style metadata
    if (line.startsWith('=')) {
      close();
      if (used) s++;
      used = true;
      n = 0;
      section = line.replace(/^=+\s*|\s*=+$/g, '');
      continue;
    }
    block.push(line);
  }
  close();
  return steps;
}

/** A step without its markup: "Heat @oil{2%tbsp} for ~{3%minutes}" -> "Heat oil for 3 minutes". */
function plain(text) {
  return text
    .replace(/([@#~])[?&+-]*([^@#~{}\n]*)\{([^}]*)\}(?:\([^)]*\))?/g, (_, kind, name, amount) => (kind === '~' ? amount.replace('%', ' ') || name : label(name)))
    .replace(/[@#~][?&+-]*([\p{L}\p{N}_]+)/gu, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
const label = (name) => name.split('|').pop().split('/').pop().trim();
