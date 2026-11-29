import { useEffect, useMemo, useState } from 'react';
import { Button, Notice, PageHeader, Skeleton, Spinner } from '../../ui/kit.jsx';
import { Dialog } from '../../ui/Dialog.jsx';
import { Markdown } from '../../ui/Markdown.jsx';
import { getBenchmarkReport, runBenchmarkSuite } from '../../api.js';
import { AVAILABLE_MODELS } from '../../constants.js';
import s from './Tools.module.css';

const CRITERIA = [['accuracy', 'Accuracy'], ['logic', 'Reasoning'], ['formatting', 'Formatting'], ['conciseness', 'Conciseness']];
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

/** Score on a 0–10 scale as a short bar; the axis starts at 5 so real differences are visible. */
function ScoreBar({ value }) {
  const pct = Math.max(0, Math.min(100, ((value - 5) / 5) * 100));
  return (
    <span className={s.scoreBar} title={`${value} out of 10`}>
      <span style={{ width: `${pct}%` }} />
    </span>
  );
}

export function BenchmarksPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [running, setRunning] = useState(false);
  const [openPrompt, setOpenPrompt] = useState(null);

  useEffect(() => {
    getBenchmarkReport().then(setReport).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  const lineup = useMemo(() => new Set(AVAILABLE_MODELS.map((m) => m.id)), []);
  const rankings = report?.rankings ?? [];
  const outOfLineup = rankings.filter((r) => !lineup.has(r.openRouterModelId)).length;
  const missing = AVAILABLE_MODELS.length - rankings.filter((r) => lineup.has(r.openRouterModelId)).length;
  const calls = AVAILABLE_MODELS.length * (report?.totalPrompts ?? 4) * 2;

  const run = async () => {
    setConfirm(false);
    setRunning(true);
    setError(null);
    try { setReport(await runBenchmarkSuite()); } catch (e) { setError(e.message); } finally { setRunning(false); }
  };

  return (
    <div className={s.page}>
      <PageHeader
        title="Benchmarks"
        lead="The same fixed prompts sent to every model at temperature 0, then scored by an AI judge on four criteria. It’s a smoke test, not a ranking: the Findings page explains the limits of AI judging."
        actions={<Button variant="primary" onClick={() => setConfirm(true)} disabled={running}>{running ? <><Spinner /> Running…</> : 'Run again'}</Button>}
      />

      {error && <Notice tone="error">{error}</Notice>}
      {loading ? <Skeleton lines={8} /> : !report ? (
        <Notice>No benchmark has been run yet. Running one sends about {calls} requests to the free-tier models.</Notice>
      ) : (
        <>
          <p className={s.reportMeta}>
            Last run on {dateFmt.format(new Date(report.timestamp))} with {report.totalPrompts} prompts and {report.modelsTestedCount} models.
          </p>
          {(outOfLineup > 0 || missing > 0) && (
            <Notice tone="caution" className={s.gap}>
              This report is out of date: {outOfLineup > 0 && `${outOfLineup} of its models have since left the lineup`}
              {outOfLineup > 0 && missing > 0 && ' and '}
              {missing > 0 && `${missing} current models were never tested`}. Run it again to include today’s models.
            </Notice>
          )}

          <div className={s.sheet}>
            <table className={s.table}>
              <caption className="visually-hidden">Benchmark scores out of 10</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Model</th>
                  <th scope="col" className={s.numCol}>Overall</th>
                  {CRITERIA.map(([k, l]) => <th key={k} scope="col" className={s.numCol}>{l}</th>)}
                  <th scope="col" className={s.numCol}>Avg. time</th>
                </tr>
              </thead>
              <tbody>
                {rankings.map((r, i) => (
                  <tr key={r.name} className={lineup.has(r.openRouterModelId) ? '' : s.retired}>
                    <td className={s.rankCell}>{i + 1}</td>
                    <td>
                      <span className={s.modelCell}>{r.name}</span>
                      {!lineup.has(r.openRouterModelId) && <span className={s.subCell}>no longer in the lineup</span>}
                    </td>
                    <td className={s.numCol}><strong>{r.overallScore?.toFixed(2) ?? '—'}</strong><ScoreBar value={r.overallScore ?? 0} /></td>
                    {CRITERIA.map(([k]) => <td key={k} className={s.numCol}>{r[k] ?? '—'}</td>)}
                    <td className={s.numCol}>{r.avgLatencyMs ? `${(r.avgLatencyMs / 1000).toFixed(1)}s` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className={s.sectionTitle}>The prompts</h2>
          <ul className={s.promptList}>
            {(report.promptResults ?? []).map((p) => (
              <li key={p.promptId}>
                <button type="button" className={s.promptBtn} onClick={() => setOpenPrompt(p)}>
                  <span className={s.promptTopic}>{p.category}</span>
                  <span className={s.promptText}>{p.prompt}</span>
                  <span className={s.promptOpen}>See every answer</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Run the benchmark again?">
        <p>This sends about <strong>{calls} requests</strong> to the free-tier models ({AVAILABLE_MODELS.length} models × {report?.totalPrompts ?? 4} prompts, plus one judge call each). It takes a few minutes and uses part of today’s free quota.</p>
        <div className={s.dialogActions}>
          <Button onClick={() => setConfirm(false)}>Cancel</Button>
          <Button variant="primary" onClick={run}>Run {calls} requests</Button>
        </div>
      </Dialog>

      <Dialog open={!!openPrompt} wide onClose={() => setOpenPrompt(null)} title={openPrompt?.title ?? ''}>
        {openPrompt && (
          <div className={s.answers}>
            <blockquote className={s.quote}>“{openPrompt.prompt}”</blockquote>
            {rankings.map((r) => {
              const ev = r.evaluations?.find((e) => e.promptId === openPrompt.promptId);
              if (!ev) return null;
              return (
                <article key={r.name} className={s.answer}>
                  <header className={s.answerHead}>
                    <strong>{r.name}</strong>
                    <span>{ev.score?.overallScore != null ? `${ev.score.overallScore}/10` : ev.status === 'scored' ? '' : 'not scored'}</span>
                  </header>
                  <Markdown text={ev.response || '_No answer_'} />
                  {ev.judgeReasoning && <p className={s.judgeNote}>Judge: {ev.judgeReasoning}</p>}
                </article>
              );
            })}
          </div>
        )}
      </Dialog>
    </div>
  );
}
