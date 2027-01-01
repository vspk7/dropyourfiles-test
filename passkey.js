// Other ways in: adding a passkey, making new words with it when the old ones are forgotten, and
// the recovery code. Neither needs a new token. Both end with a new config file for the site.
import { enter, makeSession, route, show, wordmark } from './app.js';
import { siteRepo } from './checks.js';
import { makePasskey, openConfig, openRecovery, openWithPasskey, passkeyKey, passkeyPossible, passkeysOf, sealConfig, sealForPasskey, tidy, usualRepo } from './lock.js';
import { loadLists, pickWords } from './passphrase.js';
import { S } from './settings.js';
import { field, githubLink, input, placeConfig, placeFile, runButton, secretField, setupScreen, signOut } from './setup.js';
import { recoveryPath } from './store.js';
import { copyButton, fill, h } from './util.js';

function screen(title, ...intro) {
  const area = h('div');
  const head = h('div', {}, h('h1', {}, title), intro);
  const el = h('section', { class: 'sheet' }, head, area,
    h('p', {}, h('button', { type: 'button', class: 'link', onclick: () => route() }, 'Back to unlock')));
  show(wordmark(), el);
  let timer = 0;
  let holding = false;
  const watch = () => {
    clearTimeout(timer);
    if (holding) timer = setTimeout(() => { if (el.isConnected) route('Stopped, because nothing was done for a while.'); }, S.IDLE_MS);
  };
  el.addEventListener('keydown', watch);
  el.addEventListener('pointerdown', watch);
  return {
    button: (label, run, cls = '') => runButton(label, run, cls, () => el),
    head: (text, ...more) => fill(head, h('h1', {}, text), more),
    // open: this step holds the opened token, so the page does not wait here forever.
    step(open, ...content) {
      holding = open;
      watch();
      fill(area, ...content);
      [...area.querySelectorAll('input, button, a.press')].find((x) => !x.closest('details:not([open])'))?.focus();
    },
    place(config, text) {
      this.step(false, h('h2', {}, 'Put the new config file on your site'), h('p', {}, text), placeConfig(config, () => el), this.signedIn ? signOut() : null);
    },
    placePasskey(config, key) {
      this.step(false, h('h2', {}, 'It works. Now save it on your site'),
        h('p', {}, 'The passkey counts once this small file is on your site. Your passphrase stays the same.'),
        placeFile(`${S.NAME}-passkey-${config.free}.json`, JSON.stringify({ v: 1, setupId: config.setupId, ...key }) + '\n',
          (now) => now.cipher?.iv === key.cipher.iv, () => el));
    },
  };
}

export function addPasskeyScreen(config) {
  const p = screen('Add a passkey',
    h('p', {}, 'Then your fingerprint, face or device PIN opens DropYourFiles here, and your passphrase keeps working everywhere. You can also use the passkey to make a new passphrase if you forget the old one.'),
    h('p', {}, 'Do this only on your own device. The passkey is saved on it, or in the account that stores your passkeys, such as Google or iCloud. Whoever can use that can open DropYourFiles.'),
    passkeysOf(config).length ? h('p', {}, 'The passkeys you already have keep working. Add one here only if this device has none.') : null);
  if (!config.free) {
    p.step(false, h('p', { class: 'warn' }, `Your site already holds ${S.MAX_PASSKEYS} passkey files. In your site repo on GitHub, delete one of them and try again. The device it belongs to then needs the passphrase.`));
    return;
  }
  const pass = input('oldwords', { type: 'password' });
  const box = secretField('Your passphrase', pass);
  p.step(false, box.el, p.button('Continue', async (say) => {
    if (!pass.value.trim()) throw new Error('Type your passphrase first.');
    const typed = pass.value;
    pass.value = '';
    box.hide();
    const secret = await openConfig(config, typed, (x) => say(`Making the key… ${Math.round(x * 100)}%`));
    // Each question to the passkey starts with a press, because some browsers insist on that.
    p.step(true, p.button('Make the passkey', async (say2) => {
      say2('Follow what your device asks…');
      const made = await makePasskey();
      const key = await sealForPasskey(config, secret, made.passkey, await passkeyKey(made.secret));
      p.step(true, h('p', {}, 'The passkey is made. Use it once now, to prove that it opens the lock.'), p.button('Test the passkey', async (say3) => {
        say3('Waiting for your passkey…');
        await openWithPasskey({ ...config, backup: key, more: [] });
        p.placePasskey(config, key);
      }));
    }));
  }));
}

