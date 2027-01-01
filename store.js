// The files repo: reading it, saving a drop as one commit, removing, marking, downloading.
import { S } from './settings.js';
import { GhError } from './github.js';
import { cleanPath, Taken } from './names.js';
import { b64, count, day, fromUtf8, gitId, hex, rand, size, sleep, unb64, utf8 } from './util.js';

const README = 'README.md';
// The page's own folder in the files repo. A repo that was started under the old name keeps it.
const indexOf = (dir) => `${dir}/index.json`;
const [DIR, OLD_DIR] = [`.${S.NAME}`, `.${S.OLD_NAME}`];
// Where the recovery code is. x is a config or a session: the link to it must be known before the repo can be read.
export const recoveryPath = (x) => `${x.names ? DIR : OLD_DIR}/recovery.txt`;
const CODES = [`${DIR}/recovery.txt`, `${OLD_DIR}/recovery.txt`];
const SHA = /^[0-9a-f]{40}$/;

// ---- optional file encryption ----

export const importFileKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function sealBytes(key, bytes, label) {
  const iv = rand(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(label) }, key, bytes));
  const out = new Uint8Array(12 + data.length);
  out.set(iv);
  out.set(data, 12);
  return out;
}
const openBytes = async (key, sealed, label) => new Uint8Array(await crypto.subtle.decrypt(
  { name: 'AES-GCM', iv: sealed.subarray(0, 12), additionalData: utf8(label) }, key, sealed.subarray(12)));

// A piece's label holds its file and its place, so pieces cannot be swapped or reordered.
const pieceLabel = (fid, i, n) => `dropnest-file|1|${fid}|${i}|${n}`;

// ---- the index: what Git itself does not record ----
// drops: folder -> { created, keep, once, got }     got: path -> content id of each file that was downloaded
// split: path   -> { size, parts, enc?, fid? }
// zips:  path   -> [{ n: name, s: size }]   the files inside an archive DropYourFiles packed

// Tables without inherited names, so a drop called "__proto__" is only a name.
const table = (from) => Object.assign(Object.create(null), from);
const newIndex = () => ({ v: 1, drops: table(), split: table(), zips: table(), head: null });

const isTable = (x) => x && typeof x === 'object' && !Array.isArray(x);
const strings = (x) => Array.isArray(x) && x.every((s) => typeof s === 'string');

function readShape(j) {
  const bad = () => { throw new Error('The list DropYourFiles keeps in the files repo (index.json in the folder .dropyourfiles or .dropnest) is damaged. Nothing was changed. On GitHub, open that file\'s history and restore an earlier version.'); };
  if (!isTable(j) || j.v !== 1 || !isTable(j.drops) || !isTable(j.split)) bad();
  if (j.zips !== undefined && !isTable(j.zips)) bad();
  // JSON.parse makes "__proto__" an ordinary own name; these copies keep it that way.
  const ix = { v: 1, drops: table(), split: table(), zips: table(), head: SHA.test(j.head) ? j.head : null };
  for (const [k, d] of Object.entries(j.drops)) {
    if (!isTable(d) || (d.got !== undefined && (!isTable(d.got) || !strings(Object.values(d.got))))) bad();
    ix.drops[k] = { ...d, got: table(d.got) };
  }
  for (const [k, f] of Object.entries(j.split)) {
    if (!isTable(f) || !Number.isInteger(f.size) || f.size < 0 || !strings(f.parts) || !f.parts.length
      || (f.enc && typeof f.fid !== 'string')) bad();
    ix.split[k] = { ...f };
  }
  for (const [k, z] of Object.entries(j.zips || {})) {
    if (!Array.isArray(z) || !z.every((e) => isTable(e) && typeof e.n === 'string' && Number.isInteger(e.s))) bad();
    ix.zips[k] = z;
  }
  return ix;
}

