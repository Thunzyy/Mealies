import type { AppIconName } from '../components/AppIcon';

export interface AppAlertButton {
  text?: string;
  icon?: AppIconName;
  disabled?: boolean;
  selected?: boolean;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
  isPreferred?: boolean;
}

export interface AppAlertOptions {
  cancelable?: boolean;
  onDismiss?: () => void;
  presentation?: 'menu';
}

export interface AlertRequest {
  readonly id: number;
  readonly host: string;
  readonly title: string;
  readonly message?: string;
  readonly buttons: readonly AppAlertButton[];
  readonly options: AppAlertOptions;
}

export interface AlertSnapshot {
  readonly host: string;
  readonly alert: AlertRequest | null;
}

export const ROOT_ALERT_HOST = 'root';
type CallbackDispatcher = (callback: () => void) => void;
const runImmediately: CallbackDispatcher = callback => callback();

export function canDismissAlert(request: AlertRequest): boolean {
  return request.options.cancelable ?? request.buttons.some(button => button.style === 'cancel');
}

/** FIFO within each native window. A covered window pauses its prompts until
 * the top modal closes; mounting a second native modal is unreliable on iOS. */
export class AlertController {
  private sequence = 0;
  private hosts: Array<{ id: string; depth: number; order: number }> = [];
  private queue: AlertRequest[] = [];
  private listeners = new Set<() => void>();
  private snapshot: AlertSnapshot = { host: ROOT_ALERT_HOST, alert: null };

  constructor(private readonly onCallbackError: (error: Error) => void = error => { console.error('App alert callback failed', error); }) {}

  getSnapshot = (): AlertSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  registerHost(id: string, depth = 1): () => void {
    if (id === ROOT_ALERT_HOST || this.hosts.some(host => host.id === id)) throw new Error('Alert host must be unique');
    this.hosts.push({ id, depth, order: ++this.sequence });
    this.publish();
    return () => this.unregisterHost(id);
  }

  alert(title: string, message?: string, buttons: AppAlertButton[] = [], options: AppAlertOptions = {}): number {
    const id = ++this.sequence;
    this.queue.push({ id, host: this.activeHost(), title, message, buttons: buttons.map(button => ({ ...button })), options: { ...options } });
    this.publish();
    return id;
  }

  choose(id: number, index: number, dispatch: CallbackDispatcher = runImmediately): void {
    const request = this.snapshot.alert;
    if (!request || request.id !== id) return;
    // An empty buttons array is the implicit single acknowledgment action.
    if (!request.buttons.length && index === 0) {
      this.remove(request);
      return;
    }
    const button = request.buttons[index];
    if (!button || button.disabled) return;
    // Consume synchronously before invoking user code. Double taps and nested
    // alerts cannot replay this callback; choosing does not mean dismissing.
    this.remove(request);
    dispatch(() => this.invoke(button.onPress));
  }

  dismiss(id: number, dispatch: CallbackDispatcher = runImmediately): void {
    const request = this.snapshot.alert;
    if (!request || request.id !== id || !canDismissAlert(request)) return;
    this.remove(request);
    dispatch(() => this.cancel(request));
  }

  clear(): void {
    const pending = this.queue;
    this.queue = [];
    this.hosts = [];
    this.publish();
    for (const request of pending) this.cancel(request);
  }

  private unregisterHost(id: string): void {
    if (!this.hosts.some(host => host.id === id)) return;
    this.hosts = this.hosts.filter(host => host.id !== id);
    const abandoned: AlertRequest[] = [];
    const nextHost = this.activeHost();
    this.queue = this.queue.flatMap(request => {
      if (request.host !== id) return [request];
      // A success/error notice created in the same turn as closing its parent
      // remains useful. Action prompts must never survive their owning screen.
      const isNotice = !request.options.onDismiss && request.buttons.every(button => !button.onPress && button.style !== 'destructive');
      if (isNotice) return [{ ...request, host: nextHost }];
      abandoned.push(request);
      return [];
    });
    this.publish();
    for (const request of abandoned) this.cancel(request);
  }

  private cancel(request: AlertRequest): void {
    this.invoke(request.options.onDismiss ?? request.buttons.find(button => button.style === 'cancel')?.onPress);
  }

  private invoke(callback?: () => void): void {
    if (!callback) return;
    try {
      Promise.resolve(callback()).catch(error => this.onCallbackError(error instanceof Error ? error : new Error('Action failed')));
    } catch (error) {
      this.onCallbackError(error instanceof Error ? error : new Error('Action failed'));
    }
  }

  private remove(request: AlertRequest): void {
    this.queue = this.queue.filter(item => item.id !== request.id);
    this.publish();
  }

  private activeHost(): string {
    return this.hosts.reduce<{ id: string; depth: number; order: number }>((top, host) =>
      host.depth > top.depth || (host.depth === top.depth && host.order > top.order) ? host : top,
    { id: ROOT_ALERT_HOST, depth: 0, order: 0 }).id;
  }

  private publish(): void {
    const host = this.activeHost();
    const alert = this.queue.find(request => request.host === host) ?? null;
    if (host === this.snapshot.host && alert === this.snapshot.alert) return;
    this.snapshot = { host, alert };
    for (const listener of this.listeners) listener();
  }
}