async function wordsStep(p, config, secret) {
  await loadLists();
  let words = '';
  const shown = h('p', { class: 'words', translate: 'no' });
  const again = input('again', { type: 'password' });
  const roll = () => { words = pickWords(); shown.textContent = words; again.value = ''; };
  roll();
  const old = config.passphraseKind === 'passkey' ? null : config; // a passkey-only setup starts anew
  p.step(true, shown,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: roll }, 'Give me another'), copyButton('Copy the words', () => words)),
    h('p', {}, 'Save it in a password manager or write it on paper now, before you go on. Do not take a screenshot.'),
    secretField('Type it back, to prove you have it', again).el,
    p.button('Lock with these words', async (say) => {
      if (tidy(again.value, 'generated') !== words) throw new Error('What you typed back is not the same as the six words.');
      const next = await sealConfig(secret, { kind: 'generated', passphrase: words }, (x) => say(`Locking… ${Math.round(x * 100)}%`), old, config.names);
      say('Testing the lock…');
      await openConfig(next, words);
      if (old?.backup) next.backup = old.backup;
      p.place(next, 'The new words count once this file is on your site. Until then the old ones do. '
        + (old ? 'Your passkeys keep working.' : 'Afterwards the passkey you had stops working. Add it again if you want both.'));
    }));
}

// A button with a line that explains it.
export const way = (label, text, onclick) => h('button', { type: 'button', class: 'way', onclick }, h('strong', {}, label), h('span', {}, text));

// One page for everyone who cannot get in. The easiest way comes first.
export function forgotScreen(config) {
  const isKey = config.passphraseKind === 'passkey';
  const p = screen(isKey ? 'Lost your passkey?' : 'Forgot your passphrase?', h('p', {}, 'Pick one way. Your files are not deleted.'));
  p.step(false,
    passkeysOf(config).length && passkeyPossible() ? way('Use my passkey', 'On the phone or computer where you made it.', () => newWordsScreen(config)) : null,
    config.files === 'encrypted'
      ? h('p', { class: 'warn' }, 'Your files are encrypted, so there is no recovery code: GitHub could have read it. Without the passphrase or a passkey, those files cannot be opened.')
      : way('Use my recovery code', 'Log in to GitHub, copy it, and get new words. No new token.', () => recoverScreen(config)),
    way('Start again with a new token', 'If the other two do not work. Takes a few minutes. Only if you encrypted your files, it needs the old passphrase or passkey.', () => setupScreen(config)));
}

const SEEN = 'If someone may have seen the old words, this is not enough: they still open the old file in the history of your site repo. Then choose "Shut everyone else out" under "Check my setup".';

// From the unlocked page: the words are changed, everything else stays.
export function changeScreen(config, secret) {
  const p = screen('Change your passphrase',
    h('p', {}, 'You get six new words. The token, your passkeys, the recovery code and your files stay as they are.'),
    h('p', { class: 'warn' }, SEEN));
  wordsStep(p, config, secret).catch((e) => p.step(false, h('p', { class: 'bad' }, e.message)));
}

// Everything that opens the page holds the token. So a new token ends all of it at once.
export function shutOutScreen(config) {
  const p = screen('Shut everyone else out',
    h('p', {}, 'For when a friend had access, or someone saw your words or your recovery code.'));
  p.step(false,
    h('ol', { class: 'plain' },
      h('li', {}, 'Did you share the files repo? Remove that person first: on GitHub open the repo, then Settings, Collaborators.'),
      h('li', {}, 'Make a new token here. You get new words and a new recovery code.'),
      h('li', {}, h('strong', {}, 'Delete the old token on GitHub.'), ' At that moment the old words, the old passkeys and every copy of the old recovery code stop working.')),
    h('p', {}, 'Your files stay. Files that someone already downloaded cannot be taken back.'),
    h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => setupScreen(config) }, 'Make a new token')));
}

export function newWordsScreen(config) {
  const p = screen('Make new words with your passkey',
    h('p', {}, 'You get a new passphrase. The token, the passkey and your files stay as they are.'),
    h('p', { class: 'warn' }, SEEN));
  p.step(false, p.button('Confirm with your passkey', async (say) => {
    say('Waiting for your passkey…');
    const { secret, raw } = await openWithPasskey(config);
    raw.fill(0);
    await wordsStep(p, config, secret);
  }));
}

