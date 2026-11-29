export const store = { listeners: [] };
let toasts = [];
let nextId = 1;

export const notify = () => store.listeners.forEach((fn) => fn([...toasts]));

export function dismissToast(id) {
  toasts = toasts.filter((t) => t.id !== id);
  notify();
}

/**
 * Shows a short message. tone: info | success | error.
 * action: { label, onClick } adds a button (e.g. Undo); the toast then stays a little longer.
 */
export function addToast(message, tone = 'info', { duration, action } = {}) {
  const id = nextId++;
  toasts = [...toasts, { id, message, tone, action }];
  notify();
  setTimeout(() => dismissToast(id), duration ?? (action ? 6000 : 3500));
  return id;
}
