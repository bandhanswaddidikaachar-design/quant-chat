import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const alice = { name: `A${run}`, email: `a-${run}@example.test` }
const bob = { name: `B${run}`, email: `b-${run}@example.test` }
type User = typeof alice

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

const openChat = async (page: Page, peer: User) => {
  await onScreen(page, peer.name, true).click()
  await expect(page).toHaveURL(/\/mobile\/chatRoom/)
}

const sendText = async (page: Page, text: string) => {
  await page.locator('#message-input').click()
  await page.keyboard.type(text)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
}

const sees = (page: Page, text: string) => expect(onScreen(page, text)).toBeVisible()

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })

test('two users sign up, chat both ways and keep history', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const first = `hello from ${alice.name}`
  const reply = `reply from ${bob.name}`

  const a = await openPage(browser, 'alice')
  const b = await openPage(browser, 'bob')
  await signUp(a, alice, await invite(request, alice))
  await signUp(b, bob, await invite(request, bob))
  await befriend(request)
  await signIn(a, alice)
  await signIn(b, bob)
  await expect(a.getByText('China')).toHaveCount(0)
  await shot(a, '1-chat-list')

  await openChat(a, bob)
  await sendText(a, first)
  await sees(a, first)
  // Bob is on the chat list: the preview arrives over the socket.
  await sees(b, first)
  await openChat(b, alice)
  await sees(b, first)
  await sendText(b, reply)
  await sees(a, reply)
  await shot(a, '2-alice-chat')
  await shot(b, '3-bob-chat')

  // A reload restores the session and the stored messages.
  await b.reload()
  await expect(b).toHaveURL(/\/mobile\/message/)
  await openChat(b, alice)
  await sees(b, first)
  await sees(b, reply)
  // Both avatars are real images, not the placeholder, although the reload emptied the profile cache.
  await expect(async () => {
    const sources = await b.locator('.n-avatar img').filter({ visible: true }).evaluateAll((images) =>
      images.map((image) => image.getAttribute('src') ?? '')
    )
    expect(sources).toHaveLength(2)
    for (const source of sources) expect(source).toMatch(/\/avatar\/\d{3}\.webp$/)
  }).toPass()
  await shot(b, '3b-bob-after-reload')

  // A photo is uploaded, arrives live and is served as an image.
  const photo = await a.screenshot()
  await a.locator('svg:has(use[href="#add-one"])').filter({ visible: true }).click()
  await a.locator('input[type="file"][accept="image/*"]').setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: photo })
  const received = b.locator('img[src*="/files/"]').filter({ visible: true }).first()
  await expect(received).toBeVisible()
  await expect.poll(() => received.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
  const served = await request.get((await received.getAttribute('src'))!)
  expect(served.headers()['content-type']).toBe('image/png')
  await shot(b, '3c-bob-photo')

  // A new browser gets the history from the server.
  const again = await openPage(browser, 'alice-2')
  await signIn(again, alice)
  await openChat(again, bob)
  await sees(again, first)
  await sees(again, reply)
  await shot(again, '4-history-new-browser')

  expect(problems).toEqual([])
})

const visible = (page: Page, selector: string) => page.locator(selector).filter({ visible: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
const tab = (page: Page, name: string) => page.getByRole('link', { name: new RegExp(name) }).click()

const chooseFromPlusMenu = async (page: Page, option: string) => {
  await visible(page, 'button:has(use[href="#plus"])').first().click()
  await onScreen(page, option, true).click()
}

test('friend request and group chat through the UI', async ({ browser, request }) => {
  const carol = { name: `C${run}`, email: `c-${run}@example.test` }
  const dan = { name: `D${run}`, email: `d-${run}@example.test` }
  const erin = { name: `E${run}`, email: `e-${run}@example.test` }

  const c = await openPage(browser, 'carol')
  const d = await openPage(browser, 'dan')
  await signUp(c, carol, await invite(request, carol))
  await signUp(d, dan, await invite(request, dan))
  await signUp(await openPage(browser, 'erin'), erin, await invite(request, erin))
  await signIn(c, carol)
  await signIn(d, dan)

  // Carol asks Dan.
  await chooseFromPlusMenu(c, 'Add Contact')
  await onScreen(c, 'Find friends', true).click()
  const search = c.getByPlaceholder('Enter an exact email or account ID')
  await search.fill(dan.email)
  await search.press('Enter')
  await button(c, 'Add').click()
  await button(c, 'Add friend').click()
  await expect(c).toHaveURL(/\/mobile\/message/)

  // Dan accepts from the contacts tab.
  await tab(d, 'Contacts')
  await d.getByRole('button', { name: 'Friend and group requests', exact: true }).filter({ visible: true }).first().click()
  await button(d, 'Accept').click()
  await shot(d, '5-request-accepted')
  // Back in the app, without a reload, so the group message below has to arrive over the socket.
  await d.goBack()
  await tab(d, 'Chats')
  await tab(c, 'Contacts')
  await sees(c, dan.name)
  await shot(c, '6-contacts')

  // A group needs two friends. The second friendship is made through the API.
  const a = await apiLogin(request, carol)
  const e = await apiLogin(request, erin)
  const found = await call(request, 'GET', `im/user/friend/search?key=${encodeURIComponent(erin.email)}`, undefined, a)
  await call(request, 'POST', 'im/room/apply/apply', { targetUid: found[0].uid, msg: 'hi' }, a)
  const notices = await call(request, 'GET', 'im/room/notice/page?pageNo=1&pageSize=10&applyType=friend', undefined, e)
  await call(request, 'POST', 'im/room/apply/handler/apply', { applyId: notices.list[0].applyId, state: 1 }, e)

  await c.reload()
  await expect(c).toHaveURL(/\/mobile\/message/)
  await chooseFromPlusMenu(c, 'New Chat')
  await onScreen(c, dan.name, true).click()
  await onScreen(c, erin.name, true).click()
  await shot(c, '7-group-members')
  await button(c, 'Start group chat').click()
  await expect(c).toHaveURL(/\/mobile\/chatRoom/)
  const hello = `group hello ${run}`
  await sendText(c, hello)
  await sees(c, hello)
  await sees(d, hello)
  await shot(c, '8-group-chat')
  await shot(d, '9-group-in-chat-list')

  expect(problems).toEqual([])
})
