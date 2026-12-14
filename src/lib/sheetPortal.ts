import type { ReactNode } from 'react';

export interface SheetEntry<Content> {
  content: Content;
  /** The user dragged the sheet away or pressed Android Back: the owner closes its state. */
  onDismiss: () => void;
  /** Writing: a drag or Android Back must not close the sheet until the write settles. */
  busy?: boolean;
}

/** Hands an owner's sheet content to the native sheet screen that shows it, by id. */
export function createSheetPortal<Content>() {
  const entries = new Map<string, SheetEntry<Content>>();
  const listeners = new Set<() => void>();
  const publish = () => { for (const listener of listeners) listener(); };
  return {
    get: (id: string) => entries.get(id),
    /** The owner's latest content, on every render while its sheet is open. */
    set(id: string, entry: SheetEntry<Content>) { entries.set(id, entry); publish(); },
    /** The owner closed its sheet: forget it without calling back. */
    release(id: string) { if (entries.delete(id)) publish(); },
    /** The sheet left the screen on its own: tell the owner, once. */
    dismissed(id: string) {
      const entry = entries.get(id);
      if (!entry) return;
      entries.delete(id);
      publish();
      entry.onDismiss();
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}

export const sheetPortal = createSheetPortal<ReactNode>();
