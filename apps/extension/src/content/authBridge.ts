/**
 * Content Script: authBridge (`http://localhost:5173/*`)
 *
 * Mirrors the Supabase auth session from the web app's `localStorage`
 * (`sb-fccvbagnkradlxrorhoo-auth-token`) into `chrome.storage.local` so the
 * extension popup and Google Classroom content script stay authenticated.
 */

import { AUTH_STORAGE_KEY } from '../lib/supabase';

let lastSyncedValue: string | null | undefined = undefined;

async function syncAuthTokenToChromeStorage(): Promise<void> {
  try {
    const currentValue = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (currentValue === lastSyncedValue) {
      return;
    }
    lastSyncedValue = currentValue;

    if (currentValue) {
      await chrome.storage.local.set({ [AUTH_STORAGE_KEY]: currentValue });
    } else {
      await chrome.storage.local.remove(AUTH_STORAGE_KEY);
    }
  } catch {
    // Extension context invalidated or storage unavailable; ignore safely.
  }
}

void syncAuthTokenToChromeStorage();

window.addEventListener('storage', (event: StorageEvent) => {
  if (event.key === AUTH_STORAGE_KEY || event.key === null) {
    void syncAuthTokenToChromeStorage();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void syncAuthTokenToChromeStorage();
  }
});

// Same-tab localStorage writes do not fire `storage` events; poll lightly.
window.setInterval(() => {
  void syncAuthTokenToChromeStorage();
}, 2000);