async function readIndex(s, sha) {
  if (s.indexCache?.sha === sha) return readShape(JSON.parse(s.indexCache.text));
  const bytes = await s.gh.blob(sha);
  if (await gitId(bytes) !== sha) throw new Error('The list from GitHub arrived damaged. Try again.');
  let text;
  let j;
  try { text = fromUtf8(bytes); j = JSON.parse(text); } catch { return readShape(null); }
  if (j && typeof j.enc === 'string') {
    if (!s.fileKey) throw new Error('The files in this repo are encrypted, and this setup does not have their key. Run setup again and carry the old key over.');
    try {
      text = fromUtf8(await openBytes(s.fileKey, unb64(j.enc), 'dropnest-index|1'));
      j = JSON.parse(text);
    } catch { throw new Error('The encrypted list does not open with this setup\'s file key. It belongs to another setup, or it was changed.'); }
  }
  const ix = readShape(j);
  s.indexCache = { sha, text };
  return ix;
}

// ---- reading the repo ----

export async function checkPrivate(s) {
  const info = await s.gh.info();
  if (info.private !== true) {
    throw new GhError('The files repo is public. DropYourFiles stopped. Make it private on GitHub (Settings, General, Danger Zone), then try again.', 0, 'public');
  }
  s.repoKB = info.size || 0;
  return info;
}

export async function loadState(s) {
  const info = await checkPrivate(s);
  const branch = info.default_branch || 'main';
  let head = await s.gh.head(branch);
  // GitHub can answer with the state from just before our own last save. Give it a moment.
  for (let i = 0; i < 3 && s.last && head === s.last.parent; i++) {
    await sleep(600 * (i + 1));
    head = await s.gh.head(branch);
  }
  const st = { branch, head, repoKB: info.size || 0, files: new Map(), index: newIndex(), tree: null, dir: DIR };
  if (!head) return st;
  st.tree = (await s.gh.commit(head)).tree.sha;
  const list = await s.gh.tree(st.tree);
  if (list.truncated) {
    throw new Error('The files repo is too large for GitHub to list in one answer. DropYourFiles stopped so that nothing gets lost. Remove old drops on GitHub, or start a new files repo.');
  }
  for (const e of list.tree) if (e.type === 'blob') st.files.set(e.path, { sha: e.sha, size: e.size || 0 });
  st.dir = !st.files.has(indexOf(DIR)) && st.files.has(indexOf(OLD_DIR)) ? OLD_DIR : DIR;
  const list2 = st.files.get(indexOf(st.dir));
  if (list2) st.index = await readIndex(s, list2.sha);
  return st;
}

export function expired(d, now = Date.now()) {
  if (!d || d.keep) return false;
  if (d.once && d.pickedUp) return true;
  const t = Date.parse(d.created);
  return !Number.isNaN(t) && now - t >= S.EXPIRE_DAYS * 86400000;
}

// Names a file's exact content, so a new file under an old name is not taken for the old one.
const contentId = (f) => f.parts.map((p) => p.sha).join();

// Turns the repo's state into drops: [{ name, meta, files: [{ path, name, size, parts, enc, fid, zip }] }]
export function listDrops(st) {
  const drops = new Map();
  const pieces = new Set();
  const add = (path, f) => {
    const cut = path.indexOf('/');
    if (cut < 1) return;
    const name = path.slice(0, cut);
    if (!drops.has(name)) drops.set(name, { name, meta: st.index.drops[name] || {}, files: [] });
    drops.get(name).files.push({ path, name: path.slice(cut + 1), zip: st.index.zips[path] || null, ...f });
  };
  for (const [path, f] of Object.entries(st.index.split)) {
    f.parts.forEach((p) => pieces.add(p));
    const parts = f.parts.map((p) => st.files.get(p));
    if (parts.every(Boolean)) add(path, { size: f.size, parts, enc: !!f.enc, fid: f.fid });
  }
  for (const [path, f] of st.files) {
    if (path.startsWith('.') || pieces.has(path)) continue;
    add(path, { size: f.size, parts: [f], enc: false });
  }
  const out = [...drops.values()];
  for (const d of out) {
    d.files.sort((a, b) => (a.name < b.name ? -1 : 1));
    // "Picked up" is worked out from what is there now, never remembered.
    const have = d.files.filter((f) => d.meta.got?.[f.path] === contentId(f)).length;
    d.meta = { ...d.meta, have, pickedUp: have === d.files.length };
  }
  return out.sort((a, b) => String(b.meta.created || '').localeCompare(String(a.meta.created || '')) || (a.name < b.name ? 1 : -1));
}

