# Guides

Menu names on GitHub change now and then. These were written on 2026-12-25 and have not all been
walked through on a real account.

## The token is about to end, or has ended

1. Open your page and open "More" on the unlock screen and choose "Run setup again".
2. Follow the steps: same files repo, **new** token, **new** passphrase.
3. Replace `dropyourfiles-config.json` in the site repo with the new one.
4. Delete the old token: GitHub, Settings, Developer settings, Personal access tokens,
   Fine-grained tokens.

Your files stay where they are. If file encryption is on, setup asks for the old passphrase so
the file key can be carried over.

## Add a passkey for quick unlock

On the unlock screen choose "Add a passkey on this device", type your passphrase, make the passkey
and test it. Then press "Open GitHub to save it": GitHub opens with a small new file already filled
in, for example `dropyourfiles-passkey-1.json`. Press "Commit changes". No new token is needed, and the
passphrase keeps working. Do this only on your own device.

On a phone the GitHub app may open instead of the filled-in page. Go back to DropYourFiles, open "Did the
GitHub app open instead?", press "Copy the link", and paste it into the address bar of a new tab.

Each device can have its own passkey: do the same there. To take one away, delete its file in the
site repo. That stops it on the page, but the file stays in the repo's history. If someone else may
hold the passkey, delete the token and run setup again. After a new setup the old passkey files do
nothing; delete them and add the passkeys again.

## The recovery code

Setup saves it in your private files repo, as `.dropyourfiles/recovery.txt`, unless you untick it. It is
not possible with file encryption or when other people can open the repo. To turn it on or off later:
unlock, press "Check my setup", and scroll to "Recovery code".

The token is inside the code. So deleting the token on GitHub ends every copy of the code.

## Change the passphrase

Unlock, press "Check my setup", then "Change my passphrase". Write the new words down and save the
new `dropyourfiles-config.json` on GitHub. No new token is needed, and your passkeys keep working.

## Someone else had access

Remove the person from the files repo. Then unlock, press "Check my setup", "Shut everyone else out",
make a new token, and delete the old one on GitHub. The old words, passkeys and recovery codes then
stop working. What someone already downloaded cannot be taken back.

## The passphrase is lost

Press "Forgot your passphrase?" on the unlock screen, then "Use my recovery code", open the code on
GitHub, copy all of it, and paste it. Then make new words and save the new `dropyourfiles-config.json`.
Your passkeys keep working.
If you added a passkey: press "Forgot your passphrase?", then "Use my passkey", write the new words down, and put the new `dropyourfiles-config.json` on the site.

Without either: same steps as for an ended token. The files are not affected, **unless file encryption was on**: then nobody
can open them any more.

## The passphrase or token may have been seen

Delete the token on GitHub first; that takes effect at once. Then run setup again. Look at the
files repo's commit list for changes you did not make.

## The files repo is getting full

The steps are in the [documentation](DOCUMENTATION.md#when-the-files-repo-gets-full).

## A true wipe

"Delete" in DropYourFiles leaves a copy in Git history. To remove everything: delete the whole files
repo on GitHub (Settings, General, Danger Zone), make a new private one, and run setup again.

## A stronger setup

All your `github.io` sites share one web address with DropYourFiles. To give it its own: create a free
GitHub organization, and make both repos there. Do not open a second personal account; GitHub's
terms allow one free account per person. Use GitHub's no-reply e-mail address for commits
(Settings, Emails, "Keep my email addresses private") and a repo name that says nothing about you.

A custom domain works too, with care: verify it on GitHub, set no wildcard records, enforce
HTTPS, and turn on automatic renewal. If it lapses, a stranger can put a fake page there.

## Before you rename or delete your GitHub account

Delete the token first. A stranger can take the old name, and with it your old web address. After
a rename, run setup again from the new address. A passkey made for the old address stops working.

## Updating

Your copy never updates by itself. "Check my setup" tells you when there is a newer version. To update: open your fork on GitHub, press "Sync fork", then "Update
branch". **Never press "Discard commits"**: that would remove your config and passkey files. Then press
"Check my setup" on the page.

## Getting everything out without DropYourFiles

`git clone https://github.com/YOUR-NAME/my-drops`. Files over 25 MiB are stored in parts:
join `name.dnpart/001`, `002` and so on, in order.

With file encryption on, a clone holds only scrambled pieces. Download the files through the page
instead, before you give up the site, the config file or the passphrase.
