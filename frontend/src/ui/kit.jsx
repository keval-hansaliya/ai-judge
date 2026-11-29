import { useId } from 'react';
import { Link } from 'wouter';
import { AlertTriangle, Info, OctagonAlert } from 'lucide-react';
import { cx } from './cx.js';
import s from './kit.module.css';


/** Primary = the one main action on a screen. Secondary = everything else. Quiet = inline/tertiary. */
export function Button({ variant = 'secondary', size = 'md', className, type = 'button', ...props }) {
  return <button type={type} className={cx(s.button, s[variant], s[size], className)} {...props} />;
}

/** Navigation styled as a button (real <a>, so it supports ctrl/middle-click). */
export function ButtonLink({ variant = 'secondary', size = 'md', className, ...props }) {
  return <Link className={cx(s.button, s[variant], s[size], className)} {...props} />;
}

/**
 * A single-choice filter (categories, outcomes). Buttons with aria-pressed: simple to use with a
 * keyboard and announced correctly by screen readers. (Plain buttons, no roving tab index.)
 */
export function Segmented({ label, options, value, onChange, size = 'md', className }) {
  return (
    <div className={cx(s.segmented, s[`seg-${size}`], className)} role="group" aria-label={label}>
      {options.map((o) => {
        const opt = typeof o === 'string' ? { value: o, label: o } : o;
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            className={cx(s.segment, active && s.segmentActive)}
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
            {opt.count != null && <span className={cx(s.segmentCount, 'num')}>{opt.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Kbd({ children }) {
  return <kbd className={s.kbd}>{children}</kbd>;
}

const NOTICE_ICONS = {
  info: <Info size={16} strokeWidth={1.75} />,
  caution: <AlertTriangle size={16} strokeWidth={1.75} />,
  error: <OctagonAlert size={16} strokeWidth={1.75} />,
};

/** Inline message. tone: info (default) | caution | error. Optional action on the right. */
export function Notice({ tone = 'info', icon, children, action, className }) {
  return (
    <div className={cx(s.notice, s[`notice-${tone}`], className)} role={tone === 'error' ? 'alert' : undefined}>
      <span className={s.noticeIcon} aria-hidden="true">{icon ?? NOTICE_ICONS[tone]}</span>
      <div className={s.noticeBody}>{children}</div>
      {action && <div className={s.noticeAction}>{action}</div>}
    </div>
  );
}

export function PageHeader({ title, lead, actions, children }) {
  return (
    <header className={s.pageHeader}>
      <div className={s.pageHeaderText}>
        <h1 className={s.pageTitle}>{title}</h1>
        {lead && <p className={s.pageLead}>{lead}</p>}
        {children}
      </div>
      {actions && <div className={s.pageActions}>{actions}</div>}
    </header>
  );
}

export function Skeleton({ lines = 3, className }) {
  const widths = ['92%', '78%', '85%', '60%', '72%', '40%'];
  return (
    <div className={cx(s.skeleton, className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={s.skeletonLine} style={{ width: widths[i % widths.length] }} />
      ))}
    </div>
  );
}

export function EmptyState({ title, children, action }) {
  return (
    <div className={s.empty}>
      <p className={s.emptyTitle}>{title}</p>
      {children && <p className={s.emptyText}>{children}</p>}
      {action && <div className={s.emptyAction}>{action}</div>}
    </div>
  );
}

/**
 * The tag for a sample: a small square in the sample color with its letter.
 * `broken` (after the reveal) turns it into an outline.
 */
export function SealMark({ side, broken = false, size = 18 }) {
  const color = side === 'A' ? 'var(--sample-a)' : 'var(--sample-b)';
  return (
    <span
      className={cx(s.seal, broken && s.sealBroken)}
      style={{ '--seal-color': color, width: size, height: size, fontSize: Math.round(size * 0.58) }}
      aria-hidden="true"
    >
      {side}
    </span>
  );
}

/** "Sample A" label in the sample's color (text uses the accessible ink variant for B). */
export function SampleLabel({ side, children }) {
  return (
    <span className={cx(s.sampleLabel, side === 'A' ? s.sideA : s.sideB)}>
      <SealMark side={side} size={14} />
      {children ?? `Sample ${side}`}
    </span>
  );
}

/** A labelled native select, styled. */
export function Select({ label, value, onChange, children, hint, className }) {
  const id = useId();
  return (
    <div className={cx(s.field, className)}>
      <label htmlFor={id} className={s.fieldLabel}>{label}</label>
      <div className={s.selectWrap}>
        <select id={id} className={s.select} value={value} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
      </div>
      {hint && <p className={s.fieldHint}>{hint}</p>}
    </div>
  );
}

export function Spinner({ label = 'Loading…' }) {
  return <span className={s.spinner} role="status" aria-label={label} />;
}
