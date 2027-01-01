// Setup, once: a private repo, a token, a lock, and one file to add to the site.
import { route, show, wordmark } from './app.js';
import { S } from './settings.js';
import { checkReach, checkRepo, checkWrite, daysLeft, people, siteRepo, whyMissing } from './checks.js';
import { makeGitHub } from './github.js';
import { questions } from './help.js';
import { loadFrame, makePasskey, openConfig, passkeyKey, passkeyPossible, sealConfig, sealForPasskey, sealRecovery, tidy, usualRepo } from './lock.js';
import { loadLists, pickWords, weaknesses } from './passphrase.js';
import { importFileKey, listDrops, loadState, setRecovery } from './store.js';
import { b64, copyButton, day, count, fill, h, rand, saveToDisk, tell, unb64 } from './util.js';

export const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
export const field = (label, input, hint) => h('div', { class: 'field' },
  h('label', { for: input.id }, label), input, hint ? h('p', { class: 'small' }, hint) : null);
export const input = (id, more) => h('input', { id, type: 'text', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', ...more });

// A button with a status line. It cannot run twice at once.
// A box for secret text with a Show button. hide() covers it again.
export function secretField(label, box, hint) {
  const b = h('button', { type: 'button', class: 'quiet', 'aria-label': `Show: ${label}`, onclick: () => set(box.type === 'password') }, 'Show');
  function set(on) {
    box.type = on ? 'text' : 'password';
    b.textContent = on ? 'Hide' : 'Show';
    b.setAttribute('aria-label', `${b.textContent}: ${label}`);
  }
  return { hide: () => set(false), el: h('div', { class: 'field' }, h('label', { for: box.id }, label), h('div', { class: 'row join' }, box, b), hint ? h('p', { class: 'small' }, hint) : null) };
}

// scope() gives the part of the page that must not change meanwhile.
export function runButton(label, run, cls, scope) {
  const note = h('p', { class: 'note', role: 'status' });
  const say = (text, bad) => tell(note, text, bad);
  const b = h('button', { type: 'button', class: cls, onclick: async () => {
    // Nothing there can change while the answers are being checked.
    const off = [...scope().querySelectorAll('button, input, select')].filter((x) => !x.disabled);
    off.forEach((x) => { x.disabled = true; });
    say('');
    try { await run(say); } catch (e) {
      say(e.name === 'NotAllowedError' ? 'The passkey was cancelled or did not answer.' : e.message, true);
    } finally { off.forEach((x) => { x.disabled = false; }); }
  } }, label);
  return [h('div', { class: 'row' }, b), note];
}

// "Download the config file and put it on the site." The last step of every change to the lock.
export const placeConfig = (config, scope) => placeFile(`${S.NAME}-config.json`, JSON.stringify(config, null, 2) + '\n',
  (now) => now.setupId === config.setupId && now.cipher?.iv === config.cipher.iv && now.backup?.cipher?.iv === config.backup?.cipher.iv, scope);

// A phone gives a tapped GitHub link to the GitHub app, which cannot always show the page. An
// address that is pasted into the address bar stays in the browser.
export function githubLink(href, label, why) {
  const note = h('p', { class: 'note', role: 'status' });
  return [h('div', { class: 'row' }, h('a', { class: 'press', href, target: '_blank', rel: 'noopener noreferrer' }, label)),
    h('details', { class: 'app' }, h('summary', {}, 'Did the GitHub app open instead?'),
      h('p', {}, why),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: async () => {
        try { await navigator.clipboard.writeText(href); note.textContent = 'Copied.'; } catch { note.textContent = 'Could not copy. Hold the button above and copy its link.'; }
      } }, 'Copy the link')), note,
      h('p', {}, 'Then open a new tab in this browser, hold the address bar, choose Paste, and go.'))];
}

// Only GitHub can end its own sign-in, so this leads to its page for that.
export const signOut = () => h('p', { class: 'small' }, 'Not your own device? When you are done, ',
  h('a', { href: 'https://github.com/logout', target: '_blank', rel: 'noopener noreferrer' }, 'sign out of GitHub'), '. Lock DropYourFiles too.');

