import { expect, test } from '@playwright/test'
import {
  API,
  apiLogin,
  button,
  invite,
  onScreen,
  openPage,
  problems,
  run,
  shot,
  sees,
  signIn,
  signUp,
  type User
} from './helpers'

// Contract (apps/api/docs/channels-api.md): reading and following are open to any signed-in
// user; only the owner can post or delete. Every action here goes through the UI, except the
// one non-owner write, which is sent directly to prove the server refuses it.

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
  await page.waitForTimeout(1500)
  const rows = await page.getByText(name, { exact: true }).filter({ visible: true }).count()
  console.log(`[diag-search] handle=${handle} visibleRows=${rows} url=${new URL(page.url()).pathname}`)
  await onScreen(page, name, true).click()
  await page.waitForTimeout(2000)
  const toasts = await page.locator('.n-message, [role="alert"]').allInnerTexts().catch(() => [])
  console.log(`[diag-search] after row click url=${new URL(page.url()).pathname} toasts=${JSON.stringify(toasts)}`)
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
  const submit = o.getByRole('button', { name: 'Create channel', exact: true }).last()
  const created = o.waitForResponse((r) => r.url().includes('/im/channel') && r.request().method() === 'POST')
  console.log(`[diag] submit disabled=${await submit.isDisabled()} count=${await o.getByRole('button', { name: 'Create channel', exact: true }).count()}`)
  await submit.click()
  const createdResponse = await created.catch((error) => `no response: ${error.message}`)
  const createdStatus = typeof createdResponse === 'string' ? createdResponse : `${createdResponse.status()} ${(await createdResponse.text()).replace(/"token"\s*:\s*"[^"]*"/g, '"token":"<redacted>"').slice(0, 300)}`
  console.log(`[diag] create response: ${createdStatus}`)
  await o.waitForTimeout(2000)
  const toasts = await o.locator('.n-message, .n-notification, [role="alert"]').allInnerTexts().catch(() => [])
  console.log(`[diag] url after create=${new URL(o.url()).pathname} toasts=${JSON.stringify(toasts)} modalVisible=${await o.locator('.n-card').filter({ visible: true }).count()}`)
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
