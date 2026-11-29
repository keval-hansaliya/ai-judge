import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearch } from 'wouter';
import { Search, Trash2 } from 'lucide-react';
import { Button, ButtonLink, EmptyState, Notice, PageHeader, SampleLabel, Segmented, Skeleton } from '../../ui/kit.jsx';
import { Dialog } from '../../ui/Dialog.jsx';
import { Markdown } from '../../ui/Markdown.jsx';
import { addToast } from '../../ui/toastStore.js';
import { cx } from '../../ui/cx.js';
import { deleteBattle, getBattleById, getBattleStats, getBattles } from '../../api.js';
import s from './Battles.module.css';

const TOPICS = ['All', 'General', 'Coding', 'Math', 'Reasoning', 'Creative'];
const OUTCOMES = [
  { value: 'ALL', label: 'Any outcome' },
  { value: 'A', label: 'A won' },
  { value: 'B', label: 'B won' },
  { value: 'TIE', label: 'Tie' },
  { value: 'unvoted', label: 'Not voted' },
];
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const formatDate = (iso) => { try { return dateFmt.format(new Date(iso)); } catch { return ''; } };

function Outcome({ b }) {
  if (!b.isVoted) return <span className={s.notVoted}>Not voted</span>;
  if (b.winner === 'TIE') {
    return <span className={s.outcome}>Tie between <strong>{b.modelA.name}</strong> and <strong>{b.modelB.name}</strong></span>;
  }
  const w = b.winner === 'A' ? b.modelA : b.modelB;
  const l = b.winner === 'A' ? b.modelB : b.modelA;
  return (
    <span className={s.outcome}>
      <strong className={b.winner === 'A' ? s.inkA : s.inkB}>{w.name}</strong> beat {l.name}
    </span>
  );
}

/** How the user's votes split between the left (A) and right (B) answer. */
function VoteSplit({ stats }) {
  const d = stats?.votesDistribution;
  if (!d || !stats.votedBattles) return null;
  const total = d.modelA + d.modelB + d.tie;
  const decisive = d.modelA + d.modelB;
  const leftShare = decisive ? Math.round((d.modelA / decisive) * 100) : null;
  return (
    <div className={s.split}>
      <div className={s.splitBar} role="img" aria-label={`You chose A ${d.modelA} times, B ${d.modelB} times, tie ${d.tie} times`}>
        <span className={s.splitA} style={{ flexGrow: d.modelA }} />
        <span className={s.splitTie} style={{ flexGrow: d.tie }} />
        <span className={s.splitB} style={{ flexGrow: d.modelB }} />
      </div>
      <p className={s.splitText}>
        Of your {total} votes, <span className={s.inkA}>{d.modelA} went to A</span>, <span className={s.inkB}>{d.modelB} to B</span> and {d.tie} were ties.
        {leftShare != null && decisive >= 5 && (
          <> You picked the left answer in {leftShare}% of decisive votes{Math.abs(leftShare - 50) >= 15 ? '. AI judges show this kind of position bias too.' : '.'}</>
        )}
      </p>
    </div>
  );
}

