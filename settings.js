// Every number that shapes how DropYourFiles behaves. Nothing here can be changed from the address bar.
const MiB = 1024 * 1024;

export const S = {
  API: 'https://api.github.com',
  // The project was called dropnest until the end of 2026. Setups from then keep their file names, so both are read.
  NAME: 'dropyourfiles',
  OLD_NAME: 'dropnest',
  PROJECT: 'kvsp7/dropyourfiles', // where people fork it; on this site they get start.js, not setup

  // Passphrase to key. One setting for every device; the allowed range is fixed here and is
  // never read from the config file, so an edited config cannot weaken the lock.
  KDF: { m: 65536, t: 2, p: 1 },
  KDF_RANGE: { mMin: 19456, mMax: 262144, tMin: 2, tMax: 10 },

  // Provisional: chosen carefully, not yet measured against the real GitHub.
  MAX_WHOLE: 25 * MiB,     // a bigger file is stored in parts
  PART: 20 * MiB,          // size of one part
  MAX_FILE: 500 * MiB,     // the largest file accepted
  MAX_UPLOADS: 300,        // uploads in one drop
  PER_MINUTE: 75,          // GitHub's docs say about 80 saves a minute
  EXPIRE_DAYS: 7,

  // Choices.
  IDLE_MS: 5 * 60 * 1000,
  STAY_MS: 15 * 60 * 1000,   // how long "Stay unlocked" switches the automatic locks off
  MAX_PASSKEYS: 8,           // passkey files looked for on the site
  HIDE_MS: 2 * 60 * 1000,    // how long another tab or app may hide the page before it locks
  MAX_PREVIEW: 20 * MiB,    // pictures and text
  MAX_MEDIA: 200 * MiB,     // video, sound and PDF
  PREVIEW_CHARS: 100000,
  MAX_EDIT: 1 * MiB,        // the largest text that can be edited in the page
  MAX_UNPACKED: 1024 * MiB,
  OWN_MIN: 16,
  REPO_WARN: 800 * MiB,     // GitHub advises less than 1 GB for a repo
  README_FILES: 500,
  SAVE_TRIES: 4,
  WAIT_MS: 60000,     // for an answer from GitHub; an upload gets more by its size
  SLOW_MS: 900000,    // for downloading one piece
  OFFLINE_MS: 15 * 60 * 1000, // how long a drop waits for the internet to come back
  WAIT_DROP_MS: 180000, // the same during a drop, where a slow connection deserves patience
  LIMIT_WAIT: 120000,  // first wait when GitHub asks for a pause; doubled each time
  LIMIT_TRIES: 3,
  AT_ONCE: 3,         // uploads at the same time, as long as together they stay below:
  TOGETHER: 15 * MiB,
};
