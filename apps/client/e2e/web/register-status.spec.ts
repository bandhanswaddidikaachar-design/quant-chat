import { expect, test, type Page } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const user = { name: `R${run}`, email: `r-${run}@example.test` }
const successText = 'Registration successful.'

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

const register = async (page: Page, code: string) => {
  await page.goto('/')
  await page.getByText('Register', { exact: true }).first().click()
  await page.getByPlaceholder('Nickname').fill(user.name)
  await page.getByPlaceholder('Password', { exact: true }).fill(password)
  await page.getByPlaceholder('Confirm Password').fill(password)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Email', { exact: true }).fill(user.email)
  await page.getByPlaceholder('Enter email verification code').fill(code)
  await page.getByRole('button', { name: 'Register', exact: true }).click()
}

test('registration shows an inline status on sign-in, not a toast, and clears on switching tabs', async ({
  browser,
  request
}) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const context = await browser.newContext()
  const page = await context.newPage()

  // Any Naive success toast with the registration text is a failure of this change.
  const toastSeen = page.waitForSelector(`.n-message:has-text("${successText}")`, { timeout: 3000 }).then(
    () => true,
    () => false
  )

  await register(page, await invite(request))

  // The inline status is on the sign-in tab, in an accessible status region.
  const status = page.getByRole('status').filter({ hasText: successText })
  await expect(status).toBeVisible()
  expect(await toastSeen, 'no success toast for registration').toBe(false)

  // Leaving the sign-in tab clears it: switching to Register removes the status.
  await page.getByText('Register', { exact: true }).first().click()
  await expect(page.getByRole('status').filter({ hasText: successText })).toHaveCount(0)

  await context.close()
})
