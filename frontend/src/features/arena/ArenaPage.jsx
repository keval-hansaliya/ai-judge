import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'wouter';
import { RotateCcw } from 'lucide-react';
import { Button, Kbd, Notice, SealMark, Segmented, Spinner } from '../../ui/kit.jsx';
import { cx } from '../../ui/cx.js';
import { addToast } from '../../ui/toastStore.js';
import { getReferenceLeaderboard } from '../../api.js';
import { useArenaBattle } from './useArenaBattle.js';
import { Composer } from './Composer.jsx';
import { AnswerPanel } from './AnswerPanel.jsx';
import { JudgeComparison } from './JudgeComparison.jsx';
import s from './Arena.module.css';

const sideNote = (side) => (side.state === 'waiting' ? ' (thinking)' : side.state === 'writing' ? ' (writing)' : '');

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Ticks once a second while something is in progress (for "Thinking… 12 s"). */
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now()); // don't show a stale clock on the first frame of a new battle
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return active ? now : Date.now();
}

/** LMArena overall rank for a model name, from the reference file (loaded once, after a vote). */
function useLmarenaRanks(enabled) {
  const [ranks, setRanks] = useState(null);
  useEffect(() => {
    if (!enabled || ranks) return;
    getReferenceLeaderboard()
      .then((ref) => setRanks(new Map((ref.current?.models ?? []).map((m) => [m.name, m.categories?.General?.rank]))))
      .catch(() => setRanks(new Map()));
  }, [enabled, ranks]);
  return ranks;
}

function VoteDock({ canVote, voting, streaming, onVote }) {
  const onVoteRef = useRef(onVote);
  useLayoutEffect(() => { onVoteRef.current = onVote; });
  useEffect(() => {
    if (!canVote) return undefined;
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toUpperCase();
      const winner = k === 'A' ? 'A' : k === 'B' ? 'B' : k === 'T' ? 'TIE' : null;
      if (winner) { e.preventDefault(); onVoteRef.current(winner, { fromKeyboard: true }); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canVote]);

  return (
    <div className={s.dockWrap}>
      <div className={cx(s.dock, canVote && !voting && s.dockOpen)} role="group" aria-label="Your vote">
        <div className={s.dockText}>
          <p className={s.dockHint}>
            {voting ? <><Spinner label="Saving your vote" /> Saving your vote…</>
              : canVote ? 'Which answer is better?'
                : streaming ? 'Voting opens when both answers are finished.'
                  : 'Voting is closed for this battle.'}
          </p>
          {canVote && !voting && <p className={s.dockSub}>After you vote, the names appear and the AI judge scores both answers.</p>}
        </div>
        <div className={s.dockButtons}>
          <button type="button" className={cx(s.voteBtn, s.voteA)} disabled={!canVote || voting} onClick={() => onVote('A')}>
            A is better <Kbd>A</Kbd>
          </button>
          <button type="button" className={cx(s.voteBtn, s.voteTie)} disabled={!canVote || voting} onClick={() => onVote('TIE')}>
            Tie <Kbd>T</Kbd>
          </button>
          <button type="button" className={cx(s.voteBtn, s.voteB)} disabled={!canVote || voting} onClick={() => onVote('B')}>
            B is better <Kbd>B</Kbd>
          </button>
        </div>
      </div>
    </div>
  );
}

function FollowUp({ disabled, onSend }) {
  const [text, setText] = useState('');
  const send = (e) => {
    e.preventDefault();
    if (!text.trim() || disabled) return;
    onSend(text);
    setText('');
  };
  return (
    <form className={s.followUp} onSubmit={send}>
      <label htmlFor="follow-up" className={s.followLabel}>Ask both models a follow-up before voting</label>
      <div className={s.followRow}>
        <input
          id="follow-up"
          name="followUp"
          className={s.followInput}
          value={text}
          autoComplete="off"
          placeholder="e.g. Can you show that as a table…"
          onChange={(e) => setText(e.target.value)}
          disabled={disabled}
        />
        <Button type="submit" disabled={disabled || !text.trim()}>Send to both</Button>
      </div>
    </form>
  );
}

/** The reveal: both names side by side with the pick lit up, then what happens with the vote. */
function RevealSummary({ vote, identities, onNext }) {
  const picked = vote.winner === 'TIE' ? null : vote.winner;
  const side = (k) => (
    <div className={cx(s.matchSide, k === 'A' ? s.matchA : s.matchB, picked === k && s.matchWin, picked && picked !== k && s.matchLose)}>
      <SealMark side={k} size={30} broken />
      <div className={s.matchText}>
        <span className={s.matchLabel}>Sample {k}{picked === k ? ', your pick' : ''}</span>
        <span className={s.matchName} translate="no">{identities[k].name}</span>
      </div>
    </div>
  );
  return (
    <div className={s.reveal} aria-live="polite">
      <h2 className={s.revealTitle}>
        {picked ? <>You preferred {identities[picked].name}.</> : <>You called it a tie.</>}
      </h2>
      <div className={s.matchup}>
        {side('A')}
        <span className={s.matchVs} aria-hidden="true">{picked ? (picked === 'A' ? '>' : '<') : '='}</span>
        {side('B')}
      </div>
      <div className={s.revealFoot}>
        <p className={s.revealNote}>
          {vote.dryRun
            ? 'Practice mode: this vote is a preview and does not change the leaderboard.'
            : <>Your vote now counts on the <Link href="/leaderboard">leaderboard</Link>.</>}
        </p>
        <Button variant="primary" size="lg" onClick={onNext}>
          <RotateCcw size={16} aria-hidden="true" /> New battle
        </Button>
      </div>
    </div>
  );
}

/** Live seconds since `since`, for the judge's wait. */
function useElapsed(since) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  return since ? Math.max(0, Math.floor((now - since) / 1000)) : 0;
}

