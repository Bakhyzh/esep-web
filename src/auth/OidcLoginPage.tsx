import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { Logo } from '../components/Brand'
import { useAuth } from './useAuth'
import { demoRegistration, keycloak } from './oidc'

export function OidcLoginPage() {
  const { token, login } = useAuth()
  const { pathname } = useLocation()
  const register = demoRegistration && pathname === '/register'
  const redirected = useRef(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!register || token || redirected.current) return
    redirected.current = true
    void keycloak.register({ redirectUri: location.origin + '/oidc/callback' })
      .catch(() => setFailed(true))
  }, [register, token])

  if (token) return <Navigate to="/accounts" replace />
  return <main className="auth-page"><div className="card auth-card">
    <Link className="brand" to="/"><Logo />Esep</Link>
    {register ? <>
      <h1>Create your account</h1>
      {failed ? <p role="alert">Registration is unavailable. Please try again.</p>
        : <p role="status">Opening secure registration…</p>}
      <Link to="/login">Back to sign in</Link>
    </> : <>
      <h1>Sign in to ESEP</h1>
      <p>Use your ESEP identity to access your accounts.</p>
      <button onClick={() => { void login('', '') }}>Continue to sign in</button>
      {demoRegistration ? <p>New to Esep? <Link to="/register">Create account</Link></p>
        : <p>For account activation, contact your ESEP operator.</p>}
      {keycloak.authenticated && <p>Your account may need identity verification.</p>}
    </>}
  </div></main>
}
