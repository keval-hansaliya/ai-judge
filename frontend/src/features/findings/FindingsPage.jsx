import { useEffect, useMemo, useState } from 'react';
import { Link } from 'wouter';
import { Notice, PageHeader, Segmented, Skeleton } from '../../ui/kit.jsx';
import { spearman } from '../../ui/stats.js';
import { getFindings, getLeaderboard, getReferenceLeaderboard } from '../../api.js';
import { AgreementBars, RankRangeChart, ScatterChart, VotesNeededChart } from './charts.jsx';
import s from './Findings.module.css';

const pctText = (v) => `${(v * 100).toFixed(1)}%`;
const shortName = (n) => n.replace(/\s*\((Groq|Google|Free)\)$/, '');

function Finding({ id, question, answer, children, method, table }) {
  return (
    <section className={s.finding} aria-labelledby={id}>
      <div className={s.findingText}>
        <h2 id={id} className={s.question}>{question}</h2>
        <p className={s.answer}>{answer}</p>
      </div>
      <figure className={s.figure}>
        {children}
        <figcaption className={s.method}>{method}</figcaption>
        {table && (
          <details className={s.details}>
            <summary>Show the numbers</summary>
            <div className={s.tableWrap}>{table}</div>
          </details>
        )}
      </figure>
    </section>
  );
}

