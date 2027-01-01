// One set of checks, used by setup and by "Check my setup".
// Each check gives { name, ok: true | false | null, text }. Null means it could not be decided.
import { S } from './settings.js';
import { goodPasskey } from './lock.js';
import { checkPrivate, startRepo } from './store.js';
import { count, day, sha256hex, sleep, utf8 } from './util.js';

const line = (name, ok, text) => ({ name, ok, text });

// The site's own owner and repo, read from a github.io address.
export function siteRepo() {
  const m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
  if (!m) return null;
  const first = location.pathname.split('/').filter(Boolean)[0];
  return { owner: m[1], repo: first && !/\.html?$/i.test(first) ? decodeURIComponent(first) : `${m[1]}.github.io` };
}

export async function checkRepo(s) {
  const info = await checkPrivate(s); // a public repo stops everything
  return { info, line: line('Files repo is private', true, `${s.gh.owner}/${s.gh.repo} can be opened only by people you added.`) };
}

// GitHub answers "not found" for a wrong name, a missing repo and a token made for another repo
// alike. This asks what the token can open, and says which of them it is.
export async function whyMissing(s) {
  const want = `${s.gh.owner}/${s.gh.repo}`;
  const ask = async (run) => { try { return await run(); } catch (e) { if (e.kind === 'auth') throw e; return null; } };
  const login = (await ask(() => s.gh.me()))?.login;
  const open = ((await ask(() => s.gh.reach())) || []).filter((r) => r.private).map((r) => r.full_name);
  const twin = open.find((n) => n.split('/')[1].toLowerCase() === s.gh.repo.toLowerCase());
  const start = `The token is valid${login ? ` and belongs to the account "${login}"` : ''}, but it cannot open ${want}. `;
  if (twin) return `${start}It opens ${twin}. In step 2 press "Change" and type "${twin.split('/')[0]}" as the owner.`;
  if (open.length) {
    return `${start}It opens ${open.slice(0, 3).join(', ')}${open.length > 3 ? ' and more' : ''}. Change the repo in step 2, or edit the token on GitHub and pick ${want} under "Only select repositories".`;
  }
  if (login && login.toLowerCase() !== s.gh.owner.toLowerCase()) {
    return `${start}You typed "${s.gh.owner}" as the owner. If the files repo is in the account "${login}", change the owner in step 2. If not, sign in to GitHub as "${s.gh.owner}" and make the token there.`;
  }
  return `${start}It opens no private repo at all. Check on GitHub that ${want} exists under exactly this name. Then open the token there, press Edit, and under "Repository access" pick "Only select repositories" and this repo. You can keep the same token.`;
}

// Saving is the only honest proof that the token may save. In an empty repo this writes the
// first README; otherwise it sends a tiny piece that no commit ever names.
export async function checkWrite(s, info) {
  if (!(await s.gh.head(info.default_branch || 'main'))) await startRepo(s);
  for (let i = 0; ; i++) {
    try { await s.gh.putBlob(utf8('DropYourFiles check\n')); break; } catch (e) {
      if (e.kind !== 'conflict' || i >= 3) throw e; // a repo started a moment ago may still look empty
      await sleep(700);
    }
  }
  return line('Token can save', true, 'GitHub accepted a test save.');
}

export async function checkReach(s) {
  const name = 'Token reaches only this repo';
  try {
    const site = siteRepo();
    if (site && await s.gh.canWrite(site.owner, site.repo)) {
      return line(name, false, `It can also change ${site.owner}/${site.repo}, the code of this very page. Make a new token with "Only select repositories" and pick only the files repo.`);
    }
    const own = `${s.gh.owner}/${s.gh.repo}`.toLowerCase();
    const others = (await s.gh.reach()).filter((r) => r.private && r.full_name.toLowerCase() !== own);
    return others.length
      ? line(name, false, `It can also see ${count(others.length, 'other private repo')}, such as ${others[0].full_name}. Make a new token with "Only select repositories" and pick only the files repo.`)
      : line(name, true, site ? 'It sees no other private repo and cannot change this site.' : 'It sees no other private repo. Whether it can change public repos was not checked.');
  } catch (e) {
    if (e.kind === 'locked' || e.kind === 'auth') throw e;
    return line(name, null, 'GitHub did not answer this question. Look at the token\'s settings on GitHub yourself.');
  }
}

export async function people(s) {
  try { return (await s.gh.people()).map((p) => p.login); } catch (e) {
    if (e.kind === 'locked' || e.kind === 'auth') throw e;
    return null;
  }
}

// GitHub sends the expiry date with its answers, but may not let a web page read it.
// Then the date typed at setup is used.
export function daysLeft(s) {
  const t = Date.parse(String(s.gh.expires || '').replace(/ (UTC|[+-]\d{4})$/, (m, z) => (z === 'UTC' ? 'Z' : z)).replace(' ', 'T'));
  const until = Number.isNaN(t) ? Date.parse(s.expires) : t;
  if (Number.isNaN(until)) return null;
  return { days: Math.ceil((until - Date.now()) / 86400000), date: day(new Date(until)) };
}

