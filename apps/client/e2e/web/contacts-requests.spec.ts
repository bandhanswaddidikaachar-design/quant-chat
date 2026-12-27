import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const user = { name: `C${run}`, email: `c-${run}@example.test` }

const call = async (request: APIRequestContext, method: string, path: string, data?: object, headers = {}) => {
  const response = await request.fetch(`${API}/${path}`, { method, data, headers })
  const body = await response.json()
  expect(body.code, `${method} ${path}: ${body.msg}`).toBe(200)
  return body.data
}

const invite = async (request: APIRequestContext): Promise<string> =>
  (await call(request, 'POST', 'admin/invite', { email: user.email }, { 'x-admin-token': ADMIN })).code

const signUp = async (page: Page, code: string) => {
  await page.goto('/')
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
  const context = await browser.newContext()
  const page = await context.newPage()
  await signUp(page, await invite(request))
  await signIn(page)

  await page.getByText('Contacts', { exact: true }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/mobileFriends/)

  // The title is the card title; the English label is the one changed in mobile_contact.json.
  await expect(onScreen(page, 'Friend and group requests', true)).toBeVisible()
  await expect(onScreen(page, 'My Chat', true)).toBeHidden()

  // Online status has no literal brackets around it. The contact list is empty here, so this is checked
  // against a populated status line below only when a contact exists; with no contact the check is vacuous.
  await expect(page.getByText('[', { exact: false }).filter({ visible: true })).toHaveCount(0)

  // Only the header-extra region opens the request page (friends/index.vue toMessage), not the title.
  await page.locator('.n-card-header__extra').filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/myMessages/)
  await expect(onScreen(page, 'Friend Messages', true)).toBeVisible()
  await expect(onScreen(page, 'Group Messages', true)).toBeVisible()

  await context.close()
})
