// Static accessibility scan (stream 24). Heuristics over source text, not a
// DOM audit: it catches the common authoring misses early and complements
// keyboard/screen-reader testing (see docs/accessibility.md).
//
// Usage: node scripts/a11y-check.mjs [--json] [--strict] [path ...]
//   default paths: apps/web packages/ui packages/renderer
//   exit 1 when error-level findings exist (--strict: warnings too)
//
// Rules:
//   img-alt          <img>/<Image> without an alt attribute (alt="" is fine)
//   button-name      <button>/<IconButton> with no accessible name heuristic:
//                    no aria-label/aria-labelledby/title and no text content
//   input-label      <input>/<select>/<textarea> with no aria-label,
//                    (spread props in a file rendering a <label> are trusted)
//                    aria-labelledby, id matched by a label htmlFor in the
//                    same file, or enclosing <label>. Placeholder is not a label.
//   hex-colour       hex colour literal in packages/ui or packages/renderer
//                    (CONTRACTS.md: token vars only; mirrors scripts/lint.mjs)
//   positive-tabindex (warning) tabIndex greater than 0
//   clickable-div     (warning) onClick on div/span without role + tabIndex
//   hidden-label      <label hidden> (display:none removes it from the
//                     accessibility tree, so its control is unlabelled;
//                     use a visually-hidden class instead)
//   aria-label-no-role (warning) aria-label on div/span with no role:
//                     assistive tech ignores the label entirely
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const strict = args.includes('--strict');
const targets = args.filter((a) => !a.startsWith('--'));
const scanRoots = targets.length ? targets : ['apps/web', 'packages/ui', 'packages/renderer'];

const findings = []; // {rule, level, file, line, detail}
let filesScanned = 0;

function add(rule, level, file, line, detail) {
  findings.push({ rule, level, file, line, detail });
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  if (fs.statSync(dir).isFile()) {
    if (/\.(tsx|ts|css)$/.test(dir)) out.push(dir);
    return out;
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.next') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx|ts|css)$/.test(e.name)) out.push(p);
  }
  return out;
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

/**
 * Find opening tags named `name` in JSX source. Scans past {expressions}
 * (tracking brace depth and quotes) so `onClick={() => f()}` does not end
 * the tag early. Returns [{index, attrs, selfClosing, end}].
 */
function findTags(src, name) {
  const tags = [];
  const re = new RegExp(`<${name}(?=[\\s/>])`, 'g');
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + name.length + 1;
    let depth = 0;
    let quote = null;
    while (i < src.length) {
      const c = src[i];
      if (quote) {
        if (c === quote && src[i - 1] !== '\\') quote = null;
      } else if (c === '"' || c === "'" || c === '`') quote = c;
      else if (c === '{') depth++;
      else if (c === '}') depth = Math.max(0, depth - 1);
      else if (c === '>' && depth === 0) break;
      i++;
    }
    const attrs = src.slice(m.index + name.length + 1, i);
    tags.push({ index: m.index, attrs, selfClosing: /\/\s*$/.test(attrs), end: i + 1 });
  }
  return tags;
}

const hasAttr = (attrs, name) => new RegExp(`(^|\\s)${name}(\\s*=|\\s|$)`).test(attrs);
const attrValue = (attrs, name) => {
  const m = attrs.match(new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\\{([^}]*)\\})`));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : null;
};

/** Inner JSX between an opening tag and its closing tag (no nesting support). */
function innerJsx(src, tag, name) {
  if (tag.selfClosing) return '';
  const close = src.indexOf(`</${name}>`, tag.end);
  return close === -1 ? '' : src.slice(tag.end, close);
}

/** Heuristic: does this button content give it an accessible name? */
function contentHasName(inner) {
  // Text outside expressions/tags.
  const text = inner.replace(/\{[^}]*\}/g, ' ').replace(/<[^>]*>/g, ' ');
  if (/[\p{L}\p{N}]/u.test(text)) return true;
  // Expressions: a string literal or a plain identifier/member (e.g. {label},
  // {t(locale, 'common.save')}) probably renders text; icon-only expressions
  // ({icon}, <Icon/>) do not. Nested JSX text was already checked above.
  for (const expr of inner.match(/\{[^{}]*\}/g) ?? []) {
    if (/['"`][^'"`]*[\p{L}\p{N}]/u.test(expr)) return true;
    if (/^\{\s*[A-Za-z_$][\w$.]*\s*\}$/.test(expr) && !/icon/i.test(expr)) return true;
    if (/\bt\s*\(/.test(expr)) return true;
  }
  return false;
}

