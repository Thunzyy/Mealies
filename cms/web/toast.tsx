import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { useT } from './i18n';
import { dropToast, pushToast, TOAST_DURATION_MS, type Toast, type ToastTone } from './toastQueue';

type Notify = (message: string, tone?: ToastTone) => void;
const ToastContext = createContext<Notify>(() => undefined);

/** Short-lived confirmations in a polite live region, so they never stay on top of the page. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);
  const notify = useCallback<Notify>((message, tone = 'success') => {
    const id = nextId.current++;
    setToasts(current => pushToast(current, { id, message, tone }));
  }, []);
  const dismiss = useCallback((id: number) => setToasts(current => dropToast(current, id)), []);
  return <ToastContext.Provider value={notify}>
    {children}
    <div className="toast-region" role="status" aria-live="polite">
      {toasts.map(toast => <ToastItem key={toast.id} toast={toast} onDismiss={dismiss}/>)}
    </div>
  </ToastContext.Provider>;
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  const t = useT();
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => onDismiss(toast.id), TOAST_DURATION_MS[toast.tone]);
    return () => clearTimeout(timer);
  }, [paused, toast.id, toast.tone, onDismiss]);
  const Icon = toast.tone === 'error' ? CircleAlert : CircleCheck;
  return <div className={`toast toast-${toast.tone}`} onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
    <Icon size={18} aria-hidden="true"/>
    <span>{toast.message}</span>
    <button type="button" className="toast-close" aria-label={t('common.close')} onClick={() => onDismiss(toast.id)}><X size={16}/></button>
  </div>;
}

export function useToast(): Notify {
  return useContext(ToastContext);
}
