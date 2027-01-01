// The unlocked page: "Drop your files" and "View your files".
import { show, wordmark } from './app.js';
import { S } from './settings.js';
import { questions } from './help.js';
import { way } from './passkey.js';
import { checkAll, daysLeft, people } from './checks.js';
import { cleanFolder } from './names.js';
import { mayBeLarge, sniff } from './preview.js';
import { current, inUse, lock, stayUnlocked, work } from './session.js';
import {
  dropFiles, expired, fetchFile, historyRewritten, listDrops, loadState, markGot, newJob, recoveryState, removeExpired, removeFiles, saveEdit, setKeep, setRecovery, uploadsFor,
} from './store.js';
import { clock, count, fill, h, saveToDisk, size, tell, twoPress, utf8, when } from './util.js';
import { openZip, pack, squeezedShare } from './zip.js';

const HISTORY = 'Git history still keeps a copy. For a true wipe, delete the whole files repo on GitHub.';

// A status line, and a runner that turns every failure into plain words on that line.
function status() {
  const el = h('p', { class: 'note', role: 'status' });
  const say = (text, bad) => tell(el, text, bad);
  const run = (job) => work(async () => {
    try { return await job(say); } catch (e) {
      if (e.kind === 'locked' || e.name === 'AbortError') return undefined;
      if (e.kind === 'auth' || e.kind === 'public') { lock(e.message); return undefined; }
      say(e.message, true);
      return undefined;
    }
  });
  return { el, say, run };
}

// Files leave the page only through here, and never after Lock.
function give(s, blob, name) {
  if (s.gh.stopped) throw new DOMException('Locked', 'AbortError');
  saveToDisk(blob, name);
}

async function copyText(text, say) {
  try {
    await navigator.clipboard.writeText(text);
    say('Copied. The clipboard may keep a history or sync to your other devices.');
  } catch { say('The browser did not allow copying. Use Preview, then select the text.', true); }
}

// Deleting drops frees nothing, because Git keeps old versions. Only a fresh repo does.
function fullRepo(s) {
  const bytes = (s.repoKB || 0) * 1024;
  if (s.demo || bytes < S.REPO_WARN) return null;
  const repo = `https://github.com/${s.gh.owner}/${s.gh.repo}`;
  const out = (href, text) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text);
  return h('div', { class: 'warn' },
    h('p', {}, h('strong', {}, `The files repo is at ${size(bytes)}. `), 'GitHub advises staying under 1 GB. Deleting drops does not free space, because Git keeps the old copies.'),
    h('details', {}, h('summary', {}, 'How to free the space'),
      h('ol', { class: 'plain' },
        h('li', {}, 'Download here every file you still need, and check that you have it.'),
        h('li', {}, 'In ', out(`${repo}/settings`, 'the settings of the files repo'), `, rename it to ${s.gh.repo}-old. Do not use DropYourFiles until step 4 is done.`),
        h('li', {}, out(`https://github.com/new?name=${encodeURIComponent(s.gh.repo)}&visibility=private`, 'Make a new, empty, private repo'), ` with the old name, ${s.gh.repo}.`),
        h('li', {}, 'In ', out('https://github.com/settings/personal-access-tokens', 'your token\'s settings'), ', press Edit and pick only the new repo. Lock and unlock DropYourFiles: your passphrase stays the same.'),
        h('li', {}, 'Drop the files you want to keep again. When you are sure nothing is missing, delete the old repo on GitHub. Only that frees the space, and it cannot be undone.'))));
}