// Puts one small file on the site. The page itself cannot: its token must never be able to change
// the site. So GitHub opens with the file filled in, and the user only commits it. A file that is
// there already cannot be filled in by a link, so then the text is copied and pasted.
// The text is public in any case: it is locked, and it ends up in the public site repo.
export function placeFile(name, text, isIt, scope) {
  const site = siteRepo();
  const byHand = [
    h('div', { class: 'row' }, h('button', { type: 'button', class: site ? 'quiet' : '', onclick: () => saveToDisk(new Blob([text]), name) }, `Download ${name}`)),
    h('ol', { class: 'plain' },
      h('li', {}, site ? out(`https://github.com/${site.owner}/${site.repo}`, 'Open your site repo') : 'Open your site repo on GitHub', '. Choose "Add file", then "Upload files".'),
      h('li', {}, `Add the file, choose to commit directly to the branch your site uses (main or master), and commit. Its name must be exactly ${name}.`)),
  ];
  const area = h('div');
  if (site) {
    const repo = [site.owner, site.repo].map(encodeURIComponent).join('/');
    const quick = async () => {
      const [branch, there] = await Promise.all([
        fetch(`https://api.github.com/repos/${repo}`).then((r) => r.json()).then((r) => r.default_branch).catch(() => ''),
        fetch('./' + name, { cache: 'no-store' }).then((r) => r.ok).catch(() => false),
      ]);
      const on = encodeURIComponent(branch || 'main');
      const go = (href, label) => githubLink(href, label, 'The file is not filled in there. Come back here and copy the link.');
      const commit = h('li', {}, 'Press ', h('strong', {}, 'Commit changes'), ', and once more in the small window that opens. Change nothing else.');
      const back = h('li', {}, 'Come back to this tab.');
      if (!there) {
        fill(area, h('p', {}, 'GitHub opens with the file already filled in.'),
          go(`https://github.com/${repo}/new/${on}?filename=${encodeURIComponent(name)}&value=${encodeURIComponent(text)}`, 'Open GitHub to save it'),
          h('ol', { class: 'plain' }, h('li', {}, 'Log in if GitHub asks. Use the account that owns the site repo.'), commit, back));
      } else {
        const note = h('p', { class: 'note', role: 'status' });
        fill(area, h('p', {}, `Your site already has a ${name}. Replace its text with the new one.`),
          h('div', { class: 'row' }, h('button', { type: 'button', onclick: async () => {
            try { await navigator.clipboard.writeText(text); note.textContent = 'Copied. Now open the file on GitHub.'; } catch { note.textContent = 'Could not copy. Use "Do it by hand" below.'; }
          } }, 'Copy the new text')), note,
          go(`https://github.com/${repo}/edit/${on}/${name}`, 'Open the file on GitHub'),
          h('ol', { class: 'plain' }, h('li', {}, 'Log in if GitHub asks.'), h('li', {}, 'Tap into the text, select all of it, and paste the new text over it. If you used "Copy the link", come back and copy the new text again first.'), commit, back));
      }
    };
    fill(area, h('p', { class: 'small' }, 'Preparing the link…'));
    quick();
  }
  return [
    site ? [area,
      h('details', {}, h('summary', {}, 'Do it by hand'), byHand)] : byHand,
    h('p', {}, 'Wait a minute or two, then press the button below. GitHub can keep serving an older copy for about 10 minutes.'),
    runButton('Is it in place?', async (say) => {
      const r = await fetch('./' + name, { cache: 'no-store' }).catch(() => null);
      const now = r?.ok ? await r.json().catch(() => ({})) : null;
      if (!now) throw new Error('The file is not there yet. Wait a minute and try again.');
      if (!isIt(now)) throw new Error('The site still serves an older file. Wait a few minutes and try again.');
      say('It is in place.');
      route();
    }, '', scope),
  ];
}

