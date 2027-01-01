// Small helpers. No page logic here.
const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(s);
export const fromUtf8 = (b) => new TextDecoder('utf-8', { fatal: true }).decode(b);

export const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function b64(bytes) {
  const out = [];
  const step = 0x6000; // a multiple of 3, so the pieces join cleanly
  for (let i = 0; i < bytes.length; i += step) {
    out.push(btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + step))));
  }
  return out.join('');
}
export function unb64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export const sha256hex = async (b) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b)));

// The id Git gives a file: SHA-1 over "blob <length>", a zero byte, then the bytes.
export async function gitId(bytes) {
  const head = utf8(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-1', all)));
}

export function size(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const two = (n) => String(n).padStart(2, '0');
export const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const clock = (d) => two(d.getHours()) + two(d.getMinutes()) + two(d.getSeconds());
export const stamp = (d = new Date()) => `${day(d)}_${two(d.getHours())}${two(d.getMinutes())}`;
export const when = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'unknown date' : `${day(d)} ${two(d.getHours())}:${two(d.getMinutes())}`;
};

// These need their text form, not the element's property of the same name.
const ATTR = new Set(['spellcheck', 'translate', 'autocorrect', 'role', 'list']);
// Builds one page element. Text always goes in as text, never as markup.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && !ATTR.has(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  put(el, ...kids);
  return el;
}
export function put(el, ...kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === undefined || k === null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
// The line under a button. A text that ends with "…" means "please wait": it gets a turning circle instead.
export function tell(el, text, bad) {
  const busy = !bad && /…( \d+%)?$/.test(text || '');
  el.className = bad ? 'note bad' : busy ? 'note busy' : 'note';
  el.textContent = busy ? text.replace('…', '') : text;
}
export const fill = (el, ...kids) => { el.replaceChildren(); return put(el, ...kids); };

// An action that needs a second press. It goes back to its first label after 8 seconds.
// A double-click counts as one press.
export function twoPress(label, sure, run, cls = 'quiet', what = '') {
  let armed = 0;
  const b = h('button', { type: 'button', class: cls, 'aria-live': 'polite', onclick: (e) => {
    if (e.detail > 1) return;
    if (armed) { reset(); run(b); return; }
    text(sure);
    b.classList.add('armed');
    armed = setTimeout(reset, 8000);
  } }, label);
  function text(t) { b.textContent = t; if (what) b.setAttribute('aria-label', `${t}: ${what}`); }
  text(label);
  function reset() { clearTimeout(armed); armed = 0; text(label); b.classList.remove('armed'); }
  return b;
}

export function copyButton(label, get) {
  const b = h('button', { type: 'button', class: 'quiet', 'aria-live': 'polite', onclick: async () => {
    try { await navigator.clipboard.writeText(get()); b.textContent = 'Copied'; } catch { b.textContent = 'Could not copy'; }
    setTimeout(() => { b.textContent = label; }, 3000);
  } }, label);
  return b;
}

// Hands a file to the browser to save. The type is always generic, so nothing opens in the site.
export function saveToDisk(blob, name) {
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
