import { useEffect, useState, useSyncExternalStore } from 'react';
import { createGeneratedPhotos } from '../lib/imageGeneration/generatedPhotos';
import { discardPictureFile, drawPictureFile } from '../lib/imageGeneration/runtime';

/** Pictures drawn in this editor, waiting for Use; leaving the editor cancels and deletes them. */
export function useGeneratedPhotos() {
  const [photos] = useState(() => createGeneratedPhotos({ draw: drawPictureFile, discard: discardPictureFile }));
  useEffect(() => () => photos.close(), [photos]);
  const pending = useSyncExternalStore(photos.subscribe, photos.getSnapshot);
  return { photos, pending };
}
