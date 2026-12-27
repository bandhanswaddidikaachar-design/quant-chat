import { expect, test, type Locator, type Page } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const run = Date.now().toString(36).slice(-5)
// Built at run time: these accounts only exist in the throwaway local database.
const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`
const user = { name: `S${run}`, email: `s-${run}@example.test` }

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

// The row that holds a Settings label, from its visible text to the row container.
const row = (page: Page, label: string): Locator =>
  page.getByText(label, { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]')

const soundSwitch = (page: Page): Locator => row(page, 'New Message Alert Sound').getByRole('switch')

test('Settings: sound switch state persists across reload and nickname is read-only', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const context = await browser.newContext()
  const page = await context.newPage()

  await signUp(page, await invite(request))
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)

  // Me tab, then the Settings gear (labelled "Settings" for assistive tech).
  await page.getByRole('link', { name: /^Me$/ }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/settings$/)

  // Sound state before the change, then after the toggle.
  const before = (await soundSwitch(page).getAttribute('aria-checked')) === 'true'
  await soundSwitch(page).click()
  await expect(soundSwitch(page)).toHaveAttribute('aria-checked', before ? 'false' : 'true')

  // Reload keeps the new state. Settings is not a cold-boot target, so go back in through the Me tab.
  await page.reload()
  await page.getByRole('link', { name: /^Me$/ }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/settings$/)
  await expect(soundSwitch(page)).toHaveAttribute('aria-checked', before ? 'false' : 'true')

  // Nickname shows the real name as plain text, with no editable field.
  await expect(row(page, 'Nickname').getByText(user.name, { exact: true })).toBeVisible()
  await expect(row(page, 'Nickname').locator('input')).toHaveCount(0)
})
