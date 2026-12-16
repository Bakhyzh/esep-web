import { randomUUID } from 'node:crypto'
import { test, expect, type Browser, type Page } from '@playwright/test'
import type { Account, Operation, Transaction } from '../src/api/types.ts'

// Independent check of Ledger's fixed-scale response without rounding through a float.
function toUnits(amount: string) {
  expect(amount).toMatch(/^\d+\.\d{4}$/)
  return BigInt(amount.replace('.', ''))
}

// Explicitly opt in. This test posts synthetic money on the loopback showcase only.
const edge = 'http://localhost:28081'
const issuer = 'http://localhost:28180'
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
test.use({ trace: 'off', screenshot: 'off', video: 'off' })

async function session(browser: Browser, name: 'alice' | 'bob' | 'operator') {
  const page = await browser.newPage({ baseURL: edge, reducedMotion: 'reduce', viewport: { width: 390, height: 844 } })
  const admin = name === 'operator'
  await page.goto('/')
  if (admin) {
    await button(page, 'RU').click()
    await page.reload()
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru')
  }
  await page.goto(admin ? '/#/admin' : '/#/login')
  await button(page, admin ? 'Перейти ко входу' : 'Continue to sign in').click()
  await page.locator('#kc-form-login').waitFor()
  const url = new URL(page.url())
  expect(url.origin).toBe(issuer)
  expect(url.searchParams.get('ui_locales')).toBe(admin ? 'ru' : 'en')
  expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  await page.locator('#username').fill(name)
  await page.locator('#password').fill(process.env['ESEP_SHOWCASE_' + name.toUpperCase()]!)
  let authorization = ''
  page.on('request', req => {
    if (req.url().startsWith(edge + '/api/') && req.headers().authorization) authorization = req.headers().authorization
  })
  await page.locator('#kc-login').click()
  await page.locator('.app-header').waitFor({ timeout: 35_000 })
  const api = async (path: string, body?: object, key?: string) => fetch(edge + '/api/' + path, {
    method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { authorization, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: body && JSON.stringify(body),
  })
  async function accounts(): Promise<Account[]> {
    const r = await api('accounts')
    expect(r.status).toBe(200)
    return r.json()
  }
  async function kzt() {
    const selected = (await accounts()).filter(a => a.currency === 'KZT' && a.status === 'ACTIVE' && a.type === 'USER')
    expect(selected.length).toBe(1)
    return selected[0]
  }
  async function history(id: number) {
    const entries: Operation[] = (await (await api('transactions?size=20')).json()).content
    return entries.filter(op => op.transactionId === id)
  }
  return { page, api, accounts, kzt, history }
}

async function details(page: Page, id: number) {
  await page.getByRole('button', { name: 'Transaction details #' + id, exact: true }).first().click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toContainText('Completed')
  await expect(sheet).toContainText('#' + id)
  await expect(sheet).toContainText('KZT')
  await page.keyboard.press('Escape')
}

test('ADMIN funds Alice once despite lost response, Alice sends part to Bob', async ({ browser, baseURL }) => {
  test.skip(process.env.ESEP_SHOWCASE_MONEY !== '1', 'Requires explicit local demo funding')
  test.setTimeout(150_000)
  expect(baseURL).toBe(edge)
  try {
    const alice = await session(browser, 'alice')
    const bob = await session(browser, 'bob')
    const source = await alice.kzt()
    const target = await bob.kzt()
    const deposit = { accountId: source.id, amount: '1000.0000' }
    const a = alice.page
    await expect(a.locator('.nav a[href="#/admin"]')).toHaveCount(0)
    await a.goto('/#/admin')
    await expect(a.getByRole('alert')).toContainText('permission')
    await expect(a.locator('.admin-page')).toHaveCount(0)
    expect((await alice.api('deposits', deposit, randomUUID())).status).toBe(403)
    const operator = await session(browser, 'operator')
    const p = operator.page
    const wallet = await operator.accounts()
    await expect(p.locator('h1')).toHaveText('Администрирование')
    await expect(p.getByRole('link', { name: 'Личный кошелёк' })).toBeVisible()
    await p.getByLabel('ID счёта получателя').fill(String(source.id))
    await button(p, 'Проверить счёт').click()
    await p.getByLabel('Сумма, KZT').fill('1000,0000')
    await button(p, 'Проверить пополнение').click()
    await expect(p.locator('.summary')).toContainText('#' + source.id + ' · KZT')
    let posts = 0
    let key = ''
    let id = 0
    await p.route(edge + '/api/deposits', async route => {
      posts++
      expect(route.request().postDataJSON()).toEqual(deposit)
      key = route.request().headers()['idempotency-key']
      const response = await route.fetch()
      expect(response.status()).toBe(201)
      id = (await response.json()).id
      console.log('Committed deposit #' + id)
      await route.abort('connectionreset')
    })
    await button(p, 'Подтвердить пополнение').dblclick()
    await expect(p.getByText(/Результат неизвестен/)).toBeVisible()
    await p.reload()
    const lookup = p.waitForResponse(r => r.url() === edge + '/api/transactions/by-key' && r.ok())
    await button(p, 'Проверить статус').click()
    expect((await lookup).request().headers()['idempotency-key'] === key && !!key).toBe(true)
    await expect(p.getByText('ID операции #' + id)).toBeVisible()
    expect(posts).toBe(1)
    const repeat = await operator.api('deposits', deposit, key)
    expect(repeat.status).toBe(200)
    expect(repeat.headers.get('Idempotent-Replayed')).toBe('true')
    expect((await repeat.json()).id).toBe(id)
    const mismatch = await operator.api('deposits', { ...deposit, amount: '1000.0001' }, key)
    expect(mismatch.status).toBe(422)
    expect((await mismatch.json()).code).toBe('IDEMPOTENCY_KEY_REUSED')
    expect((await alice.api('transactions/by-key', undefined, key)).status).toBe(204)
    expect(await operator.accounts()).toEqual(wallet)
    expect(toUnits((await alice.kzt()).balance)).toBe(toUnits(source.balance) + toUnits(deposit.amount))
    expect(await alice.history(id)).toMatchObject([{ type: 'DEPOSIT', direction: 'CREDIT', amount: deposit.amount }])
    expect((await bob.api('transactions/' + id)).status).toBe(404)
    console.log('Verified deposit replay, isolation, balances and single credit')
    await a.locator('.nav a[href="#/accounts"]').click()
    await details(a, id)
    const card = a.locator('.bank-card').filter({ hasText: 'Account #' + source.id }).first()
    await card.locator('.card-front').click()
    await card.getByRole('button', { name: 'Transfer', exact: true }).click()
    const next = button(a, 'Continue')
    await expect(a.locator('.source-list input:checked')).toHaveValue(String(source.id))
    await next.click()
    await a.getByLabel('To account number').fill(String(target.id))
    await next.click()
    const amount = '125.4321'
    await a.getByLabel('Amount, KZT').fill(amount)
    await next.click()
    await expect(a.locator('dialog .summary')).toContainText('KZT · #' + source.id)
    const sent = a.waitForResponse(r => r.url() === edge + '/api/transfers' && r.status() === 201)
    await button(a, 'Send').click()
    const tx: Transaction = await (await sent).json()
    console.log('Committed transfer #' + tx.id)
    await button(a, 'Done').click()
    const after = await alice.kzt()
    const received = await bob.kzt()
    expect(toUnits(after.balance)).toBe(toUnits(source.balance) + toUnits(deposit.amount) - toUnits(amount))
    expect(toUnits(received.balance)).toBe(toUnits(target.balance) + toUnits(amount))
    expect(await alice.history(tx.id)).toMatchObject([{ direction: 'DEBIT', amount }])
    expect(await bob.history(tx.id)).toMatchObject([{ direction: 'CREDIT', amount }])
    await expect(a.locator('.hero-amount')).toContainText(after.balance.split('.')[1])
    await a.locator('.nav a[href="#/history"]').click()
    await details(a, id)
    await details(a, tx.id)
    await bob.page.locator('.nav a[href="#/history"]').click()
    await details(bob.page, tx.id)
    for (const page of [a, bob.page]) {
      await expect(async () => {
        await button(page, 'Notifications').click()
        try { await expect(page.locator('.notifications')).toContainText(amount, { timeout: 1200 }) }
        finally { await button(page, 'Notifications').click() }
      }).toPass({ timeout: 20_000 })
    }
    await a.locator('.nav a[href="#/analytics"]').click()
    await expect(a.locator('.stat').first()).toContainText('Spent')
    await expect(a.locator('.operation-link').first()).toBeVisible()
    await a.locator('.operation-link').first().click()
    await expect(a.locator('dialog .summary')).toContainText('Completed')
    console.log('Verified both histories, notifications and analytics. KZT balances',
      source.balance, '→', after.balance, target.balance, '→', received.balance)
  } finally {
    for (const context of browser.contexts()) await context.close()
  }
})