// True when the commit our last save was built on is no longer part of the history.
// Remembered for the whole session, because our own next save would hide the traces.
export async function historyRewritten(s, st) {
  if (s.rewritten) return true;
  if (st.head === s.last?.sha) return false;
  s.rewritten = await isRewritten(s, st);
  return s.rewritten;
}
async function isRewritten(s, st) {
  if (!st.index.head || !st.head || st.index.head === st.head) return false;
  try {
    const { status } = await s.gh.compare(st.index.head, st.head);
    return status !== 'ahead' && status !== 'identical';
  } catch (e) {
    if (e.status === 404) return true;
    throw e;
  }
}

// ---- the README list, for people who open the repo on GitHub ----

// Names go in as code, so nothing in a name can become a link, a picture or a mention.
export function asCode(name) {
  const longest = Math.max(0, ...(name.match(/`+/g) || []).map((r) => r.length));
  const fence = '`'.repeat(longest + 1);
  const pad = name.startsWith('`') || name.endsWith('`') ? ' ' : '';
  return fence + pad + name + pad + fence;
}

export function readmeText(st, s) {
  const code = CODES.find((p) => st.files.has(p));
  const top = '# My drops\n\nThis list is written by DropYourFiles at every change. Do not edit it by hand.\n\n'
    + (code ? `Passphrase forgotten? [Open your recovery code](${code}), copy it, and paste it on the DropYourFiles page.\n\n` : '');
  const drops = listDrops(st);
  if (s.fileKey && !s.readmeList) {
    const plain = drops.flatMap((d) => d.files).filter((f) => !f.enc).length;
    return top + 'What was dropped since file encryption was turned on is encrypted, names included. Open DropYourFiles to see it.\n'
      + (plain ? `\n${count(plain, 'file')} in this repo ${plain === 1 ? 'is' : 'are'} not encrypted.\n` : '');
  }
  if (!drops.length) return top + 'No drops yet.\n';
  const out = [];
  let shown = 0;
  let hidden = 0;
  for (const d of drops) {
    if (shown + d.files.length > S.README_FILES && shown) { hidden++; continue; }
    const m = d.meta;
    const t = Date.parse(m.created);
    const facts = [count(d.files.length, 'file')];
    if (!Number.isNaN(t)) {
      facts.push('dropped ' + day(new Date(t)));
      facts.push(m.keep ? 'kept' : 'expires ' + day(new Date(t + S.EXPIRE_DAYS * 86400000)));
    }
    if (m.pickedUp) facts.push('picked up');
    out.push(`- ${asCode(d.name)}: ${facts.join(', ')}`);
    for (const f of d.files.slice(0, S.README_FILES)) {
      out.push(`  - ${asCode(f.name)} (${size(f.size)})`);
      for (const z of (f.zip || []).slice(0, 100)) out.push(`    - ${asCode(z.n)} (${size(z.s)})`);
      if (f.zip?.length > 100) out.push(`    - and ${f.zip.length - 100} more`);
    }
    if (d.files.length > S.README_FILES) out.push(`  - and ${d.files.length - S.README_FILES} more`);
    shown += d.files.length;
  }
  if (hidden) out.push(`\n${count(hidden, 'older drop')} not shown here. Open DropYourFiles to see them.`);
  return top + out.join('\n') + '\n';
}

// ---- saving ----

const START_TEXT = '# My drops\n\nNo drops yet.\n';

// An empty repo has no branch to build on, so the first save is one small file.
export async function startRepo(s) {
  try {
    await s.gh.putFile(README, START_TEXT, 'DropYourFiles: start');
  } catch (e) {
    // Another device may have started it a moment ago.
    if (e.status !== 409 && e.status !== 422) throw e;
  }
}

// Saves run one after another, so two actions on this page never race each other.
function inLine(s, run) {
  const next = (s.line || Promise.resolve()).then(run, run);
  s.line = next.catch(() => {});
  return next;
}

// change(st) gets a fresh copy of the repo's state and returns { add: [{path, sha, size}], del: [path] },
// or null when there is nothing to do. It may edit st.index. It runs again on every try.
// cancel, point: a drop can be cancelled up to the moment before its commit becomes visible.
function save(s, action, detail, change, tried = [], cancel = null, point = null) {
  return inLine(s, async () => {
    let last = null;
    for (let t = 0; t < S.SAVE_TRIES; t++) {
      if (t) await sleep(300 * 2 ** t + Math.random() * 300);
      let st = await loadState(s);
      if (!st.head) {
        await startRepo(s);
        for (let i = 0; i < 4 && !st.head; i++) { await sleep(i * 500); st = await loadState(s); }
        if (!st.head) throw new Error('The files repo is empty and could not be started. Add any file to it on GitHub, then try again.');
      }
      // An earlier try may have been saved although GitHub first answered as if it was not.
      for (const sha of tried) if (await contains(s, st.head, sha)) { s.last = { parent: null, sha }; return sha; }
      if (!t) await historyRewritten(s, st);
      const ch = await change(st);
      if (!ch) return null;
      const del = (ch.del || []).filter((p) => st.files.has(p));
      del.forEach((p) => st.files.delete(p));
      (ch.add || []).forEach((f) => st.files.set(f.path, { sha: f.sha, size: f.size }));
      prune(st);
      st.index.head = st.head;
      const text = JSON.stringify(st.index, null, 1) + '\n';
      const stored = s.fileKey
        ? JSON.stringify({ v: 1, enc: b64(await sealBytes(s.fileKey, utf8(text), 'dropnest-index|1')) }) + '\n'
        : text;
      const entry = (path, more) => ({ path, mode: '100644', type: 'blob', ...more });
      let sha;
      try {
        const tree = await s.gh.putTree(st.tree, [
          ...del.map((p) => entry(p, { sha: null })),
          ...(ch.add || []).map((f) => entry(f.path, { sha: f.sha })),
          entry(indexOf(st.dir), { content: stored }),
          entry(README, { content: readmeText(st, s) }),
        ], cancel);
        sha = await s.gh.putCommit(s.fileKey ? action : `${action}: ${detail}`, tree, st.head, cancel);
      } catch (e) {
        if (e.kind !== 'conflict') throw e;
        last = e;
        continue;
      }
      // From here on there is no way back: the next call may arrive even if its answer does not.
      point?.();
      tried.push(sha);
      try {
        await s.gh.moveBranch(st.branch, sha);
        s.last = { parent: st.head, sha };
        return sha;
      } catch (e) {
        if (!['conflict', 'refused', 'network', 'server'].includes(e.kind)) throw e;
        last = e;
        // The answer can get lost after GitHub already saved. Look before trying again,
        // or the same drop would be saved twice.
        if (await contains(s, await s.gh.head(st.branch), sha)) { s.last = { parent: st.head, sha }; return sha; }
      }
    }
    throw new GhError(`The save did not go through after ${S.SAVE_TRIES} tries. Nothing was lost. Try again. (${last.message})`, last.status, 'overtaken');
  });
}

// True when a commit is part of the history that ends at head.
async function contains(s, head, sha) {
  if (head === sha) return true;
  if (!head) return false;
  try {
    return ['ahead', 'identical'].includes((await s.gh.compare(sha, head)).status);
  } catch (e) {
    if (e.status === 404) return false;
    throw e;
  }
}

// Drops records of files and folders that are no longer there.
function prune(st) {
  const { split, drops, zips } = st.index;
  for (const [path, f] of Object.entries(split)) if (!f.parts.every((p) => st.files.has(p))) delete split[path];
  const live = new Set([...st.files.keys(), ...Object.keys(split)]);
  for (const p of Object.keys(zips)) if (!live.has(p)) delete zips[p];
  const folders = new Set([...live].filter((p) => p.includes('/')).map((p) => p.slice(0, p.indexOf('/'))));
  for (const name of Object.keys(drops)) if (!folders.has(name)) delete drops[name];
  for (const d of listDrops(st)) {
    const { got } = drops[d.name] || {};
    const ids = new Map(d.files.map((f) => [f.path, contentId(f)]));
    for (const p of Object.keys(got || {})) if (got[p] !== ids.get(p)) delete got[p];
  }
}

// ---- a drop ----

// How many uploads a set of files needs.
export const uploadsFor = (files, enc) =>
  files.reduce((n, f) => n + (enc || f.blob.size > S.MAX_WHOLE ? Math.max(1, Math.ceil(f.blob.size / S.PART)) : 1), 0);

// A job remembers what already arrived, so trying again does not send it twice.
// items: [{ path, blob, zip? }]
export function newJob(folder, items, once) {
  const list = items.map((i) => ({ ...i, path: cleanPath(i.path), fid: hex(rand(8)) }));
  // Inside one drop, a file never takes the name of a folder or of another file.
  const taken = new Taken([]);
  list.forEach((i) => taken.addFolders(i.path));
  for (const i of list) { i.path = taken.free(i.path); taken.add(i.path); }
  return { folder, once, paused: false, sent: new Map(), tried: [], items: list };
}

async function sendPiece(s, job, { it, k, key }, cancel) {
  let bytes;
  try {
    bytes = new Uint8Array(await (it.whole ? it.blob : it.blob.slice(k * S.PART, (k + 1) * S.PART)).arrayBuffer());
  } catch {
    throw new Error(`"${it.path}" could not be read. It may have been changed, moved or deleted since you picked it. Pick it again.`);
  }
  if (s.fileKey) bytes = await sealBytes(s.fileKey, bytes, pieceLabel(it.fid, k, it.n));
  const want = await gitId(bytes);
  const got = await s.gh.putBlob(bytes, cancel);
  if (got !== want) throw new Error(`"${it.path}" did not arrive as it was sent. Nothing was saved. Try again.`);
  job.sent.set(key, { sha: want, size: bytes.length, at: s.fileKey ? hex(rand(16)) : null });
}

// cancel: a signal. It works until onLast is called; nothing is visible in the repo before that.
export async function dropFiles(s, job, onProgress, cancel = null, onLast = null) {
  const cancelled = () => { if (cancel?.aborted) throw new GhError('Cancelled.', 0, 'cancelled'); };
  const now = await loadState(s); // also checks that the repo is still private
  if (!now.head) await startRepo(s);
  // An earlier try may have been saved although its answer never came back.
  for (const sha of job.tried) if (now.head && await contains(s, now.head, sha)) return;
  cancelled();
  places(now, job); // a name that cannot work is said before anything is sent
  const total = uploadsFor(job.items, !!s.fileKey);
  let done = 0;
  const tasks = [];
  for (const [i, it] of job.items.entries()) {
    it.whole = !s.fileKey && it.blob.size <= S.MAX_WHOLE;
    it.n = it.whole ? 1 : Math.max(1, Math.ceil(it.blob.size / S.PART));
    for (let k = 0; k < it.n; k++) tasks.push({ it, k, key: `${i}:${k}`, size: it.whole ? it.blob.size : Math.min(S.PART, it.blob.size - k * S.PART) });
  }
  const unpaused = async () => {
    while (job.paused) { await sleep(150); if (s.gh.stopped) throw new GhError('Locked.', 0, 'locked'); cancelled(); }
    cancelled();
  };
  // Small files go a few at a time; a large piece goes alone, so memory stays low.
  const running = new Set();
  let bytes = 0;
  let failure = null;
  for (const t of tasks) {
    if (job.sent.has(t.key)) { done++; continue; }
    while (!failure && running.size && (running.size >= S.AT_ONCE || bytes + t.size > S.TOGETHER)) await Promise.race(running);
    try { await unpaused(); } catch (e) { failure ||= e; }
    if (failure) break;
    onProgress?.({ done, total, name: t.it.path });
    bytes += t.size;
    const one = sendPiece(s, job, t, cancel).then(() => { done++; onProgress?.({ done, total, name: t.it.path }); }, (e) => { failure ||= e; })
      .finally(() => { bytes -= t.size; running.delete(one); });
    running.add(one);
  }
  await Promise.all(running); // what is on its way may still arrive, and is then remembered
  if (failure) throw failure;
  await unpaused();
  onProgress?.({ done, total, name: '' });
  try {
    await save(s, 'drop', `${job.folder} (${count(job.items.length, 'file')})`, (st) => addDrop(s, st, job), job.tried, cancel, () => { cancelled(); onLast?.(); });
  } catch (e) {
    if (e.kind === 'refused' || e.kind === 'missing') job.sent.clear(); // GitHub may have cleaned up the pieces
    throw e;
  }
}

// Where each file of a drop goes, in the repo as it is now.
function places(st, job) {
  const now = new Date();
  const taken = new Taken([...st.files.keys(), ...Object.keys(st.index.split)]);
  // "Tax" goes into an existing "tax".
  const folder = listDrops(st).map((d) => d.name).find((n) => n.toLowerCase() === job.folder.toLowerCase()) || job.folder;
  const paths = job.items.map((it) => {
    const wanted = `${folder}/${it.path}`;
    const block = taken.blockedBy(wanted);
    if (block) throw new Error(`"${it.path}" cannot be saved: "${block}" is already the name of a file, so it cannot also be a folder. Use another folder name.`);
    const path = taken.free(wanted, now);
    taken.add(path);
    return path;
  });
  return { folder, paths };
}

function addDrop(s, st, job) {
  const { folder, paths } = places(st, job);
  const add = [];
  for (const [i, it] of job.items.entries()) {
    const path = paths[i];
    const pieces = Array.from({ length: it.n }, (_, k) => job.sent.get(`${i}:${k}`));
    const at = pieces.map((p, k) => (p.at ? `${st.dir}/data/${p.at}` : it.whole ? path : `${path}.dnpart/${String(k + 1).padStart(3, '0')}`));
    pieces.forEach((p, k) => { add.push({ path: at[k], sha: p.sha, size: p.size }); });
    delete st.index.split[path];
    if (!it.whole) st.index.split[path] = { size: it.blob.size, parts: at, ...(s.fileKey ? { enc: true, fid: it.fid } : {}) };
    if (it.zip) st.index.zips[path] = it.zip;
  }
  const old = st.index.drops[folder] || {};
  st.index.drops[folder] = {
    created: new Date().toISOString(), keep: !!old.keep, once: !!old.once || !!job.once, got: old.got || table(),
  };
  return { add };
}

// ---- removing and marking ----

const sameFile = (a, b) => contentId(a) === contentId(b);
const storedAt = (st, path) => st.index.split[path]?.parts || [path];
const findDrop = (st, name) => listDrops(st).find((d) => d.name === name);

// Removes only the files this page showed. Something another device added meanwhile stays.
export const removeFiles = (s, files, action, detail) => save(s, action, detail, (st) => {
  const now = new Map(listDrops(st).flatMap((d) => d.files).map((f) => [f.path, f]));
  const del = files.filter((f) => now.has(f.path) && sameFile(f, now.get(f.path))).flatMap((f) => storedAt(st, f.path));
  return del.length ? { del } : null;
});

// drops: the expired drops as this page showed them.
export const removeExpired = (s, drops) => save(s, 'expired', count(drops.length, 'drop'), (st) => {
  // Checked again on the newest state: another device may have pressed "Keep" or added a file.
  const shown = new Map(drops.flatMap((d) => d.files).map((f) => [f.path, f]));
  const del = listDrops(st).filter((d) => expired(d.meta)).flatMap((d) => d.files)
    .filter((f) => shown.has(f.path) && sameFile(f, shown.get(f.path))).flatMap((f) => storedAt(st, f.path));
  return del.length ? { del } : null;
});

// The recovery code. Its text comes from lock.js; null takes the file away (Git's history keeps it).
export async function setRecovery(s, code) {
  if (code === null) { await save(s, 'recovery code', 'off', (st) => (CODES.some((p) => st.files.has(p)) ? { del: CODES } : null)); return; }
  const path = recoveryPath(s);
  const bytes = utf8(`This code opens your DropYourFiles without the passphrase. Keep it to yourself.\n\n${code}\n`);
  await loadState(s); // checks that the repo is still private
  const sha = await s.gh.putBlob(bytes);
  await save(s, 'recovery code', 'on', () => ({ add: [{ path, sha, size: bytes.length }], del: CODES.filter((p) => p !== path) }));
}
// "off", "on", or "old" when it belongs to an earlier token or does not open.
export async function recoveryState(s, st) {
  const f = st.files.get(recoveryPath(s));
  if (!f) return 'off';
  if (s.recoverySeen?.sha !== f.sha) s.recoverySeen = { sha: f.sha, ok: await s.recovery.fits(fromUtf8(await s.gh.blob(f.sha))) };
  return s.recoverySeen.ok ? 'on' : 'old';
}

export const setKeep = (s, name, keep) => save(s, keep ? 'keep' : 'unkeep', name, (st) => {
  if (!findDrop(st, name)) return null;
  const d = st.index.drops[name] ||= { created: new Date().toISOString(), once: false, got: table() };
  if (!!d.keep === keep) return null;
  d.keep = keep;
  return {};
});

export const markGot = (s, name, files) => save(s, 'downloaded from', name, (st) => {
  const drop = findDrop(st, name);
  const d = st.index.drops[name];
  if (!drop || !d) return null;
  d.got ||= table();
  let news = 0;
  for (const f of files) {
    const cur = drop.files.find((x) => x.path === f.path);
    if (cur && sameFile(cur, f) && d.got[f.path] !== contentId(cur)) { d.got[f.path] = contentId(cur); news++; }
  }
  return news ? {} : null;
});

// ---- editing ----

// Puts a new text in the place of a file, but only if the file is still the one that was opened.
// Otherwise it fails with the kind "changed". asCopy saves it beside the file, under a new name.
export async function saveEdit(s, file, bytes, asCopy = false) {
  await loadState(s); // checks that the repo is still private
  const fid = hex(rand(8));
  const body = s.fileKey ? await sealBytes(s.fileKey, bytes, pieceLabel(fid, 0, 1)) : bytes;
  const sha = await gitId(body);
  if (await s.gh.putBlob(body) !== sha) throw new Error('The text did not arrive as it was sent. Nothing was saved. Try again.');
  const id = hex(rand(16));
  let path = file.path;
  await save(s, asCopy ? 'edited copy' : 'edit', file.path, (st) => {
    const now = listDrops(st).flatMap((d) => d.files).find((f) => f.path === file.path);
    if (!asCopy && (!now || !sameFile(now, file))) {
      throw new GhError(now ? 'Another device changed this file while you were editing.' : 'Another device removed or renamed this file while you were editing.', 0, 'changed');
    }
    path = asCopy ? new Taken([...st.files.keys(), ...Object.keys(st.index.split)]).free(file.path) : file.path;
    const hidden = s.fileKey ? `${st.dir}/data/${id}` : null;
    const at = hidden || path;
    const del = asCopy ? [] : storedAt(st, path).filter((p) => p !== at);
    delete st.index.split[path];
    if (hidden) st.index.split[path] = { size: bytes.length, parts: [at], enc: true, fid };
    const folder = path.slice(0, path.indexOf('/'));
    st.index.drops[folder] ||= { created: new Date().toISOString(), keep: false, once: false, got: table() };
    return { add: [{ path: at, sha, size: body.length }], del };
  });
  return path;
}

// ---- downloading ----

// Fetches a file, checks every part against its Git id, and joins it.
export async function fetchFile(s, file, onProgress) {
  const out = [];
  for (const [i, p] of file.parts.entries()) {
    onProgress?.(i, file.parts.length);
    let bytes = await s.gh.blob(p.sha);
    if (await gitId(bytes) !== p.sha) throw new Error(`"${file.name}" arrived damaged. It was not saved. Try again.`);
    if (file.enc) {
      if (!s.fileKey) throw new Error('This file is encrypted, and this setup does not have its key.');
      try {
        bytes = await openBytes(s.fileKey, bytes, pieceLabel(file.fid, i, file.parts.length));
      } catch { throw new Error(`"${file.name}" does not open with this setup's file key. It belongs to another setup, or it was changed.`); }
    }
    out.push(new Blob([bytes]));
  }
  const blob = new Blob(out);
  if (blob.size !== file.size) throw new Error(`"${file.name}" has the wrong size. It was not saved.`);
  return blob;
}
