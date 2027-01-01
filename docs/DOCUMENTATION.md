# DropYourFiles: project documentation

Written on 29 December 2026. Short version: [README](../README.md).

**Contents:** [Overview](#overview) ·
[Features and limits](#features-and-limits) ·
[How it works](#how-it-works) ·
[Set it up from zero](#set-it-up-from-zero) ·
[Using it every day](#using-it-every-day) ·
[Passphrase, passkeys and recovery code](#passphrase-passkeys-and-recovery-code) ·
[Security](#security) ·
[Code guide](#code-guide) ·
[Testing and publishing changes](#testing-and-publishing-changes) ·
[Frequently asked questions](#frequently-asked-questions) ·
[Troubleshooting](#troubleshooting) ·
[Status and history](#status-and-history)

## Overview

DropYourFiles is a web page you own that moves files between your devices through your own private GitHub repo. You drop a file on one device, open the same page on another, unlock it, and download the file.

**The problem.** Moving a file from a laptop to a phone usually means mailing it to yourself, using a chat app, or trusting someone else's upload site. DropYourFiles needs none of them. It has no server of its own, no build step and no monthly cost on a free GitHub account.

**The idea.** The page is static HTML, CSS and JavaScript on GitHub Pages. It runs in your browser and talks straight to GitHub. The GitHub token it needs is locked with your passphrase or passkey, so the locked file can sit on a public site.

**Who it is for.** One person with a GitHub account who wants to pass files between their own devices.

**Who should not use it:**

- Anyone sending passwords, identity documents or an employer's files
- Anyone who needs a backup, because a stolen token can delete everything
- Anyone who wants to store many large files, because GitHub advises less than 1 GB per repo

## Features and limits

### Sending

- Files, whole folders, pasted pictures, text and links
- A list of the chosen files, where each one can be removed before sending
- "Compress into one .zip", with an undo
- Pause, continue and cancel; a cancelled drop leaves nothing behind
- Waiting and going on by itself when the internet drops or GitHub asks for a pause, while the page stays open
- Cleaning of file names that Windows cannot hold: `a:b` becomes `a-b`

### Receiving

- Preview of pictures, PDF, MP4 and WebM video, sound and text
- Editing of text files in the page, without overwriting a change made on another device
- Search by name, and sorting by date, name or size
- Download of one file, a whole drop as a .zip, or "Download, then remove"
- A "picked up" mark, and expiry after 7 days unless you press "Keep"; nothing is removed without a click

### Safety

- Unlock with six random words, your own passphrase, or a passkey
- A recovery code for forgotten words
- Optional encryption of files and their names before upload
- "Check my setup", which tests the repo, the token and the site's files

### Limits

| Limit | Value |
| --- | --- |
| Largest file | 500 MiB; over 25 MiB it is stored in parts of 20 MiB |
| Uploads in one drop | 300 |
| Uploads at the same time | 3, together under 15 MiB |
| Preview | Pictures and text 20 MiB; video, sound and PDF 200 MiB |
| Editing | Text files up to 1 MiB |
| Files repo size | GitHub advises under 1 GB; the page warns at 800 MiB |
| Passkey files on the site | 8 |
| Lock without use | 5 minutes |
| Lock behind another tab or app | 2 minutes; 5 while edited text is not saved |
| "Stay unlocked" | Automatic locks off for 15 minutes |

The size limits are careful guesses. They have not been measured on the real GitHub yet.

## How it works

The project uses two GitHub repos and your browser, and nothing else.

```mermaid
flowchart TB
  site["<b>Public site repo, served by GitHub Pages</b><br>The page, and the locked token<br>Everyone can read it, only you change it"]
  subgraph browser["Your browser, on any device"]
    frame["<b>Sealed key frame</b><br>Passphrase to key (Argon2id)"]
    token["<b>Unlocked token</b><br>In memory only, gone when the page locks"]
    screens["<b>Drop and view screens</b><br>Send, preview, edit, download"]
  end
  files["<b>Private files repo</b><br>Your drops, their list, the recovery code<br>Read by you, people you add, and GitHub"]
  site -->|the page and the locked token| browser
  browser <-->|files, over api.github.com, with the token| files
```

The token reaches only the files repo. A stolen token therefore cannot change the page itself, and that is why you press "Commit changes" yourself for the few files that belong on the site.

### Unlocking

1. The page loads `dropyourfiles-config.json` and the passkey files from its own site.
2. Your passphrase becomes a key through Argon2id, or your passkey gives a secret that becomes a key.
3. The key opens the token with AES-256-GCM. A changed config file does not open.
4. The page checks that the files repo is still private, and stops if it is not.

### Dropping files

1. The page cleans the file names and splits files over 25 MiB into parts of 20 MiB.
2. If file encryption is on, each piece is encrypted.
3. Each piece goes to GitHub as a Git blob, and the page checks the hash that comes back.
4. The page makes one tree and one commit for the whole drop, with the updated list and README.
5. It moves the branch to that commit, never by force. If another device saved first, it reads the new state and tries again, up to 4 times.

Nothing is visible in the repo before step 5. That is why cancelling leaves nothing behind.

### Downloading files

The page fetches each piece, checks it against its Git hash, decrypts it if needed, joins the pieces and checks the size. A damaged file is never saved.

## Set it up from zero

You need a GitHub account with two-step login and a current version of Chrome, Edge, Firefox or Safari. Firefox and Safari have not been tried yet.

### Part 1: put the page online

The easy way: open [the project's page](https://kvsp7.github.io/dropyourfiles/). It takes you to the right place on GitHub for each step. By hand:

1. On GitHub, open the project and press **Fork**, then "Create fork". You can choose another name; then use that name in the address in step 3.
2. In your fork, open Settings, Pages. Choose the branch `main` and the folder `/ (root)`, and press Save.
3. Wait a minute or two, then open `https://YOUR-NAME.github.io/dropyourfiles/`.

### Part 2: follow the five steps on the page

1. **Make sure this site is yours.** Check the address and press "This is my site".
2. **Make a private repo for the files.** The page suggests `my-drops`, but any name works: type your own in the box "Name of the files repo". It must be Private.
3. **Make a token for that repo only.**
   - Under "Repository access" pick "Only select repositories" and choose the files repo. "Copy repo name" on the page copies its name for the search box.
   - "Contents" must say "Read and write".
   - Choose how long the token works: 1, 3 or 6 months, 1 year, or never ending. Paste it on the page and press "Check the token".
4. **Choose your lock.** Take the six random words (recommended) or your own passphrase. A passkey for this device is an optional extra. Write the words down and type them back. The recovery code is already ticked. File encryption is optional.
5. **Add the config file to your site.** GitHub opens with `dropyourfiles-config.json` filled in. Press "Commit changes", then come back and press "Is it in place?".

GitHub Pages can show an older copy for about 10 minutes. Press Ctrl+Shift+R if the page does not change.

### Try it first

Add `?demo=1` to the address. The demo needs no account and uploads nothing.

## Using it every day

### Send

1. Open your page and unlock it.
2. Under "Drop your files", choose files or a folder, drag them in, paste a picture, or type text.
3. Give the drop a name if you want. Without one it gets today's date and time.
4. Press "Drop", and keep the page open until it says it is done.

### Pick up

1. Open the same page on the other device and unlock it.
2. Open "View your files" and open the drop.
3. Preview it, or download one file or the whole drop.
4. Delete the drop when you have it.

### Edit a text file

Press "Preview", then "Edit", change the text and save. If another device changed the file meanwhile, nothing is overwritten, and you can save yours as a copy. Git keeps the old version.

### When the files repo gets full

Deleting a drop does not free space, because Git keeps the old copies. To free the space, move to a fresh repo:

1. Download every file you still need, and check that you have it.
2. On GitHub, rename the files repo, for example from `my-drops` to `my-drops-old`. Do not use the page until step 4 is done.
3. Make a new, empty, **private** repo with the old name.
4. Edit the token on GitHub so that it reaches only the new repo. Unlock the page, and turn the recovery code on again.
5. Drop the files you want to keep. When nothing is missing, delete the old repo. This cannot be undone.

This move has not been tried on the real GitHub yet. If step 4 gives an error, run setup again.

### Update the page

Your copy never updates by itself. "Check my setup" tells you when the project has a newer version. In your fork on GitHub, press "Sync fork", then "Update branch". **Never press "Discard commits"**: that would remove your config and passkey files. Then press "Check my setup" on the page.

## Passphrase, passkeys and recovery code

The passphrase, each passkey and the recovery code all open the same token. Any one of them is enough to get in.

| You want to | Do this | New token? |
| --- | --- | --- |
| Unlock fast on your own device | "Add a passkey on this device" on the unlock screen | No |
| Get back in with forgotten words | "Forgot your passphrase?", then a passkey or the recovery code | No |
| Change your words | "Check my setup", "Change my passphrase" | No |
| Turn the recovery code on or off | "Check my setup", "Recovery code" | No |
| Shut someone out | "Check my setup", "Shut everyone else out" | Yes |
| Go on when the token has ended | "Forgot your passphrase?", "Start again with a new token" | Yes |

### Passphrase

The page picks six words at random from a list of 7,776. That gives about 77 bits, far too many to guess. A passphrase of your own needs at least 16 characters and must pass a strength check.

### Passkeys

A passkey is saved on your device, or in an account such as Google or iCloud. The site holds a matching small file, `dropyourfiles-passkey-1.json`, `-2` and so on.

- The passkey counts only after its file is committed to the site repo.
- It works only at the web address where it was made. Renaming the repo is fine; another account's address is not.
- A passkey saved in Google Password Manager needs a browser that is signed in to that Google account.
- To take one away, delete its file in the site repo. If someone else may have it, also make a new token.

### Recovery code

Setup saves the code in the private files repo as `.dropyourfiles/recovery.txt`, unless you untick it. If you forget your words, log in to GitHub, copy the code, press "Paste the code and open" on the page, and get new words.

The code is worth as much as the token. Whoever can open your GitHub account can use it. There is none when files are encrypted or when other people can open the files repo.

### If someone else had access

1. Remove the person from the files repo on GitHub.
2. Press "Check my setup", "Shut everyone else out", and make a new token.
3. Delete the old token on GitHub. At that moment every old passphrase, passkey and recovery code stops working.

Files that were already downloaded cannot be taken back.

## Security

Nobody has audited the project. It was written with an AI assistant and is checked by its own automated tests. The full list of risks is in `SECURITY.md` in the repo.

### What protects you

| Part | How it is done |
| --- | --- |
| Passphrase to key | Argon2id, 64 MiB of memory, 2 passes, in a sealed frame that cannot reach the page |
| Lock on the token | AES-256-GCM; every readable field of the config file is bound into the lock |
| Passkey to key | WebAuthn PRF, then HKDF-SHA-256 |
| Unlocked token | In memory only; nothing goes into the browser's storage |
| Network | A content policy allows only the site itself and `api.github.com` |
| Private repo | Checked at setup, at unlock and before every save |
| Token reach | Old-style tokens are refused; a token that can change the site gives a warning |
| Transfers | Every upload and download is checked against its Git hash |
| Preview | Goes by a file's content, not its name; dropped files never run in the site |

### What it cannot protect you from

- **Guessing.** The locked token is public, so anyone can try passphrases without limit. A weak passphrase of your own can fall.
- **A fake copy of the page.** It can steal what you type. Bookmark the real address.
- **A bad device.** Keyloggers and browser extensions can see what you type.
- **A stolen token.** It can erase everything in the files repo, history included.
- **GitHub.** It can read your files unless file encryption is on. Even then it sees sizes and times.
- **History.** Git keeps deleted files and old locked files. Only deleting the whole repo wipes files, and only deleting the token ends old locks.
- **Lost words with file encryption on.** Without a passkey, the files are lost for good.

### If something went wrong

On GitHub, open Settings, Developer settings, Personal access tokens, Fine-grained tokens, and delete the token. The locked file is useless from that moment. Then run setup again.

## Code guide

The project has about 3,400 lines of plain JavaScript, no framework and no build step. The files you read are the files that run.

### Site files

| File | What it does |
| --- | --- |
| `index.html` | The one page, with its content policy |
| `style.css` | The look, light and dark, desktop and phone |
| `app.js` | Start: safety checks, then setup, unlock or the main screen |
| `start.js` | On the project's own address: helps a visitor make their own copy |
| `setup.js` | The five setup steps, and saving a file on the site through GitHub |
| `main.js` | The main screen: drop, view, preview, edit, "Check my setup" |
| `passkey.js` | Adding a passkey, forgotten and changed words, shutting others out |
| `help.js` | The "Questions and answers" block on the page |
| `lock.js` | All locking and unlocking: passphrase, passkeys, recovery code |
| `kdf-frame.html`, `kdf-frame.js` | The sealed frame that runs Argon2id |
| `passphrase.js` | Six random words, and the check of a passphrase you made up |
| `session.js` | What is in memory while unlocked, and the automatic locks |
| `github.js` | Every call to GitHub, with pacing and clear error messages |
| `store.js` | The files repo: drops, the list, saving, editing, downloading, encryption |
| `checks.js` | The checks used by setup and by "Check my setup" |
| `names.js` | Cleaning file names and avoiding double names |
| `zip.js` | Packing and compressing .zip files |
| `preview.js` | Finding a file's real kind for a safe preview |
| `settings.js` | Every number that shapes the behaviour |
| `util.js` | Small helpers |
| `fake-github.js` | A pretend GitHub, for the demo and the tests |
| `vendor/` | Frozen outside files: Argon2id, the word list, common passwords |
| `SHA256SUMS` | The hash of every file the site loads |

### Files kept in the site repo

- `dropyourfiles-config.json`: version, setup id, dates, the kind of lock, whether files are encrypted, the Argon2id settings and the locked token
- `dropyourfiles-passkey-N.json`: the setup id, the passkey's id and salt, and the same token locked with that passkey

### Files kept in the private files repo

- One folder for each drop; big files sit in `NAME.dnpart/001`, `002` and so on
- `.dropyourfiles/index.json`: dates, "Keep" and "picked up" marks, and the parts of split files
- `.dropyourfiles/recovery.txt`: the recovery code
- `.dropyourfiles/data/`: the encrypted pieces, when file encryption is on
- `README.md`: a readable list of the drops

### Names that must not change

The project was called dropnest until the end of 2026. Setups from that time keep `dropnest-config.json`, `dropnest-passkey-N.json` and the folder `.dropnest`, and the page still reads them, so do not rename them by hand. Recovery codes from that time still work too. The old name also stays in labels inside `lock.js` and `store.js`. Changing those would lock everyone out.

## Testing and publishing changes

On 29 December 2026 all 392 browser checks and 12 unit tests passed. They run against a pretend GitHub, so they do not prove how the real one behaves.

| Command | What it does |
| --- | --- |
| `node dev/unit.mjs` | Checks that need no browser |
| `node dev/e2e.mjs` | Runs the page in a real Chrome against the pretend GitHub, in about 6 minutes |
| `node dev/make-hashes.mjs` | Writes `SHA256SUMS` again |
| `node dev/server.mjs` | Serves the page on your own computer |

The browser checks need Playwright (`npm install playwright`) and `openssl`. `dev/real-test.html` measures the real GitHub with a throwaway repo and token.

### Publish a change

1. Change the files.
2. Run `node dev/make-hashes.mjs`. GitHub's test fails when the list does not match the files.
3. Run both test commands.
4. Push:

```
git add -A
git commit -m "What changed"
git pull --rebase
git push
```

5. Open the Actions tab on GitHub and wait for the green tick.

GitHub runs `.github/workflows/test.yml` at every push. It checks the hashes first, then the unit tests, then the browser checks. Pages publishes the site even when a test fails, so look at the tick.

## Frequently asked questions

The page itself shows a shorter version under "Questions and answers".

### How do I change my passphrase?

Unlock the page and press "Check my setup", then "Change my passphrase". Write the six new words down and type them back. GitHub opens: replace the text of `dropyourfiles-config.json` with the new one and press "Commit changes". Your token, passkeys, recovery code and files stay as they are.

### Can I choose my own password?

Yes, during setup: pick "Choose your own". It needs at least 16 characters. The locked token is public and anyone can try guesses, so six random words are safer. "Change my passphrase" always gives six random words.

### I forgot my passphrase. Are my files lost?

No, unless you turned file encryption on. Press "Forgot your passphrase?" and use your passkey or your recovery code. If you have neither, start again with a new token; the files stay where they are.

With file encryption on, only the passphrase or a passkey can open the files. Without both, they are lost.

### Someone may have seen my passphrase. Is changing it enough?

No. The old words still open the old locked file in the history of your site repo. Press "Check my setup", "Shut everyone else out", make a new token, and delete the old one on GitHub.

### Why do I press "Commit changes" on GitHub myself?

The page's token can reach only your files repo. If it could also change the site, a stolen token could change the page and steal your passphrase.

### The locked token is public. Is that safe?

It is as safe as your passphrase. Six random words cannot be guessed in practice. A short or personal passphrase can be.

### Can GitHub read my files?

Yes, unless you turn on file encryption at setup. Turning it on later does not encrypt the files that are already there.

### Can I use it on many devices?

Yes. Open the same address and type your passphrase. For fingerprint, face or PIN, add a passkey on each of your own devices, up to 8 files.

### Can I share it with a friend?

It is made for one person. Anyone who can unlock the page can read and delete everything. It is better if your friend sets up their own copy.

### Does an upload go on after I close the page?

No. Keep the page open until the drop is done. If you only switch to another tab, a running upload finishes before the page locks.

### Do my files disappear after 7 days?

No. An expired drop is only marked, and you decide whether to remove it. Press "Keep" if you do not want it to expire.

### What happens when the token ends?

The page stops opening your files, but they stay in the repo. Press "Forgot your passphrase?", "Start again with a new token". You also get new words, and you add your passkeys again.

### Does it cost anything?

No. A free GitHub account is enough.

### How do I stop using it?

Download your files first. Then delete the token on GitHub, and after that both repos.

### I used someone else's device. How do I leave no trace?

The easiest way is to open the page in a private (incognito) window from the start. Closing that window signs you out of GitHub and forgets the page. If you used a normal window, press "Lock" on the page and sign out at `github.com/logout`. Files you downloaded stay on the device, so delete them.

## Troubleshooting

| What you see | Why | What to do |
| --- | --- | --- |
| The old page after a push | GitHub Pages keeps a copy for about 10 minutes | Wait, then press Ctrl+Shift+R |
| Windows offers only a phone or a security key | This browser has no passkey that the site knows | Cancel and use your words, then "Add a passkey on this device" |
| A passkey you made does not work | Its file was never committed, or it belongs to an older setup | Add it again and press "Commit changes" |
| "This device cannot use a passkey for locking" | The browser or system lacks a function the lock needs | Update both, or use your words |
| The GitHub app opens on a phone | The phone gives GitHub links to the app | Open "Did the GitHub app open instead?", copy the link, and paste it in a new tab |
| "GitHub refused the token" | The token has expired or was deleted | "Start again with a new token" |
| GitHub shows 404 for your recovery code | This browser is signed in to another GitHub account | Press "Sign in as ..." under the button |
| "GitHub cannot find this" | Wrong owner or repo name, or the token does not reach the repo | Check both names, and edit the token on GitHub |
| "The files repo is public" | Someone made the repo public | Make it private in Settings, General, Danger Zone |
| "This browser could not start the lock" | Often `.nojekyll` is missing from the site repo | Add the empty file and commit |
| The page locked while you were away | 5 minutes without use, or 2 minutes hidden | Unlock again, or press "Stay unlocked 15 min" before |
| A red cross in Actions at the hash step | A file changed after `SHA256SUMS` was written | Run `node dev/make-hashes.mjs`, commit and push |
| `git push` is rejected | A file was committed on GitHub meanwhile | `git pull --rebase`, then `git push` |

## Status and history

The project is new and should be treated as a trial.

**Tried on the real GitHub:** the token check, the first save, the config file, dropping a PDF, making a passkey and saving its file, opening the page with a recovery code, and updating a fork with "Sync fork".

**Not tried there yet:** changing the passphrase, shutting others out, a file over 25 MiB, moving to a fresh repo, and conflicts between two devices. Firefox, Safari and a screen reader are also open.

**Not built:** resuming an upload after the page was closed, several nests on one site, cleaning Git history, and other languages.

| Date | What was added |
| --- | --- |
| 28 Dec 2026 | Compressing, passkeys for each device, recovery code, cancel, sorting, automatic tests, text editing, the name DropYourFiles |
| 26 Dec 2026 | List of chosen files, passkey beside the passphrase, PDF and video preview, 500 MiB files, three uploads at a time, waiting for the internet, logo |
| 25 Dec 2026 | First version |

### Outside files and licence

The project is under the MIT licence. It includes `@noble/hashes` 2.5.1 (MIT), the EFF Large Wordlist (CC BY 4.0) and a list of 10,000 common passwords from SecLists (MIT).

### Similar projects

The idea is not new. DropYourFiles was written on its own and uses none of their code. Some that also lock a token in public: [contexter_frontend](https://github.com/o-ludvik/contexter_frontend), [barasch/notes](https://github.com/barasch/notes) and [dotlit.org](https://dotlit.org/testing/web_crypto_api.html). [StatiCrypt](https://github.com/robinmoisson/staticrypt) explains well why such a passphrase must be long.
