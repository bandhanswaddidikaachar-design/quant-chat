import { expect, test, type Page } from '@playwright/test'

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

test('Settings: sound switch persists across reload and nickname is read-only', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const context = await browser.newContext()
  const page = await context.newPage()

  await signUp(page, await invite(request))
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)

  // Me tab, then the gear icon (the last header icon) opens Settings through the app's own router.
  await page.getByRole('link', { name: /^Me$/ }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await page.locator('use[href="#wode-shezhi"]').locator('xpath=ancestor::div[@class][1]').filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/settings$/)

  const sound = page.getByText('New Message Alert Sound', { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]').getByRole('switch')
  const soundOn = await sound.getAttribute('aria-checked')
  await sound.click()
  await expect(sound).toHaveAttribute('aria-checked', soundOn === 'true' ? 'false' : 'true')

  // The preference is persisted in the app store, so a reload keeps the new state.
  await page.reload()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/settings$/)
  const soundAfterReload = page.getByText('New Message Alert Sound', { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]').getByRole('switch')
  await expect(soundAfterReload).toHaveAttribute('aria-checked', soundOn === 'true' ? 'false' : 'true')

  // Nickname shows the real name as plain text, with no editable field.
  const nickRow = page.getByText('Nickname', { exact: true }).locator('xpath=ancestor::div[contains(@class,"justify-between")][1]')
  await expect(nickRow.getByText(user.name, { exact: true })).toBeVisible()
  await expect(nickRow.locator('input')).toHaveCount(0)
})
