import { test, expect } from '@playwright/test'

test.use({ trace: 'off', screenshot: 'off', video: 'off' })
test.afterEach(async ({ page }) => { await page.close() })

test('isolated showcase navigation, amount validation and responsive views', async ({ page, baseURL }) => {
  test.skip(!process.env.ESEP_SHOWCASE_LOGIN, 'Requires dedicated showcase identities')
  expect(baseURL).toBe('http://localhost:28081')
  const issues: string[] = []
  page.on('pageerror', e => issues.push(e.name))
  async function inspect(name: string) {
    await page.waitForTimeout(400)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    if (process.env.ESEP_VIEW_DIR) {
      await page.screenshot({ path: process.env.ESEP_VIEW_DIR + '/' + name + '.png' })
    }
  }
  await page.goto('/')
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible()
  await inspect('landing')
  await page.setViewportSize({ width: 390, height: 844 })
  await inspect('landing-mobile')
  await page.goto('/#/login')
  await expect(page.getByRole('link', { name: 'Create account' })).toBeVisible()
  await inspect('sign-in')
  await page.getByRole('button', { name: 'Continue to sign in' }).click()
  await expect(page).toHaveURL(url => url.origin === 'http://localhost:28180')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  const request = new URL(page.url()).searchParams
  expect(request.get('response_type')).toBe('code')
  expect(request.get('code_challenge_method')).toBe('S256')
  expect(Boolean(request.get('code_challenge'))).toBe(true)
  await expect(page.locator('#kc-registration a')).toHaveText('Create account')
  await page.locator('#username').fill('alice')
  await page.locator('#password').fill(process.env.ESEP_SHOWCASE_LOGIN!)
  const alice = page.waitForResponse(r => r.url() === baseURL + '/api/auth/me' && r.ok())
  await page.locator('#kc-login').click()
  const profile = await (await alice).json()
  expect(profile.email).toBe('alice@example.invalid')
  expect(profile.role).toBe('USER')
  await expect(page.locator('.hero-amount')).toBeVisible({ timeout: 25_000 })
  await expect(page.locator('.bank-card').first()).toBeVisible()
  await inspect('accounts-mobile')
  await page.setViewportSize({ width: 1280, height: 800 })
  await inspect('accounts')
  await page.getByRole('link', { name: 'Transfer', exact: true }).first().click()
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel('To account number').fill('9007199254740993')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByText('Enter the recipient account number')).toBeVisible()
  await page.getByLabel('To account number').fill('6')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await page.getByLabel(/Amount, /).fill('0.00001')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.getByText(/Use digits with up to 4 decimals/)).toBeVisible()
  await page.getByLabel(/Amount, /).fill('999999999999999.9999')
  await page.getByRole('button', { name: 'Continue', exact: true }).click()
  await expect(page.locator('.confirm-amount strong')).toContainText('9999')
  await page.setViewportSize({ width: 360, height: 800 })
  await inspect('confirm-mobile')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const label of ['History', 'Analytics']) {
    await page.getByRole('link', { name: label, exact: true }).first().click()
    await expect(page.locator('h1')).toContainText(new RegExp(label, 'i'))
    if (label === 'History') {
      for (const [direction, word] of [['incoming', 'from'], ['outgoing', 'to']]) {
        const row = page.getByRole('row').filter({ hasText: 'Transfer · ' + direction }).first()
        const peer = row.locator('td').nth(3)
        await expect(peer).toBeVisible()
        expect(await peer.evaluate(cell => getComputedStyle(cell, '::before').content)).toContain(word)
      }
    } else {
      const spent = page.locator('.stat').filter({ hasText: 'Spent' })
      await expect(spent.locator('.value')).toContainText(/[0-9]/)
      await expect(page.getByRole('alert')).toHaveCount(0)
    }
    await inspect(label + '-mobile')
  }
  expect(issues).toEqual([])
})