export function setupScreen(oldConfig) {
  const site = siteRepo();
  const done = {}; // what earlier steps found out: gh, token, owner, repo, expires, words
  const steps = [];
  let openStep = 0;

  const list = h('ol', { class: 'steps' });
  function step(title, build) {
    const body = h('div', { class: 'step-body' });
    const sum = h('p', { class: 'small step-sum' });
    const el = h('li', {}, h('h2', {}, title), sum, body);
    const st = { el, body, sum, build, built: false };
    steps.push(st);
    list.append(el);
    return st;
  }
  function open(i, summary) {
    if (summary !== undefined) steps[openStep].sum.textContent = summary;
    openStep = i;
    steps.forEach((s, k) => {
      s.el.className = k === i ? 'open' : k < i ? 'done' : 'later';
      s.body.hidden = k !== i;
      if (k === i) { s.sum.textContent = ''; if (!s.built) { s.built = true; s.build(s.body); } }
    });
    if (i) { const t = steps[i].el.querySelector('h2'); t.tabIndex = -1; t.focus(); }
  }

  const action = (label, run, cls) => runButton(label, run, cls, () => list);

  // ---- 1 ----
  step('Make sure this site is yours', (el) => {
    fill(el,
      h('p', {}, 'This page must come from your own copy of DropYourFiles. You are at ', h('strong', {}, location.host + location.pathname), '. If that is someone else\'s address, stop here.'),
      site ? h('p', {}, 'Open ', out(`https://github.com/${site.owner}/${site.repo}/settings/pages`, 'the site\'s Pages settings'), ' and check that "Enforce HTTPS" is ticked.')
        : h('p', {}, 'Once the site is on GitHub Pages, tick "Enforce HTTPS" in its Pages settings.'),
      h('ul', { class: 'limits' },
        h('li', {}, 'Turn on two-step login for your GitHub account. Whoever can change the site\'s code can read what you type here.'),
        h('li', {}, `If you have other sites on ${site ? location.hostname : 'the same github.io address'}, they share this address with DropYourFiles and could interfere with it. A free GitHub organization gives DropYourFiles an address of its own.`),
        h('li', {}, 'If you ever rename or delete your GitHub account, revoke the token first. A stranger could take over the old address.')),
      action('This is my site', async () => open(1, location.host + location.pathname)));
  });

  // ---- 2 ----
  const owner = input('owner', { value: site?.owner || '' });
  const repo = input('repo', { value: usualRepo(oldConfig) });
  step('Make a private repo for the files', (el) => {
    fill(el,
      h('p', {}, out('https://github.com/new?name=my-drops&visibility=private', 'Open GitHub\'s "new repository" page'), '. Keep the name my-drops or choose your own, pick ', h('strong', {}, 'Private'), ', and press "Create repository". If you chose your own name, type it below.'),
      field('Owner (your GitHub user name)', owner),
      field('Name of the files repo', repo, 'DropYourFiles keeps a README.md with a list of your drops in this repo. Use a new repo, not one with a README you care about.'),
      action('Next', async () => {
        owner.value = owner.value.trim().replace(/^@/, '');
        repo.value = repo.value.trim();
        const full = /github\.com\/([^/]+)\/([^/?#]+)/.exec(repo.value);
        if (full) { owner.value = full[1]; repo.value = full[2].replace(/\.git$/, ''); }
        if (!/^[a-z0-9-]+$/i.test(owner.value)) throw new Error('Type your GitHub user name. It has only letters, digits and dashes.');
        if (!/^[\w.-]+$/.test(repo.value)) throw new Error('Type the name of the files repo, for example my-drops.');
        if (site && owner.value.toLowerCase() === site.owner.toLowerCase() && repo.value.toLowerCase() === site.repo.toLowerCase()) {
          throw new Error('This is the public site repo. The files need a second, private repo.');
        }
        buildLink();
        open(2, `${owner.value}/${repo.value}`);
      }));
  });

  // ---- 3 ----
  const link = out('', 'Open GitHub\'s token page');
  const life = h('select', { id: 'life', onchange: buildLink }, [['30', '1 month'], ['90', '3 months'], ['180', '6 months'], ['365', '1 year'], ['none', 'Never ends']].map(([v, label]) => h('option', { value: v, selected: v === '90' }, label)));
  const token = input('token', { type: 'password' });
  const until = input('until', { type: 'date' });
  const endBox = field('The token ends on', until);
  const forever = h('p', { class: 'warn', hidden: true }, 'A token that never ends works until you delete it on GitHub. If someone gets in one day, no date stops them. Choose this only with a strong passphrase or a passkey.');
  const repoName = h('strong');
  const copyName = copyButton('Copy repo name', () => repo.value);
  function buildLink() {
    repoName.textContent = repo.value;
    link.href = `https://github.com/settings/personal-access-tokens/new?name=DropYourFiles&description=DropYourFiles+file+drop&target_name=${encodeURIComponent(owner.value)}&expires_in=${life.value}&contents=write`;
    const never = life.value === 'none';
    endBox.hidden = never;
    forever.hidden = !never;
    until.value = never ? '' : day(new Date(Date.now() + Number(life.value) * 86400000));
  }
  let warned = null; // the token whose wide reach was already pointed out
  step('Make a token for that repo only', (el) => {
    fill(el,
      oldConfig ? h('p', { class: 'warn' }, 'Make a new token, and delete the old one on GitHub. The old locked file stays in the site\'s history forever; deleting its token is what makes it useless.') : null,
      field('How long should the token work?', life, 'When it ends, you make a new one and set up again. Your files stay.'), forever,
      h('ol', { class: 'plain' },
        h('li', {}, link, '. Name, lifetime and permission should be filled in already.'),
        h('li', {}, 'Under "Repository access" pick ', h('strong', {}, 'Only select repositories'), '. Then press "Select repositories", paste the name ', repoName, ', and choose it.',
          h('div', { class: 'row' }, copyName)),
        h('li', {}, 'Under permissions, "Contents" must say ', h('strong', {}, 'Read and write'), '. Nothing else needs changing.'),
        h('li', {}, 'Press "Generate token", copy it, and paste it here.')),
      field('Token', token, 'It starts with github_pat_. It stays in this page\'s memory until it is locked.'),
      endBox,
      action('Check the token', async (say) => {
        const t = token.value.trim();
        if (/^gh[a-z]_/.test(t)) throw new Error('This is an old-style token. It reaches every repo of your account. Make a fine-grained one with the link above.');
        if (!/^github_pat_\w+$/.test(t)) throw new Error('This is not a fine-grained token. It must start with github_pat_.');
        const s = { gh: makeGitHub({ token: t, owner: owner.value, repo: repo.value }) };
        say('Asking GitHub…');
        const { info } = await checkRepo(s).catch(async (e) => {
          if (e.status !== 404) throw e;
          say('Finding out why…');
          throw new Error(await whyMissing(s));
        });
        const reach = await checkReach(s);
        if (reach.ok === false && warned !== t) {
          warned = t;
          throw new Error(`${reach.text} To go on with this token anyway, press the button again.`);
        }
        say('Trying a small save…');
        await checkWrite(s, info).catch((e) => {
          if (e.status === 404) throw new Error('The token can open the repo, but GitHub refused the test save. On GitHub, edit the token and set "Contents" to "Read and write".');
          throw e;
        });
        const st = await loadState(s).catch((e) => { if (/encrypted/.test(e.message)) return null; throw e; });
        const plain = st ? listDrops(st).flatMap((d) => d.files).filter((f) => !f.enc).length : 0;
        s.expires = life.value === 'none' ? 'never' : until.value || null;
        // (after a "Change", step 4 may be there already and must follow)
        Object.assign(done, { gh: s.gh, token: t, owner: owner.value, repo: repo.value, expires: daysLeft(s)?.date || s.expires, sealed: !st, plain });
        refresh();
        open(3, `Works, the repo is private, and saving works.${reach.ok === false ? ' But the token reaches more than this repo.' : ''}${reach.ok === null ? ' Whether it reaches other repos could not be checked.' : ''}`);
      }));
  });

  // ---- 4 ----
  let refresh = () => {};
  step('Choose your lock', (el) => {
    const kinds = [
      ['generated', 'Generate a passphrase (recommended)', 'Six random words. It cannot be weak.'],
      ['own', 'Choose your own', 'It has to pass a strength check.'],
    ];
    let kind = 'generated';
    const area = h('div');
    const pick = h('fieldset', { class: 'pick' }, h('legend', {}, 'Choose how you unlock on every device'), kinds.map(([v, label, text]) =>
      h('label', {}, h('input', { type: 'radio', name: 'kind', value: v, checked: v === kind, onchange: () => { kind = v; draw(); } }),
        h('span', {}, h('strong', {}, label), h('span', { class: 'small' }, text)))));
    const again = input('again', { type: 'password' });
    const own = input('own', { type: 'password', oninput: judge });
    const verdict = h('ul', { class: 'verdict', role: 'status' });
    const words = h('p', { class: 'words', translate: 'no' });
    const showBox = h('input', { type: 'checkbox', id: 'showown', onchange: () => { own.type = again.type = showBox.checked ? 'text' : 'password'; } });
    const names = () => [done.owner, done.repo, site?.owner, site?.repo];
    function judge() {
      const why = own.value ? weaknesses(own.value, names()) : [];
      fill(verdict, own.value && !why.length ? h('li', { class: 'good' }, 'It passes the checks.') : why.map((w) => h('li', { class: 'bad' }, w)));
    }
    const roll = () => { done.words = pickWords(); words.textContent = done.words; again.value = ''; };
    function draw() {
      again.value = '';
      again.type = 'password';
      if (kind === 'generated') {
        fill(area, words,
          h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: roll }, 'Give me another'), copyButton('Copy the words', () => done.words)),
          h('p', {}, 'Save it in a password manager or write it on paper now, before you go on. Do not take a screenshot.'),
          secretField('Type it back, to prove you have it', again).el);
      } else {
        fill(area,
          h('p', { class: 'warn' }, 'The locked token is public. Anyone can try guesses against it with no limit, and your passphrase is the only protection. The checks cannot know what is personal to you: avoid names, places and quotes that people connect with you.'),
          field('Your passphrase', own), verdict, field('Type it again', again),
          h('label', { class: 'tick' }, showBox, 'Show what I type'));
      }
    }

    // An extra way in, never the only one: a passkey can be tied to one device, and the files are for all of them.
    const keyBox = h('input', { type: 'checkbox', id: 'withkey' });
    const keyPick = passkeyPossible() ? h('fieldset', { class: 'pick' }, h('legend', {}, 'Add a passkey too? (optional)'),
      h('label', {}, keyBox, h('span', {}, h('strong', {}, 'Also unlock with fingerprint, face or PIN'),
        h('span', { class: 'small' }, 'Quick on this device. What you chose above still works everywhere. You can also add passkeys later, one for each device.')))) : null;

    const encBox = h('input', { type: 'checkbox', id: 'enc', onchange: drawEnc });
    const listBox = h('input', { type: 'checkbox', id: 'readmelist' });
    const encArea = h('div');
    const oldFile = h('input', { type: 'file', id: 'oldfile', accept: '.json,application/json' });
    const oldPass = input('oldpass', { type: 'password' });
    const recBox = h('input', { type: 'checkbox', id: 'recovery', checked: true, onchange: drawEnc });
    const recArea = h('div');
    // Saves the code, or takes away the one of an older token. A failure must not stop the setup.
    async function recovery(secret, say) {
      if (secret.fileKey) return 'encrypted';
      const s = { gh: done.gh, fileKey: null, names: S.NAME };
      try {
        if (!recBox.checked) { await setRecovery(s, null); return 'off'; }
        const who = await people(s);
        if (who?.length !== 1) { if (who) await setRecovery(s, null); return who ? 'shared' : 'failed'; }
        say('Saving the recovery code…');
        await setRecovery(s, await sealRecovery(secret));
        return 'on';
      } catch { return 'failed'; }
    }
    function drawEnc() {
      fill(recArea, encBox.checked
        ? h('p', { class: 'small' }, 'With file encryption there is no recovery code: GitHub could read it, and with it your files. Keep your passphrase safe.')
        : h('fieldset', { class: 'pick' }, h('legend', {}, 'If you forget it'),
          h('label', {}, recBox, h('span', {}, h('strong', {}, 'Save a recovery code in my private files repo'),
            h('span', { class: 'small' }, 'Then a GitHub login gets you back in, without a new token. Whoever can open your GitHub account can use it too.'))),
          recBox.checked ? null : h('p', { class: 'warn' }, 'Without it you have to make a new token if you forget your words. Leave it off only if other people use your GitHub account.')));
      fill(encArea, encBox.checked ? [
        h('p', { class: 'warn' }, 'The cost: the files cannot be read on GitHub itself, and if you lose the passphrase or passkey, the files are lost for good.'),
        done.plain ? h('p', { class: 'warn' }, `This repo already holds ${count(done.plain, 'file')} without encryption. They stay readable for GitHub. Only new drops are encrypted.`) : null,
        h('label', { class: 'tick' }, listBox, 'Still keep a readable list of file names in the repo\'s README. GitHub can then see the names, not the contents.'),
        h('details', { open: done.sealed }, h('summary', {}, 'I already have encrypted files in this repo'),
          h('p', {}, 'Then this setup needs the old key. ', oldConfig ? 'It is taken from the config file that is on the site now. If another setup encrypted this repo, pick its config file here.' : 'Pick your old config file.'),
          field('Old config file', oldFile),
          secretField('Old passphrase (leave empty for a passkey)', oldPass).el),
      ] : null);
    }
    async function fileKey(say) {
      const file = oldFile.files[0];
      const wants = done.sealed || oldPass.value || file;
      if (!wants) return b64(rand(32));
      let c = oldConfig;
      if (file) { try { c = JSON.parse(await file.text()); } catch { throw new Error('The old config file cannot be read.'); } }
      if (!c) throw new Error('This repo holds encrypted files. Open "I already have encrypted files" and give the old config file and passphrase.');
      if (c.passphraseKind !== 'passkey' && !oldPass.value) throw new Error('This repo holds encrypted files. Type the old passphrase, so their key can be carried over.');
      say('Opening the old setup…');
      const old = await openConfig(c, oldPass.value);
      if (!old.fileKey) throw new Error('That old setup had no file encryption, so it holds no key. ' + (done.sealed ? 'Pick the config file of the setup that encrypted this repo.' : 'Leave the old passphrase and the old config file empty.'));
      if (old.token === done.token) throw new Error('This is the same token as in the old setup. Make a new one: the old locked file stays public forever.');
      // Prove that this key opens the repo's list, or the files would be out of reach after setup.
      if (done.sealed) await loadState({ gh: done.gh, fileKey: await importFileKey(unb64(old.fileKey)) });
      return old.fileKey;
    }

    fill(el, pick, area, keyPick,
      h('fieldset', { class: 'pick' }, h('legend', {}, 'Encrypt the files too? (optional)'),
        h('label', {}, encBox, h('span', {}, h('strong', {}, 'Encrypt files and their names before upload'),
          h('span', { class: 'small' }, 'Off: you can open your files on GitHub, and so can GitHub. On: only this page can read them.')))),
      encArea, recArea,
      action('Lock the token', async (say) => {
        let how;
        if (kind === 'generated') {
          if (tidy(again.value, 'generated') !== done.words) throw new Error('What you typed back is not the same as the six words.');
          how = { kind, passphrase: done.words };
        } else {
          const why = weaknesses(own.value, names());
          if (why.length) throw new Error(why.join(' '));
          if (tidy(again.value, 'own') !== tidy(own.value, 'own')) throw new Error('The two passphrases are not the same.');
          how = { kind, passphrase: own.value };
        }
        if (done.sealed && !encBox.checked) throw new Error('This repo holds encrypted files. Tick "Encrypt files and their names" and give the old passphrase, or go back and use another repo.');
        const secret = { token: done.token, owner: done.owner, repo: done.repo, expires: done.expires };
        if (encBox.checked) { secret.fileKey = await fileKey(say); if (listBox.checked) secret.readmeList = true; }
        // Made before the slow part, while the press of the button still counts. A second try uses the same one.
        if (keyBox.checked && !done.key) { say('Waiting for your passkey…'); done.key = await makePasskey(); }
        say('Locking…');
        const config = await sealConfig(secret, how, (p) => say(`Locking… ${Math.round(p * 100)}%`));
        // Prove that it opens before anyone relies on it.
        say('Testing the lock…');
        await openConfig(config, how.passphrase);
        if (keyBox.checked) config.backup = await sealForPasskey(config, secret, done.key.passkey, await passkeyKey(done.key.secret));
        done.recovery = await recovery({ ...secret, setupId: config.setupId }, say);
        done.config = config;
        done.encrypted = encBox.checked;
        for (const i of [token, own, again, oldPass]) i.value = '';
        done.gh?.stop();
        done.gh = done.token = done.words = done.key = null;
        words.textContent = '';
        open(4, `${kinds.find(([v]) => v === kind)[1].replace(' (recommended)', '')}${keyBox.checked ? ', and a passkey' : ''}${encBox.checked ? ', files encrypted' : ''}`);
        steps.slice(0, 4).forEach((x) => x.el.querySelector('.back')?.remove());
      }));
    draw();
    // The words appear only once the full list has loaded and passed its check.
    loadLists().then(roll).catch((e) => { fill(area, h('p', { class: 'bad' }, e.message)); });
    loadFrame().catch(() => {});
    refresh = () => { if (done.sealed) encBox.checked = true; drawEnc(); if (kind === 'own') judge(); };
    refresh();
  });

  // ---- 5 ----
  step('Add the config file to your site', (el) => {
    fill(el,
      h('p', {}, 'The token is locked inside one small file. Put that file in the public site repo, next to index.html.'),
      placeConfig(done.config, () => list),
      h('p', {}, h('strong', {}, 'Recovery code: '), {
        on: 'saved in your private files repo. If you forget your words, press "Forgot your passphrase?" on the unlock screen and log in to GitHub.',
        off: 'off. You can turn it on later under "Check my setup".',
        shared: 'not saved, because other people can open your files repo and could copy it.',
        failed: 'could not be saved now. Turn it on after your first unlock.',
        encrypted: 'not possible with file encryption.',
      }[done.recovery]),
      h('h3', {}, 'Before you leave this page'),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'quiet', onclick: print }, 'Print a recovery sheet'),
        h('button', { type: 'button', class: 'quiet', onclick: async (e) => {
          try { await navigator.clipboard.writeText(' '); e.target.textContent = 'Clipboard cleared'; } catch { e.target.textContent = 'Could not clear it. Copy any other text instead.'; }
        } }, 'Clear the token from the clipboard')),
      sheet(done, site));
  });

  show(wordmark(), h('section', { class: 'sheet setup' },
    h('h1', {}, oldConfig ? 'Set up again' : 'Set up your nest'),
    h('p', { class: 'lead' }, 'Send files to yourself, through a private repo of your own on GitHub. You do this once; after that you only unlock.'),
    oldConfig ? h('p', {}, 'Your dropped files stay where they are. ', h('button', { type: 'button', class: 'link', onclick: () => route() }, 'Back to unlock'))
      : h('p', {}, h('a', { href: '?demo=1' }, 'Try the demo first'), '. It needs no account and uploads nothing.'),
    list, questions()));
  for (const [i, s] of steps.entries()) {
    if (i < 4) s.el.querySelector('h2').after(h('button', { type: 'button', class: 'link back', onclick: () => open(i) }, 'Change'));
  }
  open(0);
}

