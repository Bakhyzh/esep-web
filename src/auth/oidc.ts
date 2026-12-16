import Keycloak from 'keycloak-js'

export const oidcEnabled = import.meta.env.VITE_AUTH_MODE === 'keycloak'
// Only the private loopback distribution has a demo inbox and self-registration enabled.
export const demoRegistration = oidcEnabled && import.meta.env.VITE_DEMO_REGISTRATION === 'true' &&
  location.origin === 'http://localhost:28081' && import.meta.env.VITE_OIDC_URL === 'http://localhost:28180' &&
  import.meta.env.VITE_OIDC_CLIENT_ID === 'esep-platform-web'

export const keycloak = new Keycloak({
  url: import.meta.env.VITE_OIDC_URL ?? 'http://localhost:8180',
  realm: import.meta.env.VITE_OIDC_REALM ?? 'esep',
  clientId: import.meta.env.VITE_OIDC_CLIENT_ID ?? 'esep-web',
})

export async function initializeOidc() {
  // Remove credentials left by the legacy client, never copy them to an OIDC session.
  try { localStorage.removeItem('esep.accessToken') } catch { /* Storage may be disabled. */ }
  const publicEntry = !location.hash || location.hash === '#/' || (demoRegistration && location.hash === '#/register')
  await keycloak.init({
    // A cold visit to the public landing page must not bounce through the sign-in callback.
    onLoad: location.pathname === '/' && publicEntry ? undefined : 'check-sso',
    flow: 'standard', pkceMethod: 'S256', responseMode: 'query',
    redirectUri: `${location.origin}/oidc/callback`, checkLoginIframe: false,
  })
  if (location.pathname === '/oidc/callback') {
    history.replaceState(null, '', `/${keycloak.authenticated ? '#/accounts' : '#/login'}`)
  }
}
