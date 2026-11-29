import { Copy, Check } from 'lucide-react';
import { Markdown } from '../../ui/Markdown.jsx';
import { useCopy, cleanResponseText } from '../../ui/text.js';
import { SealMark, Skeleton } from '../../ui/kit.jsx';
import { cx } from '../../ui/cx.js';
import s from './Arena.module.css';

/** Final times keep one decimal (4.2s); the live counter shows whole seconds so it doesn't flicker. */
const secs = (ms) => (ms == null ? '' : ms < 10000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms / 1000)}s`);
const liveSecs = (ms) => `${Math.floor(ms / 1000)}s`;

function StatusLine({ side, startedAt, now }) {
  const elapsed = Math.max(0, now - startedAt);
  if (side.state === 'done') return <span className={s.status}>Finished in {secs(side.ms)}</span>;
  if (side.state === 'error') return <span className={cx(s.status, s.statusError)}>Stopped</span>;
  const label = side.state === 'writing' ? 'Writing' : elapsed > 12000 ? 'Still thinking' : 'Thinking';
  return (
    <span className={cx(s.status, s.statusLive)}>
      <span className={s.liveDot} aria-hidden="true" />
      {label}… <span className={s.timer}>{liveSecs(elapsed)}</span>
    </span>
  );
}

/**
 * One sealed sample. Before the vote it is only "Sample A"; after the vote the seal breaks and
 * the model's name appears (identity = { name, provider, lmarenaRank }).
 * `className` goes on the outer wrapper (used to hide a side on phones).
 */
export function AnswerPanel({ sideKey, text, side, startedAt, now, identity, revealed, outcome, className }) {
  const [copied, copy] = useCopy();
  const isA = sideKey === 'A';
  const waiting = side.state === 'waiting' && !text;
  const live = side.state === 'waiting' || side.state === 'writing';
  const elapsed = Math.max(0, now - startedAt);

  return (
    <div className={cx(s.panelWrap, className)}>
      <article
        className={cx(s.panel, isA ? s.panelA : s.panelB, outcome && s[`outcome-${outcome}`])}
        aria-label={revealed && identity ? `Sample ${sideKey}: ${identity.name}` : `Sample ${sideKey}`}
      >
        <header className={s.panelHead}>
          <div className={s.panelWho}>
            <SealMark side={sideKey} size={22} broken={revealed} />
            <div className={s.panelNames}>
              <span className={cx(s.sampleName, isA ? s.inkA : s.inkB)}>Sample {sideKey}</span>
              {revealed && identity && (
                <span className={s.revealName} translate="no">
                  {identity.name}
                  {identity.lmarenaRank && <span className={s.revealMeta}>LMArena #{identity.lmarenaRank}</span>}
                </span>
              )}
            </div>
          </div>
          <div className={s.panelRight}>
            {outcome === 'win' && <span className={s.badgeWin}>Your pick</span>}
            {outcome === 'tie' && <span className={s.badgeTie}>Tie</span>}
            <StatusLine side={side} startedAt={startedAt} now={now} />
          </div>
        </header>

        <div className={s.panelBody} aria-busy={live}>
          {waiting ? (
            <div className={s.waiting}>
              <Skeleton lines={4} />
              {elapsed > 12000 && (
                <p className={s.thinkingNote}>
                  Some models think before they write. A slower answer isn’t necessarily a better one.
                </p>
              )}
            </div>
          ) : (
            <Markdown text={text} streaming={side.state === 'writing'} />
          )}
          {side.state === 'error' && !text && <p className={s.thinkingNote}>This model did not answer.</p>}
        </div>

        {side.state === 'done' && text && (
          <footer className={s.panelFoot}>
            <button type="button" className={s.copyBtn} onClick={() => copy(cleanResponseText(text))}>
              {copied ? <Check size={14} strokeWidth={2} aria-hidden="true" /> : <Copy size={14} strokeWidth={2} aria-hidden="true" />}
              {copied ? 'Copied' : `Copy answer ${sideKey}`}
            </button>
          </footer>
        )}
      </article>
    </div>
  );
}
