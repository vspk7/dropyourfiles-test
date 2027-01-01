// Start here. Guards first, then: setup, unlock, or the main screen.
import { FakeGitHub } from './fake-github.js';
import { makeGitHub } from './github.js';
import { checkConfig, loadFrame, openConfig, openRecovery, openWithPasskey, passkeyPossible, passkeysOf, sealRecovery } from './lock.js';
import { fetchConfig, fetchPasskeys, siteRepo } from './checks.js';
import { questions } from './help.js';
import { mainScreen } from './main.js';
import { addPasskeyScreen, changeScreen, forgotScreen, shutOutScreen, way } from './passkey.js';
import { begin, leave, setOnLock, watch } from './session.js';
import { S } from './settings.js';
import { setupScreen } from './setup.js';
import { startScreen } from './start.js';
import { checkPrivate, dropFiles, importFileKey, newJob } from './store.js';
import { fill, h, tell, unb64, utf8, when } from './util.js';

const page = document.getElementById('page');
const isLocal = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(location.hostname);
const wantsDemo = new URLSearchParams(location.search).get('demo') === '1';

export function show(...content) {
  document.body.classList.remove('dragging');
  fill(page, ...content);
  const head = page.querySelector('h1');
  if (head) { head.tabIndex = -1; head.focus({ preventScroll: true }); }
  scrollTo(0, 0);
}
export const wordmark = () => h('p', { class: 'wordmark' }, 'DropYour', h('span', {}, 'Files'));

const stopPage = (title, ...text) => show(wordmark(), h('section', { class: 'sheet' }, h('h1', {}, title), text.map((t) => h('p', {}, t))));

async function guards() {
  if (window.top !== window.self) {
    stopPage('DropYourFiles does not run inside another page', 'Open it in its own tab, and check the address bar.');
    return false;
  }
  if (location.protocol !== 'https:' && !isLocal) {
    const safe = 'https://' + location.host + location.pathname;
    show(wordmark(), h('section', { class: 'sheet' }, h('h1', {}, 'This address is not protected'),
      h('p', {}, 'The page came over plain HTTP, so someone on the network could have changed it. Do not type anything here.'),
      h('p', {}, h('a', { href: safe }, 'Open the https:// address'))));
    return false;
  }
  if (!globalThis.crypto?.subtle) {
    stopPage('This browser is not supported', 'It lacks the encryption functions DropYourFiles needs. Use a current version of Chrome, Edge, Firefox or Safari.');
    return false;
  }
  // DropYourFiles uses no service worker. One found here was left by something else.
  try {
    const here = new URL('./', location.href).href;
    const found = (await navigator.serviceWorker?.getRegistrations() || []).filter((r) => here.startsWith(r.scope) || r.scope.startsWith(here));
    await Promise.all(found.map((r) => r.unregister()));
    if (navigator.serviceWorker?.controller) {
      stopPage('A background script was found and removed', 'Another site on this address had left a script that could change this page. It is removed. Close this tab and open DropYourFiles again.');
      return false;
    }
  } catch { /* not available in some private windows */ }
  return true;
}

export async function route(why = '') {
  if (wantsDemo) { await demo(why); return; }
  let config;
  try {
    config = await fetchConfig();
    if (config) checkConfig(config);
    if (config && config.passphraseKind !== 'passkey' && passkeyPossible()) Object.assign(config, await fetchPasskeys(config));
  } catch (e) {
    const damaged = e instanceof SyntaxError || !/^(The site answered|Failed to fetch|Load failed|NetworkError)/.test(e.message);
    show(wordmark(), h('section', { class: 'sheet' },
      h('h1', {}, damaged ? 'The config file cannot be used' : 'The config file could not be loaded'),
      h('p', { class: 'bad' }, e instanceof SyntaxError ? 'The config file on this site is damaged.' : e.message),
      h('div', { class: 'row' },
        h('button', { type: 'button', onclick: () => route() }, 'Try again'),
        h('button', { type: 'button', class: 'quiet', onclick: () => setupScreen(null) }, 'Run setup'))));
    return;
  }
  const at = siteRepo();
  if (config) unlockScreen(config, why);
  else if (at && `${at.owner}/${at.repo}`.toLowerCase() === S.PROJECT.toLowerCase()) startScreen();
  else setupScreen(null);
}

// What a page keeps in memory while it is unlocked.
export async function makeSession(secret, config) {
  const s = {
    gh: makeGitHub(secret), setupId: secret.setupId, names: config.names, expires: secret.expires, kind: config.passphraseKind, both: passkeysOf(config).length > 0,
    readmeList: !!secret.readmeList, fileKey: secret.fileKey ? await importFileKey(unb64(secret.fileKey)) : null,
    recovery: secret.fileKey ? null : {
      make: () => sealRecovery(secret),
      fits: (text) => openRecovery(text).then((x) => x.token === secret.token, () => false),
    },
  };
  // Both leave the unlocked page: what follows takes longer than the page may stay open.
  s.change = { words: () => { leave(); changeScreen(config, secret); }, token: () => { leave(); shutOutScreen(config); } };
  try { await checkPrivate(s); } catch (e) { s.gh.stop(); throw e; }
  return s;
}
export function enter(s) { begin(s); mainScreen(s); }

