import { type APIRequestContext, type Browser, devices, expect, type Page, test } from '@playwright/test'

/**
 * Wide window (1366x768): the web-only /web/split view shows the real chat list on the left and the open chat on
 * the right. Phone routes are covered by dm.spec.ts. Setup mirrors dm.spec.ts; nothing here is faked in the UI.
 */
test.use({
  ...devices['Desktop Chrome'],
  viewport: { width: 1366, height: 768 },
  isMobile: false,
  hasTouch: false
})

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''
const run = Date.now().toString(36).slice(-5)
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const alice = { name: `DA${run}`, email: `da-${run}@example.test` }
const bob = { name: `DB${run}`, email: `db-${run}@example.test` }
type User = typeof alice

const call = async (request: APIRequestContext, method: string, path: string, data?: object, headers = {}) => {
  const response = await request.fetch(`${API}/${path}`, { method, data, headers })
  const body = await response.json()
  expect(body.code, `${method} ${path}: ${body.msg}`).toBe(200)
  return body.data
}

const invite = async (request: APIRequestContext, user: User): Promise<string> =>
  (await call(request, 'POST', 'admin/invite', { email: user.email }, { 'x-admin-token': ADMIN })).code

const apiLogin = async (request: APIRequestContext, user: User) => ({
  token: (await call(request, 'POST', 'oauth/anyTenant/login', { account: user.email, password, clientId: `desk-${run}` }))
    .token as string
})

const befriend = async (request: APIRequestContext) => {
  const a = await apiLogin(request, alice)
  const b = await apiLogin(request, bob)
  const found = await call(request, 'GET', `im/user/friend/search?key=${encodeURIComponent(bob.email)}`, undefined, a)
  await call(request, 'POST', 'im/room/apply/apply', { targetUid: found[0].uid, msg: 'hi' }, a)
  const notices = await call(request, 'GET', 'im/room/notice/page?pageNo=1&pageSize=10&applyType=friend', undefined, b)
  await call(request, 'POST', 'im/room/apply/handler/apply', { applyId: notices.list[0].applyId, state: 1 }, b)
}

const problems: string[] = []

const openPage = async (browser: Browser, label: string): Promise<Page> => {
  const context = await browser.newContext({
    ...devices['Desktop Chrome'],
    viewport: { width: 1366, height: 768 },
    isMobile: false,
    hasTouch: false
  })
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    if (/Content Security Policy|CORS policy|Maximum update depth|Vue warn/.test(message.text())) {
      problems.push(`${label}: ${message.text()}`)
    }
  })
  page.on('pageerror', (error) => problems.push(`${label} pageerror: ${error.message}`))
  await page.goto('/')
  return page
}

const signUp = async (page: Page, user: User, code: string) => {
  await page.getByText('Register', { exact: true }).first().click()
  await page.getByPlaceholder('Nickname').fill(user.name)
  await page.getByPlaceholder('Password', { exact: true }).fill(password)
  await page.getByPlaceholder('Confirm Password').fill(password)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Email', { exact: true }).fill(user.email)
  await page.getByPlaceholder('Enter email verification code').fill(code)
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByPlaceholder('Enter QuantChat account')).toBeVisible()
}

const signIn = async (page: Page, user: User) => {
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  // The web build sends a wide window from /mobile/message to the split view; wait for it here.
  await page.waitForURL(/\/web\/split\/message/)
}

const visibleText = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first()

test('wide window: list and chat side by side, two-way DM, reload and back', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const hello = `desk hello ${run}`
  const reply = `desk reply ${run}`

  const a = await openPage(browser, 'alice')
  const b = await openPage(browser, 'bob')
  await signUp(a, alice, await invite(request, alice))
  await signUp(b, bob, await invite(request, bob))
  await befriend(request)
  await signIn(a, alice)
  await signIn(b, bob)

  // Login alone must land both users in the split view (no direct navigation).
  await expect(a.locator('.web-split')).toBeVisible()
  await expect(a.locator('.web-split__list')).toContainText(bob.name)
  await expect(a.locator('.web-split__list')).toHaveCount(1)

  // Opening a chat from the list fills the right pane, not a full screen.
  await a.locator('.web-split__list').getByText(bob.name, { exact: true }).first().click()
  // The chat route now carries the stable room key: /web/split/chatRoom/room/<roomId>
  await expect(a).toHaveURL(/\/web\/split\/chatRoom\/room\/\d+$/)
  await expect(a.locator('.web-split__chat')).toBeVisible()
  await a.locator('#message-input').click()
  await a.keyboard.type(hello)
  await a.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(visibleText(a, hello)).toBeVisible()

  await expect(b.locator('.web-split__list')).toContainText(hello)
  await b.locator('.web-split__list').getByText(alice.name, { exact: true }).first().click()
  await b.locator('#message-input').click()
  await b.keyboard.type(reply)
  await b.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(visibleText(a, reply)).toBeVisible()

  // Reload keeps the open chat on the same URL.
  const url = a.url()
  await a.reload()
  await expect(a).toHaveURL(url)
  await expect(visibleText(a, reply)).toBeVisible()

  // Back returns to the empty right pane, not to a phone screen.
  await a.goBack()
  await expect(a).toHaveURL(/\/web\/split\/message/)
  await expect(a.locator('.web-split__chat')).toContainText('Choose a conversation')

  expect(problems).toEqual([])
})

test('reload with a room id the user does not belong to leaves the right pane empty', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const solo = { name: `DN${run}`, email: `dn-${run}@example.test` }
  const page = await openPage(browser, 'solo')
  await signUp(page, solo, await invite(request, solo))
  await signIn(page, solo)
  // A room id that exists for no session of this user (fixed non-member value; the server refuses to list it).
  await page.goto('/web/split/chatRoom/room/999999999')
  await expect(page.locator('.web-split')).toBeVisible()
  await expect(page.locator('.web-split__chat')).toContainText('Choose a conversation')
  await expect(page.locator('#message-input')).toHaveCount(0)
  expect(problems).toEqual([])
})