export function mainScreen(s) {
  const drop = dropPane(s);
  const view = viewPane(s, (n) => { tabs[1].textContent = n ? `View your files (${n})` : 'View your files'; });
  const setup = h('section', { class: 'sheet', hidden: true, 'aria-label': 'Check my setup' });
  let warned = false;
  const lockButton = h('button', { type: 'button', onclick: () => {
    if (!s.unsaved || warned) { lock('You pressed Lock.'); return; }
    warned = true;
    lockButton.textContent = 'Lock without saving?';
    setTimeout(() => { warned = false; lockButton.textContent = 'Lock'; }, 8000);
  } }, 'Lock');
  const who = h('p', { class: 'small who' });
  const reminder = h('div'); // below the form, so that nothing jumps while the user is busy
  s.reminder = reminder;
  const panes = [drop.el, view.el];
  const tabs = ['Drop your files', 'View your files'].map((label, i) => h('button', {
    type: 'button', role: 'tab', id: `tab${i}`, 'aria-controls': `pane${i}`, onclick: () => pick(i),
    onkeydown: (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { pick(1 - i); tabs[1 - i].focus(); } },
  }, label));
  panes.forEach((p, i) => { p.id = `pane${i}`; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', `tab${i}`); });
  function pick(i) {
    setup.hidden = true;
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; panes[k].hidden = k !== i; });
    if (i === 1) view.load();
  }

  async function check() {
    const st = status();
    const list = h('ul', { class: 'checks' });
    setup.hidden = false;
    panes.forEach((p) => { p.hidden = true; });
    tabs.forEach((t) => { t.setAttribute('aria-selected', 'false'); t.tabIndex = 0; });
    const recovery = h('div');
    const access = s.demo ? null : h('div', { class: 'ways' },
      s.kind === 'passkey' ? null : way('Change my passphrase', 'New words, same token. You save them on GitHub.', s.change.words),
      way('Shut everyone else out', 'A new token. Old words, passkeys and recovery codes stop working.', s.change.token));
    fill(setup, h('h2', { tabIndex: -1 }, 'Check my setup'), st.el, list, access, recovery);
    setup.querySelector('h2').focus();
    await st.run(async (say) => {
      say('Checking your setup…');
      const all = await checkAll(s);
      say('');
      fill(list, all.map((c) => h('li', { class: c.ok === true ? 'good' : c.ok === false ? 'bad' : 'unsure' },
        h('strong', {}, `${c.name}: ${c.ok === true ? 'passed' : c.ok === false ? 'failed' : 'look at this'}`), h('span', {}, c.text), c.link ? h('p', {}, h('a', { href: c.link[0], target: '_blank', rel: 'noopener noreferrer' }, c.link[1])) : null,
        c.rows ? h('details', {}, h('summary', {}, 'Fingerprint of each site file'),
          h('ul', { class: 'prints' }, c.rows.map(([sum, path]) => h('li', {}, h('strong', {}, path), h('code', {}, sum))))) : null)));
      if (!s.demo) await recoveryBox(s, recovery);
    });
  }

  const mins = Math.round(S.STAY_MS / 60000);
  const stayNote = h('p', { class: 'small stay', role: 'status' });
  let staying = 0;
  const stayButton = h('button', { type: 'button', class: 'quiet', onclick: () => setStay(!staying) });
  function setStay(on) {
    staying = stayUnlocked(on, () => setStay(false));
    stayButton.textContent = staying ? 'Turn off Stay unlocked' : `Stay unlocked ${mins} min`;
    const at = new Date(staying).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    stayNote.textContent = staying ? `Stays unlocked until ${at}, also when you open another app. Until then anyone at this device can open your files.` : '';
  }
  setStay(false);

  const left = daysLeft(s);
  show(
    s.demo ? h('p', { class: 'demo' }, 'This is a demo. Nothing is uploaded, and everything is gone when you close the tab. ', h('a', { href: './' }, 'Set up your own')) : null,
    h('header', { class: 'bar' }, wordmark(),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'quiet', onclick: check }, 'Check my setup'),
        stayButton,
        lockButton)),
    stayNote,
    h('h1', { class: 'unseen' }, 'Your nest'),
    left && left.days <= 14 ? h('p', { class: 'warn' }, left.days > 0
      ? `The token ends in ${count(left.days, 'day')} (${left.date}). Make a new one and run setup again before then.`
      : `The token's end date (${left.date}) has passed.`) : null,
    fullRepo(s),
    h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'What do you want to do?' }, tabs),
    panes, setup, reminder, questions(), who);
  pick(0);
  if (!s.demo) remind(s, reminder).catch((e) => { if (e.kind === 'auth') lock(e.message); });

  people(s).then((names) => {
    if (names && s === current()) who.textContent = `Files repo: ${s.gh.owner}/${s.gh.repo}. ${count(names.length, 'person', 'people')} can open it: ${names.join(', ')}.`;
  }).catch((e) => { if (e.kind === 'auth') lock(e.message); });
}

// ---- the recovery code ----

const SHARED = 'Other people can open your files repo, so they can read the recovery code too. It would let them in even after you remove them.';

async function turnOn(s) {
  const who = await people(s); // asked every time: someone may have been added meanwhile
  if (who?.length !== 1) throw new Error(who ? SHARED : 'GitHub did not say who can open the files repo. Try again later.');
  await setRecovery(s, await s.recovery.make());
  fill(s.reminder);
}

// Shown after each unlock until the user turns the code on. Nothing is remembered in the browser.
async function remind(s, el) {
  if (!s.recovery || await recoveryState(s, await loadState(s)) !== 'off' || (await people(s))?.length !== 1 || s !== current()) return;
  const st = status();
  const box = h('div', { class: 'sheet remind' }, h('h2', {}, 'No recovery code yet'),
    h('p', {}, `If you ${s.kind === 'passkey' ? 'lose your passkey' : 'forget your passphrase'}, you will need a new token. With a recovery code in your private files repo, logging in to GitHub is enough. Whoever can open that repo, or your GitHub account, can then use the code.`),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'quiet', onclick: () => st.run(async (say) => {
        say('Saving…');
        await turnOn(s);
        fill(el, h('p', { class: 'good', role: 'status' }, 'The recovery code is on. You can turn it off under "Check my setup".'));
      }) }, 'Turn it on'),
      h('button', { type: 'button', class: 'link', onclick: () => fill(el) }, 'Not now')), st.el);
  fill(el, box);
}

async function recoveryBox(s, el) {
  const st = status();
  const title = h('h2', {}, 'Recovery code');
  if (!s.recovery) { fill(el, title, h('p', {}, 'Not possible with file encryption on: GitHub could read the code, and with it your files. Keep your passphrase safe.')); return; }
  const now = await recoveryState(s, await loadState(s));
  const names = await people(s);
  const alone = names?.length === 1;
  const act = (label, run, done) => h('button', { type: 'button', class: 'quiet', onclick: () => st.run(async (say) => {
    say('Saving…');
    await run();
    await recoveryBox(s, el);
    el.querySelector('.note').textContent = done;
  }) }, label);
  const on = (label) => act(label, () => turnOn(s), 'Saved in your private files repo.');
  const yes = act('Yes, turn it off', () => setRecovery(s, null), 'Turned off. The history of the files repo still holds the old code. If someone may have seen it, choose "Shut everyone else out".');
  const keep = h('button', { type: 'button', class: 'quiet', onclick: () => { sure.hidden = true; off.hidden = false; off.focus(); } }, 'Keep it');
  const sure = h('div', { class: 'warn', hidden: true },
    h('p', {}, `Without the code, a ${s.kind === 'passkey' ? 'lost passkey' : 'forgotten passphrase'} means setting up again with a new token${s.kind === 'passkey' ? '' : ', unless you have a passkey'}. Your files stay. Turn it off?`),
    h('div', { class: 'row' }, keep, yes));
  const off = h('button', { type: 'button', class: 'link', onclick: () => { off.hidden = true; sure.hidden = false; keep.focus(); } }, 'Turn it off');
  fill(el, title, st.el,
    now === 'off' ? [
      h('p', {}, 'Off. If you forget your passphrase, you need a new token. With a recovery code in your private files repo, logging in to GitHub is enough to get back in.'),
      h('p', {}, 'Whoever can open that repo, or your GitHub account, can then use the code. A new token ends every copy of it.'),
      names && !alone ? h('p', { class: 'warn' }, SHARED) : on('Turn on the recovery code'),
    ] : [
      now === 'on' ? h('p', { class: 'good' }, 'On. If you forget your passphrase, press "Forgot your passphrase?" on the unlock screen.')
        : h('p', { class: 'bad' }, 'The code in your files repo belongs to an older token and does not work.'),
      names && !alone ? h('p', { class: 'warn' }, SHARED + ' Remove them from the repo, then choose "Shut everyone else out". That ends every copy of the code.') : null,
      h('div', { class: 'row' }, now === 'old' && alone ? on('Renew it') : null, off), sure,
    ]);
}

