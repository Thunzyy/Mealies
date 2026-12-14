let expiredHandler: ((token: string) => void) | null = null;

export function registerSessionExpiredHandler(handler: ((token: string) => void) | null) {
  expiredHandler = handler;
}

/** A verified API 401 expires the UI session; network errors must never do so. */
export function notifySessionExpired(token: string) { expiredHandler?.(token); }
