import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const user = { name: `C${run}`, email: `c-${run}@example.test` }
const peer = { name: `P${run}`, email: `p-${run}@example.test` }

const call = async (request: APIRequestContext, method: string, path: string, data?: object, headers = {}) => {
  const response = await request.fetch(`${API}/${path}`, { method, data, headers })
  const body = await response.json()
  expect(body.code, `${method} ${path}: ${body.msg}`).toBe(200)
  return body.data
}

const invite = async (request: APIRequestContext, email: string): Promise<string> =>
  (await call(request, 'POST', 'admin/invite', { email }, { 'x-admin-token': ADMIN })).code

const apiLogin = async (request: APIRequestContext, email: string) => {
  const data = await call(request, 'POST', 'oauth/anyTenant/login', {
    account: email,
    password,
    clientId: `e2e-setup-${run}`
  })
  return { token: data.token as string }
}

// Same friendship setup as dm.spec.ts (befriend). The contact list must have a real friend
// so the status line renders; the UI under test starts only after this.
const befriend = async (request: APIRequestContext) => {
  const a = await apiLogin(request, user.email)
  const b = await apiLogin(request, peer.email)
  const found = await call(request, 'GET', `im/user/friend/search?key=${encodeURIComponent(peer.email)}`, undefined, a)
  await call(request, 'POST', 'im/room/apply/apply', { targetUid: found[0].uid, msg: 'hi' }, a)
  const notices = await call(request, 'GET', 'im/room/notice/page?pageNo=1&pageSize=10&applyType=friend', undefined, b)
  await call(request, 'POST', 'im/room/apply/handler/apply', { applyId: notices.list[0].applyId, state: 1 }, b)
}

const signUp = async (page: Page, email: string, name: string, code: string) => {
  await page.goto('/')
  await page.getByText('Register', { exact: true }).first().click()
  await page.getByPlaceholder('Nickname').fill(name)
  await page.getByPlaceholder('Password', { exact: true }).fill(password)
  await page.getByPlaceholder('Confirm Password').fill(password)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Email', { exact: true }).fill(email)
  await page.getByPlaceholder('Enter email verification code').fill(code)
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByPlaceholder('Enter QuantChat account')).toBeVisible()
}

const signIn = async (page: Page) => {
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)
}

// Kept-alive pages stay in the DOM, so only look at what is on screen.
const onScreen = (page: Page, text: string, exact = false) =>
  page.getByText(text, { exact }).filter({ visible: true }).first()

test('the Contacts request row is labelled for what it opens and leads to the request tabs', async ({ browser, request }) => {
  const peerPage = await (await browser.newContext()).newPage()
  await signUp(peerPage, peer.email, peer.name, await invite(request, peer.email))
  await signUp(await (await browser.newContext()).newPage(), user.email, user.name, await invite(request, user.email))
  await befriend(request)

  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/')
  await signIn(page)

  await page.getByText('Contacts', { exact: true }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/friends$/)

  // Populated status line: the friend row shows a real Online or Offline state. The status is text next to
  // a badge dot inside the row's detail line, so match the row's detail text rather than an exact-only node.
  const friendRow = page.locator('.item-box').filter({ hasText: peer.name }).filter({ visible: true }).first()
  await expect(friendRow).toBeVisible()
  await expect(friendRow).toContainText(/Online|Offline/)

  // The title and the request row are labelled for what they open.
  await expect(onScreen(page, 'Friend and group requests', true)).toBeVisible()
  await expect(onScreen(page, 'My Chat', true)).toBeHidden()

  // No literal brackets around the populated status line.
  const status = page.getByText(/^(Online|Offline)$/).filter({ visible: true }).first()
  await expect(status.locator('xpath=..')).not.toContainText('[')

  // Role-based click on the request row; it opens the request tabs.
  const row = page.getByRole('button', { name: 'Friend and group requests', exact: true }).filter({ visible: true })
  await expect(row).toHaveCount(1)
  await expect(row).toBeEnabled()
  const box = await row.boundingBox()
  expect(box && box.height >= 44 && box.width >= 44, 'request row is at least 44x44 px').toBe(true)
  await row.click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/myMessages/)
  await expect(onScreen(page, 'Friend Messages', true)).toBeVisible()
  await expect(onScreen(page, 'Group Messages', true)).toBeVisible()

  await context.close()
})
