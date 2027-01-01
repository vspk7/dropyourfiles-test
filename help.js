// Questions and answers: one closed block, the same on the unlock screen, in setup and when unlocked.
import { S } from './settings.js';
import { h } from './util.js';

const QA = [
  ['How do I change my passphrase?',
    'Unlock, press "Check my setup", then "Change my passphrase". Write the six new words down and type them back. GitHub opens: replace the text of dropnest-config.json with the new one, and press "Commit changes".',
    'Your token, passkeys, recovery code and files stay as they are.'],
  ['Can I choose my own password?',
    `Yes, during setup: "Choose your own", with at least ${S.OWN_MIN} characters. Six random words are safer, because anyone can try guesses against the locked token. "Change my passphrase" always gives six random words.`],
  ['I forgot my passphrase. Are my files lost?',
    'No, unless you turned file encryption on. On the unlock screen press "Forgot your passphrase?" and use your passkey or your recovery code. Without either, start again with a new token. Your files stay where they are.',
    'With file encryption on, only the passphrase or a passkey opens the files. Without both, they are lost.'],
  ['Someone may have seen my passphrase. What now?',
    'Changing it is not enough: the old words still open the old locked file in your site repo\'s history. Unlock, press "Check my setup", then "Shut everyone else out". Make a new token, and delete the old one on GitHub.'],
  ['Why does my passkey not work on this device?',
    'If your device asks only for a phone or a security key, this browser has no passkey that your site knows. Cancel, use your passphrase, and then choose "Add a passkey on this device" on the unlock screen.',
    'A new passkey counts only after you press "Commit changes" on GitHub. One that is saved in Google Password Manager needs a browser that is signed in to that Google account.'],
  ['Why do I press "Commit changes" on GitHub myself?',
    'The token of this page should reach only your files repo. If it could change the site too, whoever stole it could change this page and read your passphrase.'],
  ['Can GitHub read my files?',
    'Yes, unless you turned on file encryption at setup. Turning it on later does not encrypt the files that are already there.'],
  ['Can I share it with a friend?',
    'It is made for one person. Anyone who can unlock the page can read and delete everything. It is better if your friend sets up their own copy.'],
  ['Does an upload go on after I close the page?',
    'No. Keep the page open until the drop is done. If you only switch to another tab, a running upload finishes before the page locks.'],
  [`Do my files disappear after ${S.EXPIRE_DAYS} days?`,
    'No. An expired drop is only marked. You decide whether to remove it. Press "Keep" if it should not expire.'],
  ['I used someone else\'s device. What now?',
    'Press "Lock" here, and sign out of GitHub at github.com/logout. Delete the files you downloaded.',
    'Next time, open this page in a private (incognito) window. Closing it signs you out by itself.'],
  ['How do I get updates?',
    'Press "Check my setup". It says when the project has a newer version. Then open your copy on GitHub, press "Sync fork" and "Update branch". Your passphrase, passkeys and files stay.',
    'Never press "Discard commits": that removes your config and passkey files.'],
  ['What happens when the token ends?',
    'The page can no longer open your files, but they stay in the repo. Press "Forgot your passphrase?", then "Start again with a new token". You get new words, and you add your passkeys again.'],
];

export const questions = () => h('details', { class: 'faq' }, h('summary', {}, 'Questions and answers'),
  QA.map(([q, ...answer]) => h('details', {}, h('summary', {}, q), answer.map((a) => h('p', {}, a)))));