function unlockScreen(config, why) {
  const isKey = config.passphraseKind === 'passkey';
  const box = h('input', { id: 'pass', type: 'password', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', required: true });
  const seen = h('button', { type: 'button', class: 'quiet', onclick: () => {
    box.type = box.type === 'password' ? 'text' : 'password';
    seen.textContent = box.type === 'password' ? 'Show' : 'Hide';
  } }, 'Show');
  const both = passkeysOf(config).length > 0 && passkeyPossible();
  const go = h('button', { type: 'submit', class: both ? 'quiet' : '' }, isKey ? 'Unlock with your passkey' : 'Unlock');
  const quick = both ? h('button', { type: 'button', onclick: (e) => unlock(e, true) }, 'Unlock with your passkey') : null;
  const note = h('p', { class: 'note', role: 'status' }, why);
  let running = false;

  async function unlock(e, withKey = isKey) {
    e.preventDefault();
    if (running || (!withKey && !box.value.trim())) return;
    running = true;
    go.disabled = true;
    if (quick) quick.disabled = true;
    note.className = 'note';
    const typed = box.value;
    box.value = '';
    box.type = 'password';
    seen.textContent = 'Show';
    let s = null;
    try {
      tell(note, withKey ? 'Waiting for your passkey…' : 'Making the key…');
      const secret = withKey && !isKey ? (await openWithPasskey(config)).secret : await openConfig(config, typed, (p) => tell(note, `Making the key… ${Math.round(p * 100)}%`));
      tell(note, 'Asking GitHub…');
      s = await makeSession(secret, config);
      if (!go.isConnected) { s.gh.stop(); return; } // the user went on to setup meanwhile
      enter(s);
    } catch (err) {
      s?.gh.stop();
      note.className = 'note bad';
      note.textContent = err.name === 'NotAllowedError' ? 'The passkey was cancelled, or this device has none.' + (isKey ? '' : ' Use your passphrase. Then you can add a passkey here.') : err.message;
      go.disabled = false;
      if (quick) quick.disabled = false;
      running = false;
      if (!withKey) box.focus();
    }
  }

  // First the two ways in, then help, then what everyone should know. The rest is behind "More".
  show(wordmark(), h('section', { class: 'sheet unlock' },
    h('h1', {}, 'Unlock your nest'),
    quick, both ? h('p', { class: 'or' }, 'or') : null,
    h('form', { onsubmit: unlock, autocomplete: 'off' },
      isKey ? null : [h('label', { for: 'pass' }, 'Passphrase'), h('div', { class: 'row join' }, box, seen)],
      go), note,
    h('div', { class: 'ways' },
      way(isKey ? 'Lost your passkey?' : 'Forgot your passphrase?', isKey ? 'Recovery code or a new token.' : 'Passkey, recovery code or a new token.', () => forgotScreen(config)),
      isKey || !passkeyPossible() ? null : way('Add a passkey on this device', 'Open with fingerprint, face or PIN.', () => addPasskeyScreen(config))),
    h('h2', {}, 'Good to know'),
    h('ul', { class: 'limits' },
      h('li', {}, 'The address must be ', h('strong', {}, location.host + location.pathname), '. A copy at another address could steal what you type.'),
      h('li', {}, 'It is not a backup. Keep your original until you have picked the file up.'),
      h('li', {}, 'On a borrowed computer, use a private window. Downloaded files stay in its Downloads folder.')),
    h('details', {}, h('summary', {}, 'More'),
      h('ul', { class: 'limits' },
        h('li', {}, 'Not for passwords or identity documents. GitHub can read the files unless file encryption was turned on at setup.'),
        h('li', {}, 'Do not use it on an employer\'s device or for an employer\'s files.')),
      h('p', {}, h('button', { type: 'button', class: 'link', onclick: () => setupScreen(config) }, 'Run setup again (new token)')),
      h('p', { class: 'small' }, `Config last changed on ${when(config.changed || config.created)}. If you ran setup again a moment ago and this is older, wait 10 minutes and reload.`)),
    questions()));
  if (!isKey) { if (!both) box.focus(); loadFrame().catch(() => {}); } // a head start; a real failure shows at unlock
}

// Demo mode: the pretend GitHub in this page's memory. Its calls never use the network.
async function demo(why) {
  if (why) {
    show(wordmark(), h('section', { class: 'sheet' }, h('h1', {}, 'The demo is locked'),
      h('p', {}, `${why} On your own site you would type your passphrase now. The demo has forgotten everything.`),
      h('button', { type: 'button', onclick: () => route() }, 'Start the demo again')));
    return;
  }
  const who = { owner: 'demo', repo: 'demo-files', token: 'demo' };
  const pretend = new FakeGitHub(who);
  const s = { gh: makeGitHub({ ...who, fetchFn: pretend.fetch }), demo: true, setupId: 'demo', kind: 'generated', fileKey: null };
  await dropFiles(s, newJob('welcome', [{ path: 'read-me-first.txt', blob: new Blob([utf8(
    'This is the demo. Drop a file, open it under "View your files", download it.\nNothing leaves this page, and all of it is gone when you close the tab.\n')]) }], false));
  begin(s);
  mainScreen(s);
}

setOnLock((why, wasDemo) => {
  // Clear the screen at once, before anything is loaded.
  show(wordmark(), h('section', { class: 'sheet' }, h('h1', {}, 'Locked'), h('p', {}, why)));
  route(why || (wasDemo ? 'You pressed Lock.' : 'Locked.'));
});

if (await guards()) { watch(); await route(); }
