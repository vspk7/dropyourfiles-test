<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.png">
  <img src="docs/logo.webp" alt="DropYourFiles" width="460">
</picture>

**Private file transfer between your own devices, hosted on your own GitHub account.**

[![Tests](../../actions/workflows/test.yml/badge.svg)](../../actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0b5c6b)](LICENSE)
![Dependencies: none to install](https://img.shields.io/badge/dependencies-none_to_install-0b5c6b)

[Live demo](https://kvsp7.github.io/dropyourfiles/?demo=1) · [Get started](#getting-started) · [Documentation](docs/DOCUMENTATION.md) · [Security](SECURITY.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens-dark.webp">
  <img src="docs/screens-light.webp" alt="Choosing files on a phone and downloading them on a computer" width="860">
</picture>

</div>

## Overview

DropYourFiles is a static web app that moves files between your devices through a private GitHub
repository. It runs entirely in the browser and is served by GitHub Pages, so there is no server to
maintain and no service involved other than GitHub.

## Features

| | |
|---|---|
| **Transfer** | Files, folders, images and text, up to 500 MiB per file, with pause, resume and cancel |
| **Preview and edit** | Images, PDF, video, audio and text in the browser; text files can be edited in place |
| **Unlock** | A generated passphrase, one of your own, or a passkey with fingerprint, face or PIN |
| **Recovery** | A recovery code restores access without creating a new token |
| **Encryption** | Optional AES-256-GCM encryption of files and file names before upload |
| **Devices** | Desktop and mobile, light and dark mode |

## Getting started

**Requirements:** a GitHub account with two-factor authentication, and a current desktop or mobile browser.
You do this once.

### 1. Put the page online

1. **[Fork this repository](../../fork)** and press **Create fork**. You can keep the name
   `dropyourfiles` or choose your own.
2. In your fork, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose the branch `main` and the
   folder `/ (root)`, and press **Save**.
4. Wait one to two minutes, then open `https://YOUR-USERNAME.github.io/dropyourfiles/`.
   If you chose another name for the fork, use that name in the address. If GitHub shows a 404 page, wait a little longer and reload.

### 2. Create the private repository for your files

On your new page, confirm that the site is yours, then follow the link to create a repository:

1. Choose a name. The form suggests `my-drops`, but any name works.
2. Set the visibility to **Private**. Do not add any files.
3. Press **Create repository** and return to your page.
4. If you chose your own name, type it in the box **Name of the files repo**. Then press **Next**.

> [!IMPORTANT]
> The repository must be **Private**. In a public one, everyone could see your files.

### 3. Create an access token

1. Choose how long the token should work: 1, 3 or 6 months, 1 year, or never ending. When it ends, you make a
   new one, and your files stay. A token that never ends is convenient, but works until you delete it.
2. Follow the link. GitHub's token form opens with the name, lifetime and permission filled in.
3. Under **Repository access**, choose **Only select repositories**, and select the repository you
   created in step 2. **Copy repo name** on your page copies its name, so you can paste it into GitHub's search.
4. Under **Permissions**, check that **Contents** is set to **Read and write**.
5. Press **Generate token**, copy the token, paste it into your page, and press **Check the token**.

### 4. Choose how to unlock

1. Choose the option you prefer:

   | Option | Best for |
   |---|---|
   | **Generate a passphrase** (recommended) | Strong protection without having to think of anything. You get six random words. |
   | **Choose your own** | A passphrase you already have in mind. At least 16 characters, with a strength check. |

2. Optionally, tick **Also unlock with fingerprint, face or PIN** to add a passkey for this device. The
   passphrase still works everywhere.
3. Leave the recovery code ticked. It lets you back in if you forget the passphrase.
4. Optionally, turn on file encryption. Files are then unreadable to GitHub, but are lost if you lose both
   the passphrase and your passkeys. No recovery code is available in this mode.
5. Press **Lock the token**.

> [!IMPORTANT]
> **Write your passphrase down** before you continue, and keep it somewhere safe.

> [!NOTE]
> **Why six words?** The encrypted token is stored in a public repository, so anyone can download it and try
> passphrases without limit. The encryption is only as strong as the passphrase. Six words picked at random
> from a list of 7,776 give about 2 × 10²³ combinations. At a million guesses per second, that would take
> billions of years to search. Eight random lowercase letters would take less than three days.

### 5. Save the configuration

1. Press **Open GitHub to save it**. GitHub opens with `dropyourfiles-config.json` already filled in.
2. Press **Commit changes**, and confirm.
3. Return to your page, wait a minute, and press **Is it in place?**.

Your page is ready. Unlock it with your passphrase on any device. To unlock with a fingerprint, face or PIN,
choose **Add a passkey on this device** on the unlock screen.

If something does not work, see [Troubleshooting](docs/DOCUMENTATION.md#troubleshooting).

## Updating

> [!TIP]
> ### Check my setup
> Unlock your page and press **Check my setup**. It tells you when a new version is available, and whether
> your token, repository and files are in order.

To install a new version:

1. Open your fork on GitHub.
2. Press **Sync fork**, then **Update branch**.
3. Wait a few minutes, and reload your page with Ctrl+Shift+R (Cmd+Shift+R on a Mac).

Your passphrase, passkeys and files are kept.

> [!CAUTION]
> **Do not press "Discard commits".** It would delete the configuration and passkey files in your fork.

## How it works

```mermaid
flowchart LR
  A["Public repository<br>web app and locked token"] -->|GitHub Pages| B["Your browser<br>unlocks the token in memory"]
  B <-->|GitHub API| C["Private repository<br>your files"]
```

A fine-grained GitHub token, limited to the private repository, is encrypted with a key derived from your
passphrase (Argon2id) or passkey (WebAuthn PRF). Only the encrypted token is stored. It is decrypted in
memory when you unlock the page, and discarded when the page locks.

## Security

- The project is new and has not been independently audited.
- It is a transfer tool, not a backup. Keep the original until you have downloaded the file.
- Without file encryption, GitHub can read the files in your private repository.
- It is not intended for passwords, identity documents or an employer's data.

The full threat model, and how to report a vulnerability, are in [SECURITY.md](SECURITY.md).

## Documentation

| Topic | Links |
|---|---|
| Installation and daily use | [Set it up](docs/DOCUMENTATION.md#set-it-up-from-zero) · [Use it](docs/DOCUMENTATION.md#using-it-every-day) |
| Common questions | [FAQ](docs/DOCUMENTATION.md#frequently-asked-questions) · [Troubleshooting](docs/DOCUMENTATION.md#troubleshooting) |
| Internals | [Architecture](docs/DOCUMENTATION.md#how-it-works) · [Code guide](docs/DOCUMENTATION.md#code-guide) |

## Development

The app is plain JavaScript with no framework and no build step. To run or test it, see the
[documentation](docs/DOCUMENTATION.md#testing-and-publishing-changes). Bug reports and pull requests are welcome.

## License

Released under the [MIT License](LICENSE). Bundled third-party files are listed in the
[documentation](docs/DOCUMENTATION.md#outside-files-and-licence).