// Printed with the browser's own print function. It holds neither the passphrase nor the token.
const sheet = (done, site) => h('section', { class: 'print-only' },
  h('h1', {}, 'DropYourFiles recovery sheet'),
  h('p', {}, `Site: ${location.origin}${location.pathname}`),
  h('p', {}, `Files repo: https://github.com/${done.owner}/${done.repo}`),
  h('p', {}, `Set up on ${day(new Date())}. ${done.expires === 'never' ? 'The token never ends.' : `The token ends on ${done.expires || '____________'}.`}`),
  h('p', {}, 'Passphrase (write it by hand): '),
  done.config.backup ? h('p', {}, 'A passkey opens it too, on the device where setup was done.') : null,
  h('p', { class: 'line' }), h('p', { class: 'line' }),
  h('h2', {}, 'If this sheet or the passphrase may have been seen'),
  h('ol', {},
    h('li', {}, 'Sign in to GitHub and open Settings, Developer settings, Personal access tokens, Fine-grained tokens.'),
    h('li', {}, 'Open "DropYourFiles" and press Delete. The locked file is useless from that moment.'),
    h('li', {}, `Open ${location.origin}${location.pathname}, choose "Run setup again", and make a new token and passphrase.`)),
  h('p', {}, done.encrypted ? 'File encryption is on. Without the passphrase or passkey the files are lost.' : 'If the passphrase is lost, use the recovery code in your files repo, or run setup again. The files are not affected.'),
  done.encrypted ? null : h('p', {}, `To save everything without DropYourFiles: git clone https://github.com/${done.owner}/${done.repo}`));