export function recoverScreen(config) {
  const p = screen(config.passphraseKind === 'passkey' ? 'Get back in without your passkey' : 'Get back in without your passphrase',
    h('p', {}, 'Your recovery code is in your private files repo. Fetch it, and you are back in.'));
  const site = siteRepo();
  const owner = input('rowner', { value: site?.owner || '', oninput: () => link() });
  const repo = input('rrepo', { value: usualRepo(config), oninput: () => link() });
  const where = h('div');
  const from = h('strong');
  const code = h('textarea', { id: 'code', rows: 4, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
  const names = h('details', { class: 'fold', open: !owner.value }, h('summary', {}, 'Looks in ', from, '. Another repo?'),
    field('Your GitHub name', owner), field('Name of your private files repo', repo));
  const byHand = h('details', { class: 'fold' }, h('summary', {}, 'Paste it by hand instead'),
    h('div', { class: 'field' }, h('label', { for: 'code' }, 'Recovery code'), code),
    p.button('Open with this code', open, 'quiet'));
  function link() {
    const at = [owner.value.trim(), repo.value.trim()];
    from.textContent = at.map((x) => x || '?').join('/');
    // GitHub shows "not found" for a private repo unless the right account is signed in, so the way leads
    // through its sign-in page. Who is signed in already goes straight on.
    const file = encodeURIComponent(`https://github.com/${at.map(encodeURIComponent).join('/')}/blob/HEAD/${recoveryPath(config)}`);
    fill(where, at.every(Boolean) ? [
      githubLink(`https://github.com/login?return_to=${file}`, 'Open my code on GitHub', 'If the app does not show the code, come back here and copy the link.'),
      h('p', { class: 'small' }, 'GitHub shows 404? Then this browser is signed in to another account. ',
        h('a', { href: `https://github.com/login?add_account=1&return_to=${file}`, target: '_blank', rel: 'noopener noreferrer' }, `Sign in as ${at[0]}`)),
    ] : null);
  }
  link();
  p.step(false,
    h('h2', {}, '1. Copy the code'),
    h('p', {}, 'GitHub opens. Sign in if it asks, press the ', h('strong', {}, 'copy button'), ' above the code, and come back.'),
    h('p', { class: 'small' }, 'Not your own device? Open this page in a private (incognito) window first. When you close that window, you are signed out of GitHub.'),
    names, where,
    h('h2', {}, '2. Open your files'),
    p.button('Paste the code and open', async (say) => {
      let text;
      try { text = await navigator.clipboard.readText(); } catch {
        byHand.open = true;
        throw new Error('The browser did not allow that. Paste the code into the box below.');
      }
      if (!/(dropyourfiles|dropnest)-recovery-/.test(text)) throw new Error('What you copied is not a recovery code. On GitHub, press the copy button above the code. Then try again.');
      code.value = text;
      await open(say);
    }),
    byHand,
    h('details', { class: 'fold' }, h('summary', {}, 'Still 404?'),
      h('ul', {},
        h('li', {}, 'On GitHub, click your picture at the top right, choose "Add account", and sign in to the account that owns the files repo. Then press the button again.'),
        h('li', {}, 'The name of the files repo may be different. Change it in step 1.'),
        h('li', {}, 'There may be no code: it was turned off, or your files are encrypted. Then go back and choose "Start again with a new token". Your files stay.'))));

  async function open(say) {
    const found = await openRecovery(code.value);
    const other = found.setupId !== config.setupId; // also so after a passkey-only setup got words, so it is no error
    const secret = { ...found, setupId: config.setupId };
    code.value = '';
    say('Asking GitHub…');
    let s;
    try { s = await makeSession(secret, config); } catch (e) {
      throw e.kind === 'auth' ? new Error('The token in this code has ended or was deleted. Go back and run setup again with a new token. Your files stay.') : e;
    }
    // The code is worth as much as the token, so it does not stay in the clipboard.
    const wipe = () => navigator.clipboard.writeText(' ').then(() => true, () => false);
    const clean = h('p', { class: 'small', role: 'status' });
    const wiped = () => fill(clean, 'The code was removed from your clipboard. If your device keeps a clipboard history, delete it there too.');
    if (await wipe()) wiped();
    else {
      fill(clean, 'The code is still in your clipboard. ', h('button', { type: 'button', class: 'link', onclick: async () => {
        if (await wipe()) wiped(); else fill(clean, 'It could not be cleared. Copy any other text instead.');
      } }, 'Remove it'));
    }
    p.signedIn = true; // to GitHub, to fetch the code
    p.head('You are back in', h('p', { class: 'good' }, 'Your recovery code works. It opens ', h('strong', {}, `${secret.owner}/${secret.repo}`), '.'),
      other ? h('p', { class: 'warn' }, 'This code was made by another setup. Are these the files that belong to this page? If not, go back: new words would connect this page to the wrong repo, and its own files would no longer open here.') : null);
    p.step(true,
      h('h2', {}, 'Make a new passphrase'),
      h('p', {}, 'Recommended. You get six new words, so you do not need the code next time.'),
      p.button('Make new words', async () => {
        s.gh.stop();
        p.head('Make a new passphrase', h('p', {}, 'Your token, passkeys, recovery code and files stay as they are.'));
        await wordsStep(p, config, secret);
      }),
      h('h2', {}, 'Or go straight to your files'),
      h('p', {}, 'Your old passphrase stays. If you do not remember it, you need the code again next time.'),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => enter(s) }, 'Only open my files')),
      clean, signOut());
  }
}
