// Locking and unlocking the GitHub token. The cryptography is Argon2id (frozen library, in the
// sealed frame) and the browser's own AES-256-GCM. Nothing here is homemade.
import { S } from './settings.js';
import { b64, fromUtf8, h, hex, rand, unb64, utf8 } from './util.js';

const PAD = 1024;
const BAD_FILE = 'This config file is not one this version understands. Run setup again.';
const fail = (msg) => { throw new Error(msg); };

// ---- passphrase to key, in the sealed frame ----

let framePromise = null;
let nextId = 1;

export function loadFrame() {
  framePromise ||= new Promise((ok, no) => {
    const frame = h('iframe', { title: 'key calculation', hidden: true, 'aria-hidden': 'true' });
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = './kdf-frame.html#' + encodeURIComponent(location.origin);
    const timer = setTimeout(() => {
      done();
      frame.remove();
      framePromise = null;
      no(new Error('This browser could not start the lock. Use a current version of Chrome, Edge, Firefox or Safari. If this is a new site, check that the empty file .nojekyll is in the site repo.'));
    }, 20000);
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow || e.data?.type !== 'ready') return;
      done();
      ok(frame);
    };
    const done = () => { clearTimeout(timer); removeEventListener('message', onMsg); };
    addEventListener('message', onMsg);
    document.body.append(frame);
  });
  return framePromise;
}

async function argon(pw, kdf, onProgress) {
  const frame = await loadFrame();
  const id = nextId++;
  return new Promise((ok, no) => {
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow || e.data?.id !== id) return;
      if (e.data.type === 'progress') { onProgress?.(e.data.p); return; }
      removeEventListener('message', onMsg);
      if (e.data.type === 'key' && e.data.key instanceof Uint8Array && e.data.key.length === 32) ok(e.data.key);
      else no(new Error('The key could not be made on this device: ' + (e.data.message || 'unknown reason')));
    };
    addEventListener('message', onMsg);
    // A sandboxed frame has no address of its own, so "*" is the only target that reaches it.
    frame.contentWindow.postMessage({ type: 'derive', id, pw, salt: unb64(kdf.salt), m: kdf.m, t: kdf.t }, '*');
    pw.fill(0);
  });
}

// The text is tidied the same way at setup and at unlock.
export function tidy(text, kind) {
  const s = text.normalize('NFKC').trim().replace(/\s+/g, ' ');
  return kind === 'generated' ? s.toLowerCase() : s;
}

function checkKdf(k) {
  const r = S.KDF_RANGE;
  if (!k || k.alg !== 'argon2id' || typeof k.salt !== 'string') fail(BAD_FILE);
  if (!Number.isInteger(k.m) || !Number.isInteger(k.t) || k.p !== 1
    || k.m < r.mMin || k.m > r.mMax || k.t < r.tMin || k.t > r.tMax) {
    fail('The config file has lock settings outside the allowed range. Do not use it.');
  }
}

// ---- passkey to key ----

export const passkeyPossible = () => typeof PublicKeyCredential === 'function';

// Turns what the passkey answered into a key.
export async function passkeyKey(secret) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: utf8('dropnest-passkey|1') }, base, 256);
  secret.fill(0);
  return new Uint8Array(bits);
}

const url64 = (s) => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// keys: [{ credId, salt }]. The device answers with one of them.
async function askPasskey(keys) {
  const cred = await navigator.credentials.get({ publicKey: {
    challenge: rand(32),
    allowCredentials: keys.map((k) => ({ type: 'public-key', id: unb64(k.credId) })),
    userVerification: 'required',
    extensions: { prf: keys.length === 1 ? { eval: { first: unb64(keys[0].salt) } }
      : { evalByCredential: Object.fromEntries(keys.map((k) => [url64(k.credId), { first: unb64(k.salt) }])) } },
  } });
  const first = cred?.getClientExtensionResults()?.prf?.results?.first;
  if (!first) return null;
  const id = b64(new Uint8Array(cred.rawId));
  return { secret: new Uint8Array(first), key: keys.find((k) => k.credId === id) || keys[0] };
}

