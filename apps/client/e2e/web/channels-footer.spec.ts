import { expect, test, type Page } from '@playwright/test'

const API = process.env.QC_API_URL ?? 'http://127.0.0.1:8787'
const ADMIN = process.env.QC_ADMIN_TOKEN ?? ''

const password = `Qc1!${crypto.randomUUID().slice(0, 12)}`

const signUpAndLogin = async (page: Page, request: import('@playwright/test').APIRequestContext) => {
  // A fresh account per call: both viewport tests share this file, and a reused email fails the second registration.
  const id = crypto.randomUUID().slice(0, 8)
  const user = { name: `C${id}`, email: `c-${id}@example.test` }
  const inviteRes = await request.fetch(`${API}/admin/invite`, {
    method: 'POST',
    data: { email: user.email },
    headers: { 'x-admin-token': ADMIN }
  })
  const invite = await inviteRes.json()
  expect(invite.code, `POST admin/invite: ${invite.msg}`).toBe(200)

  await page.goto('/')
  await page.getByText('Register', { exact: true }).first().click()
  await page.getByPlaceholder('Nickname').fill(user.name)
  await page.getByPlaceholder('Password', { exact: true }).fill(password)
  await page.getByPlaceholder('Confirm Password').fill(password)
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Email', { exact: true }).fill(user.email)
  await page.getByPlaceholder('Enter email verification code').fill(invite.data.code)
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByPlaceholder('Enter QuantChat account')).toBeVisible()
  await page.getByPlaceholder('Enter QuantChat account').fill(user.email)
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: 'Login', exact: true }).click()
  await expect(page).toHaveURL(/\/mobile\/message/)
}

const openChannels = async (page: Page) => {
  await page.getByRole('link', { name: /^Me$/ }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/my$/)
  await page.getByText('Channels', { exact: true }).filter({ visible: true }).first().click()
  await expect(page).toHaveURL(/\/mobile\/channels$/)
}

const problems: string[] = []

test.describe('Channels: Create channel is always reachable', () => {
  test.beforeEach(() => {
    expect(ADMIN, 'QC_ADMIN_TOKEN is required').not.toBe('')
  })

  for (const viewport of [
    { name: 'small 360x640', width: 360, height: 640 },
    { name: 'default 390x844', width: 390, height: 844 }
  ]) {
    test(`Create button is inside the viewport and opens the form at ${viewport.name}`, async ({ browser, request }) => {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height } })
      const page = await context.newPage()
      page.on('console', (m) => {
        if (/Content Security Policy|CORS policy/.test(m.text())) problems.push(m.text())
      })

      await signUpAndLogin(page, request)
      await openChannels(page)

      const create = page.getByRole('button', { name: 'Create channel', exact: true })
      await expect(create).toBeVisible()

      // Visible and inside the viewport, with a tap target of at least 44px high.
      const box = await create.boundingBox()
      expect(box, 'Create button has a box').not.toBeNull()
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
      expect(box!.y).toBeGreaterThanOrEqual(0)
      expect(box!.height).toBeGreaterThanOrEqual(44)

      // Inside the clipped container the scaffold actually shows, not just the viewport.
      // The scaffold container is the nearest overflow-hidden ancestor of the page.
      const clip = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="channel-create-footer"]')
        let node = el?.parentElement ?? null
        while (node) {
          const s = getComputedStyle(node)
          if (s.overflow === 'hidden' || s.overflowY === 'hidden') {
            const r = node.getBoundingClientRect()
            return { top: r.top, bottom: r.bottom }
          }
          node = node.parentElement
        }
        return null
      })
      expect(clip, 'a clipping container exists').not.toBeNull()
      expect(box!.y).toBeGreaterThanOrEqual(clip!.top)
      expect(box!.y + box!.height).toBeLessThanOrEqual(clip!.bottom + 1)

      // Screenshot before the click, so the footer position is on record.
      await page.screenshot({ path: test.info().outputPath(`channels-create-${viewport.width}x${viewport.height}.png`) })

      // The list is its own scroll area and the footer is not inside it.
      const list = page.getByTestId('channel-list')
      await expect(list).toBeVisible()
      const footer = page.getByTestId('channel-create-footer')
      const footerBox = await footer.boundingBox()
      const listBox = await list.boundingBox()
      expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(footerBox!.y + 1)

      // A real click opens the create form, identified by its own title.
      await create.click()
      await expect(page.getByRole('dialog').locator('.n-card-header').getByText('Create channel', { exact: true })).toBeVisible()

      expect(problems).toEqual([])
      await context.close()
    })
  }
})
