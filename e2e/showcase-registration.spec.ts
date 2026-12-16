import { randomBytes } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

const edge = 'http://localhost:28081'
const issuer = 'http://localhost:28180'
const tokenEndpoint = issuer + '/realms/esep/protocol/openid-connect/token'
test.use({ trace: 'off', video: 'off', screenshot: 'off' })
test.afterEach(async ({ page }) => { await page.close() })

async function profile(page: Page) {
  const response = await page.waitForResponse(r => r.url() === edge + '/api/auth/me' && r.status() === 200)
  const me = await response.json()
  expect(me.id).toBeGreaterThan(0)
  expect(me.role).toBe('USER')
  expect(me.status).toBe('ACTIVE')
  expect(me.email.endsWith('@demo.esep.invalid')).toBe(true)
  return me
}

async function logout(page: Page) {
  await page.getByRole('button', { name: 'Profile menu' }).click()
  await expect(page.locator('#profile-panel')).toContainText('Personal account · ID')
  await expect(page.locator('.profile-name')).toContainText('Dana')
  await expect(page.locator('.profile-email')).toHaveText('Demo inbox')
  await expect(page.locator('#profile-panel')).not.toContainText('@demo.esep.invalid')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'I have an account' })).toBeVisible({ timeout: 15_000 })
}

test('self-registration, real email verification, fresh PKCE login and first account', async ({ page, baseURL }) => {
  test.skip(process.env.ESEP_DEMO_SIGNUP !== '1', 'Only the isolated localhost showcase has a test mailbox')
  expect(baseURL).toBe(edge)
  test.setTimeout(100_000)
  const username = 'demo' + randomBytes(8).toString('hex')
  const password = randomBytes(24).toString('base64url') + '!9Aa'
  const issues: string[] = []
  const challenges = new Set<string>()
  const grants: Promise<boolean>[] = []
  page.on('pageerror', e => issues.push(e.name))
  page.on('request', req => {
    const url = new URL(req.url())
    if (url.origin !== issuer || !url.pathname.includes('/protocol/openid-connect/')) return
    const q = url.searchParams
    if (q.get('client_id') === 'esep-platform-web' && q.get('response_type') === 'code' &&
        q.get('code_challenge_method') === 'S256' && q.get('redirect_uri') === edge + '/oidc/callback' &&
        q.get('code_challenge') && !q.get('prompt')) challenges.add(q.get('code_challenge')!)
  })
  page.on('response', response => {
    if (response.url() !== tokenEndpoint || response.request().method() !== 'POST') return
    grants.push((async () => {
      const body = new URLSearchParams(response.request().postData() ?? '')
      if (body.get('grant_type') !== 'authorization_code' || !body.get('code_verifier') || !response.ok()) return false
      const payload = (await response.json()).access_token.split('.')[1]
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
      const roles = claims.resource_access?.['esep-api']?.roles
      return claims.email_verified === true && claims.azp === 'esep-platform-web' &&
        roles?.length === 1 && roles[0] === 'USER'
    })().catch(() => false))
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/register')
  await expect(page.locator('#kc-register-form')).toBeVisible({ timeout: 15_000 })
  expect(new URL(page.url()).origin).toBe(issuer)
  await expect(page.locator('html')).toHaveAttribute('lang', /^en/)
  await expect(page.getByText(/will arrive in the built-in test inbox/)).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await expect(page.locator('#email')).toHaveAttribute('readonly', '')
  await page.locator('#username').fill(username)
  await page.locator('#firstName').fill('Dana')
  await page.locator('#lastName').fill('Demo')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  const inbox = page.waitForResponse(r => r.url() === edge + '/_demo/verification')
  await page.getByRole('button', { name: 'Verify demo email' }).click()
  expect((await inbox).status()).toBe(200)
  await page.locator('#password-new').fill(password)
  await page.locator('#password-confirm').fill(password)
  const first = profile(page)
  await page.locator('#kc-submit').click()
  const original = await first
  await expect(page.getByText('No accounts yet', { exact: true })).toBeVisible({ timeout: 35_000 })
  const created = page.waitForResponse(r => r.url() === edge + '/api/accounts' && r.request().method() === 'POST')
  await page.getByRole('button', { name: 'Open account', exact: true }).click()
  const response = await created
  expect(response.status()).toBe(201)
  const account = await response.json()
  expect(account.id).toBeGreaterThan(0)
  expect(account).toMatchObject({ userId: original.id, currency: 'KZT', status: 'ACTIVE', type: 'USER', balance: '0.0000' })
  await expect(page.locator('.bank-card')).toHaveCount(1)
  await expect(page.locator('.bank-card').first()).toContainText('#' + account.id)
  await logout(page)

  // Force a second interactive login. No admin, SQL, fixture grants or mocked requests.
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.getByRole('link', { name: 'I have an account' }).click()
  await page.getByRole('button', { name: 'Continue to sign in' }).click()
  await expect(page.locator('#kc-form-login')).toBeVisible()
  expect(new URL(page.url()).origin).toBe(issuer)
  await page.locator('#username').fill(username)
  await page.locator('#password').fill(password)
  const second = profile(page)
  await page.locator('#kc-login').click()
  const current = await second
  expect(current.id).toBe(original.id)
  expect(current.email === original.email).toBe(true)
  await expect(page.locator('.bank-card')).toHaveCount(1)
  await expect(page.locator('.bank-card')).toContainText('#' + account.id)
  await expect(page.locator('.bank-card')).toContainText('KZT')
  await expect(page.locator('#greeting')).toContainText('Dana')
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0)
  expect(challenges.size).toBeGreaterThanOrEqual(2)
  expect(await Promise.all(grants)).toEqual([true, true])
  expect(issues).toEqual([])
  console.log('Verified USER, two PKCE sessions, profile #' + current.id + ', first account #' + account.id)
  await logout(page)
})
