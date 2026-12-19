import type { CheckCode } from '@takto/scheduling';
import type { Session } from '../api';
import { LangSwitch } from '../components/ui';
import { t } from '../i18n/de';
import { helpTexts } from '../i18n/help';
import { CHECK_CODES, prefs } from '../lib/prefs';
import { usePrefs } from './PlanCheck';
import { planningRights } from './Projects';

/** The checks that are a warning; the others are hints. As in the engine. */
const WARNINGS: ReadonlySet<CheckCode> = new Set<CheckCode>(['deadline_missed', 'finish_overdue', 'start_overdue', 'waiting_missing', 'work_during_waiting']);

/** Settings of this browser: what Takto offers and points out on its own. Saved at once. */
export function Settings({ session }: { session: Session }) {
  const chosen = usePrefs();
  // Guests of a team neither plan nor see the check.
  const plans = !planningRights(session).isExternal;
  const toggle = (code: CheckCode, on: boolean) => prefs.set({ hiddenChecks: on ? chosen.hiddenChecks.filter((other) => other !== code) : [...chosen.hiddenChecks, code] });
  return (
    <div className="tk-stack" style={{ gap: 'var(--space-4)', maxWidth: 640 }} data-testid="settings">
      <h1 className="tk-h">{t.checks.page.title}</h1>
      <p className="tk-muted" style={{ margin: 0 }}>
        {t.checks.page.intro}
      </p>
      <div className="tk-card tk-stack">
        <div className="tk-overline">{helpTexts.language}</div>
        <LangSwitch />
        <span className="tk-caption">{helpTexts.languageHint}</span>
      </div>
      <div className="tk-card tk-stack">
        <div className="tk-overline">{t.checks.page.suggestTitle}</div>
        <label className="tk-switch">
          <input type="checkbox" checked={chosen.suggestions} data-testid="pref-suggestions" onChange={(event) => prefs.set({ suggestions: event.target.checked })} />
          {t.checks.page.suggest}
        </label>
        <span className="tk-caption">{t.checks.page.suggestHint}</span>
      </div>
      {plans && (
        <div className="tk-card tk-stack">
          <div className="tk-overline">{t.checks.page.checkTitle}</div>
          <span className="tk-caption">{t.checks.page.checkHint}</span>
          {CHECK_CODES.map((code) => (
            <label key={code} className="tk-switch" title={t.checks.hints[code]}>
              <input type="checkbox" checked={!chosen.hiddenChecks.includes(code)} data-testid={`pref-${code}`} onChange={(event) => toggle(code, event.target.checked)} />
              <span>
                {t.checks.names[code]} <span className={'tk-badge ' + (WARNINGS.has(code) ? 'tk-badge--warn' : 'tk-badge--info')}>{WARNINGS.has(code) ? t.checks.page.warning : t.checks.page.info}</span>
              </span>
            </label>
          ))}
          <label className="tk-row" style={{ flexWrap: 'wrap' }}>
            {t.checks.page.tight}
            <input
              className="tk-input"
              style={{ width: 80 }}
              type="number"
              min={0}
              max={60}
              value={chosen.tightDays}
              data-testid="pref-tight"
              onChange={(event) => {
                const days = Number(event.target.value);
                if (event.target.value !== '' && Number.isInteger(days) && days >= 0 && days <= 60) prefs.set({ tightDays: days });
              }}
            />
            {t.checks.page.tightUnit}
          </label>
        </div>
      )}
    </div>
  );
}
