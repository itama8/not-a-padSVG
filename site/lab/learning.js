/* Learning for the prompt box lab. The profile stays in this browser. Swipes and words are also
 * sent to the lab server, but only when the page was opened with its private key
 * (scripts/lab-server.mjs prints the link). Without a key nothing leaves the browser.
 */
import { createLearner } from '../ui/phone-keyboard/learn.js';
import { loadPref, savePref } from './lab.js';

const url = new URL(location.href);
if (url.searchParams.has('key')) {
  savePref('swipe-key', url.searchParams.get('key'));
  url.searchParams.delete('key');
  history.replaceState(null, '', url); // Keeps the key out of screenshots and shared links.
}
const key = loadPref('swipe-key', ''), profileName = 'swipe-profile';
let waiting = [], timer = 0, profileTimer = 0, profile = null;
const call = (path, method, body) => fetch(path, { method, body, keepalive: Boolean(body && body.length < 60000),
  headers: { 'x-lab-key': key, 'content-type': 'application/json' } })
  .then(response => { if (!response.ok) throw new Error(String(response.status)); return response; });

async function flush() {
  clearTimeout(timer); timer = 0;
  if (!waiting.length) return;
  const batch = waiting;
  waiting = [];
  try { await call('/swipes', 'POST', JSON.stringify(batch)); }
  catch { waiting = [...batch, ...waiting].slice(-300); }
}
function saveProfile() {
  clearTimeout(profileTimer); profileTimer = 0;
  if (!profile) return;
  const text = JSON.stringify(profile);
  profile = null;
  savePref(profileName, text);
  if (key) call('/profile', 'PUT', text).catch(() => {});
}

export const learner = createLearner({
  load() { try { return JSON.parse(loadPref(profileName, 'null')); } catch { return null; } },
  save(next) { profile = next; profileTimer ||= setTimeout(saveProfile, 1500); },
  record({ points, ...event }) {
    if (!key) return;
    waiting.push({ ...event, at: Date.now(), screen: innerWidth,
      points: points?.map(([x, y, t]) => [+x.toFixed(3), +y.toFixed(3), Math.round(t)]) });
    timer ||= setTimeout(flush, 4000);
  },
});
learner.on = loadPref('learning', 'on') === 'on';
// The lab's address changes, and browser storage does not follow it. The server's copy does.
if (key && loadPref(profileName, 'null') === 'null')
  call('/profile', 'GET').then(response => response.json()).then(saved => { if (saved) learner.restore(saved); }).catch(() => {});
addEventListener('visibilitychange', () => { if (document.hidden) { flush(); saveProfile(); } });

export function bindLearning(button) {
  const show = () => {
    button.textContent = !learner.on ? 'Learning off' : key ? 'Recording' : 'Learning on';
    button.setAttribute('aria-pressed', String(learner.on));
  };
  button.addEventListener('click', () => { learner.on = !learner.on; savePref('learning', learner.on ? 'on' : 'off'); show(); });
  show();
}