function Transcript({ battle }) {
  return (
    <div className={s.transcript}>
      {battle.turns.map((t, i) => (
        <section key={i} className={s.tTurn}>
          <blockquote className={s.tPrompt}>
            {battle.turns.length > 1 && <span className={s.tRound}>Round {i + 1}: </span>}
            “{t.prompt}”
          </blockquote>
          <div className={s.tPair}>
            {[['A', t.responseA, battle.modelA], ['B', t.responseB, battle.modelB]].map(([side, text, model]) => (
              <article key={side} className={cx(s.tAnswer, side === 'A' ? s.tA : s.tB)}>
                <header className={s.tHead}>
                  <SampleLabel side={side} />
                  {battle.isVoted && <span className={s.tModel}>{model.name}</span>}
                  {battle.winner === side && <span className={s.tWin}>Voted better</span>}
                </header>
                <Markdown text={text || '_No answer_'} />
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function BattlesPage({ user }) {
  const search = useSearch();
  const [path, navigate] = useLocation();
  const params = new URLSearchParams(search);
  const openId = Number(params.get('open')) || null;
  const topic = TOPICS.includes(params.get('topic')) ? params.get('topic') : 'All';
  const outcome = OUTCOMES.some((o) => o.value === params.get('outcome')) ? params.get('outcome') : 'ALL';
  const appliedQuery = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  /** Updates the query string (filters, page, open transcript) without adding history entries. */
  const setParams = (patch) => {
    const next = new URLSearchParams(search);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '' || v === 'All' || v === 'ALL' || (k === 'page' && v === 1)) next.delete(k);
      else next.set(k, String(v));
    }
    const qs = next.toString();
    navigate(`${path}${qs ? `?${qs}` : ''}`, { replace: true });
  };
  const [query, setQuery] = useState(appliedQuery);
  const [list, setList] = useState({ battles: [], pagination: { total: 0, page: 1, totalPages: 1 } });
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [hidden, setHidden] = useState(new Set());
  const pendingDeletes = useRef(new Map());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, st] = await Promise.all([
        getBattles({ page, limit: 10, category: topic, winner: outcome === 'ALL' ? undefined : outcome, search: appliedQuery }),
        getBattleStats().catch(() => null),
      ]);
      setList({ battles: data.battles ?? [], pagination: data.pagination ?? { total: 0, page, totalPages: 1 } });
      setStats(st);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page, topic, outcome, appliedQuery]);

  useEffect(() => { load(); }, [load, user?.id]);

  // ?open=123 opens a transcript, so a battle can be linked directly.
  useEffect(() => {
    if (!openId) { setDetail(null); return undefined; }
    let alive = true;
    getBattleById(openId).then((b) => { if (alive) setDetail(b); }).catch((e) => { if (alive) addToast(e.message, 'error'); });
    return () => { alive = false; };
  }, [openId]);

  // Deletes wait 6 s so Undo is real; flush any still pending when leaving the page.
  useEffect(() => () => { pendingDeletes.current.forEach((fn) => fn()); }, []);

  const remove = (b) => {
    setHidden((h) => new Set(h).add(b.id));
    let undone = false;
    const commit = () => {
      if (undone || !pendingDeletes.current.has(b.id)) return;
      pendingDeletes.current.delete(b.id);
      deleteBattle(b.id).then(() => load()).catch((e) => {
        addToast(`Couldn’t delete: ${e.message}`, 'error');
        setHidden((h) => { const n = new Set(h); n.delete(b.id); return n; });
      });
    };
    pendingDeletes.current.set(b.id, commit);
    const timer = setTimeout(commit, 6000);
    addToast('Battle deleted.', 'info', {
      duration: 6000,
      action: {
        label: 'Undo',
        onClick: () => {
          undone = true;
          clearTimeout(timer);
          pendingDeletes.current.delete(b.id);
          setHidden((h) => { const n = new Set(h); n.delete(b.id); return n; });
        },
      },
    });
  };

  const battles = list.battles.filter((b) => !hidden.has(b.id));
  const { pagination } = list;
  const filtered = topic !== 'All' || outcome !== 'ALL' || appliedQuery;

  return (
    <div className={s.page}>
      <PageHeader
        title="Your battles"
        lead="Every battle you started, with the models revealed once you voted. Battles you haven’t voted on can be deleted."
      />

      {stats && stats.totalBattles > 0 && <VoteSplit stats={stats} />}

      <div className={s.filters}>
        <Segmented size="sm" label="Topic" options={TOPICS.map((t) => ({ value: t, label: t === 'All' ? 'All topics' : t }))} value={topic} onChange={(v) => setParams({ topic: v, page: 1 })} />
        <Segmented size="sm" label="Outcome" options={OUTCOMES} value={outcome} onChange={(v) => setParams({ outcome: v, page: 1 })} />
        <form className={s.search} role="search" onSubmit={(e) => { e.preventDefault(); setParams({ q: query.trim(), page: 1 }); }}>
          <label htmlFor="battle-search" className="visually-hidden">Search your prompts</label>
          <Search size={15} aria-hidden="true" className={s.searchIcon} />
          <input id="battle-search" name="q" type="search" value={query} placeholder="Search your prompts…" autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </form>
      </div>

      {error ? (
        <Notice tone="error" action={<Button onClick={load}>Try again</Button>}>Your battles didn’t load: {error}</Notice>
      ) : loading && !list.battles.length ? <Skeleton lines={8} /> : battles.length === 0 ? (
        filtered
          ? <EmptyState title="No battles match these filters" action={<Button onClick={() => { setQuery(''); setParams({ topic: null, outcome: null, q: null, page: 1 }); }}>Clear filters</Button>} />
          : <EmptyState title="No battles yet" action={<ButtonLink href="/" variant="primary">Start your first battle</ButtonLink>}>Battles you start in the Arena appear here.</EmptyState>
      ) : (
        <ol className={cx(s.list, loading && s.refreshing)}>
          {battles.map((b) => (
            <li key={b.id} className={s.row}>
              <button type="button" className={s.rowMain} onClick={() => setParams({ open: b.id })}>
                <span className={s.prompt}>{b.prompt}</span>
                <span className={s.meta}>
                  {b.category}, {formatDate(b.createdAt)}{b.turnsCount > 1 ? `, ${b.turnsCount} rounds` : ''}
                </span>
                <Outcome b={b} />
              </button>
              {!b.isVoted && (
                <button type="button" className={s.delete} onClick={() => remove(b)} aria-label={`Delete battle: ${b.prompt.slice(0, 60)}`}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {pagination.totalPages > 1 && (
        <nav className={s.pager} aria-label="Pages">
          <Button size="sm" disabled={page <= 1} onClick={() => setParams({ page: page - 1 })}>Previous</Button>
          <span>Page {pagination.page} of {pagination.totalPages}</span>
          <Button size="sm" disabled={page >= pagination.totalPages} onClick={() => setParams({ page: page + 1 })}>Next</Button>
        </nav>
      )}

      <Dialog open={!!openId} wide onClose={() => setParams({ open: null })} title={detail ? detail.prompt : 'Loading…'}>
        {detail ? <Transcript battle={detail} /> : <Skeleton lines={6} />}
      </Dialog>
    </div>
  );
}