function checkTsx(file, src) {
  const rel = path.relative(root, file);

  for (const name of ['img', 'Image']) {
    for (const tag of findTags(src, name)) {
      if (tag.attrs.includes('{...')) continue; // alt may arrive via spread props
      if (!hasAttr(tag.attrs, 'alt')) {
        add('img-alt', 'error', rel, lineOf(src, tag.index),
          `<${name}> without alt (use alt="" only if purely decorative)`);
      }
    }
  }

  for (const name of ['button', 'IconButton']) {
    for (const tag of findTags(src, name)) {
      const named =
        tag.attrs.includes('{...') || // name may arrive via spread props
        hasAttr(tag.attrs, 'aria-label') ||
        hasAttr(tag.attrs, 'aria-labelledby') ||
        hasAttr(tag.attrs, 'title') ||
        (name === 'IconButton' && hasAttr(tag.attrs, 'label'));
      if (!named && !contentHasName(innerJsx(src, tag, name))) {
        add('button-name', 'error', rel, lineOf(src, tag.index),
          `<${name}> with no accessible name (add text, aria-label or title)`);
      }
    }
  }

  // htmlFor="x", htmlFor={'x'} and htmlFor={id} (matched against id={id}).
  const labelFors = new Set(
    [...src.matchAll(/htmlFor\s*=\s*(?:"([^"]+)"|\{\s*['"`]([^'"`]+)['"`]\s*\}|\{\s*([A-Za-z_$][\w$]*)\s*\})/g)]
      .map((m) => m[1] ?? m[2] ?? m[3]),
  );
  for (const name of ['input', 'select', 'textarea']) {
    for (const tag of findTags(src, name)) {
      const type = attrValue(tag.attrs, 'type');
      if (name === 'input' && ['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
      if (hasAttr(tag.attrs, 'aria-label') || hasAttr(tag.attrs, 'aria-labelledby')) continue;
      // Component primitive: id/aria-label arrive via spread and the same
      // file renders the matching <label htmlFor>.
      if (tag.attrs.includes('{...') && labelFors.size) continue;
      const id = attrValue(tag.attrs, 'id');
      if (id && labelFors.has(id.replace(/['"`]/g, ''))) continue;
      // Wrapped in a <label> that has not closed before this tag?
      const before = src.slice(Math.max(0, tag.index - 600), tag.index);
      if (before.lastIndexOf('<label') > before.lastIndexOf('</label>')) continue;
      add('input-label', 'error', rel, lineOf(src, tag.index),
        `<${name}> with no label (placeholder does not count)`);
    }
  }

  for (const m of src.matchAll(/tabIndex\s*=\s*\{?\s*([1-9]\d*)/g)) {
    add('positive-tabindex', 'warning', rel, lineOf(src, m.index),
      `tabIndex={${m[1]}} breaks natural tab order; use 0 or -1`);
  }

  for (const tag of findTags(src, 'label')) {
    if (hasAttr(tag.attrs, 'hidden')) {
      add('hidden-label', 'error', rel, lineOf(src, tag.index),
        '<label hidden> is removed from the accessibility tree; use a visually-hidden class');
    }
  }

  for (const name of ['div', 'span']) {
    for (const tag of findTags(src, name)) {
      if (hasAttr(tag.attrs, 'aria-label') && !hasAttr(tag.attrs, 'role')) {
        add('aria-label-no-role', 'warning', rel, lineOf(src, tag.index),
          `<${name} aria-label> without role is ignored by assistive tech; add role="group"/"region" or drop the label`);
      }
      if (hasAttr(tag.attrs, 'onClick') && !hasAttr(tag.attrs, 'role')) {
        add('clickable-div', 'warning', rel, lineOf(src, tag.index),
          `<${name} onClick> without role/tabIndex/keyboard handler; prefer <button>`);
      }
    }
  }
}

function checkHex(file, src) {
  const rel = path.relative(root, file);
  if (!/^packages\/(ui|renderer)\//.test(rel)) return;
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      add('hex-colour', 'error', rel, i + 1,
        `${m[0]} — use a token var from design/system/tokens.css`);
    }
  });
}

for (const target of scanRoots) {
  for (const file of walk(path.resolve(root, target))) {
    filesScanned++;
    const src = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.tsx')) checkTsx(file, src);
    checkHex(file, src);
  }
}

findings.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
const errors = findings.filter((f) => f.level === 'error');
const warnings = findings.filter((f) => f.level === 'warning');

if (asJson) {
  console.log(JSON.stringify({ filesScanned, errors: errors.length, warnings: warnings.length, findings }, null, 2));
} else {
  console.log(`a11y-check: scanned ${filesScanned} files under ${scanRoots.join(', ')}`);
  const byRule = new Map();
  for (const f of findings) byRule.set(f.rule, [...(byRule.get(f.rule) ?? []), f]);
  for (const [rule, list] of byRule) {
    console.log(`\n${rule} (${list.length}, ${list[0].level})`);
    for (const f of list) console.log(`  ${f.file}:${f.line}  ${f.detail}`);
  }
  console.log(`\n${errors.length} errors, ${warnings.length} warnings`);
  if (!findings.length) console.log('No findings. Heuristics only — keyboard and screen-reader passes still required.');
}

process.exit(errors.length || (strict && warnings.length) ? 1 : 0);