export async function makePasskey() {
  const salt = rand(32);
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32),
    rp: { name: 'DropYourFiles' },
    user: { id: rand(16), name: 'DropYourFiles', displayName: 'DropYourFiles' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    extensions: { prf: { eval: { first: salt } } },
  } });
  const credId = new Uint8Array(cred.rawId);
  const got = cred.getClientExtensionResults()?.prf?.results?.first;
  // Some devices only answer when asked a second time.
  const passkey = { credId: b64(credId), salt: b64(salt) };
  const secret = got ? new Uint8Array(got) : (await askPasskey([passkey]))?.secret;
  if (!secret) {
    fail('This device cannot use a passkey for locking. A passkey named "DropYourFiles" was made; you can delete it in your passkey settings. Go on without a passkey: your passphrase is enough.');
  }
  return { passkey, secret };
}

// ---- the config file ----

// Everything readable in the file is bound into the lock, so editing any of it makes unlock fail.
function bound(c) {
  const head = ['dropnest', c.v, c.setupId, c.created, c.passphraseKind];
  const more = ['files', 'names'].filter((k) => c[k]).map((k) => `${k}:${c[k]}`); // absent in setups from before 2027
  return utf8((c.passphraseKind === 'passkey'
    ? [...head, c.passkey.credId, c.passkey.salt, ...more]
    : [...head, c.kdf.m, c.kdf.t, c.kdf.p, c.kdf.salt, ...(c.changed ? [c.changed] : []), ...more]).join('|'));
}

const aesKey = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);

// secret: { token, owner, repo, expires, fileKey?, readmeList? }
// how: { kind: 'generated' | 'own', passphrase } or { kind: 'passkey', passkey, secret }
// old: the config file whose words are being changed. The passkeys are bound to its id and date, so
// both stay and the passkeys keep working.
export async function sealConfig(secret, how, onProgress, old, names = old ? old.names : S.NAME) {
  const now = new Date().toISOString();
  const c = { v: 1, setupId: old?.setupId || hex(rand(8)), created: old?.created || now, passphraseKind: how.kind };
  if (old) c.changed = now;
  if (names) c.names = names; // tells how the passkey files and the recovery code are called
  if (secret.fileKey) c.files = 'encrypted'; // only a hint for the unlock screen: then there is no recovery code
  let raw;
  if (how.kind === 'passkey') {
    c.passkey = how.passkey;
    raw = await passkeyKey(how.secret);
  } else {
    c.kdf = { alg: 'argon2id', ...S.KDF, salt: b64(rand(16)) };
    raw = await argon(utf8(tidy(how.passphrase, how.kind)), c.kdf, onProgress);
  }
  c.cipher = await lockUp(secret, c.setupId, raw, bound(c));
  raw.fill(0);
  return c;
}

async function lockUp(secret, setupId, raw, additionalData) {
  const text = utf8(JSON.stringify({ ...secret, setupId }));
  if (text.length > PAD) fail('The repo name or token is too long.');
  const plain = new Uint8Array(PAD).fill(32);
  plain.set(text);
  const iv = rand(12);
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await aesKey(raw, 'encrypt'), plain);
  plain.fill(0);
  text.fill(0);
  return { alg: 'AES-256-GCM', iv: b64(iv), data: b64(new Uint8Array(data)) };
}

async function openUp(cipher, setupId, raw, additionalData, why) {
  let plain;
  try {
    plain = new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(cipher.iv), additionalData }, await aesKey(raw, 'decrypt'), unb64(cipher.data)));
  } catch { fail(why); }
  const out = JSON.parse(fromUtf8(plain));
  plain.fill(0);
  if (setupId && out.setupId !== setupId) fail('The config file does not match its own lock. Do not use it.');
  return out;
}

// ---- passkeys beside the passphrase ----
// The same secret, locked a second time with a passkey. Either one opens the page. It is bound
// to this setup and this passkey, so it cannot be moved into another config file.

const PASSKEY_WRONG = 'The passkey does not fit this config file. The file was changed or belongs to another setup.';
const boundBackup = (c, k) => utf8(['dropnest-backup', c.v, c.setupId, c.created, k.credId, k.salt].join('|'));

export async function sealForPasskey(c, secret, { credId, salt }, raw) {
  const passkey = { credId, salt };
  return { ...passkey, cipher: await lockUp(secret, c.setupId, raw, boundBackup(c, passkey)) };
}

