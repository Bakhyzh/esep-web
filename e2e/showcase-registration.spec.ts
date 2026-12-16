import { randomBytes } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'

const edge = 'http://localhost:28081'
const issuer = 'http://localhost:28180'
const tokenEndpoint = issuer + '/realms/esep/protocol/openid-connect/token'
test.use({ trace: 'off', video: 'off', screenshot: 'off' })
test.afterEach(async ({ page }) => { await page.close() })

async function profile(page: Page, email: string) {
  const response = await page.waitForResponse(r => r.url() === edge + '/api/auth/me' && r.status() === 200)
  const me = await response.json()
  expect(me.id).toBeGreaterThan(0)
  expect(me.role).toBe('USER')
  expect(me.status).toBe('ACTIVE')
  expect(me.email).toBe(email)
  return me
}

async function logout(page: Page, email: string) {
  await page.getByRole('button', { name: 'Profile menu' }).click()
  await expect(page.locator('#profile-panel')).toContainText('Personal account · ID')
  await expect(page.locator('.profile-name')).toContainText('Dana')
  await expect(page.locator('.profile-email')).toHaveText(email)
  await expect(page.locator('#profile-panel')).not.toContainText('@demo.esep.invalid')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'I have an account' })).toBeVisible({ timeout: 15_000 })
}

test('separate username and email, private demo verification, fresh PKCE login and first account', async ({ page, baseURL }) => {
  test.skip(process.env.ESEP_DEMO_SIGNUP !== '1', 'Only the isolated localhost showcase has a test mailbox')
  expect(baseURL).toBe(edge)
  test.setTimeout(100_000)
  const username = 'demo' + randomBytes(8).toString('hex')
  const email = 'contact.' + randomBytes(6).toString('hex') + '@example.invalid'
  const password = randomBytes(24).toString('base64url') + '!9Aa'
  const issues: string[] = []
  const challenges = new Set<string>()
  const grants: Promise<boolean>[] = []
  const subjects = new Set<string>()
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
      if (typeof claims.sub !== 'string' || !claims.sub) return false
      subjects.add(claims.sub)
      const roles = claims.resource_access?.['esep-api']?.roles
      return claims.email_verified === true && claims.email === email &&
        claims.preferred_username === username && claims.azp === 'esep-platform-web' &&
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
  const login = page.locator('#username')
  const address = page.locator('#email')
  await expect(address).toBeVisible()
  await expect(address).toBeEditable()
  await expect(address).toHaveValue('')
  await login.fill(email)
  await address.fill('invalid-address')
  await page.locator('#firstName').fill('Dana')
  await page.locator('#lastName').fill('Demo')
  const valid = (input: HTMLInputElement) => input.checkValidity()
  expect(await login.evaluate(valid)).toBe(false)
  expect(await address.evaluate(valid)).toBe(false)
  await login.fill(username)
  await address.fill(email)
  await page.locator('#firstName').fill('Dana Test')
  await expect(address).toHaveValue(email)
  await page.locator('#firstName').fill('Dana')
  expect(await login.evaluate(valid)).toBe(true)
  expect(await address.evaluate(valid)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Verify demo email' })).toBeVisible({ timeout: 15_000 })
  const unrelated = await page.evaluate(async () => {
    const response = await fetch('http://localhost:28081/_demo/verification', {
      method: 'POST', body: '0'.repeat(64), credentials: 'omit', referrerPolicy: 'no-referrer',
    })
    return [response.status, (await response.text()).length]
  })
  expect(unrelated).toEqual([204, 0])
  const inbox = page.waitForResponse(r => r.url() === edge + '/_demo/verification')
  await page.getByRole('button', { name: 'Verify demo email' }).click()
  const verification = await inbox
  expect(verification.status()).toBe(200)
  await expect(page.locator('#password-new')).toBeVisible()
  const replay = await page.request.post(edge + '/_demo/verification', {
    data: verification.request().postDataBuffer()!,
    headers: { Origin: issuer },
  })
  expect(replay.status()).toBe(204)
  expect((await replay.body()).length).toBe(0)
  await page.locator('#password-new').fill(password)
  await page.locator('#password-confirm').fill(password)
  const first = profile(page, email)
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
  await logout(page, email)

  // Both login identifiers must resolve to the original subject, profile and first account.
  await page.setViewportSize({ width: 1280, height: 820 })
  for (const identifier of [username, email]) {
    await page.getByRole('link', { name: 'I have an account' }).click()
    await page.getByRole('button', { name: 'Continue to sign in' }).click()
    await expect(page.locator('#kc-form-login')).toBeVisible()
    expect(new URL(page.url()).origin).toBe(issuer)
    await page.locator('#username').fill(identifier)
    await page.locator('#password').fill(password)
    const next = profile(page, email)
    await page.locator('#kc-login').click()
    expect((await next).id).toBe(original.id)
    await expect(page.locator('.bank-card')).toHaveCount(1)
    await expect(page.locator('.bank-card')).toContainText('#' + account.id)
    await expect(page.locator('.bank-card')).toContainText('KZT')
    await expect(page.locator('#greeting')).toContainText('Dana')
    await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0)
    await logout(page, email)
  }
  expect(challenges.size).toBeGreaterThanOrEqual(3)
  expect(await Promise.all(grants)).toEqual([true, true, true])
  expect(subjects.size).toBe(1)
  expect(issues).toEqual([])
  console.log('Verified USER, distinct login and email, three PKCE sessions and the same KZT account')
})

test('Keycloak rejects an email in the username field even without browser validation (RU)', async ({ page, baseURL }) => {
  test.skip(process.env.ESEP_DEMO_SIGNUP !== '1', 'Requires the local showcase realm')
  expect(baseURL).toBe(edge)
  await page.goto('/')
  await page.getByRole('button', { name: 'RU', exact: true }).click()
  await page.goto('/#/register')
  await expect(page.locator('#kc-register-form')).toBeVisible({ timeout: 15_000 })
  expect(new URL(page.url()).origin).toBe(issuer)
  await expect(page.locator('html')).toHaveAttribute('lang', /^ru/)
  await expect(page.getByText(/Подтверждение придёт во встроенный тестовый ящик/)).toBeVisible()
  const suffix = randomBytes(6).toString('hex')
  const email = 'mail.' + suffix + '@example.invalid'
  await page.locator('#username').fill('login.' + suffix + '@example.invalid')
  await page.getByLabel('Электронная почта', { exact: false }).fill(email)
  await page.locator('#firstName').fill('Dana')
  await page.locator('#lastName').fill('Demo')
  // Exercise Keycloak's server-side profile validation independently of setCustomValidity.
  await page.locator('#kc-register-form').evaluate((form: HTMLFormElement) => form.submit())
  await expect(page.locator('#username')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByText(/Введите логин без @/)).toBeVisible()
  await expect(page.locator('#email')).toHaveValue(email)
  await page.setViewportSize({ width: 360, height: 800 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
