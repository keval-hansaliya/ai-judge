import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearch } from 'wouter';
import { Button, ButtonLink, EmptyState, Notice, PageHeader, Segmented, Skeleton } from '../../ui/kit.jsx';
import { IntervalAxis, IntervalPlot } from '../../ui/IntervalPlot.jsx';
import { niceTicks, rangeFor, spearman } from '../../ui/stats.js';
import { cx } from '../../ui/cx.js';
import { getLeaderboard, getReferenceLeaderboard } from '../../api.js';
import s from './Leaderboard.module.css';

const CATEGORIES = ['All', 'General', 'Coding', 'Math', 'Reasoning', 'Creative'];
const RELIABLE_VOTES = 1000;
const range = (lo, hi) => (lo === hi ? `${lo}` : `${lo}–${hi}`);

/** Filters live in the URL so a view can be bookmarked or shared (e.g. ?category=Coding&demo=1). */
function useUrlState() {
  const search = useSearch();
  const [path, navigate] = useLocation();
  const q = new URLSearchParams(search);
  const set = (patch) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === false || v === '' || v === 'All' || v === 'arena') next.delete(k);
      else next.set(k, v === true ? '1' : v);
    }
    const qs = next.toString();
    navigate(`${path}${qs ? `?${qs}` : ''}`, { replace: true });
  };
  return {
    view: q.get('view') === 'lmarena' ? 'lmarena' : 'arena',
    category: CATEGORIES.includes(q.get('category')) ? q.get('category') : 'All',
    demo: q.get('demo') === '1',
    allModels: q.get('all') === '1',
    set,
  };
}

function DataStatus({ meta, agreement, lmLabel, onToggleDemo }) {
  if (!meta) return null;
  const few = meta.countedVotes < RELIABLE_VOTES;
  return (
    <div className={s.status}>
      <p className={s.statusLine}>
        <strong>{meta.countedVotes.toLocaleString()} {meta.countedVotes === 1 ? 'vote' : 'votes'}</strong> counted
        {meta.includeDemo
          ? <>, including <strong className={s.cautionText}>{meta.demoVotesIncluded} demo battles</strong> whose winners were set by the seed script</>
          : meta.hiddenDemoVotes > 0 && <>. {meta.hiddenDemoVotes} demo battles are hidden</>}
        .{' '}
        {(meta.hiddenDemoVotes > 0 || meta.includeDemo) && (
          <button type="button" className={s.inlineBtn} onClick={onToggleDemo}>
            {meta.includeDemo ? 'Hide demo data' : 'Show demo data'}
          </button>
        )}
      </p>
      {few && (
        <div className={s.meter}>
          <div
            className={s.meterTrack}
            role="progressbar"
            aria-label="Votes toward a reliable ranking"
            aria-valuemin={0}
            aria-valuemax={RELIABLE_VOTES}
            aria-valuenow={meta.countedVotes}
          >
            <span className={s.meterFill} style={{ width: `${Math.max(1.5, (meta.countedVotes / RELIABLE_VOTES) * 100)}%` }} />
          </div>
          <p className={s.meterText}>
            <strong>{meta.countedVotes.toLocaleString()} of {RELIABLE_VOTES.toLocaleString()}</strong> votes. An 11-model
            ranking needed about that many before its order settled, so until then rows whose bars overlap can’t be told apart.{' '}
            <Link href="/findings">See the evidence</Link>
          </p>
        </div>
      )}
      <p className={s.statusNote}>
        {agreement.rho == null
          ? `Order compared with LMArena (${lmLabel}) appears once 3 models have votes here (now ${agreement.n}).`
          : <>Order compared with LMArena ({lmLabel}): rank correlation <strong>{agreement.rho.toFixed(2)}</strong> over {agreement.n} models
            {meta.includeDemo ? ' (with demo data, so not a real result)' : ''}. 1 means the same order.</>}
      </p>
    </div>
  );
}

/** The top three, in rank order. Only shows models that have votes. */
function Podium({ rated }) {
  const top = rated.slice(0, 3);
  if (!top.length) return null;
  return (
    <ol className={s.podium} aria-label="Top models">
      {top.map((m) => (
        <li key={m.id} className={cx(s.step, s[`place${m.rating.rank}`])}>
          <span className={s.place}>#{m.rating.rank}</span>
          <span className={s.podiumName} translate="no">{m.name}</span>
          <span className={s.podiumScore}>{m.rating.score}</span>
          <span className={s.podiumMeta}>
            {m.wins}–{m.losses}{m.ties ? `–${m.ties}` : ''} from {m.totalBattles} {m.totalBattles === 1 ? 'vote' : 'votes'}
          </span>
        </li>
      ))}
    </ol>
  );
}

