import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test'

// Helpers mirror apps/client/e2e/web/dm.spec.ts so this change stays in one file.
const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''
const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
type User = { name: string; email: string }

const problems: string[] = []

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

const openPage = async (browser: Browser, label: string): Promise<Page> => {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    if (/Content Security Policy|CORS policy/.test(message.text())) problems.push(`${label}: ${message.text()}`)
  })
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

const sees = (page: Page, text: string) => expect(onScreen(page, text)).toBeVisible()

const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
// Reach the Channels screen the way a user does: Me tab, then the Channels menu row.
const openChannels = async (page: import('@playwright/test').Page) => {
  // The Me tab is a RouterLink to /mobile/my, labelled "Me".
  await page.getByRole('link', { name: /^me$/i }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  // The Channels row sits on the Me page (added in #52, routed to /mobile/channels).
  await onScreen(page, 'Channels', true).click()
  await expect(page).toHaveURL(/\/mobile\/channels$/)
}

const openChannelFromSearch = async (page: import('@playwright/test').Page, handle: string, name: string) => {
  await openChannels(page)
  await page.getByPlaceholder('Handle or name').fill(handle)
  await button(page, 'Search').click()
  await onScreen(page, name, true).click()
  await expect(page).toHaveURL(/\/mobile\/channels\/\d+/)
}

test('owner publishes, a follower reads and follows, a non-owner cannot write', async ({ browser, request }) => {
  const owner: User = { name: `O${run}`, email: `o-${run}@example.test` }
  const follower: User = { name: `F${run}`, email: `f-${run}@example.test` }
  const reader: User = { name: `R${run}`, email: `r-${run}@example.test` }
  // Handles allow a-z, 0-9 and underscore only; this one avoids reserved words.
  const handle = `chan${run}`
  const channelName = `Channel ${run}`
  const post = `first post ${run}`
  const refused = `not mine ${run}`

  const o = await openPage(browser, 'owner')
  const f = await openPage(browser, 'follower')
  await signUp(o, owner, await invite(request, owner))
  await signUp(f, follower, await invite(request, follower))
  await signIn(o, owner)
  await signIn(f, follower)

  // Owner creates a channel and publishes a post.
  await openChannels(o)
  await button(o, 'Create channel').click()
  // The modal has no ARIA role, so it is scoped by its own fields.
  await o.getByPlaceholder('Name', { exact: true }).fill(channelName)
  await o.getByPlaceholder('Handle (a-z, 0-9, _; 3 or more)', { exact: true }).fill(handle)
  await o.getByRole('button', { name: 'Create channel', exact: true }).last().click()
  // Creating a channel opens it directly.
  await expect(o).toHaveURL(/\/mobile\/channels\/\d+$/)
  const channelId = new URL(o.url()).pathname.split('/').pop()!
  await sees(o, channelName)
  await o.getByPlaceholder('Write a post').fill(post)
  await button(o, 'Publish').click()
  await sees(o, post)
  await shot(o, 'channel-owner-detail')

  // Follower finds the channel by handle, reads the post and sees no write controls.
  await openChannelFromSearch(f, handle, channelName)
  await sees(f, post)
  await expect(f.getByPlaceholder('Write a post')).toHaveCount(0)
  await expect(f.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await expect(f.getByRole('button', { name: 'Delete channel', exact: true })).toHaveCount(0)
  await shot(f, 'channel-follower-before-follow')

  // Following changes the button and the follower count on screen.
  await button(f, 'Follow').click()
  await sees(f, 'Unfollow')
  await sees(f, '1 followers')
  await shot(f, 'channel-follower-following')

  // The owner sees the new count after reopening the channel.
  await o.reload()
  await expect(o).toHaveURL(/\/mobile\/channels\/\d+/)
  await sees(o, '1 followers')

  // A non-owner write is refused by the server (envelope code 403) and nothing is stored.
  const followerToken = await apiLogin(request, follower)
  const denied = await request.post(`${API}/im/channel/post`, {
    headers: followerToken,
    data: { channelId, content: refused }
  })
  expect((await denied.json()).code).toBe(403)
  await f.reload()
  await sees(f, post)
  await expect(f.getByText(refused)).toHaveCount(0)
  await expect(f.getByRole('button', { name: 'Unfollow', exact: true })).toBeVisible()

  // A third account in a new browser reads the same content, without write controls.
  const r = await openPage(browser, 'reader')
  await signUp(r, reader, await invite(request, reader))
  await signIn(r, reader)
  await openChannelFromSearch(r, handle, channelName)
  await sees(r, post)
  await expect(r.getByPlaceholder('Write a post')).toHaveCount(0)
  await expect(r.getByRole('button', { name: 'Publish', exact: true })).toHaveCount(0)
  await shot(r, 'channel-reader-detail')

  expect(problems).toEqual([])
})
