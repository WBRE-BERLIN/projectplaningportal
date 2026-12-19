import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { articleOf, articles, searchHelp, topicsFor } from '../help';
import type { HelpArticle, HelpId } from '../help/types';
import { helpTexts } from '../i18n/help';
import { Icon } from './ui';

/** The text of an article. */
export function ArticleBody({ article }: { article: HelpArticle }) {
  return (
    <div className="tk-help__body">
      {article.body.map((block, index) =>
        'h' in block ? (
          <h3 key={index}>{block.h}</h3>
        ) : 'p' in block ? (
          <p key={index}>{block.p}</p>
        ) : 'steps' in block ? (
          <ol key={index}>
            {block.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        ) : (
          <p key={index} className="tk-help__tip">
            <Icon name="bulb" />
            <span>{block.tip}</span>
          </p>
        ),
      )}
    </div>
  );
}

/** A list of articles to choose from. */
export function ArticleList({ list, onOpen, current }: { list: HelpArticle[]; onOpen: (id: HelpId) => void; current?: string }) {
  return (
    <ul className="tk-help__list">
      {list.map((article) => (
        <li key={article.id}>
          <button type="button" className="tk-help__item" aria-current={article.id === current ? 'true' : undefined} data-testid={`help-item-${article.id}`} onClick={() => onOpen(article.id)}>
            <b>{article.title}</b>
            <span className="tk-caption">{article.summary}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function HelpSearch({ value, onChange, autoFocus }: { value: string; onChange: (value: string) => void; autoFocus?: boolean }) {
  return <input className="tk-input" type="search" value={value} autoFocus={autoFocus} aria-label={helpTexts.search} placeholder={helpTexts.searchPlaceholder} data-testid="help-search" onChange={(event) => onChange(event.target.value)} />;
}

/**
 * The help for the page that is open: a panel on the right that explains this page first and
 * finds everything else by search. Opened with the question mark in the navigation.
 */
export function HelpDrawer({ onClose }: { onClose: () => void }) {
  const location = useLocation();
  const topics = useMemo(() => topicsFor(location.pathname, location.search), [location.pathname, location.search]);
  const [open, setOpen] = useState<HelpId | null>(topics[0] ?? null);
  const [query, setQuery] = useState('');
  // Another page: its help.
  useEffect(() => {
    setOpen(topics[0] ?? null);
    setQuery('');
  }, [topics]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const found = searchHelp(articles, query);
  const here = topics.map((id) => articleOf(id)).filter((article): article is HelpArticle => article !== undefined);
  const article = articleOf(open ?? undefined);

  return (
    <aside className="tk-help" aria-label={helpTexts.title} data-testid="help-drawer">
      <div className="tk-help__head">
        <h2 className="tk-h">{helpTexts.title}</h2>
        <button className="tk-btn tk-btn--icon tk-btn--ghost" aria-label={helpTexts.close} onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      <div className="tk-help__scroll">
        <HelpSearch value={query} onChange={setQuery} />
        {query.trim() !== '' ? (
          found.length === 0 ? (
            <p className="tk-muted">{helpTexts.none}</p>
          ) : (
            <>
              <div className="tk-overline">{helpTexts.results(found.length)}</div>
              <ArticleList
                list={found}
                onOpen={(id) => {
                  setOpen(id);
                  setQuery('');
                }}
              />
            </>
          )
        ) : (
          <>
            {article && (
              <article data-testid="help-article">
                <h3 className="tk-help__title">{article.title}</h3>
                <ArticleBody article={article} />
              </article>
            )}
            <div className="tk-overline">{helpTexts.forPage}</div>
            <ArticleList list={here} current={open ?? undefined} onOpen={setOpen} />
            <Link to="/hilfe" onClick={onClose}>
              {helpTexts.allLink}
            </Link>
          </>
        )}
      </div>
    </aside>
  );
}

/**
 * A question mark next to a field or a word that needs a sentence of explanation. The sentence
 * opens on click (hovering is not possible with a finger) and closes on Esc or a click elsewhere.
 */
export function Tip({ text, topic }: { text: string; topic?: HelpId }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Only the tip closes, not the dialog or panel it is in.
      event.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  return (
    <span className="tk-tip" ref={root}>
      <button
        type="button"
        className="tk-tip__btn"
        aria-label={helpTexts.tip}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        data-testid="tip"
        onClick={(event) => {
          // Inside a label a click would also switch the field.
          event.preventDefault();
          event.stopPropagation();
          setOpen(!open);
        }}
      >
        ?
      </button>
      {open && (
        <span className="tk-tip__pop" role="note" id={id}>
          {text}
          {topic && (
            <>
              {' '}
              <Link to={`/hilfe/${topic}`}>{helpTexts.more}</Link>
            </>
          )}
        </span>
      )}
    </span>
  );
}
