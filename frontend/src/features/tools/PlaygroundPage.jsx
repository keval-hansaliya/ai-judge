import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { Button, Notice, PageHeader, Select } from '../../ui/kit.jsx';
import { Markdown } from '../../ui/Markdown.jsx';
import { Skeleton } from '../../ui/kit.jsx';
import { cx } from '../../ui/cx.js';
import { createBattleStream } from '../../api.js';
import { AVAILABLE_MODELS, RANDOM_PROMPTS } from '../../constants.js';
import s from './Tools.module.css';

const PROVIDERS = ['Groq', 'Google', 'OpenRouter'];
const idle = { text: '', state: 'idle', ms: null };

function ModelSelect({ label, value, onChange, exclude }) {
  return (
    <Select label={label} value={value} onChange={onChange}>
      {PROVIDERS.map((p) => (
        <optgroup key={p} label={p}>
          {AVAILABLE_MODELS.filter((m) => m.provider === p).map((m) => (
            <option key={m.id} value={m.id} disabled={m.id === exclude}>{m.shortName}</option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

function Output({ model, out }) {
  const status = out.state === 'done' ? `Finished in ${(out.ms / 1000).toFixed(1)}s`
    : out.state === 'writing' ? 'Writing…' : out.state === 'waiting' ? 'Thinking…' : out.state === 'error' ? 'Stopped' : '';
  return (
    <article className={s.output}>
      <header className={s.outputHead}>
        <div>
          <p className={s.outputName}>{model?.name}</p>
          <p className={s.outputMeta}>{model?.provider}, {model?.contextWindow} context</p>
        </div>
        <span className={cx(s.outputStatus, (out.state === 'writing' || out.state === 'waiting') && s.live)}>{status}</span>
      </header>
      <div className={s.outputBody}>
        {out.state === 'waiting' ? <Skeleton lines={4} /> : out.text ? <Markdown text={out.text} streaming={out.state === 'writing'} />
          : <p className={s.placeholder}>The answer appears here.</p>}
      </div>
    </article>
  );
}

/** Named comparison: you choose both models and the sampling settings. Not part of the leaderboard. */
export function PlaygroundPage({ initialModelId = '', initialPrompt = '' }) {
  const valid = (id) => AVAILABLE_MODELS.some((m) => m.id === id);
  const [modelA, setModelA] = useState(valid(initialModelId) ? initialModelId : AVAILABLE_MODELS[0].id);
  const [modelB, setModelB] = useState(AVAILABLE_MODELS.find((m) => m.id !== modelA && m.provider === 'Google')?.id ?? AVAILABLE_MODELS[1].id);
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(512);
  const [prompt, setPrompt] = useState(initialPrompt);
  const [outA, setOutA] = useState(idle);
  const [outB, setOutB] = useState(idle);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => { if (initialPrompt) setPrompt(initialPrompt); }, [initialPrompt]);
  const mA = useMemo(() => AVAILABLE_MODELS.find((m) => m.id === modelA), [modelA]);
  const mB = useMemo(() => AVAILABLE_MODELS.find((m) => m.id === modelB), [modelB]);

  const run = async (e) => {
    e?.preventDefault();
    if (!prompt.trim() || running) return;
    setRunning(true);
    setError(null);
    setOutA({ text: '', state: 'waiting', ms: null });
    setOutB({ text: '', state: 'waiting', ms: null });
    const append = (set) => (t) => set((o) => ({ ...o, text: o.text + t, state: o.state === 'waiting' ? 'writing' : o.state }));
    const end = (set) => (ms) => set((o) => ({ ...o, state: 'done', ms }));
    const fail = (o) => (o.state === 'done' ? o : { ...o, state: 'error' });
    try {
      await createBattleStream(
        prompt.trim(), 'General', append(setOutA), append(setOutB),
        () => { setOutA((o) => (o.state === 'done' ? o : { ...o, state: 'done' })); setOutB((o) => (o.state === 'done' ? o : { ...o, state: 'done' })); },
        (err) => { setError(err.message); setOutA(fail); setOutB(fail); },
        { modelAId: modelA, modelBId: modelB, options: { temperature, max_tokens: maxTokens } },
        { onEndA: end(setOutA), onEndB: end(setOutB) },
      );
    } catch (err) {
      setError(err.message);
      setOutA(fail);
      setOutB(fail);
    } finally {
      setRunning(false);
    }
  };

  const swap = () => {
    setModelA(modelB); setModelB(modelA);
    setOutA(outB); setOutB(outA);
  };

  return (
    <div className={s.page}>
      <PageHeader
        title="Playground"
        lead="Choose two models and compare them by name, with your own sampling settings. Playground runs aren’t blind, so there’s no vote here: only blind Arena battles feed the leaderboard."
      />

      <form className={s.panel} onSubmit={run}>
        <div className={s.pickers}>
          <ModelSelect label="Model on the left" value={modelA} onChange={setModelA} exclude={modelB} />
          <Button className={s.swap} onClick={swap} disabled={running} aria-label="Swap the two models">
            <ArrowLeftRight size={16} aria-hidden="true" />
          </Button>
          <ModelSelect label="Model on the right" value={modelB} onChange={setModelB} exclude={modelA} />
        </div>

        <div className={s.sliders}>
          <label className={s.slider}>
            <span className={s.sliderHead}><span>Temperature</span><output className="num">{temperature.toFixed(1)}</output></span>
            <input type="range" name="temperature" min="0" max="2" step="0.1" value={temperature} onChange={(e) => setTemperature(Number(e.target.value))} />
            <span className={s.sliderHint}>Lower is more predictable, higher is more varied.</span>
          </label>
          <label className={s.slider}>
            <span className={s.sliderHead}><span>Maximum length</span><output className="num">{maxTokens} tokens</output></span>
            <input type="range" name="maxTokens" min="64" max="2048" step="64" value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} />
            <span className={s.sliderHint}>About {Math.round(maxTokens * 0.75)} words at most.</span>
          </label>
        </div>

        <label htmlFor="pg-prompt" className={s.fieldLabel}>Prompt</label>
        <textarea
          id="pg-prompt"
          name="prompt"
          className={s.textarea}
          rows={4}
          value={prompt}
          autoComplete="off"
          placeholder="e.g. Explain the difference between a process and a thread…"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') run(e); }}
        />
        <div className={s.actions}>
          <Button variant="quiet" onClick={() => { const all = Object.values(RANDOM_PROMPTS).flat(); setPrompt(all[Math.floor(Math.random() * all.length)]); }}>
            Random prompt
          </Button>
          <Button type="submit" variant="primary" size="lg" disabled={!prompt.trim() || running}>
            {running ? 'Running…' : 'Compare'}
          </Button>
        </div>
      </form>

      {error && <Notice tone="error">{error}</Notice>}

      <div className={s.outputs}>
        <Output model={mA} out={outA} />
        <Output model={mB} out={outB} />
      </div>
    </div>
  );
}
