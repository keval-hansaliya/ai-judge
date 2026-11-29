import { useEffect, useId, useRef, useState } from 'react';
import { Shuffle } from 'lucide-react';
import { Button, Kbd, Segmented } from '../../ui/kit.jsx';
import { CATEGORIES, CATEGORY_PLACEHOLDERS, getExamplePrompts, getRandomPrompt } from '../../constants.js';
import s from './Arena.module.css';

const MAX_CHARS = 2000;

/** The empty Arena: a headline that says what happens, and the prompt box. */
export function Composer({ initialPrompt = '', initialCategory = 'General', onStart, disabled }) {
  const [prompt, setPrompt] = useState(initialPrompt);
  const [category, setCategory] = useState(CATEGORIES.includes(initialCategory) ? initialCategory : 'General');
  const ref = useRef(null);
  const id = useId();

  useEffect(() => { if (initialPrompt) setPrompt(initialPrompt); }, [initialPrompt]);

  const submit = (e) => {
    e?.preventDefault();
    if (prompt.trim() && !disabled) onStart(prompt, category);
  };

  const examples = getExamplePrompts(category);
  const placeholder = (CATEGORY_PLACEHOLDERS[category] || CATEGORY_PLACEHOLDERS.General).replace(/\.\.\.$/, '…');

  return (
    <div className={s.composerPage}>
      <section className={s.hero} aria-labelledby="arena-title">
        <p className={s.heroKicker}><i /><i /> Blind comparison</p>
        <h1 id="arena-title" className={s.heroTitle}>Which model answers better?</h1>
        <p className={s.heroLead}>
          Write a prompt. Two models drawn at random answer it as Sample A and Sample B, with their names
          hidden. Vote for the better answer to see who they were, then compare your call with the AI judge.
        </p>
      </section>

      <form className={s.composer} onSubmit={submit}>
        <div className={s.composerTop}>
          <Segmented label="Topic" options={CATEGORIES} value={category} onChange={setCategory} />
          <Button
            variant="quiet"
            size="sm"
            onClick={() => { setPrompt(getRandomPrompt(category)); ref.current?.focus(); }}
          >
            <Shuffle size={15} aria-hidden="true" /> Random prompt
          </Button>
        </div>
        <label htmlFor={id} className="visually-hidden">Your prompt</label>
        <textarea
          id={id}
          name="prompt"
          ref={ref}
          className={s.promptInput}
          value={prompt}
          maxLength={MAX_CHARS}
          rows={4}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit(e); }}
        />
        {!prompt && (
          <div className={s.examples} role="group" aria-label="Example prompts">
            {examples.map((ex) => (
              <button
                key={ex}
                type="button"
                className={s.example}
                onClick={() => { setPrompt(ex); ref.current?.focus(); }}
              >
                {ex}
              </button>
            ))}
          </div>
        )}
        <div className={s.composerFoot}>
          <span className={s.charCount} aria-live="polite">
            {prompt.length > MAX_CHARS * 0.8 ? `${MAX_CHARS - prompt.length} characters left` : ''}
          </span>
          <span className={s.shortcut}><Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> to start</span>
          <Button type="submit" variant="primary" size="lg" disabled={!prompt.trim() || disabled}>
            Start battle
          </Button>
        </div>
      </form>

      <ol className={s.steps}>
        <li><strong>Ask</strong><span>Two models are drawn at random. Their names stay hidden.</span></li>
        <li><strong>Compare</strong><span>Read both answers. Ask a follow-up if one round isn’t enough.</span></li>
        <li><strong>Vote</strong><span>Pick the better answer or call a tie. The names and the AI judge’s scores appear.</span></li>
      </ol>
    </div>
  );
}
