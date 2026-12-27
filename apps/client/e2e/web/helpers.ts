import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test'

export const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
export const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

export const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
export const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
export const alice = { name: `A${run}`, email: `a-${run}@example.test` }
export const bob = { name: `B${run}`, email: `b-${run}@example.test` }
export type User = { name: string; email: string }

export const call = async (request: APIRequestContext, method: string, path: string, data?: object, headers = {}) => {
  const response = await request.fetch(`${API}/${path}`, { method, data, headers })
  const body = await response.json()
  expect(body.code, `${method} ${path}: ${body.msg}`).toBe(200)
  return body.data
}

export const invite = async (request: APIRequestContext, user: User): Promise<string> =>
  (await call(request, 'POST', 'admin/invite', { email: user.email }, { 'x-admin-token': ADMIN })).code

export const apiLogin = async (request: APIRequestContext, user: User) => {
  const data = await call(request, 'POST', 'oauth/anyTenant/login', {
    account: user.email,
    password,
    clientId: `e2e-setup-${run}`
  })
  return { token: data.token as string }
}

export const befriend = async (request: APIRequestContext) => {
  const a = await apiLogin(request, alice)
  const b = await apiLogin(request, bob)
  const found = await call(request, 'GET', `im/user/friend/search?key=${encodeURIComponent(bob.email)}`, undefined, a)
  await call(request, 'POST', 'im/room/apply/apply', { targetUid: found[0].uid, msg: 'hi' }, a)
  const notices = await call(request, 'GET', 'im/room/notice/page?pageNo=1&pageSize=10&applyType=friend', undefined, b)
  await call(request, 'POST', 'im/room/apply/handler/apply', { applyId: notices.list[0].applyId, state: 1 }, b)
}

export const problems: string[] = []

export const openPage = async (browser: Browser, label: string): Promise<Page> => {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    console.log(`[${label}] ${message.type()}: ${message.text()}`)
    if (/Content Security Policy|CORS policy/.test(message.text())) problems.push(`${label}: ${message.text()}`)
  })
  page.on('pageerror', (error) => console.log(`[${label}] pageerror: ${error.message}`))
  await page.goto('/')
  return page
}

export const signUp = async (page: Page, user: User, code: string) => {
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

export const signIn = async (page: Page, user: User) => {
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)
}

// Kept-alive pages stay in the DOM, so only look at what is on screen.
export const onScreen = (page: Page, text: string, exact = false) =>
  page.getByText(text, { exact }).filter({ visible: true }).first()

export const openChat = async (page: Page, peer: User) => {
  await onScreen(page, peer.name, true).click()
  await expect(page).toHaveURL(/\/mobile\/chatRoom/)
}

export const sendText = async (page: Page, text: string) => {
  await page.locator('#message-input').click()
  await page.keyboard.type(text)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

export const sees = (page: Page, text: string) => expect(onScreen(page, text)).toBeVisible()

export const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })
export const visible = (page: Page, selector: string) => page.locator(selector).filter({ visible: true })
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
export const tab = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(name) }).click()

export const chooseFromPlusMenu = async (page: Page, option: string) => {
  await visible(page, 'button:has(use[href="#plus"])').first().click()
  await onScreen(page, option, true).click()
}
