import { useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button, Notice } from '../ui/kit.jsx';
import { GoogleSignInButton } from './GoogleSignInButton.jsx';
import s from './AuthDialog.module.css';

/** Sign in / create account, in a native <dialog> (focus trap and Escape handled by the browser). */
export function AuthDialog({ open, mode: initialMode = 'login', onClose, onLogin, onRegister, onGoogle }) {
  const ref = useRef(null);
  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), email: useId(), password: useId() };

  useEffect(() => { setMode(initialMode); }, [initialMode]);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { d.showModal(); setError(null); }
    if (!open && d.open) d.close();
  }, [open]);

  const submit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get('email') || '').trim();
    const password = String(form.get('password') || '');
    const name = String(form.get('name') || '').trim();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'login') await onLogin(email, password);
      else await onRegister(name, email, password);
      onClose();
    } catch (err) {
      setError(err.message || 'That did not work. Check your details and try again.');
    } finally {
      setBusy(false);
    }
  };

  const google = async (credential) => {
    setBusy(true);
    setError(null);
    try {
      await onGoogle(credential);
      onClose();
    } catch (err) {
      setError(err.message || 'Google sign-in did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const isLogin = mode === 'login';
  const showGoogle = open && Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID && onGoogle);
  return (
    <dialog ref={ref} className={s.dialog} onClose={onClose} aria-labelledby="auth-title">
      <form className={s.form} onSubmit={submit}>
        <div className={s.head}>
          <h2 id="auth-title" className={s.title}>{isLogin ? 'Sign in' : 'Create an account'}</h2>
          <button type="button" className={s.close} onClick={onClose} aria-label="Close">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p className={s.lead}>
          {isLogin
            ? 'Your battles and votes are kept under your account.'
            : 'You can vote without an account. An account keeps your battle history across devices.'}
        </p>

        {showGoogle && (
          <>
            <GoogleSignInButton mode={mode} onCredential={google} onError={(err) => setError(err.message)} />
            <div className={s.divider} role="separator"><span>or use email</span></div>
          </>
        )}

        {!isLogin && (
          <div className={s.field}>
            <label htmlFor={ids.name}>Name</label>
            <input id={ids.name} name="name" autoComplete="name" required />
          </div>
        )}
        <div className={s.field}>
          <label htmlFor={ids.email}>Email</label>
          <input id={ids.email} name="email" type="email" autoComplete="email" spellCheck={false} required />
        </div>
        <div className={s.field}>
          <label htmlFor={ids.password}>Password</label>
          <input
            id={ids.password}
            name="password"
            type="password"
            autoComplete={isLogin ? 'current-password' : 'new-password'}
            minLength={isLogin ? undefined : 8}
            required
          />
          {!isLogin && <p className={s.hint}>8+ characters with an upper-case letter, a number and a symbol.</p>}
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <Button type="submit" variant="primary" size="lg" disabled={busy}>
          {busy ? (isLogin ? 'Signing in…' : 'Creating account…') : (isLogin ? 'Sign in' : 'Create account')}
        </Button>
        <p className={s.switch}>
          {isLogin ? 'New here?' : 'Already have an account?'}{' '}
          <button type="button" className={s.link} onClick={() => { setMode(isLogin ? 'register' : 'login'); setError(null); }}>
            {isLogin ? 'Create an account' : 'Sign in'}
          </button>
        </p>
      </form>
    </dialog>
  );
}
