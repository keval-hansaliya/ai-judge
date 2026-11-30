import { useState, useEffect, useCallback } from 'react';
import { getCurrentUser, loginUser, registerUser, googleLoginUser, logoutUser, ensureAuth } from '../api.js';
import { addToast } from '../ui/toastStore.js';

export function useAuth() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'

  // Load authenticated profile on startup
  const checkAuth = useCallback(async () => {
    try {
      setLoading(true);
      const profile = await getCurrentUser();
      setUser(profile);
    } catch (err) {
      console.warn('Silent auth check fallback:', err.message);
      // Ensure guest account if token is invalid or missing
      try {
        await ensureAuth(true);
        const guestProfile = await getCurrentUser();
        setUser(guestProfile);
      } catch {
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // Login / register: errors propagate to the sign-in dialog, which shows them next to the form.
  const login = async (email, password) => {
    const data = await loginUser({ email, password });
    setUser({ ...data.user, isGuest: false });
    setIsAuthModalOpen(false);
    addToast(`Signed in as ${data.user.name || data.user.email}.`, 'success');
    return data;
  };

  const register = async (name, email, password) => {
    const data = await registerUser({ name, email, password });
    setUser({ ...data.user, isGuest: false });
    setIsAuthModalOpen(false);
    addToast(`Account created. Signed in as ${data.user.name}.`, 'success');
    return data;
  };

  const loginWithGoogle = async (credential) => {
    const data = await googleLoginUser(credential);
    setUser({ ...data.user, isGuest: false });
    setIsAuthModalOpen(false);
    const who = data.user.name || data.user.email;
    const kept = data.adoptedBattles > 0
      ? ` ${data.adoptedBattles} battle${data.adoptedBattles === 1 ? '' : 's'} from this session moved to your account.`
      : '';
    addToast(`${data.created ? 'Account created. ' : ''}Signed in as ${who}.${kept}`, 'success');
    return data;
  };

  // Logout handler
  const logout = async () => {
    try {
      await logoutUser();
      addToast('Logged out of your session', 'info');
      // Create fresh guest session so app continues to function seamlessly
      await ensureAuth(true);
      const guestProfile = await getCurrentUser();
      setUser(guestProfile);
    } catch (err) {
      console.error('Logout error:', err);
      setUser(null);
    }
  };

  const openAuthModal = (mode = 'login') => {
    setAuthMode(mode);
    setIsAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setIsAuthModalOpen(false);
  };

  return {
    user,
    isGuest: !user || user.isGuest || user.email?.endsWith('@arena.local'),
    loading,
    isAuthModalOpen,
    authMode,
    setAuthMode,
    openAuthModal,
    closeAuthModal,
    login,
    register,
    loginWithGoogle,
    logout,
    refreshUser: checkAuth
  };
}
