import { expect, test } from '@playwright/test'
import {
  ADMIN,
  apiLogin,
  befriend,
  button,
  call,
  chooseFromPlusMenu,
  invite,
  onScreen,
  openChat,
  openPage,
  problems,
  run,
  sendText,
  sees,
  shot,
  signIn,
  signUp,
  tab,
  visible,
  alice,
  bob
} from './helpers'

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
  await visible(d, '.n-card-header__extra > div').last().click()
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