export function FindingsPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [reference, setReference] = useState(null);
  const [arena, setArena] = useState({ real: null, demo: null });
  const [scatterSource, setScatterSource] = useState('real');

  useEffect(() => {
    getFindings().then(setData).catch((e) => setError(e.message));
    getReferenceLeaderboard().then(setReference).catch(() => {});
    Promise.allSettled([getLeaderboard('All'), getLeaderboard('All', { includeDemo: true })]).then(([real, demo]) => {
      setArena({ real: real.value ?? null, demo: demo.value ?? null });
    });
  }, []);

  const realVotes = arena.real?.meta?.countedVotes ?? 0;

  const scatter = useMemo(() => {
    const src = scatterSource === 'real' ? arena.real : arena.demo;
    const lm = new Map((reference?.current?.models ?? []).map((m) => [m.name, m.categories?.General?.rating]));
    const points = (src?.models ?? [])
      .filter((m) => m.rating && m.lmarena && lm.get(m.lmarena) != null)
      .map((m) => ({ name: m.name, short: shortName(m.name), ours: m.rating.score, lm: lm.get(m.lmarena) }));
    return { points, rho: points.length >= 3 ? spearman(points.map((p) => p.ours), points.map((p) => p.lm)) : null };
  }, [arena, reference, scatterSource]);

  if (error) return <Notice tone="error">The findings data is missing ({error}). Run experiments/run_experiments.py.</Notice>;
  if (!data) return <div className={s.page}><Skeleton lines={10} /></div>;

  const { orderSensitivity: os, votesNeeded: vn, judge } = data;
  const settled = vn.curve.find((c) => c.mean >= 0.85);

  return (
    <div className={s.page}>
      <PageHeader
        title="Findings"
        lead="Four questions about whether this arena’s numbers can be trusted, answered with real human-preference data. Nothing here used an API call: the experiments are reproducible from public datasets."
      />

      <Finding
        id="f-order"
        question="Does the order votes arrive in change the ranking?"
        answer={<>With online Elo, yes. Replaying the same {os.votes.toLocaleString()} votes in {os.shuffles} different orders moved a typical model by <strong>{os.medianRankSpread} rank places</strong>. Bradley–Terry, which this arena uses, gives the same answer for the same votes, and its 95% rank range for the top model is 1–2 instead of 1–5.</>}
        method={<>Data: {os.dataset}. Light bars: middle 90% of Elo ranks over {os.shuffles} shuffles (K = 32, start 1000, the old method of this app). Dark bars: 95% bootstrap interval of the Bradley–Terry rank. Top 12 models shown.</>}
        table={(
          <table>
            <thead><tr><th>Model</th><th>Votes</th><th>Elo rank range</th><th>Bradley–Terry rank range</th></tr></thead>
            <tbody>{os.models.map((m) => <tr key={m.model}><td>{m.model}</td><td>{m.battles.toLocaleString()}</td><td>{m.eloRankLow}–{m.eloRankHigh}</td><td>{m.btRankLow}–{m.btRankHigh}</td></tr>)}</tbody>
          </table>
        )}
      >
        <div className={s.legend}>
          <span><i className={s.keyElo} /> Elo, vote order shuffled</span>
          <span><i className={s.keyBt} /> Bradley–Terry</span>
        </div>
        <RankRangeChart models={os.models} />
      </Finding>

      <Finding
        id="f-votes"
        question="How many votes does a ranking of 11 models need?"
        answer={<>About <strong>{settled ? settled.votes.toLocaleString() : '1,000'}</strong> before the order is mostly settled (rank correlation 0.85 with the full ranking). This arena has <strong>{realVotes} real {realVotes === 1 ? 'vote' : 'votes'}</strong>, so its leaderboard shows wide intervals on purpose.</>}
        method={<>Data: the {vn.models} most-voted models in the same dataset ({vn.votesAvailable.toLocaleString()} votes among them). For each size, {vn.subsamples} random samples were ranked with Bradley–Terry and compared with the ranking from all votes (Spearman correlation).</>}
        table={(
          <table>
            <thead><tr><th>Votes</th><th>Average correlation</th><th>Worst of {vn.subsamples}</th><th>Top 3 correct</th></tr></thead>
            <tbody>{vn.curve.map((c) => <tr key={c.votes}><td>{c.votes.toLocaleString()}</td><td>{c.mean}</td><td>{c.worst}</td><td>{Math.round(c.top3 * 100)}%</td></tr>)}</tbody>
          </table>
        )}
      >
        <VotesNeededChart curve={vn.curve} current={realVotes} />
      </Finding>

      <Finding
        id="f-judge"
        question="Can an AI judge stand in for people?"
        answer={<>Partly. GPT-4 agreed with human experts <strong>{pctText(judge.agreement[0].withoutTies)}</strong> of the time, slightly more than experts agreed with each other ({pctText(judge.agreement[1].withoutTies)}). But it changed its verdict in <strong>{pctText(judge.flipRate)}</strong> of cases when the two answers were swapped, and it picked the longer answer {pctText(judge.longerPicked.judge)} of the time, against {pctText(judge.longerPicked.humans)} for people.</>}
        method={<>Data: {judge.dataset}: {judge.humanVotes.toLocaleString()} votes from {judge.experts} expert judges and {judge.gpt4Verdicts.toLocaleString()} GPT-4 verdicts on the same answers. Agreement counts only cases where neither side called a tie. That’s why this arena asks the judge only after you vote.</>}
        table={(
          <table>
            <thead><tr><th>Comparison</th><th>Agreement (no ties)</th><th>Agreement (with ties)</th><th>Cohen’s κ</th></tr></thead>
            <tbody>{judge.agreement.map((r) => <tr key={r.pair}><td>{r.pair}</td><td>{pctText(r.withoutTies)}</td><td>{pctText(r.withTies)}</td><td>{r.kappa}</td></tr>)}</tbody>
          </table>
        )}
      >
        <AgreementBars rows={judge.agreement} />
        <dl className={s.stats}>
          <div><dt>Verdict changed when answers swapped</dt><dd>{pctText(judge.flipRate)}<span> {judge.flipped} of {judge.gpt4Verdicts.toLocaleString()}</span></dd></div>
          <div><dt>Picked the longer answer</dt><dd>{pctText(judge.longerPicked.judge)}<span> people: {pctText(judge.longerPicked.humans)}</span></dd></div>
        </dl>
      </Finding>

      <Finding
        id="f-lmarena"
        question="Does this arena agree with LMArena?"
        answer={scatter.rho == null
          ? <>Not measurable yet. Only <strong>{scatter.points.length}</strong> {scatter.points.length === 1 ? 'model has' : 'models have'} {scatterSource === 'real' ? 'real ' : ''}votes here and a rating on LMArena; a comparison needs at least 3. Ten of the 11 models in this arena are on LMArena, so every new vote moves this closer.</>
          : <>Rank correlation <strong>{scatter.rho.toFixed(2)}</strong> over {scatter.points.length} models{scatterSource === 'demo' ? ', but only with demo data, whose winners were set by a script. Not a real result.' : '.'}</>}
        method={<>LMArena ratings: lmarena-ai/leaderboard-dataset, text, overall, published {reference?.current?.publishedAt ?? '…'}. This arena: the same Bradley–Terry ratings as the <Link href="/leaderboard">leaderboard</Link>. The two scales differ; only the order is compared.</>}
      >
        <Segmented
          size="sm"
          label="Votes to use"
          options={[{ value: 'real', label: 'Real votes only' }, { value: 'demo', label: 'Including demo data' }]}
          value={scatterSource}
          onChange={setScatterSource}
        />
        {scatter.points.length >= 2
          ? <ScatterChart points={scatter.points} />
          : <p className={s.emptyChart}>Nothing to plot yet. Vote in a few battles and come back.</p>}
      </Finding>
    </div>
  );
}
