import { getDisplayBase } from './liveData';

// Settings are remembered per display link, so several businesses can share one browser.
const storageKey = name => `vc:${getDisplayBase()}:${name}`;

export function readPreference(name) {
  try { return window.localStorage.getItem(storageKey(name)); } catch (_) { return null; }
}

export function writePreference(name, value) {
  try {
    if (value === null || value === undefined) window.localStorage.removeItem(storageKey(name));
    else window.localStorage.setItem(storageKey(name), value);
  } catch (_) { /* Storage can be unavailable (private mode); the setting just isn't remembered. */ }
}
