import { localize, selectLanguage, useLanguage } from '../lib/i18n'

export function LanguageSwitch() {
  const current = useLanguage()
  return (
    <div className="lang-switch" role="group" aria-label={localize('Language', 'Язык')}>
      {(['ru', 'en'] as const).map(lang => (
        <button type="button" key={lang} lang={lang} aria-pressed={lang === current}
                onClick={() => selectLanguage(lang)}>{lang.toUpperCase()}</button>
      ))}
    </div>
  )
}
