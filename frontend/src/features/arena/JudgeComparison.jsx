import { Link } from 'wouter';
import { cx } from '../../ui/cx.js';
import s from './Arena.module.css';

const CRITERIA = [
  ['accuracy', 'Accuracy'],
  ['logic', 'Reasoning'],
  ['formatting', 'Formatting'],
  ['conciseness', 'Conciseness'],
];

const sideName = (v) => (v === 'TIE' ? 'a tie' : `Sample ${v}`);

/**
 * The AI judge's scores, one mirrored row per criterion: A grows left, B grows right,
 * so who scored higher on what is visible without reading numbers.
 */
export function JudgeComparison({ judge, userVote }) {
  const agrees = judge.verdict === userVote;
  return (
    <section className={s.judge} aria-labelledby="judge-title">
      <div className={s.judgeHead}>
        <p className={cx(s.judgeKicker, agrees ? s.judgeAgree : s.judgeDisagree)}>
          {agrees ? 'Judge agrees with you' : 'Judge disagrees with you'}
        </p>
        <h2 id="judge-title" className={s.judgeTitle}>
          {agrees
            ? `The AI judge also picked ${sideName(judge.verdict)}.`
            : `The AI judge picked ${sideName(judge.verdict)}. You picked ${sideName(userVote)}.`}
        </h2>
        <p className={s.judgeBy}>Scored by {judge.judgeModel}{judge.cached ? ' (saved result)' : ''}</p>
      </div>

      <div className={s.rubric} role="table" aria-label="Judge scores out of 10">
        <div className={cx(s.rubricRow, s.rubricHead)} role="row">
          <span role="columnheader" className={s.rubricColA}>Sample A</span>
          <span role="columnheader" className={s.rubricLabel}>Criterion</span>
          <span role="columnheader" className={s.rubricColB}>Sample B</span>
        </div>
        {CRITERIA.map(([key, label]) => {
          const a = judge.modelA?.[key] ?? 0;
          const b = judge.modelB?.[key] ?? 0;
          return (
            <div key={key} className={s.rubricRow} role="row">
              <span role="cell" className={s.rubricSide}>
                <span className={s.scoreNum}>{a}</span>
                <span className={s.barTrackA}><span className={s.barA} style={{ width: `${a * 10}%` }} /></span>
              </span>
              <span role="rowheader" className={s.rubricLabel}>{label}</span>
              <span role="cell" className={s.rubricSide}>
                <span className={s.barTrackB}><span className={s.barB} style={{ width: `${b * 10}%` }} /></span>
                <span className={s.scoreNum}>{b}</span>
              </span>
            </div>
          );
        })}
      </div>

      {judge.reasoning && <p className={s.judgeReason}>{judge.reasoning}</p>}
      <p className={s.judgeCaveat}>
        In a study of 3,355 expert votes, an AI judge agreed with experts 85.6% of the time, against 82.7% between experts,
        but changed its verdict 15.8% of the time when the answers were swapped. <Link href="/findings">See the findings</Link>.
      </p>
    </section>
  );
}
