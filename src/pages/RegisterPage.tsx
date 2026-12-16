import { LanguageSwitch } from '../components/LanguageSwitch'
import { tr, localize } from '../lib/i18n'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError } from '../api/client'
import { authApi } from '../api/esep'
import { Alert } from '../components/Alert'
import { Logo } from '../components/Brand'
import { Field } from '../components/Field'
import { errorMessage } from '../lib/errors'

export function RegisterPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  const localErrors: Record<string, string> = {}
  if (password && password.length < 8) localErrors.password = tr("At least 8 characters")
  if (confirm && confirm !== password) localErrors.confirm = tr("Passwords do not match")

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await authApi.register(email, password)
      navigate('/login', { replace: true, state: { registered: email.trim().toLowerCase() } })
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const serverErrors = error instanceof ApiError ? error.fieldErrors : {}
  const canSubmit = email && password.length >= 8 && confirm === password && !busy
  return (
    <div className="auth-page">
      <div className="card auth-card">
        <LanguageSwitch />
        <div className="brand"><Logo />Esep</div>
        <h1>{tr("Create an account")}</h1>
        {error !== null && <Alert kind="error">{errorMessage(error)}</Alert>}
        <form onSubmit={submit} noValidate>
          <Field label={tr("Email")} error={serverErrors.email ? localize('Check the email address', 'Проверьте адрес почты') : undefined}>
            <input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />
          </Field>
          <Field label={tr("Password")} error={localErrors.password ?? (serverErrors.password ? localize('Check the password', 'Проверьте пароль') : undefined)} hint={tr("8 to 72 characters")}>
            <input type="password" autoComplete="new-password" required value={password}
                   onChange={e => setPassword(e.target.value)} />
          </Field>
          <Field label={tr("Repeat password")} error={localErrors.confirm}>
            <input type="password" autoComplete="new-password" required value={confirm}
                   onChange={e => setConfirm(e.target.value)} />
          </Field>
          <button type="submit" disabled={!canSubmit}>{busy ? tr("Creating…") : tr("Create account")}</button>
        </form>
        <p className="secondary">{tr("Already registered?")} <Link to="/login">{tr("Sign in")}</Link></p>
      </div>
    </div>
  )
}
