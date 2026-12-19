import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArticleBody, ArticleList, HelpSearch } from '../components/Help';
import { articleOf, articles, searchHelp } from '../help';
import { helpTexts } from '../i18n/help';

/** The whole help: every topic, with a search. `/hilfe/<id>` opens one article. */
export function HelpPage() {
  const { topic } = useParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const article = articleOf(topic);
  const found = searchHelp(articles, query);
  const searching = query.trim() !== '';
  const open = (id: string) => {
    setQuery('');
    navigate(`/hilfe/${id}`);
  };
  return (
    <div className="tk-stack tk-helppage" style={{ gap: 'var(--space-4)' }} data-testid="help-page">
      <div>
        <h1 className="tk-h">{helpTexts.title}</h1>
        <p className="tk-muted" style={{ margin: 0 }}>
          {helpTexts.intro}
        </p>
      </div>
      <div style={{ maxWidth: 480 }}>
        <HelpSearch value={query} onChange={setQuery} autoFocus={!article} />
      </div>
      {searching ? (
        found.length === 0 ? (
          <p className="tk-muted" data-testid="help-none">
            {helpTexts.none}
          </p>
        ) : (
          <div className="tk-card tk-stack">
            <div className="tk-overline">{helpTexts.results(found.length)}</div>
            <ArticleList list={found} onOpen={open} />
          </div>
        )
      ) : (
        <div className="tk-helppage__cols">
          <nav className="tk-card tk-stack" aria-label={helpTexts.all}>
            <div className="tk-overline">{helpTexts.all}</div>
            <ArticleList list={articles} current={article?.id} onOpen={open} />
          </nav>
          {article && (
            <article className="tk-card tk-stack" data-testid="help-article">
              <Link to="/hilfe" className="tk-only-phone">
                {helpTexts.back}
              </Link>
              <h2 className="tk-h">{article.title}</h2>
              <ArticleBody article={article} />
            </article>
          )}
        </div>
      )}
    </div>
  );
}
