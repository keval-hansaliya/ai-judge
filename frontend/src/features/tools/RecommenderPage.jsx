import { useState } from 'react';
import { Button, ButtonLink, Notice, PageHeader, Segmented, Spinner } from '../../ui/kit.jsx';
import { getModelRecommendation } from '../../api.js';
import s from './Tools.module.css';

const EXAMPLES = [
  'Turn messy customer emails into structured JSON',
  'Review Python pull requests for bugs',
  'Explain calculus homework step by step',
  'Write product descriptions for an online shop',
  'Summarise long research papers',
];
const GOALS = [
  { value: 'balanced', label: 'Balanced' },
  { value: 'quality', label: 'Best answers' },
  { value: 'speed', label: 'Fastest' },
  { value: 'cost', label: 'Lowest cost' },
];

function Pick({ title, model, reasoning, tradeoff, strengths, prompt, primary }) {
  if (!model?.modelName) return null;
  const q = new URLSearchParams({ model: model.modelId ?? '', ...(prompt ? { prompt } : {}) });
  return (
    <article className={primary ? s.pickPrimary : s.pick}>
      <p className={s.pickTitle}>{title}</p>
      <h3 className={s.pickName}>{model.modelName}</h3>
      <p className={s.pickReason}>{reasoning}</p>
      {strengths?.length > 0 && <p className={s.pickStrengths}>Strong at: {strengths.join(', ')}</p>}
      {tradeoff && <p className={s.pickTradeoff}>Trade-off: {tradeoff}</p>}
      <ButtonLink href={`/tools/playground?${q}`} variant={primary ? 'primary' : 'secondary'} size="sm">Try it in the Playground</ButtonLink>
    </article>
  );
}

/**
 * Describe a task, get a model. The recommendation is written by an LLM from the model catalog
 * (or by a keyword fallback when no model is available); it is a starting point, not a measurement.
 */
export function RecommenderPage() {
  const [task, setTask] = useState('');
  const [goal, setGoal] = useState('balanced');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [rec, setRec] = useState(null);

  const submit = async (e) => {
    e?.preventDefault();
    if (task.trim().length < 3 || busy) return;
    setBusy(true);
    setError(null);
    try { setRec(await getModelRecommendation(task.trim(), goal)); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  return (
    <div className={s.page}>
      <PageHeader title="Model recommender" lead="Describe what you want a model to do. You get a suggestion from this arena’s lineup, with the reasoning, and can try it straight away." />

      <form className={s.panel} onSubmit={submit}>
        <label htmlFor="rec-task" className={s.fieldLabel}>Your task</label>
        <textarea
          id="rec-task"
          name="task"
          className={s.textarea}
          rows={3}
          value={task}
          autoComplete="off"
          placeholder="e.g. Turn messy customer emails into structured JSON…"
          onChange={(e) => setTask(e.target.value)}
        />
        <div className={s.examples}>
          {EXAMPLES.map((ex) => <button key={ex} type="button" className={s.example} onClick={() => setTask(ex)}>{ex}</button>)}
        </div>
        <div className={s.actions}>
          <Segmented size="sm" label="What matters most" options={GOALS} value={goal} onChange={setGoal} />
          <Button type="submit" variant="primary" size="lg" disabled={task.trim().length < 3 || busy}>
            {busy ? <><Spinner /> Thinking…</> : 'Recommend a model'}
          </Button>
        </div>
      </form>

      {error && <Notice tone="error">{error}</Notice>}

      {rec && (
        <section className={s.recResult} aria-live="polite">
          {rec.analysis && <p className={s.recAnalysis}>{rec.analysis}</p>}
          <div className={s.picks}>
            <Pick primary title="Best fit" model={rec.primaryRecommendation} reasoning={rec.primaryRecommendation?.reasoning}
              tradeoff={rec.primaryRecommendation?.tradeoff} strengths={rec.primaryRecommendation?.strengthsHighlight} prompt={task} />
            <Pick title="If speed matters most" model={rec.speedRecommendation} reasoning={rec.speedRecommendation?.reasoning} prompt={task} />
            <Pick title="If you need it free and high-volume" model={rec.valueRecommendation} reasoning={rec.valueRecommendation?.reasoning} prompt={task} />
          </div>
          {rec.keyEngineeringTip && <p className={s.tip}><strong>Tip:</strong> {rec.keyEngineeringTip}</p>}
          <p className={s.disclaimer}>
            {rec.source === 'heuristic'
              ? 'No AI model was available, so this suggestion comes from keyword rules.'
              : 'Written by an AI model from the lineup’s descriptions and ratings. Treat it as a starting point and check it in the Playground.'}
          </p>
        </section>
      )}
    </div>
  );
}