// One can be inside the config file (backup). The others are files of their own, one for each
// device; app.js reads them into "more".
export const goodPasskey = (k) => !!k && [k.credId, k.salt, k.cipher?.iv, k.cipher?.data].every((x) => typeof x === 'string');
export const passkeysOf = (c) => (c.passphraseKind === 'passkey' ? [] : [c.backup, ...(c.more || [])].filter(goodPasskey));

// Gives the secret, and the key, so that new words can keep the same passkey.
export async function openWithPasskey(c) {
  const answer = await askPasskey(passkeysOf(c));
  if (!answer) fail('The passkey answered, but without the secret DropYourFiles needs.');
  const raw = await passkeyKey(answer.secret);
  const key = answer.key;
  return { secret: await openUp(key.cipher, c.setupId, raw, boundBackup(c, key), PASSKEY_WRONG), raw, key };
}

// ---- the recovery code ----
// The same secret once more, together with its own random key, as one line of text. So the text is
// worth as much as the token: whoever reads it is in. It is kept only in the private files repo,
// and never when files are encrypted. Deleting the token on GitHub makes every copy of it useless.

const CODE = `${S.NAME}-recovery-1.`; // codes from before 2027 start with dropnest-recovery-1.
const RECOVERY = utf8('dropnest-recovery|1');
export async function sealRecovery(secret) {
  if (secret.fileKey) fail('With file encryption on there is no recovery code: GitHub could read it, and with it your files.');
  const key = rand(32);
  const { iv, data } = await lockUp(secret, secret.setupId, key, RECOVERY);
  return CODE + url64(b64(new Uint8Array([...key, ...unb64(iv), ...unb64(data)])));
}
export async function openRecovery(text) {
  const wrong = 'This is not a complete recovery code. Copy the whole file from GitHub and paste it again.';
  const code = text.match(/(?:dropyourfiles|dropnest)-recovery-1\.([\w-]+)/)?.[1];
  if (!code) fail(wrong);
  let all;
  try { all = unb64(code.replace(/-/g, '+').replace(/_/g, '/')); } catch { fail(wrong); }
  return openUp({ iv: b64(all.subarray(32, 44)), data: b64(all.subarray(44)) }, null, all.subarray(0, 32), RECOVERY, wrong);
}

// The project was called dropnest until the end of 2026. That name lives on in the labels above:
// changing it there would lock everyone out. Setups from then also keep their file names (settings.js).
export const usualRepo = (c) => (c && c.created < '2026-12-28T12' ? 'dropnest-files' : 'my-drops');

export function checkConfig(c) {
  if (!c || c.v !== 1 || typeof c.setupId !== 'string' || typeof c.created !== 'string'
    || c.cipher?.alg !== 'AES-256-GCM' || typeof c.cipher.iv !== 'string' || typeof c.cipher.data !== 'string') fail(BAD_FILE);
  if (c.passphraseKind === 'passkey') {
    if (typeof c.passkey?.credId !== 'string' || typeof c.passkey?.salt !== 'string') fail(BAD_FILE);
  } else if (c.passphraseKind === 'generated' || c.passphraseKind === 'own') checkKdf(c.kdf);
  else fail(BAD_FILE);
  if (c.changed !== undefined && typeof c.changed !== 'string') fail(BAD_FILE);
  if ((c.files !== undefined && c.files !== 'encrypted') || (c.names !== undefined && c.names !== S.NAME)) fail(BAD_FILE);
  // A damaged passkey part must not keep the passphrase from working.
  if (c.backup && !goodPasskey(c.backup)) delete c.backup;
  return c;
}

export async function openConfig(c, passphrase, onProgress) {
  checkConfig(c);
  const isKey = c.passphraseKind === 'passkey';
  let raw;
  if (isKey) {
    const answer = await askPasskey([c.passkey]);
    if (!answer) fail('The passkey answered, but without the secret DropYourFiles needs.');
    raw = await passkeyKey(answer.secret);
  } else {
    raw = await argon(utf8(tidy(passphrase, c.passphraseKind)), c.kdf, onProgress);
  }
  const out = await openUp(c.cipher, c.setupId, raw, bound(c), isKey ? PASSKEY_WRONG
    : 'Wrong passphrase. If you are sure it is right, the config file may have been changed.');
  raw.fill(0);
  return out;
}
