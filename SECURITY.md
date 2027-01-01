# What is protected, and what is not

Nobody has audited DropYourFiles. It was written with an AI assistant and tested by its own automated
tests. Read this page before you trust it with anything.

## How it is meant to protect you

- Files go into a private repo. The page checks that it is private at setup, at unlock and before
  every save, and stops if it is not.
- The token should reach that one repo only, so that it cannot change the website's code. You
  choose this when you make the token. Setup refuses old-style tokens that reach everything, and
  warns when a token sees another private repo or can change this site. It cannot check your
  other public repos.
- The token is locked with Argon2id (64 MiB, 2 passes) and AES-256-GCM. The allowed settings are
  fixed in the code, so an edited config file cannot weaken them. Every readable field of the
  file is bound into the lock.
- The unlocked token lives in memory only. The page locks on "Lock", after 5 minutes without use,
  after 2 minutes hidden behind another tab or app, and at once when it is left. In those 2 minutes
  anyone at the device can go back to it, so press "Lock" when you walk away. Work that is running, such as an upload, finishes
  first; a paused upload is dropped after the 5 minutes. "Stay unlocked" switches the
  automatic locks off for 15 minutes; use it only on a device nobody else can reach. Nothing is written to the browser's storage.
- The Argon2id library is one frozen copy. It runs in a sealed frame that cannot reach the token,
  the page, or ordinary network calls.
- Nothing loads from another site. The content policy allows connections only to the page's own
  site and `api.github.com`.
- Every upload and download is checked against its Git hash. Saves are never forced, so two
  devices cannot overwrite each other.
- Dropped files never run in the site. Preview goes by a file's content, not its name, and shows
  only pictures, PDF, sound, video and plain text. A PDF is drawn by the browser's own PDF viewer,
  walled off from the page. Links and forms inside a PDF still work, so do not trust a PDF from a
  stranger more here than anywhere else.

## What it cannot do

- **The locked token is public.** Anyone can try guesses without limit. Six generated words
  cannot be guessed in practice. A passphrase you make up can pass every check and still be
  guessable by someone who knows you. The "cannot be weak" promise is for generated ones only.
- **A fake copy of the page** at another address can steal what you type. Bookmark the real one.
  Only a passkey stops this, and only if you do not type the passphrase there.
- **The first visit over plain HTTP** on a bad network can be changed on the way. Turn on
  "Enforce HTTPS" and bookmark the `https://` address.
- **Your other sites on the same `github.io` address** share the browser's walls with DropYourFiles
  and could interfere. A free GitHub organization gives DropYourFiles an address of its own.
- **Renaming or deleting your GitHub account** frees the address for a stranger. Revoke the token
  first.
- **Keyloggers, browser extensions, company proxies** can see what you type and send. Do not use
  it on an employer's device or for an employer's files: that may also break your contract or the
  law.
- **A borrowed computer keeps traces:** downloaded files, and the address in the history. Use a
  private window and delete the downloads.
- **A passkey beside the passphrase is a second way in.** Whoever can use the device or the account
  that stores the passkey can open DropYourFiles. It does not make a weak passphrase stronger.
- **The recovery code is worth as much as the token.** Setup saves it unless you untick it. It sits in the
  private files repo as readable text, so whoever can open that repo or your GitHub account can use
  it, also later, from a copy or from the repo's history. DropYourFiles does not offer it when other
  people can open the repo or when files are encrypted. If it may have been seen, delete the token.
- **New words made with the passkey or the recovery code keep the old token.** The old locked file stays in the site
  repo's history, and the old words still open it. If someone may have seen them, run setup again
  with a new token.
- **A stolen token can erase everything**, history included. Free private repos cannot block
  that. This is not a backup.
- **GitHub can read your files** unless file encryption is on. Even then it sees sizes, times and
  each download or removal. If you keep the README list, it sees the names too.
- **GitHub can slow down, suspend, or take back** an account or address, and says Pages should
  not be used for sensitive transactions such as sending passwords. `git clone` of the files repo
  is your way out, unless file encryption is on: then a clone is unreadable without DropYourFiles and
  your config file, so download through the page and keep a copy of `dropyourfiles-config.json`.
- **Deleting is not a wipe.** Git history keeps old files. For a true wipe delete the files repo.
- **Turning on file encryption later** does not encrypt what is already in the repo.
- **Old locked files stay in the site repo's history** forever. That is why every full setup needs a
  new token, and the old token must be deleted.
- **Everyone you add to the files repo** sees every drop and all history.
- **The sealed frame is not perfect.** A browser frame cannot block WebRTC. The library is plain,
  readable code that makes no network calls; that is the remaining safeguard.
- **With file encryption on**, someone who can write to the files repo can put back an older list
  of files, or replace the list with an unencrypted one. The page cannot tell.
- **The history warning** catches a rewritten history when you next save or open the list. It does
  not catch a return to an earlier state.
- **All DropYourFiles sites can be found**, so one mistake in this code would affect everyone at once,
  and the account that publishes DropYourFiles is a target. If a serious fault is found, the README
  will say so, and everyone should run setup again.

## If something went wrong

On GitHub: Settings, Developer settings, Personal access tokens, Fine-grained tokens. Delete the
token. The locked file is useless from that moment. Then run setup again.

## Reporting a problem

Please use "Report a vulnerability" under the Security tab of the project's repo, if it is turned
on, or open an issue that says only that you found something. Do not post the details or any
token in public.
