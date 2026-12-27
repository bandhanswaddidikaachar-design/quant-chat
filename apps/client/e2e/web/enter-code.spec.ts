import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test'
import jsQR from 'jsqr'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const owner = { name: `O${run}`, email: `o-${run}@example.test` }
const dan = { name: `D${run}`, email: `d-${run}@example.test` }
const erin = { name: `E${run}`, email: `e-${run}@example.test` }
const frank = { name: `F${run}`, email: `f-${run}@example.test` }
type User = typeof owner

const call = async (request: APIRequestContext, method: string, path: string, data?: object, headers = {}) => {
  const response = await request.fetch(`${API}/${path}`, { method, data, headers })
  const body = await response.json()
  expect(body.code, `${method} ${path}: ${body.msg}`).toBe(200)
  return body.data
}

const invite = async (request: APIRequestContext, user: User): Promise<string> =>
  (await call(request, 'POST', 'admin/invite', { email: user.email }, { 'x-admin-token': ADMIN })).code

const apiLogin = async (request: APIRequestContext, user: User) => {
  const data = await call(request, 'POST', 'oauth/anyTenant/login', {
    account: user.email,
    password,
    clientId: `e2e-setup-${run}`
  })
  return { token: data.token as string }
}

// Fixture setup only: friendships that the owner's group needs. Every later step is driven through the UI.
const befriend = async (request: APIRequestContext, from: User, to: User) => {
  const a = await apiLogin(request, from)
  const b = await apiLogin(request, to)
  const found = await call(request, 'GET', `im/user/friend/search?key=${encodeURIComponent(to.email)}`, undefined, a)
  await call(request, 'POST', 'im/room/apply/apply', { targetUid: found[0].uid, msg: 'hi' }, a)
  const notices = await call(request, 'GET', 'im/room/notice/page?pageNo=1&pageSize=10&applyType=friend', undefined, b)
  await call(request, 'POST', 'im/room/apply/handler/apply', { applyId: notices.list[0].applyId, state: 1 }, b)
}

const problems: string[] = []

const openPage = async (browser: Browser, label: string): Promise<Page> => {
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
  await expect(page).toHaveURL(/\/mobile\/message/)
}

// Kept-alive pages stay in the DOM, so only look at what is on screen.
const onScreen = (page: Page, text: string, exact = false) =>
  page.getByText(text, { exact }).filter({ visible: true }).first()

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()

const chooseFromPlusMenu = async (page: Page, option: string) => {
  await page.locator('button:has(use[href="#plus"])').filter({ visible: true }).first().click()
  await onScreen(page, option, true).click()
}

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })
const sendText = async (page: Page, text: string) => {
  await page.locator('#message-input').click()
  await page.keyboard.type(text)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}
const sees = (page: Page, text: string) => expect(onScreen(page, text)).toBeVisible()

/**
 * Reads the owner's group QR from the rendered canvas, in memory.
 * Returns only the decoded payload string to the test; nothing is written to disk or logs.
 */
const readRenderedQr = async (page: Page): Promise<string> => {
  const canvas = page.locator('canvas').filter({ visible: true }).first()
  await expect(canvas).toBeVisible()
  const pixels = await canvas.evaluate((element) => {
    const el = element as HTMLCanvasElement
    const ctx = el.getContext('2d')
    if (!ctx) throw new Error('no 2d context on the QR canvas')
    const image = ctx.getImageData(0, 0, el.width, el.height)
    return { data: Array.from(image.data), width: image.width, height: image.height }
  })
  const decoded = jsQR(Uint8ClampedArray.from(pixels.data), pixels.width, pixels.height)
  expect(decoded, 'jsQR could not read the rendered group QR').not.toBeNull()
  return decoded!.data
}

