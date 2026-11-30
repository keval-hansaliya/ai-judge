import { useEffect, useRef, useState } from 'react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

const GSI_SRC = 'https://accounts.google.com/gsi/client';
let scriptPromise = null;
// google.accounts.id.initialize should run once per page, so the callback forwards to whichever
// button is mounted now.
let activeHandler = null;
let initialized = false;

function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  scriptPromise ??= new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = GSI_SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => { scriptPromise = null; reject(new Error('Could not load Google sign-in. Check your connection.')); };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

/**
 * The official "Sign in with Google" button (Google Identity Services). Calls onCredential with
 * the ID token; the backend verifies it. Renders nothing when VITE_GOOGLE_CLIENT_ID is unset.
 */
export function GoogleSignInButton({ mode = 'login', onCredential, onError }) {
  const slot = useRef(null);
  const [failed, setFailed] = useState(false);
  const handlers = useRef({ onCredential, onError });
  handlers.current = { onCredential, onError };

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return undefined;
    let cancelled = false;

    activeHandler = (response) => {
      if (response?.credential) handlers.current.onCredential(response.credential);
      else handlers.current.onError?.(new Error('Google sign-in was cancelled.'));
    };

    loadGsi()
      .then(() => {
        if (cancelled || !slot.current) return;
        const gsi = window.google.accounts.id;
        if (!initialized) {
          gsi.initialize({
            client_id: GOOGLE_CLIENT_ID,
            callback: (response) => activeHandler?.(response),
            ux_mode: 'popup',
            auto_select: false,
            cancel_on_tap_outside: true,
          });
          initialized = true;
        }
        slot.current.replaceChildren();
        gsi.renderButton(slot.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: mode === 'login' ? 'signin_with' : 'signup_with',
          logo_alignment: 'center',
          // GSI takes a pixel width between 200 and 400.
          width: Math.max(200, Math.min(400, Math.round(slot.current.clientWidth || 320))),
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setFailed(true);
        handlers.current.onError?.(err);
      });

    return () => { cancelled = true; };
  }, [mode]);

  if (!GOOGLE_CLIENT_ID || failed) return null;
  // Fixed height (GSI "large" button) so the dialog does not jump while the script loads.
  // colorScheme 'light': under the page's dark color-scheme the GSI iframe paints an opaque
  // white backdrop around the button; a light scheme keeps the iframe transparent.
  return <div ref={slot} style={{ minHeight: 44, display: 'flex', justifyContent: 'center', colorScheme: 'light' }} />;
}
