import { memo, useMemo } from 'react';
import { cleanResponseText, useCopy } from './text.js';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy } from 'lucide-react';
import s from './Markdown.module.css';

function CodeBlock({ code, language }) {
  const [copied, copy] = useCopy();
  return (
    <figure className={s.codeBlock}>
      <figcaption className={s.codeHead}>
        <span>{language || 'code'}</span>
        <button type="button" className={s.codeCopy} onClick={() => copy(code)} aria-label={copied ? 'Code copied' : 'Copy code'}>
          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </figcaption>
      <pre className={s.pre}><code translate="no">{code}</code></pre>
    </figure>
  );
}

function Code({ className, children, ...props }) {
  const match = /language-(\w+)/.exec(className || '');
  const content = String(children || '').replace(/\n$/, '');
  if (match || content.includes('\n')) return <CodeBlock code={content} language={match?.[1]} />;
  return <code className={s.inlineCode} translate="no" {...props}>{children}</code>;
}

const components = {
  pre: ({ children }) => <>{children}</>,
  code: Code,
  table: ({ children }) => <div className={s.tableWrap}><table>{children}</table></div>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
};

/** Renders a model answer. `streaming` adds a caret at the end. Memoized: parsing is the expensive part. */
export const Markdown = memo(function Markdown({ text, streaming = false }) {
  const cleaned = useMemo(() => cleanResponseText(text), [text]);
  if (!cleaned) return null;
  return (
    <div className={s.prose}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>{cleaned}</ReactMarkdown>
      {streaming && <span className={s.caret} aria-hidden="true" />}
    </div>
  );
});