test('owner shows group QR, another user enters it, previews, joins and sees the result', async ({
  browser,
  request
}) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const o = await openPage(browser, 'owner')
  const d = await openPage(browser, 'dan')
  await signUp(o, owner, await invite(request, owner))
  await signUp(d, dan, await invite(request, dan))
  await signUp(await openPage(browser, 'erin'), erin, await invite(request, erin))
  const f = await openPage(browser, 'frank')
  await signUp(f, frank, await invite(request, frank))

  // Fixture: the owner's friendships with two people, needed before a group can be created.
  await befriend(request, owner, dan)
  await befriend(request, owner, erin)

  await signIn(o, owner)
  await signIn(d, dan)

  // Owner creates the group through the UI.
  await chooseFromPlusMenu(o, 'New Chat')
  await onScreen(o, dan.name, true).click()
  await onScreen(o, erin.name, true).click()
  await button(o, 'Start group chat').click()
  await expect(o).toHaveURL(/\/mobile\/chatRoom/)

  // Owner opens group settings from the chat header's more icon (HeaderBar.vue: #more -> /mobile/chatRoom/setting).
  await o.locator('svg use[href="#more"]').locator('xpath=..').filter({ visible: true }).first().click()
  await expect(o).toHaveURL(/\/mobile\/chatRoom\/setting/)
  // The Group QR row is shown only to owners and admins (ChatSetting.vue: isAdminOrLord). Assert it before clicking.
  // Admin-gated rows use the same gate as the QR row (ChatSetting.vue:108 and :146, isAdminOrLord).
  // Asserting the manage-members row first tells us whether the owner's role has loaded.
  // [diag] DOM at the QR row. Reads only structure and the admin-gated rows; no QR canvas or payload is read.
  const qrDom = await o.evaluate(() => {
    const all = Array.from(document.querySelectorAll('*')).filter(
      (el) => el.children.length === 0 && (el.textContent ?? '').trim() === 'Group QR code'
    )
    const manage = Array.from(document.querySelectorAll('*')).find(
      (el) => el.children.length === 0 && (el.textContent ?? '').trim() === 'Manage Group Members'
    )
    const container = manage?.closest('div')?.parentElement
    return {
      heading: document.querySelector('h1,h2,[class*="title"]')?.textContent?.trim() ?? '',
      qrMatches: all.length,
      qrOuter: all[0]?.parentElement?.outerHTML.slice(0, 400) ?? '',
      containerOuter: container?.outerHTML.slice(0, 600) ?? ''
    }
  })
  console.log(`[diag] qr dom: ${JSON.stringify(qrDom)}`)
  await expect(onScreen(o, 'Manage Group Members', true)).toBeVisible()
  await expect(onScreen(o, 'Group QR code', true)).toBeVisible()
  await onScreen(o, 'Group QR code', true).click()
  await expect(o).toHaveURL(/\/mobile\/mobileFriends\/groupQr/)
  const code = await readRenderedQr(o)
  // The decoded value is used once below and never printed or saved.

  // The joiner is frank: a fourth account, not a member and not a friend of the owner.
  // Reach Add friends through app navigation, not a deep link.
  await signIn(f, frank)
  await onScreen(f, 'Add friends or groups', true).click()
  await expect(f).toHaveURL(/\/mobile\/mobileFriends\/addFriends/)
  await button(f, 'Enter a code').click()
  await expect(f).toHaveURL(/\/mobile\/mobileFriends\/enterQrCode/)
  await f.getByPlaceholder('Paste the code').fill(code)
  await button(f, 'Check code').click()

  // Preview only: the join happens only on the explicit confirm step.
  await expect(f).toHaveURL(/\/mobile\/mobileFriends\/joinGroupQr\//)
  await expect(onScreen(f, 'Join group', true)).toBeVisible()
  await expect(onScreen(f, 'You are already in this group')).toHaveCount(0)
  await shot(f, 'frank-join-preview')

  // Joining happens only on this explicit click.
  await button(f, 'Join group').click()
  await expect(button(f, 'Open group')).toBeVisible()
  await button(f, 'Open group').click()
  await expect(f).toHaveURL(/\/mobile\/chatRoom/)
  const hello = `joined hello ${run}`
  await sendText(f, hello)
  await sees(f, hello)
  await sees(o, hello)
  await shot(f, 'frank-joined')

  expect(problems).toEqual([])
})
