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

const problems: string[] = []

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

test('Me tab opens Channels and Stories and back returns to Me', async ({ browser, request }) => {
  expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  const context = await browser.newContext()
  const page = await context.newPage()
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    console.log(`[stories] ${message.type()}: ${message.text()}`)
    if (/Content Security Policy|CORS policy/.test(message.text())) problems.push(message.text())
  })
  page.on('pageerror', (error) => console.log(`[stories] pageerror: ${error.message}`))

  await signUp(page, await invite(request))
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)

  // Me is the fourth bottom tab; its label comes from mobile_tabbar.items.me.
  const meTab = page.getByRole('link', { name: /^Me$/ }).filter({ visible: true }).first()
  await expect(meTab).toBeVisible()
  await meTab.click()
  await expect(page).toHaveURL(/\/mobile\/my$/)

  const onScreen = (text: string) => page.getByText(text, { exact: true }).filter({ visible: true }).first()

  // Affirmative: the profile shows the real name the test registered, so the page has loaded.
  await expect(onScreen(user.name)).toBeVisible()
  // Both reachable entries sit on the Me page.
  await expect(onScreen('Stories')).toBeVisible()
  await expect(onScreen('Channels')).toBeVisible()
  // Fixed stats must be gone. Each is matched as an exact element text, not a substring.
  await expect(page.getByText('920.13W', { exact: true })).toHaveCount(0)
  await expect(page.getByText('43.15W', { exact: true })).toHaveCount(0)
  await expect(page.getByText('120', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('1-me-entries.png') })

  // Stories opens the stories screen; the composer placeholder proves the route rendered.
  await onScreen('Stories').click()
  await expect(page).toHaveURL(/\/mobile\/stories$/)
  await expect(page.getByPlaceholder('Share something for 24 hours')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('2-stories.png') })

  // Browser back returns to the Me page, with both entries still there.
  await page.goBack()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await expect(onScreen('Stories')).toBeVisible()
  await expect(onScreen('Channels')).toBeVisible()

  // Channels opens from the same Me page.
  await onScreen('Channels').click()
  await expect(page).toHaveURL(/\/mobile\/channels$/)
  await expect(page.getByPlaceholder('Handle or name')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('3-channels.png') })

  await page.goBack()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await expect(onScreen('Stories')).toBeVisible()

  // Edit profile opens from the Me page and returns without changing anything.
  await page.getByRole('button', { name: 'Edit profile', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/mobileMy\/editProfile$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await expect(onScreen(user.name)).toBeVisible()

  // The medal pill had no destination and is removed; the real profile ID stays.
  await expect(page.getByText('No medals yet~', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/^ID:/).first()).toBeVisible()

  // Small phone: the add FAB must not cover the empty-feed text, and must be a 44px+ tap target.
  await page.setViewportSize({ width: 360, height: 640 })
  const emptyText = page.getByText('No feeds yet, share your first moment!', { exact: true })
  const fab = page.locator('div.absolute.rounded-full.bottom-120px').first()
  await expect(emptyText).toBeVisible()
  await expect(fab).toBeVisible()
  const [textBox, fabBox] = await Promise.all([emptyText.boundingBox(), fab.boundingBox()])
  expect(textBox, 'empty-feed text has a box').not.toBeNull()
  expect(fabBox, 'add button has a box').not.toBeNull()
  const overlaps =
    textBox!.x < fabBox!.x + fabBox!.width &&
    textBox!.x + textBox!.width > fabBox!.x &&
    textBox!.y < fabBox!.y + fabBox!.height &&
    textBox!.y + textBox!.height > fabBox!.y
  expect(overlaps, 'add button must not cover the empty-feed text').toBe(false)
  expect(fabBox!.width).toBeGreaterThanOrEqual(44)
  expect(fabBox!.height).toBeGreaterThanOrEqual(44)
  await page.screenshot({ path: test.info().outputPath('4-me-small-phone.png') })

  expect(problems).toEqual([])
})
