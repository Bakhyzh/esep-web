import { LanguageSwitch } from '../components/LanguageSwitch'
import { tr, localize } from '../lib/i18n'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { Alert } from '../components/Alert'
import { Logo, Stairs } from '../components/Brand'
import { Field } from '../components/Field'
import { errorMessage } from '../lib/errors'

export function LoginPage() {
  const { token, login, logoutReason } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { from?: string; registered?: string } | null
  const [email, setEmail] = useState(state?.registered ?? '')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  if (token) {
    return <Navigate to={state?.from ?? '/accounts'} replace />
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await login(email, password)
      navigate(state?.from ?? '/accounts', { replace: true })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const fieldErrors = error instanceof ApiError ? error.fieldErrors : {}
  return (
    <div className="auth-page with-decor">
      <div className="card auth-card">
        <LanguageSwitch />
        <div className="brand"><Logo />Esep</div>
        <h1>{tr("Sign in")}</h1>
        {logoutReason === 'expired' && <Alert kind="info">{tr("Your session has expired. Please sign in again.")}</Alert>}
        {state?.registered && <Alert kind="success">{tr("Account created. You can sign in now.")}</Alert>}
        {error !== null && <Alert kind="error">{errorMessage(error)}</Alert>}
        <form onSubmit={submit} noValidate>
          <Field label={tr("Email")} error={fieldErrors.email ? localize('Check the email address', 'Проверьте адрес почты') : undefined}>
            <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          </Field>
          <Field label={tr("Password")} error={(fieldErrors.password ? localize('Check the password', 'Проверьте пароль') : undefined)}>
            <input type="password" autoComplete="current-password" required value={password}
                   onChange={e => setPassword(e.target.value)} />
          </Field>
          <button type="submit" disabled={busy || !email || !password}>{busy ? tr("Signing in…") : tr("Sign in")}</button>
        </form>
        <p className="secondary">{tr("No account yet?")} <Link to="/register">{tr("Create one")}</Link></p>
      </div>
      <aside className="auth-aside" aria-hidden="true">
        <p className="tagline">{tr("Wallets and transfers")}<span>{tr("on a double-entry ledger, with spending analytics.")}</span></p>
        <Stairs />
      </aside>
    </div>
  )
}
