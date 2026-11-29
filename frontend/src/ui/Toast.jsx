import { useEffect, useState } from 'react';
import { store, dismissToast } from './toastStore.js';
import s from './Toast.module.css';

export function ToastContainer() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    store.listeners.push(setItems);
    return () => { store.listeners = store.listeners.filter((fn) => fn !== setItems); };
  }, []);
  return (
    <div className={s.stack} aria-live="polite" role="status">
      {items.map((t) => (
        <div key={t.id} className={`${s.toast} ${s[t.tone] ?? ''}`}>
          <span className={s.msg}>{t.message}</span>
          {t.action && (
            <button
              type="button"
              className={s.action}
              onClick={() => { t.action.onClick(); dismissToast(t.id); }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