function ArenaTable({ rows, lmFor, lmLabel }) {
  const rated = rows.filter((m) => m.rating);
  const unrated = rows.filter((m) => !m.rating);
  const { min, max } = rangeFor(rated.map((m) => ({ low: m.rating.ciLow, high: m.rating.ciHigh })));
  const ticks = niceTicks(min, max, 4);
  const showPlot = rated.some((m) => m.rating.ciLow !== m.rating.ciHigh);

  if (!rated.length) {
    return (
      <EmptyState title="No votes counted yet" action={<ButtonLink href="/" variant="primary">Start a battle</ButtonLink>}>
        Every model below is waiting for its first vote.
      </EmptyState>
    );
  }

  return (
    <>
      <Podium rated={rated} />
      <table className={s.table}>
        <caption className="visually-hidden">Models ranked by Bradley–Terry rating with 95% intervals</caption>
        <thead>
          <tr>
            <th scope="col" className={s.colRank}>Rank</th>
            <th scope="col">Model</th>
            {showPlot && (
              <th scope="col" className={s.colPlot}>
                <span className={s.plotHead}>Rating and 95% interval</span>
                <IntervalAxis min={min} max={max} ticks={ticks} />
              </th>
            )}
            <th scope="col" className={s.colNum}>Rating</th>
            <th scope="col" className={s.colNum} title={`Rank on LMArena (${lmLabel}) among 427 models`}>LMArena</th>
            <th scope="col" className={s.colNum}>Record</th>
          </tr>
        </thead>
        <tbody>
          {rated.map((m, i) => {
            const r = m.rating;
            const lm = lmFor(m);
            const few = r.ciLow === r.ciHigh;
            return (
              <tr key={m.id} className={cx(i === 0 && s.leader)}>
                <td className={s.colRank} data-label="Rank">
                  <span className={s.rank}>{r.rank}</span>
                  {!few && <span className={s.rankRange}>likely {range(r.rankLow, r.rankHigh)}</span>}
                </td>
                <td className={s.model} data-label="Model">
                  <span className={s.modelName} translate="no">{m.name}</span>
                  {m.totalBattles < 30 && <span className={s.provisional}>Provisional</span>}
                </td>
                {showPlot && (
                <td className={s.colPlot} data-label="Interval">
                  <IntervalPlot
                    point={r.score} low={r.ciLow} high={r.ciHigh} min={min} max={max} ticks={ticks} emphasis={i === 0}
                    label={few ? `${r.score}, too few votes for an interval` : `${r.score}, 95% interval ${r.ciLow} to ${r.ciHigh}`}
                  />
                </td>
                )}
                <td className={s.colNum} data-label="Rating">
                  <span className={s.score}>{r.score}</span>
                  <span className={s.sub}>{few ? 'too few votes' : range(r.ciLow, r.ciHigh)}</span>
                </td>
                <td className={s.colNum} data-label="LMArena">
                  {!m.lmarena ? <span className={s.sub}>not listed</span>
                    : lm ? <><span className={s.score}>#{lm.rank}</span><span className={s.sub}>{lm.rating}</span></>
                      : <span className={s.sub}>—</span>}
                </td>
                <td className={s.colNum} data-label="Record">
                  <span className={s.record}>{m.wins}–{m.losses}{m.ties ? `–${m.ties}` : ''}</span>
                  <span className={s.sub}>{m.totalBattles} {m.totalBattles === 1 ? 'vote' : 'votes'}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {unrated.length > 0 && (
        <div className={s.unrated}>
          <h2 className={s.unratedTitle}>No votes yet</h2>
          <ul className={s.unratedList}>
            {unrated.map((m) => {
              const lm = lmFor(m);
              return (
                <li key={m.id}>
                  <span className={s.modelName}>{m.name}</span>
                  <span className={s.sub}>{lm ? `LMArena #${lm.rank}` : m.lmarena ? '' : 'not on LMArena'}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </>
  );
}

function LmarenaTable({ models, category, arenaNames }) {
  const rows = models.filter((m) => m.categories[category]);
  const { min, max } = rangeFor(rows.map((m) => ({ low: m.categories[category].ciLow, high: m.categories[category].ciHigh })), 0.02);
  const ticks = niceTicks(min, max, 4);
  return (
    <table className={s.table}>
      <caption className="visually-hidden">LMArena ratings</caption>
      <thead>
        <tr>
          <th scope="col" className={s.colRank}>Rank</th>
          <th scope="col">Model</th>
          <th scope="col" className={s.colPlot}>
            <span className={s.plotHead}>Rating and 95% interval</span>
            <IntervalAxis min={min} max={max} ticks={ticks} />
          </th>
          <th scope="col" className={s.colNum}>Rating</th>
          <th scope="col" className={s.colNum}>Votes</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((m) => {
          const c = m.categories[category];
          const mine = arenaNames.has(m.name);
          return (
            <tr key={m.name} className={cx(mine && s.mine)}>
              <td className={s.colRank} data-label="Rank"><span className={s.rank}>{c.rank}</span></td>
              <td className={s.model} data-label="Model">
                <span className={s.modelName} translate="no">{m.name}</span>
                <span className={s.sub}>{m.organization}{mine ? ', in this arena' : ''}</span>
              </td>
              <td className={s.colPlot} data-label="Interval">
                <IntervalPlot point={c.rating} low={c.ciLow} high={c.ciHigh} min={min} max={max} ticks={ticks} emphasis={mine}
                  label={`${c.rating}, 95% interval ${c.ciLow} to ${c.ciHigh}`} />
              </td>
              <td className={s.colNum} data-label="Rating"><span className={s.score}>{c.rating}</span><span className={s.sub}>{range(c.ciLow, c.ciHigh)}</span></td>
              <td className={s.colNum} data-label="Votes"><span className={s.record}>{c.votes.toLocaleString()}</span></td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function LeaderboardPage() {
  const url = useUrlState();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reference, setReference] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    getLeaderboard(url.category, { includeDemo: url.demo })
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [url.category, url.demo, reload]);

  useEffect(() => { getReferenceLeaderboard().then(setReference).catch(() => setReference(null)); }, []);

  const lmCurrent = reference?.current ?? null;
  const lmCategory = url.category === 'All' ? 'General' : url.category;
  const lmLabel = (lmCurrent?.categoryMap?.[lmCategory] ?? 'overall').replace('_', ' ');
  const lmByName = useMemo(() => new Map((lmCurrent?.models ?? []).map((m) => [m.name, m])), [lmCurrent]);
  const lmFor = (m) => (m.lmarena ? lmByName.get(m.lmarena)?.categories?.[lmCategory] ?? null : null);
  const models = useMemo(() => data?.models ?? [], [data]);
  const arenaNames = useMemo(() => new Set(models.map((m) => m.lmarena).filter(Boolean)), [models]);

  const agreement = useMemo(() => {
    const both = models
      .map((m) => ({ ours: m.rating?.score, theirs: m.lmarena ? lmByName.get(m.lmarena)?.categories?.[lmCategory]?.rating : undefined }))
      .filter((x) => x.ours != null && x.theirs != null);
    return { n: both.length, rho: both.length >= 3 ? spearman(both.map((x) => x.ours), both.map((x) => x.theirs)) : null };
  }, [models, lmByName, lmCategory]);

  const lmRows = useMemo(() => {
    if (!lmCurrent) return [];
    return lmCurrent.models
      .filter((m) => m.categories[lmCategory] && (url.allModels || arenaNames.has(m.name)))
      .sort((a, b) => a.categories[lmCategory].rank - b.categories[lmCategory].rank);
  }, [lmCurrent, lmCategory, url.allModels, arenaNames]);

  return (
    <div className={s.page}>
      <PageHeader
        title="Leaderboard"
        lead="Models ranked by blind votes in this arena. A model’s 95% interval appears once it has enough votes: the wider it is, the less the votes so far can tell."
      />

      <div className={s.controls}>
        <Segmented
          label="Source"
          options={[{ value: 'arena', label: 'This arena' }, { value: 'lmarena', label: 'LMArena (reference)' }]}
          value={url.view}
          onChange={(v) => url.set({ view: v })}
        />
        <Segmented size="sm" label="Topic" options={CATEGORIES.map((c) => ({ value: c, label: c === 'All' ? 'All topics' : c }))} value={url.category} onChange={(v) => url.set({ category: v })} />
      </div>

      {url.view === 'arena' ? (
        <>
          <DataStatus meta={data?.meta} agreement={agreement} lmLabel={lmLabel} onToggleDemo={() => url.set({ demo: !url.demo })} />
          {error ? (
            <Notice tone="error" action={<Button onClick={() => setReload((n) => n + 1)}>Try again</Button>}>
              The leaderboard didn’t load: {error}. The database may still be waking up.
            </Notice>
          ) : loading && !data ? <Skeleton lines={8} /> : (
            <div className={cx(s.sheet, loading && s.refreshing)}>
              <ArenaTable rows={models} lmFor={lmFor} lmLabel={lmLabel} />
            </div>
          )}
          <p className={s.method}>
            Ratings use the Bradley–Terry model, fitted to every counted vote at once, so the order votes arrive in doesn’t
            matter. The interval is the middle 95% of 200 refits on resampled votes. A weak prior keeps a model with only a handful of votes
            close to 1000. Votes against retired models still count for the models they played.
          </p>
        </>
      ) : (
        <>
          <div className={s.status}>
            <p className={s.statusLine}>
              LMArena’s official text leaderboard, published <strong>{lmCurrent?.publishedAt ?? '…'}</strong>, built from
              millions of human votes. {arenaNames.size} of this arena’s {models.length || 11} models are listed.{' '}
              <button type="button" className={s.inlineBtn} onClick={() => url.set({ all: !url.allModels })}>
                {url.allModels ? 'Show only this arena’s models' : `Show all ${lmCurrent?.models.length ?? ''} models`}
              </button>
            </p>
            <p className={s.statusNote}>
              Source: <a href="https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset" target="_blank" rel="noreferrer">lmarena-ai/leaderboard-dataset</a> (CC-BY-4.0).
              Its numbers sit on a different scale from this arena’s, so compare the order, not the values.
            </p>
          </div>
          {!lmCurrent ? <Skeleton lines={6} /> : (
            <div className={s.sheet}><LmarenaTable models={lmRows} category={lmCategory} arenaNames={arenaNames} /></div>
          )}
        </>
      )}
    </div>
  );
}
