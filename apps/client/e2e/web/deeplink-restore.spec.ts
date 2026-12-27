import { expect, test, type Page } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const user = { name: `D${run}`, email: `dl-${run}@example.test` }

const problems: string[] = []

const invite = async (request: import('@playwright/test').APIRequestContext): Promise<string> => {
  const response = await request.fetch(`${API}/admin/invite`, {
    method: 'POST',
    data: { email: user.email },
    headers: { 'x-admin-token': ADMIN }
  })
  const body = await response.json()
  expect(body.code, `POST admin/invite: ${body.msg}`).toBe(200)
  return body.data.code
}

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

test('a reload of a deep link returns to that page while logged in', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    if (/Content Security Policy|CORS policy/.test(message.text())) problems.push(message.text())
  })

  await signUp(page, await invite(request))
  await signIn(page)

  // A reload of a non-channel deep link comes back to it.
  await page.goto('/mobile/my')
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await page.reload()
  await expect(page).toHaveURL(/\/mobile\/my$/)

  // A reload of the channel detail page comes back to it too (the case the Channels spec needs).
  await page.goto('/mobile/channels')
  await expect(page).toHaveURL(/\/mobile\/channels$/)
  await page.reload()
  await expect(page).toHaveURL(/\/mobile\/channels$/)

  expect(problems).toEqual([])
})
