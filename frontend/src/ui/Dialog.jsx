import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import s from './Dialog.module.css';

/** Native <dialog>: the browser traps focus, handles Escape and restores focus on close. */
export function Dialog({ open, onClose, title, wide = false, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`${s.dialog} ${wide ? s.wide : ''}`}
      onClose={onClose}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="dialog-title"
    >
      <div className={s.head}>
        <h2 id="dialog-title" className={s.title}>{title}</h2>
        <button type="button" className={s.close} onClick={onClose} aria-label="Close">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className={s.body}>{open && children}</div>
    </dialog>
  );
}
