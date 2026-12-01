'use client';

import { useSyncExternalStore } from 'react';
import {
  defaultChoices,
  editableChoicesSchema,
  type Choices,
} from '../choices';

const key = 'roznama:onboarding:1';

function subscribe(listener: () => void) {
  window.addEventListener(key, listener);
  return () => {
    window.removeEventListener(key, listener);
  };
}

function read() {
  return window.sessionStorage.getItem(key);
}

export function writeDraftState(choices: Choices) {
  window.sessionStorage.setItem(key, JSON.stringify(choices));
  window.dispatchEvent(new Event(key));
}

export function clearDraftState() {
  window.sessionStorage.removeItem(key);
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