export async function fetchConfig() {
  for (const name of [S.NAME, S.OLD_NAME]) {
    const r = await fetch(`./${name}-config.json`, { cache: 'no-store' });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(`The site answered ${r.status} for ${name}-config.json. Try again in a moment.`);
    return r.json();
  }
  return null;
}

// The passkeys that were added after setup: dropyourfiles-passkey-1.json, -2 and so on. Every number is
// looked at, so any of the files can be deleted without the others stopping. A new one gets the first
// free number. One that is damaged or belongs to an older setup is left out.
export async function fetchPasskeys(config) {
  const read = (name) => Promise.all(Array.from({ length: S.MAX_PASSKEYS }, async (_, i) => {
    try {
      const r = await fetch(`./${name}-passkey-${i + 1}.json`, { cache: 'no-store' });
      if (r.status === 404) return 'free';
      return r.ok ? await r.json() : null;
    } catch { return null; /* the passphrase works without it */ }
  }));
  const [all, old] = await Promise.all([read(S.NAME), config.names ? [] : read(S.OLD_NAME)]);
  return { more: [...all, ...old].filter((k) => goodPasskey(k) && k.setupId === config.setupId), free: all.indexOf('free') + 1 };
}

async function siteFiles() {
  const name = 'Site files match their list';
  const r = await fetch('./SHA256SUMS', { cache: 'no-store' });
  if (!r.ok) return line(name, null, 'The list SHA256SUMS is missing from the site.');
  const rows = (await r.text()).trim().split('\n').map((l) => l.split(/ {2}/));
  const wrong = [];
  for (const [want, path] of rows) {
    const f = await fetch('./' + path, { cache: 'no-store' });
    if (!f.ok || await sha256hex(await f.arrayBuffer()) !== want) wrong.push(path);
  }
  return { ...line(name, !wrong.length, wrong.length
    ? `These differ or are missing: ${wrong.join(', ')}.`
    : `All ${rows.length} files match. A site changed by an attacker could fake this line, so compare the list below with the official release.`), rows };
}

// Compares this copy with the project's own. The question goes out without the token.
async function newest() {
  const name = 'Newest version';
  const own = await fetch('./SHA256SUMS', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  const theirs = await fetch(`${S.API}/repos/${S.PROJECT}/contents/SHA256SUMS`, {
    cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { Accept: 'application/vnd.github.raw+json' },
  }).then((r) => (r.ok ? r.text() : '')).catch(() => '');
  if (!own || !theirs) return line(name, null, 'It could not be checked now. Try again later.');
  if (own.trim() === theirs.trim()) return line(name, true, 'Yes, this copy is up to date.');
  const site = siteRepo();
  return { ...line(name, null, 'The project has a different version, probably a newer one. To update: open your copy on GitHub, press "Sync fork", then "Update branch". Never press "Discard commits": that removes your config and passkey files. If you changed the code yourself, this line is normal.'),
    link: site ? [`https://github.com/${site.owner}/${site.repo}`, 'Open my copy on GitHub'] : null };
}

export async function checkAll(s) {
  const out = [];
  const step = async (name, run) => {
    try { out.push(await run()); } catch (e) {
      if (e.kind === 'locked' || e.kind === 'auth' || e.kind === 'public') throw e;
      out.push(line(name, false, e.message));
    }
  };
  const { info, line: priv } = await checkRepo(s);
  out.push(priv);
  await step('Token can save', () => checkWrite(s, info));
  await step('Token reaches only this repo', () => checkReach(s));
  const left = daysLeft(s);
  if (!left && s.expires === 'never') out.push(line('Token lifetime', true, 'It never ends. Delete it on GitHub if you stop using DropYourFiles.'));
  else out.push(line('Token lifetime', left ? left.days > 7 : null, left
    ? `${count(left.days, 'day')} left (until ${left.date}).` + (left.days > 7 ? '' : ' Make a new token and run setup again soon.')
    : 'The end date is not known. You can see it in the token\'s settings on GitHub.'));
  const who = await people(s);
  out.push(line('Who can open the files repo', who ? true : null, who ? `${count(who.length, 'person', 'people')}: ${who.join(', ')}.` : 'GitHub did not say.'));
  const web = location.protocol === 'https:';
  out.push(line('Page came over HTTPS', web || null, web
    ? 'Yes, this time. Also turn on "Enforce HTTPS" in the site repo\'s Pages settings; the page cannot see that switch.'
    : 'No. The page is running on your own computer, where that is fine.'));
  if (!s.demo) {
    await step('Config file belongs to this setup', async () => {
      const c = await fetchConfig();
      const ok = c?.setupId === s.setupId;
      return line('Config file belongs to this setup', ok, ok ? 'Yes.' : 'The site now serves a different config file. If you just ran setup again, this is normal: lock and unlock.');
    });
    out.push(line('Kind of lock', s.kind === 'own' ? null : true, {
      generated: 'A generated passphrase. It cannot be weak.',
      own: 'A passphrase you made up. It passed the checks, but someone who knows you might still guess it.',
      passkey: 'A passkey. It answers only on this web address.',
    }[s.kind] + (s.kind === 'passkey' ? '' : s.both ? ' A passkey opens it too.' : ' You can add a passkey on the unlock screen.')));
  }
  if (!s.demo) await step('Newest version', newest);
  await step('Site files match their list', siteFiles);
  return out;
}