// ---- Drop your files ----

const SECRET = /(^|\/)(\.env(\..+)?|\.npmrc|\.netrc|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?|.+\.(pem|key|pfx|p12|kdbx))$/i;

function dropPane(s) {
  let files = [];      // { path, blob, zip? }
  let packed = null;   // { file, before, old }: the archive made here and what it was made from
  let skipped = 0;     // files inside .git folders
  let job = null;      // kept after a failure, so what arrived is not sent again
  let asked = null;    // the existing folder the user has agreed to add to
  let running = false;
  const st = status();
  let packing = false;
  let reading = 0;     // folders being read from disk
  const buttons = () => { go.disabled = running || packing || reading > 0; };
  const changed = () => { job = null; s.job = null; asked = null; draw(); };

  const name = h('input', { id: 'folder', type: 'text', autocomplete: 'off', maxLength: 200, placeholder: 'Today\'s date and time', oninput: changed });
  const text = h('textarea', { id: 'text', rows: 3, placeholder: 'Type or paste text or a link', oninput: changed });
  const once = h('input', { type: 'checkbox', id: 'once', onchange: changed });
  const pickFiles = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Choose files' });
  const pickFolder = h('input', { type: 'file', hidden: true, webkitdirectory: true, 'aria-label': 'Choose a folder' });
  for (const p of [pickFiles, pickFolder]) {
    p.addEventListener('change', () => {
      add([...p.files].map((f) => ({ path: f.webkitRelativePath || f.name, blob: f })));
      p.value = '';
    });
  }
  const pickButton = h('button', { type: 'button', class: 'quiet', onclick: () => pickFiles.click() }, 'Choose files');
  const summary = h('div', { class: 'summary' });
  const offer = h('div');
  const bar = h('progress', { max: 1, value: 0, hidden: true, 'aria-label': 'Upload progress' });
  const go = h('button', { type: 'button', class: 'big', onclick: upload }, 'Drop');
  const pause = h('button', { type: 'button', class: 'quiet', hidden: true, onclick: () => {
    job.paused = !job.paused;
    pause.textContent = job.paused ? 'Continue' : 'Pause';
    st.say(job.paused ? 'Paused. The page still locks after 5 minutes without use.' : 'Going on…');
  } }, 'Pause');
  let stopDrop = null; // cancels the drop that is running
  const cancel = h('button', { type: 'button', class: 'quiet', hidden: true, onclick: () => stopDrop?.abort() }, 'Cancel');
  const form = h('fieldset', { class: 'tag-form' }, h('legend', { class: 'unseen' }, 'New drop'),
    h('div', { class: 'tag-name' }, h('label', { for: 'folder' }, 'Name this drop'), name),
    h('div', { class: 'zone' },
      h('p', {}, 'Drag files or folders here, or'),
      h('div', { class: 'row' },
        pickButton,
        'webkitdirectory' in pickFolder ? h('button', { type: 'button', class: 'quiet', onclick: () => pickFolder.click() }, 'Choose a folder') : null),
      pickFiles, pickFolder),
    summary, offer,
    h('div', { class: 'field' }, h('label', { for: 'text' }, 'Or send text'), text),
    h('label', { class: 'tick' }, once, 'Once everything is downloaded, remind me to delete this drop'));
  const el = h('section', { class: 'sheet tag' }, form, h('div', { class: 'row' }, go, pause, cancel), bar, st.el);

  function add(more) {
    if (running || !more.length) return;
    const keep = more.filter((f) => !/(^|\/)\.git\//i.test(f.path));
    skipped += more.length - keep.length;
    files = [...files, ...keep];   // a new list, so that compressing notices it
    st.say('');
    changed();
  }

  // Everything that will be sent, the typed text included.
  function items() {
    const t = text.value;
    const label = /^https?:\/\/\S+$/i.test(t.trim()) ? 'link' : 'text';
    return t.trim() ? [...files, { path: `${label}_${clock(new Date())}.txt`, blob: new Blob([t]) }] : [...files];
  }

  function problem(all) {
    const big = all.filter((f) => f.blob.size > S.MAX_FILE);
    if (big.length) return `${big.map((f) => `"${f.path}" is ${size(f.blob.size)}`).join(', ')}. The largest file DropYourFiles accepts is ${size(S.MAX_FILE)}.`;
    const n = uploadsFor(all, !!s.fileKey);
    if (n > S.MAX_UPLOADS) return `This drop needs ${n} uploads, and one drop can have ${S.MAX_UPLOADS}, because GitHub limits saves per hour.`;
    return '';
  }

  function draw() {
    const total = files.reduce((n, f) => n + f.blob.size, 0);
    const secrets = files.filter((f) => SECRET.test(f.path));
    const wrong = problem(files);
    fill(summary, files.length || skipped ? [
      h('p', {}, h('strong', {}, `Ready to drop: ${count(files.length, 'file')}, ${size(total)}`),
        files.length ? h('button', { type: 'button', class: 'link', onclick: () => { files = []; skipped = 0; changed(); pickButton.focus(); } }, 'Remove all') : null),
      skipped ? h('p', { class: 'small' }, `${count(skipped, 'file')} inside a .git folder left out.`) : null,
      secrets.length ? h('p', { class: 'warn' }, `These look like keys or passwords: ${secrets.slice(0, 5).map((f) => f.path).join(', ')}${secrets.length > 5 ? ' and more' : ''}. Remove them unless you mean it.`) : null,
      wrong ? h('p', { class: 'note bad' }, wrong) : null,
      h('ul', { class: 'files chosen' }, files.slice(0, S.MAX_UPLOADS).map((f, i) => h('li', {}, h('span', { class: 'fname' }, f.path), h('span', { class: 'small' }, size(f.blob.size)),
        h('button', { type: 'button', class: 'quiet', 'aria-label': `Remove ${f.path}`, onclick: () => {
          files = files.filter((x) => x !== f);
          const at = summary.querySelector('.chosen').scrollTop;
          changed();
          // Stay at the same place in the list, for the eye and for the keyboard.
          const rest = summary.querySelectorAll('.chosen button');
          if (rest.length) { summary.querySelector('.chosen').scrollTop = at; rest[Math.min(i, rest.length - 1)].focus(); } else pickButton.focus();
        } }, 'Remove')))),
      files.length > S.MAX_UPLOADS ? h('p', { class: 'small' }, `and ${files.length - S.MAX_UPLOADS} more`) : null,
    ] : null);
    if (packed && !files.includes(packed.file)) packed = null;
    // A lone archive gains nothing from a second one around it.
    const packable = files.length && !(files.length === 1 && /\.(zip|7z|rar|t?gz|bz2|xz)$/i.test(files[0].path));
    if (!packing) fill(offer, packed ? packedNote() : packable ? compressOffer(!!wrong) : null);
    buttons();
    go.textContent = asked ? `Add to "${asked}"` : job?.sent.size ? 'Continue' : 'Drop';
  }

  // After compressing: what it saved, and the way back.
  function packedNote() {
    const { file, before, old } = packed;
    const now = file.blob.size;
    return h('div', { class: 'squeeze' },
      h('button', { type: 'button', class: 'quiet', onclick: () => {
        // Files added after compressing stay.
        files = files.flatMap((f) => (f === file ? before : [f]));
        packed = null;
        changed();
        st.say('Your original files are back.');
        offer.querySelector('button')?.focus();
      } }, 'Undo compressing'),
      h('p', { class: 'small' }, `${size(old)} became ${size(now)}.${now > old * .95 ? ' That saved almost nothing. Undo keeps the previews.' : ''}${old > S.MAX_UNPACKED ? ' It is too large to open on this page later, so open it on your computer.' : ''}`));
  }

  function compressOffer(needed) {
    const share = squeezedShare(files);
    let stop = null;
    const b = h('button', { type: 'button', class: 'quiet', onclick: async () => {
      if (stop) { stop.abort(); return; }
      stop = new AbortController();
      s.gh.signal.addEventListener('abort', () => stop?.abort());
      b.textContent = 'Cancel compressing';
      packing = true;
      buttons();
      const before = files;
      const old = before.reduce((n, f) => n + f.blob.size, 0);
      let done = false;
      await st.run(async (say) => {
        const { blob, inside } = await pack(before, (p) => { bar.hidden = false; bar.value = p; say(`Compressing… ${Math.round(p * 100)}%`); }, stop.signal);
        if (files !== before) { say('The files changed while compressing. Nothing was replaced.', true); return; }
        const file = { path: `${name.value.trim() ? cleanFolder(name.value) : 'files'}.zip`, blob, zip: inside };
        files = [file];
        packed = { file, before, old };
        changed();
        const still = problem(files);
        say(still ? 'Compressed, but it still does not fit.' : 'Compressed. Press Drop to send it.', !!still);
        done = true;
      });
      if (stop.signal.aborted) st.say('Compressing was cancelled.');
      stop = null;
      bar.hidden = true;
      packing = false;
      draw();
      if (done) offer.querySelector('button')?.focus();
    } }, 'Compress into one .zip');
    const many = files.length > 1;
    return h('div', { class: needed ? 'squeeze needed' : 'squeeze' }, b,
      h('p', { class: 'small' }, share > 0.7
        ? `${many ? 'Most of this is' : 'This is'} already compressed (photos, video, PDF, Office files, archives). A .zip will save little${many ? ', but it makes one file out of many' : ''}.`
        : 'Optional. Text, data and code usually shrink well. Inside a .zip, PDF and video have no preview.'));
  }

  async function upload() {
    if (running || packing || reading) return;
    const all = job ? null : items();
    if (all && !all.length) { st.say('Choose a file or type some text first.', true); return; }
    const wrong = all && problem(all);
    if (wrong) { st.say(wrong, true); return; }
    running = true;
    buttons();
    form.disabled = true;
    let ok = false;
    await st.run(async (say) => {
      job ||= newJob(cleanFolder(name.value), all, once.checked);
      s.job = job;
      say('Asking GitHub…');
      if (asked === null) {
        const there = listDrops(await loadState(s)).find((d) => d.name.toLowerCase() === job.folder.toLowerCase());
        if (there && !job.tried.length) {
          asked = there.name;
          say(`"${there.name}" already exists with ${count(there.files.length, 'file')}. Press again to add to it, or change the name.`);
          return;
        }
      }
      pause.hidden = cancel.hidden = false;
      bar.hidden = false;
      let line = '';
      const stop = stopDrop = new AbortController();
      const stopped = new Promise((_, no) => { stop.signal.addEventListener('abort', () => no(new Error('Cancelled.'))); });
      s.gh.onWait = (sec, why) => say(why === 'offline' ? 'No internet. Waiting for it to come back, then going on by itself. Keep this page open.'
        : why === 'github' ? `GitHub asked for a pause. Continuing by itself in ${sec} s. Keep this page open.`
          : `${line} Waiting ${sec} s: GitHub allows about 80 saves a minute.`);
      const sending = dropFiles(s, job, ({ done, total, name: n }) => {
        if (stop.signal.aborted) return;
        bar.value = done / total;
        line = n && done < total ? `Sending ${done + 1} of ${total}: ${n}` : 'Saving the drop…';
        say(line);
      }, stop.signal, () => { pause.hidden = cancel.hidden = true; stopDrop = null; });
      try {
        await Promise.race([sending, stopped]); // cancelling does not wait for a slow connection
      } catch (e) {
        if (!stop.signal.aborted || s !== current()) throw e;
        const maybe = job.tried.length > 0;
        // What already arrived is not sent again. A copy, because the cancelled one may still be ending.
        job = { ...job, sent: new Map(job.sent), tried: [...job.tried] };
        say(maybe ? 'Cancelled. An earlier try may have been saved after all: look in View your files.'
          : 'Cancelled. Nothing was saved. Your files are still chosen: remove what you do not want, or press Drop to send them after all.');
        return;
      }
      ok = true;
      say(`Dropped ${count(job.items.length, 'file')} into "${asked || job.folder}".`);
    });
    if (s !== current()) return;
    s.gh.onWait = null;
    if (ok) { files = []; packed = null; skipped = 0; text.value = ''; name.value = ''; once.checked = false; job = null; asked = null; }
    s.job = null;
    if (job) job.paused = false;
    running = false;
    buttons();
    form.disabled = false;
    pause.hidden = cancel.hidden = true;
    stopDrop = null;
    pause.textContent = 'Pause';
    bar.hidden = true;
    bar.value = 0;
    draw();
  }

  // Dragging works anywhere on the page, so a missed target does not open the file instead.
  const usable = () => s === current() && el.isConnected && !el.hidden && !running;
  async function walk(entry, into, prefix = '') {
    if (entry.isFile) {
      const f = await new Promise((ok, no) => { entry.file(ok, no); });
      into.push({ path: prefix + entry.name, blob: f });
      return;
    }
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => { reader.readEntries(ok, no); });
      if (!batch.length) return;
      for (const e of batch) await walk(e, into, `${prefix}${entry.name}/`);
    }
  }
  const events = {
    dragover: (e) => { e.preventDefault(); if (usable()) document.body.classList.add('dragging'); else e.dataTransfer.dropEffect = 'none'; },
    dragleave: (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); },
    drop: async (e) => {
      e.preventDefault();
      document.body.classList.remove('dragging');
      if (!usable()) return;
      const entries = [...e.dataTransfer.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
      const plain = [...e.dataTransfer.files];
      if (!entries.length && !plain.length) { const t = e.dataTransfer.getData('text/plain'); if (t) { text.value += (text.value ? '\n' : '') + t; changed(); } return; }
      reading++;
      buttons();
      await st.run(async (say) => {
        const got = [];
        say('Reading the files…');
        if (entries.length) for (const x of entries) await walk(x, got); else got.push(...plain.map((f) => ({ path: f.name, blob: f })));
        say('');
        add(got);
      });
      reading--;
      buttons();
    },
    paste: (e) => {
      if (!usable()) return;
      const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
      // Office programs put a picture beside the text. In a text box the text is what is meant.
      if (typing && e.clipboardData.getData('text/plain')) return;
      const got = [...e.clipboardData.files];
      if (got.length) {
        e.preventDefault();
        add(got.map((f) => ({ path: f.name === 'image.png' ? `pasted_${clock(new Date())}.png` : f.name, blob: f })));
      } else if (!typing) {
        const t = e.clipboardData.getData('text/plain');
        if (t) { e.preventDefault(); text.value += (text.value ? '\n' : '') + t; changed(); }
      }
    },
  };
  for (const [ev, fn] of Object.entries(events)) document.addEventListener(ev, fn, { signal: s.gh.signal });
  draw();
  return { el };
}

