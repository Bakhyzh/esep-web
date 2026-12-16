import { tr, language, localize } from '../lib/i18n'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { Logo } from '../components/Brand'
import { useAuth } from './useAuth'
import { demoRegistration, keycloak } from './oidc'

export function OidcLoginPage() {
  const { token, login, logoutReason } = useAuth()
  const { pathname, state } = useLocation()
  const register = demoRegistration && pathname === '/register'
  const redirected = useRef(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!register || token || redirected.current) return
    redirected.current = true
    void keycloak.register({ locale: language(), redirectUri: location.origin + '/oidc/callback' })
      .catch(() => setFailed(true))
  }, [register, token])

  if (token) return <Navigate to="/accounts" replace />
  return <main className="auth-page"><div className="card auth-card">
    <LanguageSwitch />
    <Link className="brand" to="/"><Logo />Esep</Link>
    {register ? <>
      <h1>{tr("Create your account")}</h1>
      {failed ? <p role="alert">{tr("Registration is unavailable. Please try again.")}</p>
        : <p role="status">{tr("Opening secure registration…")}</p>}
      <Link to="/login">{tr("Back to sign in")}</Link>
    </> : <>
      <h1>{tr("Sign in to ESEP")}</h1>
      <p>{tr("Use your ESEP identity to access your accounts.")}</p>
      {logoutReason === 'expired' && <p role="alert">{tr("Your session has expired. Please sign in again.")}</p>}
      <button onClick={() => {
        if (state?.from === '/admin') sessionStorage.setItem('esep.returnTo', 'admin')
        void login('', '').catch(() => setFailed(true))
      }}>{tr("Continue to sign in")}</button>
      {failed && <p role="alert">{tr('Cannot connect to sign in. Please try again.')}</p>}
      {demoRegistration && <p className="muted">{localize('Register with a separate username and test email. Confirm it in the built-in inbox in this tab.', 'Для регистрации укажите отдельно логин и вымышленную почту. Подтвердите адрес во встроенном ящике в этой вкладке.')}</p>}
      {demoRegistration ? <p>{tr("New to Esep?")} <Link to="/register">{tr("Create account")}</Link></p>
        : <p>{tr("For account activation, contact your ESEP operator.")}</p>}
      {keycloak.authenticated && <p>{tr("Your account may need identity verification.")}</p>}
    </>}
  </div></main>
}
