import { ImageGenerationError, type ImageGenerationFailure } from './errors';

/** A picture drawn for the dish or one step, waiting for the user's Use. Nothing reaches Mealie before. */
export type GeneratedPhoto =
  | { status: 'drawing' }
  | { status: 'ready'; uri: string }
  | { status: 'failed'; reason: ImageGenerationFailure };

export interface GeneratedPhotoDeps {
  /** Draws the picture and writes it to a local file; resolves with its URI. */
  draw: (prompt: string, signal: AbortSignal) => Promise<string>;
  /** Deletes a local file nobody uses any more. */
  discard: (uri: string) => void;
}

interface Slot { photo: GeneratedPhoto; prompt: string; controller?: AbortController }

/**
 * One pending picture per target ('dish' or a step key). A new drawing for the same target cancels
 * the previous one, a replaced or discarded file is deleted, and closing the editor cancels everything.
 */
export function createGeneratedPhotos(deps: GeneratedPhotoDeps) {
  const slots = new Map<string, Slot>();
  const listeners = new Set<() => void>();
  let snapshot: ReadonlyMap<string, GeneratedPhoto> = new Map();
  let closed = false;
  const publish = () => {
    snapshot = new Map([...slots].map(([target, slot]) => [target, slot.photo]));
    listeners.forEach(listener => listener());
  };
  const release = (slot: Slot | undefined) => {
    slot?.controller?.abort();
    if (slot?.photo.status === 'ready') deps.discard(slot.photo.uri);
  };

  const draw = (target: string, prompt: string) => {
    if (closed) return;
    release(slots.get(target));
    const controller = new AbortController();
    const slot: Slot = { photo: { status: 'drawing' }, prompt, controller };
    slots.set(target, slot);
    publish();
    deps.draw(prompt, controller.signal).then(uri => {
      if (slots.get(target) !== slot || closed) { deps.discard(uri); return; }
      slot.photo = { status: 'ready', uri };
      slot.controller = undefined;
      publish();
    }, (error: Error) => {
      if (slots.get(target) !== slot || closed) return;
      const reason = error instanceof ImageGenerationError ? error.code : 'network';
      if (reason === 'cancelled') { slots.delete(target); publish(); return; }
      slot.photo = { status: 'failed', reason };
      slot.controller = undefined;
      publish();
    });
  };

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    draw,
    /** Same prompt again, for Regenerate and Retry. */
    redraw(target: string) {
      const slot = slots.get(target);
      if (slot) draw(target, slot.prompt);
    },
    discard(target: string) {
      const slot = slots.get(target);
      if (!slot) return;
      release(slot);
      slots.delete(target);
      publish();
    },
    /** Hands the ready file over for upload; the slot is left as it was until `finish`. */
    take: (target: string) => {
      const photo = slots.get(target)?.photo;
      return photo?.status === 'ready' ? photo.uri : null;
    },
    /** After a successful upload: forget the slot and delete the local copy. */
    finish(target: string) {
      this.discard(target);
    },
    close() {
      closed = true;
      slots.forEach(release);
      slots.clear();
      publish();
    },
  };
}