// ---- View your files ----

function viewPane(s, setCount) {
  const st = status();
  const opened = new Set();
  let state = null;
  let drops = [];
  let cards = new Map();
  let round = 0;
  let recovery = ''; // a warning about the recovery code
  const search = h('input', { id: 'search', type: 'search', autocomplete: 'off', oninput: () => draw() });
  const order = h('select', { id: 'order', onchange: () => draw() },
    [['new', 'Newest first'], ['name', 'Name'], ['big', 'Largest first']].map(([value, label]) => h('option', { value }, label)));
  const top = h('div');
  const late = h('div');
  const list = h('div', { class: 'drops' });
  const foot = h('p', { class: 'small' });
  const editor = h('div', { hidden: true });
  const browse = h('div', {},
    h('div', { class: 'finder' }, h('label', { for: 'search' }, 'Search names'), search,
      h('button', { type: 'button', class: 'quiet', onclick: () => load() }, 'Refresh'),
      h('label', { for: 'order' }, 'Sort by'), order),
    st.el, top, late, list, foot);
  // While a text is being edited it takes the place of the list, so that no reload can wipe it out.
  const el = h('section', { hidden: true }, browse, editor);

  async function load(after) {
    const mine = ++round;
    if (!after) st.say('Loading…');
    await st.run(async (say) => {
      const fresh = await loadState(s);
      if (mine !== round) return;
      const old = state;
      state = fresh;
      drops = listDrops(state);
      say(after || '');
      draw();
      if (old?.head !== state.head) await historyRewritten(s, state);
      const code = s.recovery ? await recoveryState(s, state) : 'off';
      const shared = code === 'on' && ((await people(s))?.length || 1) > 1;
      if (mine !== round) return;
      recovery = code === 'old' ? 'Your recovery code is from an older token and does not work any more. Open "Check my setup" to renew it.' : shared ? SHARED + ' Open "Check my setup" to turn it off.' : '';
      drawTop();
    });
  }

  function drawTop() {
    fill(top, recovery ? h('p', { class: 'warn' }, recovery) : null, s.rewritten
      ? h('p', { class: 'warn' }, 'The history of the files repo was rewritten since DropYourFiles last saved. Files may have been changed or removed by someone else. If that was not you, revoke the token and look at the repo on GitHub.') : null);
  }

  const weight = (d) => d.files.reduce((n, f) => n + f.size, 0);
  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
  const sorted = (all) => (order.value === 'name' ? [...all].sort(byName) : order.value === 'big' ? [...all].sort((a, b) => weight(b) - weight(a)) : all);

  function draw() {
    const q = search.value.trim().toLowerCase();
    setCount(drops.length);
    cards = new Map();
    let left = 200; // single files shown for a search
    let more = 0;
    const shown = [];
    for (const d of sorted(drops)) {
      const nameHit = d.name.toLowerCase().includes(q);
      const files = !q || nameHit ? d.files : d.files.filter((f) => f.name.toLowerCase().includes(q) || f.zip?.some((z) => z.n.toLowerCase().includes(q)));
      if (!files.length) continue;
      if (q && !nameHit) {
        if (left <= 0) { more += files.length; continue; }
        left -= files.length;
      }
      shown.push(card(d, files, !!q && !nameHit));
    }
    if (more) shown.push(h('p', { class: 'small' }, `${count(more, 'more match', 'more matches')} not shown. Type more of the name.`));
    fill(list, shown.length ? shown : h('p', { class: 'empty' }, q ? `No folder or file name contains "${search.value.trim()}".` : state && !drops.length ? 'No drops yet. Whatever you drop shows up here, on every computer.' : ''));
    drawLate();
    const loose = state ? [...state.files.keys()].filter((p) => !p.includes('/') && p !== 'README.md' && !p.startsWith('.')).length : 0;
    fill(foot, state ? `GitHub counts ${size(state.repoKB * 1024)} for the files repo, old versions included. It should stay under 1 GB.${loose ? ` ${count(loose, 'file')} outside any folder ${loose === 1 ? 'is' : 'are'} not shown here.` : ''}` : '');
  }

  function drawLate() {
    const old = drops.filter((d) => expired(d.meta));
    const names = old.map((d) => d.name);
    fill(late, names.length ? h('div', { class: 'warn' },
      h('p', {}, `${count(names.length, 'drop')} expired: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ' and more' : ''}.`),
      twoPress('Remove expired drops', `Remove ${count(names.length, 'drop')} for good?`, () => change(() => removeExpired(s, old), `Removed. ${HISTORY}`))) : null);
  }

  const change = (run, after, name) => st.run(async (say) => {
    say('Saving…');
    const saved = await run();
    await load(saved ? after : 'Nothing was changed: another device had already changed this drop. This is the newest list.');
    // The list was drawn again; put the keyboard back where it was.
    if (document.activeElement === document.body) (cards.get(name)?.toggle || search).focus();
  });

  function facts(d) {
    const m = d.meta;
    const t = Date.parse(m.created);
    const days = Math.ceil((t + S.EXPIRE_DAYS * 86400000 - Date.now()) / 86400000);
    const mark = (cls, label) => h('span', { class: `mark ${cls}` }, label);
    return [
      h('span', {}, `${count(d.files.length, 'file')}, ${size(d.files.reduce((n, f) => n + f.size, 0))}`),
      Number.isNaN(t) ? null : h('span', {}, `dropped ${when(m.created)}`),
      m.pickedUp ? mark('good', 'picked up') : m.have ? mark('', `${m.have} of ${d.files.length} downloaded`) : mark('', 'not picked up'),
      m.keep ? mark('', 'kept') : Number.isNaN(t) ? null : expired(m) ? mark('late', 'expired') : mark('', `expires in ${count(days, 'day')}`),
    ];
  }

  // After a download only the marks change, so an open preview stays open.
  async function refreshMarks() {
    const fresh = await loadState(s);
    state = fresh;
    const now = new Map(listDrops(fresh).map((d) => [d.name, d]));
    for (const d of drops) {
      const n = now.get(d.name);
      if (!n) continue;
      d.meta = n.meta;
      const c = cards.get(d.name);
      if (c) fill(c.line, facts(d));
    }
    drawLate();
    drawTop();
  }

  // The file is already on its way to disk. A mark that fails is only a missing mark.
  const mark = (d, files) => work(async () => {
    try { await markGot(s, d.name, files); await refreshMarks(); } catch (e) {
      if (e.kind === 'auth') lock(e.message);
      else if (e.kind !== 'locked') st.say('Downloaded. It could not be marked as picked up, so other computers will not know.', true);
    }
  });

  function card(d, files, forceOpen) {
    const line = h('p', { class: 'facts' }, facts(d));
    const body = h('div', { class: 'inside' });
    const own = status();
    let built = false;
    const isOpen = () => forceOpen || opened.has(d.name);
    const toggle = h('button', { type: 'button', class: 'dname', onclick: () => {
      if (opened.has(d.name) || forceOpen) { opened.delete(d.name); forceOpen = false; } else opened.add(d.name);
      sync();
    } }, d.name);
    cards.set(d.name, { line, toggle });
    function sync() {
      toggle.setAttribute('aria-expanded', String(isOpen()));
      body.hidden = !isOpen();
      if (isOpen() && !built) { built = true; build(); }
    }
    function build() {
      const after = h('div');
      const kept = !!d.meta.keep; // what the button says, even if the mark changes meanwhile
      const all = async (say) => {
        const got = [];
        for (const [i, f] of d.files.entries()) {
          say(`Fetching ${i + 1} of ${d.files.length}: ${f.name}`);
          got.push({ path: f.name, blob: await fetchFile(s, f) });
        }
        if (got.length === 1) give(s, got[0].blob, last(got[0].path));
        else { say('Putting them into one .zip…'); give(s, (await pack(got, null, s.gh.signal)).blob, `${d.name}.zip`); }
        mark(d, d.files);
      };
      const what = d.files.length === 1 ? last(d.files[0].name) : `${d.name}.zip`;
      fill(body,
        h('div', { class: 'row' },
          h('button', { type: 'button', onclick: () => own.run(async (say) => { await all(say); say(`Downloaded as ${what}.`); }) }, d.files.length === 1 ? 'Download' : 'Download all'),
          h('button', { type: 'button', class: 'quiet', onclick: () => own.run(async (say) => {
            await all(say);
            say(`Downloaded as ${what}. Look in your Downloads folder. Is it there?`);
            fill(after, h('div', { class: 'row' },
              h('button', { type: 'button', class: 'armed', onclick: () => change(() => removeFiles(s, d.files, 'remove', d.name), `Removed "${d.name}". ${HISTORY}`) }, 'It is there. Remove this drop'),
              h('button', { type: 'button', class: 'quiet', onclick: () => { fill(after); own.say('Nothing was removed.'); } }, 'Leave it')));
          }) }, 'Download, then remove'),
          h('button', { type: 'button', class: 'quiet', onclick: () => change(() => setKeep(s, d.name, !kept), kept ? `"${d.name}" expires again.` : `"${d.name}" is kept until you remove it.`, d.name) }, kept ? 'Stop keeping' : 'Keep'),
          twoPress('Delete this drop', 'Delete it? Git history keeps a copy', () => change(() => removeFiles(s, d.files, 'remove', d.name), `Removed "${d.name}". ${HISTORY}`)),
          s.fileKey ? null : h('button', { type: 'button', class: 'link', onclick: () => own.run(async (say) => {
            const c = (await s.gh.lastChange(d.name))[0];
            say(c ? `Last changed ${when(c.commit.committer.date)} ("${c.commit.message.split('\n')[0]}").` : 'GitHub knows no change for this folder.');
          }) }, 'Last change')),
        own.el, after,
        h('ul', { class: 'files' }, (order.value === 'big' ? [...files].sort((a, b) => b.size - a.size) : files).slice(0, 500).map((f) => row(d, f))),
        files.length > 500 ? h('p', { class: 'small' }, `and ${files.length - 500} more. Search to find them.`) : null);
    }
    sync();
    return h('article', { class: 'drop' }, h('h2', {}, toggle), line, body);
  }

  const last = (path) => path.slice(path.lastIndexOf('/') + 1);

  function row(d, f) {
    const own = status();
    const area = h('div');
    const get = (say) => fetchFile(s, f, (i, n) => say(n > 1 ? `Fetching part ${i + 1} of ${n}…` : 'Fetching…'));
    return h('li', {},
      h('span', { class: 'fname' }, f.name), h('span', { class: 'small' }, size(f.size)),
      h('div', { class: 'row' },
        f.zip ? h('button', { type: 'button', class: 'link', 'aria-label': `Open ${f.name}`, onclick: () => own.run(async (say) => { const z = await openZip(await get(say)); say(''); showZip(area, z); }) }, 'Open')
          : h('button', { type: 'button', class: 'link', 'aria-label': `Preview ${f.name}`, onclick: () => own.run(async (say) => {
            if (tooLarge(f.name, f.size)) { say(tooLarge(f.name, f.size)); return; }
            const b = await get(say);
            await preview(area, b, f.name, say, (text) => edit(d, f, b, text));
          }) }, 'Preview'),
        /\.txt$/i.test(f.name) && f.size < 200000 ? h('button', { type: 'button', class: 'link', 'aria-label': `Copy ${f.name}`, onclick: () => own.run(async (say) => copyText(await (await get(say)).text(), say)) }, 'Copy') : null,
        h('button', { type: 'button', class: 'link', 'aria-label': `Download ${f.name}`, onclick: () => own.run(async (say) => {
          give(s, await get(say), last(f.name));
          say('Downloaded.');
          mark(d, [f]);
        }) }, 'Download'),
        twoPress('Delete', 'Delete it? Git history keeps a copy', () => change(() => removeFiles(s, [f], 'remove', f.path), `Removed "${f.name}". ${HISTORY}`, d.name), 'link', f.name)),
      own.el, area);
  }

  const tooLarge = (name, bytes) => {
    const most = mayBeLarge(name) ? S.MAX_MEDIA : S.MAX_PREVIEW;
    return bytes > most ? `Too large to preview (over ${size(most)}). Download it instead.` : '';
  };

  // Edits a text file. What the user sees is changed, everything else about the file stays: the kind
  // of line endings, and the mark that some Windows programs put in front.
  async function edit(d, f, blob, text) {
    const first = new Uint8Array(await blob.slice(0, 3).arrayBuffer());
    const mark = first[0] === 0xEF && first[1] === 0xBB && first[2] === 0xBF ? '\uFEFF' : '';
    const windows = text.includes('\r\n');
    const shown = text.replace(/\r\n/g, '\n');
    const own = status();
    const box = h('textarea', { id: 'edit', rows: 16, spellcheck: 'false', autocapitalize: 'none', oninput: () => { s.unsaved = box.value !== shown; calm(); } });
    box.value = shown;
    const after = h('div');
    const bytes = () => utf8(mark + (windows ? box.value.replace(/\n/g, '\r\n') : box.value));
    const close = () => { s.unsaved = false; fill(editor); editor.hidden = true; browse.hidden = false; };
    const keep = (asCopy) => own.run(async (say) => {
      const out = bytes();
      if (out.length > S.MAX_EDIT) throw new Error(`The text is over ${size(S.MAX_EDIT)}. That is too large to edit here.`);
      fill(after);
      say('Saving…');
      box.readOnly = true; // what is typed now would not be in what is saved
      let path;
      try { path = await saveEdit(s, f, out, asCopy); } catch (e) {
        if (e.kind !== 'changed') throw e;
        fill(after, h('div', { class: 'row' }, h('button', { type: 'button', class: 'quiet', onclick: () => keep(true) }, 'Save mine as a second file')));
        throw new Error(`${e.message} Nothing was overwritten.`);
      } finally { box.readOnly = false; }
      close();
      opened.add(d.name);
      await load(asCopy ? `Saved as "${path.slice(path.indexOf('/') + 1)}".` : `Saved "${f.name}". Git history keeps the old version.`);
      (cards.get(d.name)?.toggle || search).focus();
    });
    let sure = false;
    const leave = h('button', { type: 'button', class: 'quiet', onclick: () => {
      if (!s.unsaved || sure) { close(); (cards.get(d.name)?.toggle || search).focus(); return; }
      sure = true;
      leave.textContent = 'Throw away my changes?';
    } }, 'Close');
    const calm = () => { sure = false; leave.textContent = 'Close'; };
    browse.hidden = true;
    editor.hidden = false;
    fill(editor, h('section', { class: 'sheet' }, h('h2', {}, h('label', { for: 'edit' }, `Edit ${f.name}`)), box,
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => (s.unsaved ? keep(false) : own.say('Nothing has changed yet.')) }, 'Save'), leave),
      own.el, after,
      h('p', { class: 'small' }, `Save before you walk away: after ${Math.round(S.IDLE_MS / 60000)} minutes without use the page locks, and text that is not saved is lost.`)));
    box.focus();
    box.setSelectionRange(0, 0);
    box.scrollTop = 0;
  }

  async function preview(area, blob, name, say, onEdit) {
    // A large file is recognised by its first bytes alone; it is never read as text.
    const whole = blob.size <= S.MAX_PREVIEW;
    let kind = sniff(new Uint8Array(await (whole ? blob : blob.slice(0, 64)).arrayBuffer()), name);
    if (!whole && kind?.show === 'text') kind = null;
    let url = null;
    const close = h('button', { type: 'button', class: 'link', onclick: () => { if (url) URL.revokeObjectURL(url); fill(area); } }, 'Close preview');
    if (!kind) { fill(area); say('No preview for this kind of file. Download it instead.'); return; }
    say('');
    if (kind.show === 'text') {
      const cut = kind.text.length > S.PREVIEW_CHARS;
      // A box in a page knows one kind of line ending. A file that mixes them would be changed all over.
      const canEdit = onEdit && blob.size <= S.MAX_EDIT && !/\r(?!\n)/.test(kind.text) && !(/\r\n/.test(kind.text) && /(^|[^\r])\n/.test(kind.text));
      fill(area, h('div', { class: 'row' }, canEdit ? h('button', { type: 'button', class: 'link', onclick: () => onEdit(kind.text) }, 'Edit') : null,
        h('button', { type: 'button', class: 'link', onclick: () => copyText(kind.text, say) }, 'Copy text'), close),
        h('pre', { tabIndex: 0 }, kind.text.slice(0, S.PREVIEW_CHARS)),
        cut ? h('p', { class: 'small' }, `Only the first ${S.PREVIEW_CHARS.toLocaleString('en')} characters are shown.`) : null);
      return;
    }
    if (kind.show === 'pdf' && navigator.pdfViewerEnabled === false) { fill(area); say('This browser cannot show a PDF inside a page, as on most Android phones. Download it instead.'); return; }
    if (s.gh.stopped) return;
    url = URL.createObjectURL(new Blob([blob], { type: kind.type }));
    s.gh.signal.addEventListener('abort', () => URL.revokeObjectURL(url));
    const fail = () => say('This browser cannot show it. Download it instead.');
    fill(area, h('div', { class: 'row' }, close), kind.show === 'image' ? h('img', { src: url, alt: `Preview of ${name}`, onerror: fail })
      // The browser's own PDF viewer draws it, walled off from this page.
      : kind.show === 'pdf' ? [h('iframe', { class: 'pdf', src: url, title: `Preview of ${name}` }),
        h('p', { class: 'small' }, 'DropYourFiles cannot see you scroll in a PDF, so it still locks after 5 minutes. To read longer, press "Stay unlocked" at the top.')]
      : h(kind.show, { src: url, controls: true, onerror: fail, ontimeupdate: inUse }));
  }

  function showZip(area, entries) {
    fill(area, h('div', { class: 'row' }, h('button', { type: 'button', class: 'link', onclick: () => fill(area) }, 'Close archive')),
      h('ul', { class: 'files' }, entries.map((e) => {
        const own = status();
        const spot = h('div');
        return h('li', {}, h('span', { class: 'fname' }, e.name), h('span', { class: 'small' }, size(e.size)),
          h('div', { class: 'row' },
            h('button', { type: 'button', class: 'link', onclick: () => own.run(async (say) => {
              if (tooLarge(e.name, e.size)) { say(tooLarge(e.name, e.size)); return; }
              await preview(spot, await e.get(s.gh.signal), e.name, say);
            }) }, 'Preview'),
            h('button', { type: 'button', class: 'link', onclick: () => own.run(async (say) => { give(s, await e.get(s.gh.signal), last(e.name)); say('Downloaded.'); }) }, 'Download')),
          own.el, spot);
      })));
  }

  return { el, load };
}