/** The AI judge's part of the result: scoring, failed (with retry) or the scores. */
function JudgeSection({ judge, judging, judgeError, userVote, onRetry }) {
  const [since, setSince] = useState(null);
  useEffect(() => { setSince(judging ? Date.now() : null); }, [judging]);
  const elapsed = useElapsed(since);

  if (judge) return <div className={s.judgeArea}><JudgeComparison judge={judge} userVote={userVote} /></div>;
  if (judgeError && !judging) {
    return (
      <div className={s.judgeArea}>
        <Notice tone="caution" action={<Button size="sm" onClick={onRetry}>Try the judge again</Button>}>
          {judgeError}
        </Notice>
      </div>
    );
  }
  return (
    <div className={s.judgeArea} aria-live="polite">
      <div className={s.judgePending}>
        <p className={s.judgePendingHead}>
          <Spinner label="The AI judge is scoring" /> The AI judge is scoring both answers…
          <span className={s.timer}>{elapsed}s</span>
        </p>
        <p className={s.judgePendingNote}>
          It reads the prompt and both answers and scores them on accuracy, reasoning, formatting and conciseness.
          {elapsed > 15 && ' Judge models are sometimes busy, so this can take up to a minute.'}
        </p>
      </div>
    </div>
  );
}

export function ArenaPage({ initialPrompt, initialCategory }) {
  const b = useArenaBattle();
  const [mobileSide, setMobileSide] = useState('A');
  const [revealStage, setRevealStage] = useState(0); // 0 sealed, 1 first seal broken, 2 both
  const anyLive = !!b.battle?.turns.some((t) => t.sides.A.state === 'waiting' || t.sides.A.state === 'writing' || t.sides.B.state === 'waiting' || t.sides.B.state === 'writing');
  const now = useNow(anyLive);
  const ranks = useLmarenaRanks(!!b.vote);
  const topRef = useRef(null);

  // A failed start is shown inline with a retry button; other failures (vote, judge, follow-up) as a toast.
  const startFailed = !!b.error && !b.battle?.battleId;
  useEffect(() => { if (b.error && !startFailed) addToast(b.error, 'error'); }, [b.error, startFailed]);

  // The one orchestrated moment: break the chosen side's seal first, then the other.
  const instantReveal = useRef(false);
  useEffect(() => {
    if (!b.vote) { setRevealStage(0); return undefined; }
    // Keyboard votes and reduced motion skip the stagger: repeated keyboard actions shouldn't wait on motion.
    if (prefersReducedMotion() || instantReveal.current) { setRevealStage(2); return undefined; }
    setRevealStage(1);
    const t = setTimeout(() => setRevealStage(2), 450);
    return () => clearTimeout(t);
  }, [b.vote]);

  const identities = useMemo(() => {
    if (!b.vote) return null;
    const make = (m) => ({ name: m.name, provider: m.provider, lmarenaRank: m.lmarena && ranks ? ranks.get(m.lmarena) ?? null : null });
    return { A: make(b.vote.modelA), B: make(b.vote.modelB) };
  }, [b.vote, ranks]);

  const firstSide = b.vote?.winner === 'B' ? 'B' : 'A';
  const isRevealed = (side) => revealStage >= 2 || (revealStage === 1 && side === firstSide);
  const outcome = (side) => (!b.vote ? null : b.vote.winner === 'TIE' ? 'tie' : b.vote.winner === side ? 'win' : 'lose');

  // The judge runs by itself once the vote is in (live mode refuses it before the vote,
  // so it can never sway the human). One automatic try per battle; after that, the retry button.
  const judgedBattle = useRef(null);
  const { vote, battle, runJudge } = b;
  useEffect(() => {
    const id = battle?.battleId;
    if (!vote || !id || judgedBattle.current === id) return;
    judgedBattle.current = id;
    runJudge();
  }, [vote, battle?.battleId, runJudge]);

  const handleVote = async (winner, { fromKeyboard = false } = {}) => {
    instantReveal.current = fromKeyboard;
    const result = await b.castVote(winner);
    if (result) topRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  };

  if (!b.battle) {
    return <Composer initialPrompt={initialPrompt} initialCategory={initialCategory} onStart={b.start} disabled={b.streaming} />;
  }

  return (
    <div className={s.battle} ref={topRef}>
      <h1 className="visually-hidden">Blind battle</h1>
      <div className={s.battleTop}>
        <span className={s.topicTag}>{b.battle.category}</span>
        {!b.vote && (
          <Button variant="quiet" size="sm" onClick={b.reset} disabled={b.streaming}>
            <RotateCcw size={14} aria-hidden="true" /> New battle
          </Button>
        )}
      </div>

      {b.vote && identities && (
        <section className={s.result} aria-label="Result">
          <RevealSummary vote={b.vote} identities={identities} onNext={b.reset} />
          <JudgeSection judge={b.judge} judging={b.judging} judgeError={b.judgeError} userVote={b.vote.winner} onRetry={b.runJudge} />
        </section>
      )}

      <div className={s.mobileSwitch}>
        <Segmented
          label="Show answer"
          options={[
            { value: 'A', label: `Sample A${sideNote(b.battle.turns.at(-1).sides.A)}` },
            { value: 'B', label: `Sample B${sideNote(b.battle.turns.at(-1).sides.B)}` },
            { value: 'both', label: 'Both' },
          ]}
          value={mobileSide}
          onChange={setMobileSide}
        />
      </div>

      {b.battle.turns.map((turn, i) => (
        <section key={i} className={s.turn} aria-label={`Round ${i + 1}`}>
          <blockquote className={s.prompt}>
            <p>
              {b.battle.turns.length > 1 && <span className={s.round}>Round {i + 1}: </span>}
              “{turn.prompt}”
            </p>
          </blockquote>
          <div className={s.pair}>
            {['A', 'B'].map((side) => (
              <AnswerPanel
                key={side}
                sideKey={side}
                text={side === 'A' ? turn.responseA : turn.responseB}
                side={turn.sides[side]}
                startedAt={turn.startedAt}
                now={now}
                revealed={isRevealed(side)}
                identity={identities?.[side]}
                outcome={outcome(side)}
                className={mobileSide !== 'both' && mobileSide !== side ? s.panelHiddenMobile : undefined}
              />
            ))}
          </div>
        </section>
      ))}

      {startFailed && !b.streaming && (
        <Notice tone="error" action={<Button onClick={() => b.start(b.battle.turns[0].prompt, b.battle.category)}>Try again</Button>}>
          {b.error}
        </Notice>
      )}

      {!b.vote && b.battle.battleId && b.bothDone && (
        <FollowUp disabled={b.streaming} onSend={b.followUp} />
      )}

      {!b.vote && b.battle.battleId !== undefined && (
        <VoteDock canVote={b.canVote} voting={b.voting} streaming={b.streaming} onVote={handleVote} />
      )}
    </div>
  );
}
