import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ChevronDown, Menu, X } from 'lucide-react';
import { SealMark } from '../ui/kit.jsx';
import { cx } from '../ui/cx.js';
import { PRIMARY_NAV, TOOLS_NAV, preloadPage } from './nav.js';
import s from './AppShell.module.css';

const isActive = (item, path) => (item.match ? item.match(path) : path === item.href || path.startsWith(`${item.href}/`));

function ToolsMenu({ path }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const active = path.startsWith('/tools');

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  useEffect(() => { setOpen(false); }, [path]);

  return (
    <div className={s.tools} ref={wrap}>
      <button
        type="button"
        className={cx(s.navLink, active && s.navActive)}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((v) => !v)}
      >
        Tools <ChevronDown size={15} aria-hidden="true" className={cx(s.chev, open && s.chevOpen)} />
      </button>
      {open && (
        <div className={s.menu}>
          {TOOLS_NAV.map((t) => (
            <Link key={t.href} href={t.href} className={cx(s.menuItem, path === t.href && s.menuItemActive)} onPointerEnter={() => preloadPage(t.href)} onFocus={() => preloadPage(t.href)}>
              <span className={s.menuLabel}>{t.label}</span>
              <span className={s.menuNote}>{t.note}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Account({ user, isGuest, onSignIn, onSignOut }) {
  if (!user || isGuest) {
    return (
      <button type="button" className={s.accountBtn} onClick={onSignIn}>Sign in</button>
    );
  }
  return (
    <div className={s.account}>
      <span className={s.avatar} aria-hidden="true">{(user.name || 'U').charAt(0).toUpperCase()}</span>
      <span className={s.accountName} title={user.email}>{user.name}</span>
      <button type="button" className={s.accountBtn} onClick={onSignOut}>Sign out</button>
    </div>
  );
}

export function AppShell({ children, status, auth }) {
  const [path] = useLocation();
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => { setSheetOpen(false); window.scrollTo(0, 0); }, [path]);

  return (
    <div className={s.app}>
      <a className={s.skip} href="#main">Skip to content</a>
      <header className={s.bar}>
        <div className={s.barInner}>
          <Link href="/" className={s.brand} aria-label="AI Judge Arena, home">
            <span className={s.brandSeals} aria-hidden="true">
              <SealMark side="A" size={18} />
              <SealMark side="B" size={18} />
            </span>
            <span className={s.brandName}>AI Judge Arena</span>
          </Link>

          <nav className={s.nav} aria-label="Main">
            {PRIMARY_NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cx(s.navLink, isActive(item, path) && s.navActive)}
                aria-current={isActive(item, path) ? 'page' : undefined}
                onPointerEnter={() => preloadPage(item.href)}
                onFocus={() => preloadPage(item.href)}
              >
                {item.label}
              </Link>
            ))}
            <ToolsMenu path={path} />
          </nav>

          <div className={s.right}>
            <Account {...auth} />
          </div>

          <button
            type="button"
            className={s.menuBtn}
            aria-expanded={sheetOpen}
            aria-controls="mobile-nav"
            onClick={() => setSheetOpen((v) => !v)}
          >
            {sheetOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            <span className="visually-hidden">Menu</span>
          </button>
        </div>

        {sheetOpen && (
          <nav id="mobile-nav" className={s.sheet} aria-label="Main">
            {[...PRIMARY_NAV, ...TOOLS_NAV].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cx(s.sheetLink, isActive(item, path) && s.navActive)}
                aria-current={isActive(item, path) ? 'page' : undefined}
              >
                {item.label}
              </Link>
            ))}
            <div className={s.sheetAccount}><Account {...auth} /></div>
          </nav>
        )}
      </header>

      {status.checked && (!status.api || status.database !== 'connected') && (
        <div className={s.status} role="status">
          {!status.api
            ? 'Can’t reach the server. Retrying every few seconds…'
            : 'Waking the database (it sleeps when idle). This takes a few seconds…'}
        </div>
      )}

      <main id="main" className={s.main} tabIndex={-1}>{children}</main>
    </div>
  );
}
