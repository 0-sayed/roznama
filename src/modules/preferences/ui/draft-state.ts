'use client';

import { useSyncExternalStore } from 'react';
import {
  defaultChoices,
  editableChoicesSchema,
  type Choices,
} from '../choices';

const key = 'roznama:onboarding:1';
let tabDraft: string | null | undefined;

function subscribe(listener: () => void) {
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener(key, listener);
  };
}

function read() {
  if (tabDraft !== undefined) return tabDraft;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeDraftState(choices: Choices) {
  tabDraft = JSON.stringify(choices);
  try {
    window.sessionStorage.setItem(key, tabDraft);
  } catch {
    // Keep the current choices in this tab when the browser blocks storage.
  }
  window.dispatchEvent(new Event(key));
}

export function clearDraftState() {
  tabDraft = null;
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // The account save succeeded even when the browser blocks storage.
  }
  window.dispatchEvent(new Event(key));
}

export function useDraftState() {
  const serialized = useSyncExternalStore(subscribe, read, () => null);
  if (serialized) {
    try {
      const parsed = editableChoicesSchema.safeParse(JSON.parse(serialized));
      if (parsed.success) return parsed.data;
    } catch {
      // A corrupt tab value has no effect on the account.
    }
  }
  return defaultChoices();
}
