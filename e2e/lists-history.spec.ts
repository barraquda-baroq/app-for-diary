// 段階3のリストと履歴の E2E（docs/SPEC.md の 3.1・3.5・3.6・3.8・22. の ■25・■27・■34 の作者の答え）: S・M で開いているリストを
// 見ている時は、iPhone・iPad の端からのフリック（左右どちらでも）と Android・PC の OS の［戻る］で、そのリストをその場で畳み
// （いちばん上のカレンダーへスクロールで戻さない・畳んだ後のページが画面より短くなる長いリストでも位置を上へ跳ばさない・フォーカスは
// そのリストの中にあった時だけそのリストの畳む・開くボタンへ）、そのリストの入力欄の打ちかけを捨てる（変換の途中でも決めずに。ほかの
// リストの打ちかけと、ほかの畳み方の打ちかけは残る）。履歴は動かさず、
// 「進む」は何もせず、■25（もう一度［戻る］で閉じる）も構えない。畳んだ後・カレンダーを見ている時は今までどおり（モードを回す・
// 閉じるかを聞く）。見ているリストは、切り替えの列の下線（表示中）と同じで、見えている所にいちばん大きく見えている区切り（3.5）:
// 見出しを指（PC はホイール）で4分の1ほど下まで戻しても・2つ開いていて下の方が大きく見えていても、そのリストを畳む。iPhone で
// 払う指の縦の動きにページがついて動いても、指を置いた時の物を畳む。切り替えの列で短いリストへ移った後は、行のチェックを押しても
// ページが動くまでそのリストを畳む（22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力をやめた後のフリックでリストが畳まれない）」）。iPhone・iPad で打っている間（入力欄・行の中で直している欄にフォーカスがある間）のフリックは、打っていた物を
// やめて欄から外すだけで、畳むのは次のフリック（■36。e2e/typing-flick.spec.ts）。リストの［詳しく］は L では右の列の上のパネル、
// S・M では下からのシートで、「戻る」・フリック・Esc・外を押す・［×］で閉じ、読み込み直すと開き直し、幅を替えても閉じない。
// iPhone は Chromium に iPhone の UA（ブラウザの履歴は1つのまま: history.length が開いた時のまま・積む・戻る・進むを一度も呼ばない）。
// 端の幅はいちばん狭い選べる幅と初めの幅の両方で払う（どちらも定数は src から読む）。Android は Pixel 7（ブラウザのタブと、表示の形を
// standalone にしたホーム画面のアプリ）、PC は Desktop Chrome。データは作り物（e2e/fixtures/listData.ts）。
// リストの行・「…」の［詳しく］・［予定にする］が要るテストは、先にその行が出ていることを確かめる（出ていなければ失敗にする。行は
// 各リストの中身が出す）
import { devices, expect, test, type Locator, type Page } from '@playwright/test'
import type { AppData, Item } from '../src/domain/types'
import { EDGE_ZONE_CHOICES, EDGE_ZONE_PX } from '../src/features/calendar/common/swipe'
import { FOLD_MS } from '../src/features/lists/listInfo'
import { EDGE_ZONE_KEY } from '../src/history/edgeZone'
import { LIST_IDS, listData, longFavorites } from './fixtures/listData'
import {
  armHistory,
  collectDiagnosticsOnFailure,
  E2E_NOW,
  edgeFlick,
  edgeFlickDrifting,
  fingerScroll,
  goBack,
  goForward,
  historyCalls,
  historySettled,
  historyShape,
  iosCancelledTouch,
  seedData,
  spyHistory,
} from './helpers'
import {
  expectCollapsed,
  listFold,
  listInput,
  listSection,
  listTestIds,
  openLists,
  openRowMenu,
  openStackedList,
  storedDraft,
  type ListName,
} from './listHelpers'

collectDiagnosticsOnFailure()

const IPHONE_UA = devices['iPhone 14'].userAgent
const MONTH = '/month/2026-11'
/** 端の幅: いちばん狭い選べる幅と、初めの幅 */
const ZONES = [Math.min(...EDGE_ZONE_CHOICES), EDGE_ZONE_PX] as const

const historyLength = (page: Page) => page.evaluate(() => history.length)

/** 「Diary Studio を閉じますか？」 */
const closeDialog = (page: Page) => page.getByRole('dialog', { name: 'Diary Studio を閉じますか？' })
/** 「もう一度［戻る］を押すと閉じます」（ホーム画面の Android の1回目の「戻る」。■25） */
const armedToast = (page: Page) => page.locator('.toast', { hasText: 'もう一度［戻る］を押すと閉じます' })

/** 今の行き先（# の後ろ） */
const hashOf = (page: Page) => page.evaluate(() => window.location.hash.slice(1))

/** 端の幅を決めて開く（null は覚えた幅を消して初めの幅） */
async function useEdgeZone(page: Page, px: number | null) {
  await page.addInitScript(
    ({ key, px }) => {
      if (px === null) localStorage.removeItem(key)
      else localStorage.setItem(key, String(px))
    },
    { key: EDGE_ZONE_KEY, px },
  )
}

/** 打った字が端末の書きかけに控えられるまで待つ */
async function draftStored(page: Page, list: ListName, text: string) {
  await expect.poll(() => storedDraft(page, list)).toContain(text)
}

/** 見出しの位置・ページの位置・フォーカス */
const measure = (page: Page, list: ListName) =>
  page.evaluate((id) => {
    const head = document.querySelector(`[data-testid="${id}"] .list-head`)!.getBoundingClientRect()
    const active = document.activeElement as HTMLElement | null
    return {
      scrollY: Math.round(window.scrollY),
      max: Math.round(document.documentElement.scrollHeight - window.innerHeight),
      headTop: Math.round(head.top),
      headBottom: Math.round(head.bottom),
      innerHeight: window.innerHeight,
      active: active?.dataset.testid ?? null,
      calendarHeadingFocused: Boolean(active?.id?.endsWith('-head-calendar')),
    }
  }, listTestIds.section(list))

/** 畳む動き（180ms）が終わるまで */
const afterFold = (page: Page) => page.waitForTimeout(FOLD_MS + 120)

/** ページのスクロールが止まるまで（10コマ続けて同じ位置） */
const scrollSettled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = window.scrollY
        let still = 0
        const tick = () => {
          if (window.scrollY === last) still += 1
          else {
            still = 0
            last = window.scrollY
          }
          if (still >= 10) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )

/**
 * S・M: 切り替えの列でそのリストを開いてその先頭へ移り、スクロールが止まるまで待つ（なめらかなスクロールの途中で指を下ろすと、
 * 見ている所はその時の位置で決め直す）。見ている所がそのリスト
 */
async function showList(page: Page, list: ListName) {
  await openStackedList(page, list)
  await afterFold(page)
  await scrollSettled(page)
  await expect(page.getByTestId(`top-jump-${list}`)).toHaveAttribute('aria-current', 'true')
}

/** 中身（.fold）の高さ */
const bodyHeight = (page: Page, list: ListName) =>
  listSection(page, list)
    .locator('.fold')
    .first()
    .evaluate((e) => e.getBoundingClientRect().height)

/** その物が出ていること（リストの行・「…」は各リストの中身が出す。出ていなければ飛ばさずに失敗にする） */
async function needs(target: Locator, what: string) {
  await expect(target, `${what}が出ていない`).not.toHaveCount(0)
}

/** 行の「…」→［詳しく］ */
async function openDetailFromRow(page: Page, list: ListName, id: string) {
  const more = page.getByTestId(listTestIds.rowMore(list, id))
  await needs(more, `${list} の行の「…」`)
  await more.scrollIntoViewIfNeeded()
  await more.click()
  await page.getByTestId(listTestIds.rowMenu(list)).getByRole('menuitem', { name: '詳しく' }).click()
  await expect(page.getByTestId('item-sheet').or(page.getByTestId(listTestIds.routinePanel)).first()).toBeVisible()
  await historySettled(page)
}

/**
 * ページの終わりで畳んでも位置が上へ跳ばない（■34）: 切り替えの列で最後の Favorite List を開いて先頭へ（ページの終わり）、trigger で
 * 畳み、ページの位置と見出しの所が替わらず、見出しが見えたままで、フォーカスがカレンダーの見出しへ移らない
 */
async function foldAtPageEnd(page: Page, trigger: () => Promise<void>) {
  await showList(page, 'favorite')
  const height = await bodyHeight(page, 'favorite')
  expect(height).toBeGreaterThan(0)
  const pre = await measure(page, 'favorite')
  expect(pre.scrollY).toBeGreaterThan(0)
  expect(pre.scrollY).toBeGreaterThanOrEqual(pre.max - 2)
  await trigger()
  await expectCollapsed(page, 'favorite', true)
  await afterFold(page)
  const after = await measure(page, 'favorite')
  expect(Math.abs(after.scrollY - pre.scrollY), JSON.stringify({ pre, after })).toBeLessThanOrEqual(1)
  expect(Math.abs(after.headTop - pre.headTop), JSON.stringify({ pre, after })).toBeLessThanOrEqual(1)
  expect(after.headTop).toBeGreaterThanOrEqual(0)
  expect(after.headBottom).toBeLessThanOrEqual(after.innerHeight)
  expect(after.calendarHeadingFocused).toBe(false)
}

/**
 * 長い Favorite List（fixtures/listData の longFavorites。61行の物を含む36件）を畳んでも上へ跳ばない（■34）: 畳んで縮むと、畳んだ
 * 後のページが画面より短くなる時も、いちばん下の空きを足りない分だけ足して位置を保つ。切り替えの列で開いた所（見出しが切り替えの列の
 * すぐ下）で trigger で畳むと、ページの位置と見出しの所はそのまま。開き直してページの終わりまで読み進めてから畳むと、見出しを切り替えの
 * 列のすぐ下（開いた時と同じ所）まで戻すだけ。どちらも見出しが見えたままで、フォーカスはカレンダーの見出しへ移らない
 */
async function foldLongList(page: Page, trigger: () => Promise<void>) {
  await showList(page, 'favorite')
  const height = await bodyHeight(page, 'favorite')
  const pre = await measure(page, 'favorite')
  expect(pre.scrollY).toBeGreaterThan(0)
  // 畳んだ後のいちばん下（今の高さ − 縮む分 − 画面）は 0 より上: 畳んだ後のページは画面より短い
  expect(pre.max - height, JSON.stringify({ pre, height })).toBeLessThan(0)
  const check = async (what: string) => {
    await expectCollapsed(page, 'favorite', true)
    await afterFold(page)
    await scrollSettled(page)
    const after = await measure(page, 'favorite')
    const info = JSON.stringify({ what, pre, after })
    expect(Math.abs(after.scrollY - pre.scrollY), info).toBeLessThanOrEqual(1)
    expect(Math.abs(after.headTop - pre.headTop), info).toBeLessThanOrEqual(1)
    expect(after.headBottom).toBeLessThanOrEqual(after.innerHeight)
    expect(after.calendarHeadingFocused).toBe(false)
  }
  await trigger()
  await check('切り替えの列で開いた所')
  // 開き直して、ページの終わりまで読み進めてから（見出しは切り替えの列の下に隠れている）
  await showList(page, 'favorite')
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await scrollSettled(page)
  const end = await measure(page, 'favorite')
  expect(end.scrollY).toBeGreaterThanOrEqual(end.max - 1)
  expect(end.headTop).toBeLessThan(0)
  await trigger()
  await check('ページの終わりまで読み進めた所')
}

// ---------- iPhone（Chromium に iPhone の UA。ブラウザの履歴は1つのまま） ----------
test.describe('S3 iPhone の端からのフリックで開いているリストを畳む（Chromium に iPhone の UA。■34）', { tag: ['@s'] }, () => {
  test.use({ userAgent: IPHONE_UA })

  for (const zone of ZONES) {
    test(`端の幅 ${zone}px: 見ている開いたリストを左右どちらのフリックでも畳み（カレンダーへスクロールで戻さない・モードは回さない）、畳んだ後とカレンダーを見ている時はモードを回す。ブラウザの履歴は増えず、積む・戻る・進むは呼ばない（S3-FRAME-005・007・010・021・027）`, async ({
      page,
    }) => {
      await spyHistory(page)
      await useEdgeZone(page, zone === EDGE_ZONE_PX ? null : zone)
      await openLists(page, MONTH)
      expect(await page.evaluate((key) => localStorage.getItem(key), EDGE_ZONE_KEY)).toBe(
        zone === EDGE_ZONE_PX ? null : String(zone),
      )
      const length = await historyLength(page)
      expect(await historyShape(page)).toMatchObject({ kind: 'single' })

      await showList(page, 'task')
      await edgeFlick(page, 'left')
      await expectCollapsed(page, 'task', true)
      await expect(page.getByTestId('view-month')).toBeVisible()
      expect(await hashOf(page)).toBe(MONTH)
      const after = await measure(page, 'task')
      expect(after.scrollY).toBeGreaterThan(0)
      expect(after.headTop).toBeGreaterThanOrEqual(0)
      expect(after.headBottom).toBeLessThanOrEqual(after.innerHeight)
      expect(after.calendarHeadingFocused).toBe(false)

      // 畳んだ後のフリックはモードを回す（右の端から: 日→週→月→年→日。リストは畳んだまま）
      await edgeFlick(page, 'right')
      await expect(page.getByTestId('view-year')).toBeVisible()
      await expectCollapsed(page, 'task', true)

      // 右の端からでも畳む（Routine List）
      await showList(page, 'routine')
      await edgeFlick(page, 'right')
      await expectCollapsed(page, 'routine', true)
      await expect(page.getByTestId('view-year')).toBeVisible()

      // カレンダーを見ている時は、開いているリストが下にあってもモードを回す（リストは開いたまま）
      await showList(page, 'favorite')
      await page.getByTestId('top-jump-calendar').click()
      await scrollSettled(page)
      await expect(page.getByTestId('top-jump-calendar')).toHaveAttribute('aria-current', 'true')
      await edgeFlick(page, 'left')
      await expect(page.getByTestId('view-month')).toBeVisible()
      await expectCollapsed(page, 'favorite', false)

      await historySettled(page)
      expect(await historyLength(page)).toBe(length)
      expect(await historyCalls(page)).toEqual([])
    })
  }

  test('打っている途中（変換の途中も）に払うと、そのリストの打ちかけを決めずに捨てて欄から外すだけ（足さない・畳まない。■36）で、フォーカスはそのリストの畳む・開くボタンへ。次のフリックで畳む。ほかのリストの打ちかけと、見出しの［▾］で畳んだ時の打ちかけは残る（■34。S3-FRAME-024）', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, MONTH)
    const length = await historyLength(page)
    const tasks = await page.evaluate(() => Object.keys(window.__ds.getData().items).length)
    // Favorite List に打って、見出しの［▾］で畳む（打ちかけは残る）
    await showList(page, 'favorite')
    await listInput(page, 'favorite').click()
    await page.keyboard.type('あとで読む本')
    await draftStored(page, 'favorite', 'あとで読む本')
    await listFold(page, 'favorite').click()
    await expectCollapsed(page, 'favorite', true)
    // Task List に打ち、続けて変換の途中の字を置いたまま、入力欄の外（左の端）から払う
    await showList(page, 'task')
    const input = listInput(page, 'task')
    await input.click()
    await page.keyboard.type('会議室')
    await draftStored(page, 'task', '会議室')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.imeSetComposition', { text: 'よやく', selectionStart: 3, selectionEnd: 3 })
    await expect(input).toHaveValue('会議室よやく')
    await edgeFlick(page, 'left')
    // 打っている間のフリックは入力をやめるだけ（畳まない。■36）
    await expect(input).toHaveValue('')
    await expect.poll(() => storedDraft(page, 'task')).toBeNull()
    expect((await measure(page, 'task')).active).toBe(listTestIds.fold('task'))
    await expectCollapsed(page, 'task', false)
    // 次のフリック（打っていない）で畳む。開き直しても空で、何も足していない
    await edgeFlick(page, 'left')
    await expectCollapsed(page, 'task', true)
    await listFold(page, 'task').click()
    await expect(listInput(page, 'task')).toHaveValue('')
    expect(await page.evaluate(() => Object.keys(window.__ds.getData().items).length)).toBe(tasks)
    // Favorite List の打ちかけは残る
    expect(await storedDraft(page, 'favorite')).toContain('あとで読む本')
    await showList(page, 'favorite')
    await expect(listInput(page, 'favorite')).toHaveValue('あとで読む本')
    await historySettled(page)
    expect(await historyLength(page)).toBe(length)
    expect(await historyCalls(page)).toEqual([])
  })

  test('ページの終わりで払って畳んでも、ページの位置と見出しの所は上へ跳ばない（中身のあるリスト。■34）。もう一度払うとモードを回す', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await foldAtPageEnd(page, () => edgeFlick(page, 'left'))
    await edgeFlick(page, 'left')
    await expect(page.getByTestId('view-week')).toBeVisible()
  })

  test('長い Favorite List（61行の物を含む36件）を見ている時に払って畳むと、畳んだ後のページが画面より短くなっても上へ跳ばない（切り替えの列で開いた所でも、ページの終わりまで読み進めた所でも。■34）', async ({
    page,
  }) => {
    await openLists(page, MONTH, { extra: longFavorites() })
    await foldLongList(page, () => edgeFlick(page, 'left'))
  })

  test('払った指を離した所のチェックは、すぐ後に押されても済みにしない（離した所の押す操作は1つ打ち消す。S3-FRAME-026・TASK-236）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'task')
    const check = page.getByTestId(listTestIds.rowCheck('task', LIST_IDS.quoteReply))
    await needs(check, 'Task List の行のチェック')
    await check.scrollIntoViewIfNeeded()
    const box = await check.boundingBox()
    if (!box) throw new Error('チェックが見えていません')
    const lift = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
    // 右の端から、左寄りのチェックの上まで払って離す（edgeFlick と同じ合成した指。払い終えた直後に、離した所を指で押す）
    const width = page.viewportSize()?.width ?? 412
    const from = { x: width - 3, y: lift.y + 6 }
    const points = Array.from({ length: 11 }, (_, i) => ({
      x: from.x + ((lift.x - from.x) * i) / 10,
      y: from.y + ((lift.y - from.y) * i) / 10,
    }))
    await iosCancelledTouch(page, points)
    await page.touchscreen.tap(lift.x, lift.y)
    await expectCollapsed(page, 'task', true)
    await page.waitForTimeout(400)
    expect(await page.evaluate((id) => window.__ds.getData().items[id]?.done, LIST_IDS.quoteReply)).toBe(false)
    await expectCollapsed(page, 'routine', true)
    await expectCollapsed(page, 'favorite', true)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
  })

  test('リストの［詳しく］は左右どちらのフリックでも閉じ、開いているリストは次のフリックで畳む。ブラウザの履歴は増えない（S3-FRAME-013・TASK-148・150）', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, MONTH)
    const length = await historyLength(page)
    await showList(page, 'task')
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await edgeFlick(page, 'right')
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await expectCollapsed(page, 'task', false)
    await edgeFlick(page, 'left')
    await expectCollapsed(page, 'task', true)
    await historySettled(page)
    expect(await historyLength(page)).toBe(length)
    expect(await historyCalls(page)).toEqual([])
  })

  test('ルーチンの［詳しく］を開いたまま読み込み直すと開き直し、払うと閉じてカレンダーへ（S3-FRAME-019・020・ROUTINE-126）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'routine')
    await openDetailFromRow(page, 'routine', LIST_IDS.stretch)
    await page.reload()
    await expect(page.getByTestId(listTestIds.routinePanel)).toBeVisible()
    await historySettled(page)
    await edgeFlick(page, 'left')
    await expect(page.getByTestId(listTestIds.routinePanel)).toHaveCount(0)
    await expect(page.getByTestId('view-month')).toBeVisible()
  })

  test('Favorite List の［予定にする］の登録の画面は、書きかけでも払うと聞かずに捨てて閉じる（■27。S3-FRAME-011・TASK-239）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'favorite')
    const more = page.getByTestId(listTestIds.rowMore('favorite', LIST_IDS.bakery))
    await needs(more, 'Favorite List の行の「…」')
    await more.click()
    await page.getByTestId(listTestIds.rowMenu('favorite')).getByRole('menuitem', { name: '予定にする' }).click()
    await expect(page.getByTestId('item-sheet')).toBeVisible()
    await page.getByTestId('item-title').fill('近所のパン屋に寄る')
    const before = await page.evaluate(() => Object.keys(window.__ds.getData().items).length)
    await edgeFlick(page, 'left')
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await expect(page.getByRole('dialog', { name: '書きかけを捨てますか？' })).toHaveCount(0)
    expect(await page.evaluate(() => Object.keys(window.__ds.getData().items).length)).toBe(before)
  })
})

// ---------- Android（Pixel 7。ブラウザのタブと、ホーム画面のアプリ） ----------
test.describe('S3 Android の［戻る］で開いているリストを畳む（Pixel 7 のタブ。■34・■22）', { tag: ['@s'] }, () => {
  test('Task List を見ている時の［戻る］は、聞かずに Task List を畳み、打ちかけを捨てる（履歴の形は同じ）。次の［戻る］は閉じるかを聞く（S3-FRAME-008・017）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    const length = await historyLength(page)
    const shape = await historyShape(page)
    await showList(page, 'task')
    await listInput(page, 'task').click()
    await page.keyboard.type('見積もり')
    await draftStored(page, 'task', '見積もり')
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
    await expect.poll(() => storedDraft(page, 'task')).toBeNull()
    expect(await historyLength(page)).toBe(length)
    expect(await historyShape(page)).toEqual(shape)
    expect(await hashOf(page)).toBe(MONTH)
    await goBack(page)
    await expect(closeDialog(page)).toBeVisible()
    await page.getByTestId('app-close-cancel').click()
    await expect(closeDialog(page)).toHaveCount(0)
    expect(await historyLength(page)).toBe(length)
  })

  test('ページの終わりで［戻る］で畳んでも、ページの位置と見出しの所は上へ跳ばない（■34）', async ({ page }) => {
    await openLists(page, MONTH)
    await foldAtPageEnd(page, () => goBack(page))
    await expect(closeDialog(page)).toHaveCount(0)
  })

  test('長い Favorite List（61行の物を含む36件）を見ている時に［戻る］で畳むと、畳んだ後のページが画面より短くなっても上へ跳ばない（切り替えの列で開いた所でも、ページの終わりまで読み進めた所でも。■34）', async ({
    page,
  }) => {
    await openLists(page, MONTH, { extra: longFavorites() })
    await foldLongList(page, () => goBack(page))
    await expect(closeDialog(page)).toHaveCount(0)
  })

  test('カレンダーを見ている時の［戻る］は、開いているリストが下にあっても今までどおり閉じるかを聞く（リストは開いたまま）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'routine')
    await page.getByTestId('top-jump-calendar').click()
    await scrollSettled(page)
    await expect(page.getByTestId('top-jump-calendar')).toHaveAttribute('aria-current', 'true')
    await goBack(page)
    await expect(closeDialog(page)).toBeVisible()
    await expectCollapsed(page, 'routine', false)
    await page.getByTestId('app-close-cancel').click()
  })

  test('リストの［詳しく］を開いている時の［戻る］は、それだけを閉じ（1つ戻る）、次の［戻る］でリストを畳む（S3-TASK-238）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    const length = await historyLength(page)
    await showList(page, 'task')
    await openDetailFromRow(page, 'task', LIST_IDS.roomBooking)
    await goBack(page)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await expectCollapsed(page, 'task', false)
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
    expect(await historyLength(page)).toBe(length)
  })
})

test.describe(
  'S3 ホーム画面から開いた Android のアプリの［戻る］（Pixel 7 の表示の形を standalone に。■25・■34）',
  { tag: ['@s'] },
  () => {
    /** ホーム画面から開いた時と同じく、タブの履歴をアプリの分だけにして（表示の形は standalone）作り物のデータで開き、指で押して印を作る */
    async function openStandalone(page: Page, baseURL: string | undefined) {
      await page.clock.setFixedTime(new Date(E2E_NOW))
      await page.addInitScript(() => {
        localStorage.setItem('diary-studio:test-auth', '1')
        const match = window.matchMedia.bind(window)
        window.matchMedia = (query: string) => match(query.replace(/\(\s*display-mode\s*:\s*standalone\s*\)/g, 'all'))
      })
      await page.evaluate((u) => location.replace(u), new URL(`/#${MONTH}`, baseURL).href)
      await page.waitForFunction(() => Boolean(window.__ds))
      await expect(page.getByTestId('top-page')).toBeVisible()
      await seedData(page, listData())
      await armHistory(page, { finger: true })
      expect(await historyShape(page)).toMatchObject({ source: 'os-back', exit: 'press-again' })
    }

    test('Task List を見ている時の［戻る］は畳むだけで「もう一度［戻る］を押すと閉じます」を出さない（構えない）。次の［戻る］で出す', async ({
      page,
      baseURL,
    }) => {
      await openStandalone(page, baseURL)
      const length = await historyLength(page)
      await page.getByTestId('top-jump-task').tap()
      await expectCollapsed(page, 'task', false)
      await afterFold(page)
      await scrollSettled(page)
      await expect(page.getByTestId('top-jump-task')).toHaveAttribute('aria-current', 'true')
      await historySettled(page)
      await goBack(page)
      await expectCollapsed(page, 'task', true)
      await expect(armedToast(page)).toHaveCount(0)
      expect(await historyShape(page)).toMatchObject({ exitArmed: false })
      expect(await historyLength(page)).toBe(length)
      await goBack(page)
      await expect(armedToast(page)).toBeVisible()
      await expect.poll(async () => (await historyShape(page))?.exitArmed).toBe(true)
      await expect(closeDialog(page)).toHaveCount(0)
    })
  },
)

// ---------- M（タブレットの縦向き。768×1024・指） ----------
test.describe('S3 M の積んだ所の［戻る］（タブレット。■34）', { tag: ['@m'] }, () => {
  test('ページの終わりで［戻る］で畳んでも、ページの位置と見出しの所は上へ跳ばない。次の［戻る］は閉じるかを聞く', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    await foldAtPageEnd(page, () => goBack(page))
    await expect(closeDialog(page)).toHaveCount(0)
    await goBack(page)
    await expect(closeDialog(page)).toBeVisible()
    await page.getByTestId('app-close-cancel').click()
  })

  test('長い Favorite List（61行の物を含む36件）を見ている時に［戻る］で畳むと、畳んだ後のページが画面より短くなっても上へ跳ばない（切り替えの列で開いた所でも、ページの終わりまで読み進めた所でも）', async ({
    page,
  }) => {
    await openLists(page, MONTH, { extra: longFavorites() })
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    await foldLongList(page, () => goBack(page))
    await expect(closeDialog(page)).toHaveCount(0)
  })
})

// ---------- PC（Desktop Chrome） ----------
test.describe('S3 PC のブラウザの戻る・進む（M の幅の積んだ所。■34）', { tag: ['@pc'] }, () => {
  test('M の幅で Task List を見ている時、「進む」は何もせず（開いたまま）、「戻る」で畳み、次の「戻る」で閉じるかを聞く（S3-FRAME-008・009）', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 900 })
    await openLists(page, MONTH)
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    const length = await historyLength(page)
    await showList(page, 'task')
    await goForward(page)
    await expectCollapsed(page, 'task', false)
    await expect(closeDialog(page)).toHaveCount(0)
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
    await goBack(page)
    await expect(closeDialog(page)).toBeVisible()
    await page.getByTestId('app-close-cancel').click()
    expect(await historyLength(page)).toBe(length)
  })

  test('L は開いているリストが無い（右の列はいつも出ている）: 「戻る」は今までどおり閉じるかを聞き、右の列のリストは畳まない（S3-FRAME-010）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await goBack(page)
    await expect(closeDialog(page)).toBeVisible()
    await page.getByTestId('app-close-cancel').click()
    for (const list of ['routine', 'task', 'favorite'] as const) await expectCollapsed(page, list, false)
  })
})

test.describe('S3 L の右の列の上のパネル（3.6・3.8。PC）', { tag: ['@pc'] }, () => {
  /** パネルが右の列と同じ所・大きさ（幅 300px）にある */
  /** 出る動き（パネルは右から 180ms・シートは下から）が終わるまで */
  const shown = (page: Page) =>
    page.getByTestId('item-sheet').evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished)))

  async function overSideColumn(page: Page) {
    // 幅を替えた直後は、L の形に描き直して出る動きが始まるまでに少しかかる（その前に終わりを待つと、動いている途中を測る）ので、
    // 揃うまで読み直す
    await expect(async () => {
      await shown(page)
      const panel = await page.getByTestId('item-sheet').boundingBox()
      const column = await page.getByTestId('side-column').boundingBox()
      if (!panel || !column) throw new Error('パネル・右の列が見えていません')
      expect(Math.round(panel.width)).toBe(300)
      for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(panel[k] - column[k]), k).toBeLessThanOrEqual(1)
    }).toPass({ timeout: 5000 })
  }

  test('「…」の［詳しく］で「タスク」のパネルが右の列の上に出て（履歴に1つ）、Esc・［×］・ブラウザの戻るで閉じる。「進む」で開き直さない（S3-FRAME-075・103・TASK-140・148・150）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    const length = await historyLength(page)
    const base = (await historyShape(page))?.base
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await overSideColumn(page)
    await expect(page.getByTestId('item-sheet').getByRole('heading')).toHaveText('タスク')
    // 土台の後ろに1つ積む（「進む」の印の代わりなので、タブの履歴の数は同じ）
    expect(await historyShape(page)).toMatchObject({ base, cur: (base ?? 0) + 1, shownIdx: (base ?? 0) + 1 })
    expect(await historyLength(page)).toBe(length)
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await historySettled(page)
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await page.getByTestId('modal-close').click()
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await historySettled(page)
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await goBack(page)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await goForward(page)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await expect(closeDialog(page)).toHaveCount(0)
  })

  test('パネルの外（カレンダーのマス）を押したまま少し置いて離すと閉じ、押した所の下の物は押されない（S3-FRAME-104）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    const cell = await page.getByTestId('month-cell-2026-11-18').boundingBox()
    if (!cell) throw new Error('マンスリーのマスが見えていません')
    await page.mouse.move(cell.x + cell.width / 2, cell.y + cell.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(300)
    await page.mouse.up()
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    await page.waitForTimeout(300)
    await historySettled(page)
    expect(await hashOf(page)).toBe(MONTH)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
  })

  test('開いたまま読み込み直すと同じパネルで開き直し、幅を S にすると閉じずに下からのシートになる（S3-FRAME-019・106・TASK-149・151）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await page.reload()
    await expect(page.getByTestId('item-sheet')).toBeVisible()
    await expect(page.getByTestId('item-sheet').getByRole('heading')).toHaveText('タスク')
    await overSideColumn(page)
    await page.setViewportSize({ width: 412, height: 860 })
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'S')
    await expect(page.getByTestId('item-sheet')).toBeVisible()
    await shown(page)
    const sheet = await page.getByTestId('item-sheet').boundingBox()
    if (!sheet) throw new Error('シートが見えていません')
    expect(Math.round(sheet.x)).toBe(0)
    expect(Math.round(sheet.width)).toBe(412)
    expect(Math.abs(sheet.y + sheet.height - 860)).toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 1400, height: 900 })
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'L')
    await expect(page.getByTestId('item-sheet')).toBeVisible()
    await overSideColumn(page)
  })

  test('L の MIM（#/mim）の横の右の列から開いたパネルも右の列の上に出て、閉じると MIM へ戻る（S3-FRAME-041）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await page.getByTestId('open-mim').click()
    await expect.poll(() => hashOf(page)).toBe('/mim')
    await historySettled(page)
    await openDetailFromRow(page, 'task', LIST_IDS.quoteReply)
    await overSideColumn(page)
    await goBack(page)
    await expect(page.getByTestId('item-sheet')).toHaveCount(0)
    expect(await hashOf(page)).toBe('/mim')
  })
})

// ---------- リストのメニュー・小窓が開いている時の「戻る」（3.1・■34。開発） ----------

/** リストのメニュー・小窓（開いて、その物を返す） */
const POPUPS: readonly { name: string; list: ListName; open: (page: Page) => Promise<Locator> }[] = [
  {
    name: 'Task List の行の小さな月のカレンダー（「…」の［日付を決める］。S は下からのシート）',
    list: 'task',
    open: async (page) => {
      const menu = await openRowMenu(page, 'task', LIST_IDS.printDocs)
      await menu.getByRole('menuitem', { name: '日付を決める' }).click()
      return page.getByTestId('item-date-picker')
    },
  },
  {
    name: 'Task List の行の「…」のメニュー',
    list: 'task',
    open: (page) => openRowMenu(page, 'task', LIST_IDS.printDocs),
  },
  {
    name: 'Task List の［締め切り日］のメニュー',
    list: 'task',
    open: async (page) => {
      await page.getByTestId(listTestIds.taskChip('due')).click()
      return page.getByTestId('task-chip-due-menu')
    },
  },
  {
    name: 'Routine List の［指定］の小窓',
    list: 'routine',
    open: async (page) => {
      await page.getByTestId(listTestIds.routineCycle('weekly')).click()
      await page.getByTestId(listTestIds.routineSpecButton).click()
      return page.getByTestId(listTestIds.routineSpecPicker)
    },
  },
]

/**
 * そのリストを見て入力欄に打ち（入力欄からは外す）、メニュー・小窓を開いて back（端からのフリック・［戻る］）をする: 1回目はそれだけを
 * 閉じ、リストは開いたまま・打ちかけも端末の書きかけも残る。2回目でリストを畳み、打ちかけを捨てる（■34）。履歴は動かない
 */
async function backClosesPopupFirst(page: Page, popup: (typeof POPUPS)[number], back: () => Promise<void>) {
  await openLists(page, MONTH)
  const length = await historyLength(page)
  await showList(page, popup.list)
  const text = '取引先へ送る見積もりを直す'
  await listInput(page, popup.list).click()
  await page.keyboard.type(text)
  await draftStored(page, popup.list, text)
  await listInput(page, popup.list).blur()
  const opened = await popup.open(page)
  await expect(opened).toBeVisible()
  await back()
  await expect(opened).toHaveCount(0)
  await expectCollapsed(page, popup.list, false)
  await expect(listInput(page, popup.list)).toHaveValue(text)
  expect(await storedDraft(page, popup.list)).toContain(text)
  await expect(closeDialog(page)).toHaveCount(0)
  await back()
  await expectCollapsed(page, popup.list, true)
  await expect.poll(() => storedDraft(page, popup.list)).toBeNull()
  await expect(closeDialog(page)).toHaveCount(0)
  expect(await historyLength(page)).toBe(length)
}

test.describe(
  'S3 iPhone: リストのメニュー・小窓を開いている時のフリック（Chromium に iPhone の UA。3.1・■34）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA })

    test('Task List を畳むフリックは、件名の打ちかけといっしょに［締め切り日］［依頼者］のチップも捨て、読み込み直しても戻らない。行の中で件名を直している途中（打っている間）のフリックは、Esc と同じく保存せずにやめるだけで、畳むのは次のフリック（■34・■36。S3-FRAME-024）', async ({
      page,
    }) => {
      await openLists(page, MONTH)
      await showList(page, 'task')
      await listInput(page, 'task').click()
      await page.keyboard.type('名刺を頼む')
      await page.getByTestId(listTestIds.taskChip('due')).click()
      await page.getByRole('menuitem', { name: '明日', exact: true }).click()
      await page.getByTestId(listTestIds.taskChip('requester')).click()
      await page.getByTestId('task-chip-requester-input').fill('人事')
      await page.getByTestId('task-chip-requester-input').press('Enter')
      await expect(page.getByTestId(listTestIds.taskChip('requester'))).toHaveText('人事')
      await draftStored(page, 'task', '人事')
      // 行の件名をその場で直している途中（保存していない）
      await page.getByTestId(listTestIds.rowTitle('task', LIST_IDS.quoteReply)).click()
      const edit = page.getByTestId(listTestIds.rowEdit('task', LIST_IDS.quoteReply))
      await expect(edit).toBeFocused()
      await edit.fill('見積もりの返事を送る')
      await edgeFlick(page, 'left')
      // 直している途中のフリックは、Esc と同じく保存せずにやめるだけ（畳まない・入力欄の打ちかけとチップは残る。■36）
      await expect(edit).toHaveCount(0)
      await expectCollapsed(page, 'task', false)
      expect(await page.evaluate((id) => window.__ds.getData().items[id]?.title, LIST_IDS.quoteReply)).toBe('見積もりの返事')
      expect(await storedDraft(page, 'task')).toContain('人事')
      // 次のフリック（打っていない）で畳み、打ちかけとチップを捨てる（■34）
      await edgeFlick(page, 'left')
      await expectCollapsed(page, 'task', true)
      await expect.poll(() => storedDraft(page, 'task')).toBeNull()
      expect(await page.evaluate((id) => window.__ds.getData().items[id]?.title, LIST_IDS.quoteReply)).toBe('見積もりの返事')
      await page.reload()
      await expect(page.getByTestId('top-page')).toBeVisible()
      await showList(page, 'task')
      await expect(listInput(page, 'task')).toHaveValue('')
      await expect(page.getByTestId(listTestIds.taskChip('due'))).toHaveText('締め切り日')
      await expect(page.getByTestId(listTestIds.taskChip('requester'))).toHaveText('依頼者')
    })

    for (const popup of POPUPS) {
      test(`${popup.name}を開いている時のフリックは、それだけを閉じ、リストは開いたまま・打ちかけも残る。次のフリックで畳んで打ちかけを捨てる。ブラウザの履歴は増えず、積む・戻る・進むは呼ばない`, async ({
        page,
      }) => {
        await spyHistory(page)
        await backClosesPopupFirst(page, popup, () => edgeFlick(page, 'left'))
        expect(await historyCalls(page)).toEqual([])
      })
    }
  },
)

test.describe('S3 Android: リストのメニュー・小窓を開いている時の［戻る］（Pixel 7 のタブ。3.1・■34）', { tag: ['@s'] }, () => {
  for (const popup of POPUPS) {
    test(`${popup.name}を開いている時の［戻る］は、それだけを閉じ、リストは開いたまま・打ちかけも残る（閉じるかは聞かない）。次の［戻る］で畳んで打ちかけを捨てる`, async ({
      page,
    }) => {
      await backClosesPopupFirst(page, popup, () => goBack(page))
    })
  }
})

// ---------- 表示中（切り替えの列の下線。3.5）: 見えている高さがいちばん大きい区切り・払う指でページが動いても指を置いた時の物 ----------

/** 見えている所（切り替えの列の下の端から、画面の下の端まで） */
const viewBand = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector('[data-testid="top-switcher"]')!.getBoundingClientRect().bottom
    const bottom = Math.max(window.innerHeight, document.documentElement.clientHeight)
    return { top, bottom, height: bottom - top }
  })

/** 区切りごとの、見えている所に見えている高さ（calendar・routine・task・favorite） */
const seenHeights = (page: Page) =>
  page.evaluate(() => {
    const top = document.querySelector('[data-testid="top-switcher"]')!.getBoundingClientRect().bottom
    const bottom = Math.max(window.innerHeight, document.documentElement.clientHeight)
    const keys = ['calendar', 'routine', 'task', 'favorite']
    return Object.fromEntries(
      Array.from(document.querySelectorAll('.top-pane')).map((el, i) => {
        const r = el.getBoundingClientRect()
        return [keys[i], Math.round(Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top)))]
      }),
    ) as Record<'calendar' | ListName, number>
  })

/** そのリストの見出しの上の端（画面の上から） */
const headTopOf = (page: Page, list: ListName) =>
  listSection(page, list)
    .locator('.list-head')
    .first()
    .evaluate((e) => e.getBoundingClientRect().top)

/**
 * 切り替えの列で移った後、見出しを見えている所の4分の1ほど下まで戻す（指。PC はホイール。どちらも切り替えの列で移った後の固定を
 * 外す）。前の決め方では、見出しが切り替えの列のすぐ下に無いので、上の区切りが表示中になる所
 */
async function quarterDown(page: Page, list: ListName, via: 'finger' | 'wheel' = 'finger') {
  const band = await viewBand(page)
  const dy = Math.round(band.top + band.height / 4 - (await headTopOf(page, list)))
  if (via === 'wheel') {
    await page.mouse.move((page.viewportSize()?.width ?? 800) / 2, band.top + band.height / 2)
    await page.mouse.wheel(0, -dy)
  } else await fingerScroll(page, dy)
  await scrollSettled(page)
  const top = (await headTopOf(page, list)) - band.top
  expect(top, '見出しは切り替えの列のすぐ下より十分下').toBeGreaterThan(band.height / 8)
  expect(top).toBeLessThan(band.height / 2)
}

test.describe(
  'S3 表示中のリストを畳む: 見えている高さがいちばん大きい区切り（Chromium に iPhone の UA。3.5・■34）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA })

    for (const drift of [24, 80]) {
      test(`切り替えの列で Task List へ移ってすぐ、払う指が下へ ${drift}px 逸れてページがついて動いても（iPhone の WebKit）、Task List を畳む（モードは回さない）`, async ({
        page,
      }) => {
        await openLists(page, MONTH)
        await showList(page, 'task')
        const y = await page.evaluate(() => window.scrollY)
        await edgeFlickDrifting(page, 'left', drift)
        expect(await page.evaluate(() => window.scrollY), 'ページは払う指についていった').toBeLessThan(y - drift / 2)
        await expectCollapsed(page, 'task', true)
        await expect(page.getByTestId('view-month')).toBeVisible()
        expect(await hashOf(page)).toBe(MONTH)
      })
    }

    test('切り替えの列で移った後、見出しを指で4分の1ほど下まで戻しても、下線は Task List のままで、払うと Task List を畳む（モードは回さない）', async ({
      page,
    }) => {
      await openLists(page, MONTH)
      await showList(page, 'task')
      await quarterDown(page, 'task')
      await expect(page.getByTestId('top-jump-task')).toHaveAttribute('aria-current', 'true')
      await edgeFlick(page, 'left')
      await expectCollapsed(page, 'task', true)
      await expect(page.getByTestId('view-month')).toBeVisible()
    })

    test('Routine List と Task List を両方開いて、上に Routine List の終わりが見えていても、Task List の方が大きく見えていれば、払うと Task List を畳み、Routine List は開いたまま', async ({
      page,
    }) => {
      await openLists(page, MONTH)
      await showList(page, 'routine')
      await showList(page, 'task')
      await fingerScroll(page, 150)
      await scrollSettled(page)
      const seen = await seenHeights(page)
      expect(seen.routine, JSON.stringify(seen)).toBeGreaterThan(40)
      expect(seen.task, JSON.stringify(seen)).toBeGreaterThan(seen.routine)
      await expect(page.getByTestId('top-jump-task')).toHaveAttribute('aria-current', 'true')
      await edgeFlick(page, 'right')
      await expectCollapsed(page, 'task', true)
      await expectCollapsed(page, 'routine', false)
      await expect(page.getByTestId('view-month')).toBeVisible()
    })

    test('カレンダーと Task List がほぼ半分ずつ見えている時に、払う指が下へ逸れてページが動き、カレンダーの方が大きく見えるようになっても、指を置いた時の表示中（Task List）を畳む', async ({
      page,
    }) => {
      await openLists(page, MONTH)
      await showList(page, 'task')
      await fingerScroll(page, 120)
      // 上へ 1px ずつ戻して、Task List がほかのどれより 20px だけ大きく見えている所へ
      await page.evaluate(() => {
        const top = document.querySelector('[data-testid="top-switcher"]')!.getBoundingClientRect().bottom
        const bottom = Math.max(window.innerHeight, document.documentElement.clientHeight)
        const panes = Array.from(document.querySelectorAll('.top-pane'))
        const seen = (el: Element) => {
          const r = el.getBoundingClientRect()
          return Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top))
        }
        const task = panes[2]
        for (let i = 0; i < 1000; i++) {
          if (seen(task) - Math.max(...panes.filter((p) => p !== task).map(seen)) <= 20) break
          window.scrollBy({ top: -1, behavior: 'instant' })
        }
      })
      await scrollSettled(page)
      const seen = await seenHeights(page)
      expect(seen.task - seen.calendar, JSON.stringify(seen)).toBeGreaterThan(10)
      expect(seen.task - seen.calendar, JSON.stringify(seen)).toBeLessThanOrEqual(21)
      await expect(page.getByTestId('top-jump-task')).toHaveAttribute('aria-current', 'true')
      // 指が下へ 40px 逸れると、ページは 36px ほどついて動き、カレンダーの方が大きく見える所になる
      await edgeFlickDrifting(page, 'left', 40)
      await expectCollapsed(page, 'task', true)
      await expect(page.getByTestId('view-month')).toBeVisible()
      const after = await seenHeights(page)
      expect(after.calendar, JSON.stringify(after)).toBeGreaterThan(seen.calendar + 20)
    })

    test('いちばん上で見出しの［▾］で開いたリストが下に見えていても、カレンダーの方が大きく見えていれば、下線はカレンダーで、払うとモードを回す（リストは開いたまま。今までどおり）', async ({
      page,
    }) => {
      await openLists(page, MONTH)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)
      await listFold(page, 'routine').tap()
      await expectCollapsed(page, 'routine', false)
      await scrollSettled(page)
      const seen = await seenHeights(page)
      expect(seen.calendar, JSON.stringify(seen)).toBeGreaterThan(seen.routine)
      expect(seen.routine).toBeGreaterThan(0)
      await expect(page.getByTestId('top-jump-calendar')).toHaveAttribute('aria-current', 'true')
      await edgeFlick(page, 'left')
      await expect(page.getByTestId('view-week')).toBeVisible()
      await expectCollapsed(page, 'routine', false)
    })
  },
)

test.describe('S3 表示中のリストを畳む（Pixel 7 のタブの［戻る］。3.5・■34）', { tag: ['@s'] }, () => {
  test('Task List の見出しを指で4分の1ほど下まで戻した時の［戻る］も、聞かずに Task List を畳む（閉じるかは聞かない）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'task')
    await quarterDown(page, 'task')
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
  })
})

test.describe('S3 表示中のリストを畳む（M の幅の PC のブラウザの戻る。3.5・■34）', { tag: ['@pc'] }, () => {
  test('Task List の見出しをホイールで4分の1ほど下まで戻した時の「戻る」も、Task List を畳む（閉じるかは聞かない）', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 800, height: 900 })
    await openLists(page, MONTH)
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    await showList(page, 'task')
    await quarterDown(page, 'task', 'wheel')
    await expect(page.getByTestId('top-jump-task')).toHaveAttribute('aria-current', 'true')
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
  })
})

test.describe('S3 表示中のリストを畳む（タブレットの［戻る］。3.5・■34）', { tag: ['@m'] }, () => {
  test('Task List の見出しを指で4分の1ほど下まで戻した時の［戻る］も、聞かずに Task List を畳む', async ({ page }) => {
    await openLists(page, MONTH)
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    await showList(page, 'task')
    await quarterDown(page, 'task')
    await goBack(page)
    await expectCollapsed(page, 'task', true)
    await expect(closeDialog(page)).toHaveCount(0)
  })
})

// ---------- 切り替えの列で短いリストへ移った後: ページが動くまでは押した物のまま（3.5） ----------

/** Routine List は1件だけ、Task List は作り物より 30件多い（短いリストのすぐ下に、大きく開いたリスト） */
function shortAboveLong(): Partial<AppData> {
  const base = listData()
  const t0 = base.items[LIST_IDS.printDocs]
  const items: Record<string, Item> = {}
  for (let i = 0; i < 30; i++) {
    const id = `more-t-${i}`
    items[id] = {
      ...t0,
      id,
      title: `書類の整理 ${i + 1}`,
      order: t0.order + 1000 + i,
      createdAt: t0.createdAt + 1000 + i,
      updatedAt: t0.updatedAt + 1000 + i,
    }
  }
  return { routines: { [LIST_IDS.stretch]: base.routines[LIST_IDS.stretch] }, routineChecks: {}, items }
}

/**
 * Task List を開いてから、切り替えの列で1件だけの Routine List へ移る（下の Task List の方が大きく見えている）。Routine List の行の
 * チェックを押して（ページは動かない）も、下線は Routine List のまま
 */
async function jumpToShortThenCheck(page: Page, press: 'tap' | 'click') {
  await openLists(page, MONTH, { extra: shortAboveLong() })
  await showList(page, 'task')
  await showList(page, 'routine')
  const seen = await seenHeights(page)
  expect(seen.task, JSON.stringify(seen)).toBeGreaterThan(seen.routine)
  const y = await page.evaluate(() => window.scrollY)
  const check = page.getByTestId(listTestIds.rowCheck('routine', LIST_IDS.stretch))
  if (press === 'tap') await check.tap()
  else await check.click()
  await afterFold(page)
  await scrollSettled(page)
  expect(await page.evaluate(() => window.scrollY), 'ページは動かない').toBe(y)
  await expect(page.getByTestId('top-jump-routine')).toHaveAttribute('aria-current', 'true')
}

test.describe(
  'S3 切り替えの列で短いリストへ移った後、行を押してもページが動くまでは下線はそのリストで、そのリストを畳む（Chromium に iPhone の UA 440×956。3.5・■34）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

    test('1件だけの Routine List へ移って行のチェックを押した後に払うと、下の大きく開いた Task List でなく Routine List を畳む', async ({
      page,
    }) => {
      await jumpToShortThenCheck(page, 'tap')
      await edgeFlick(page, 'left')
      await expectCollapsed(page, 'routine', true)
      await expectCollapsed(page, 'task', false)
      await expect(page.getByTestId('view-month')).toBeVisible()
      expect(await hashOf(page)).toBe(MONTH)
    })
  },
)

test.describe(
  'S3 切り替えの列で短いリストへ移った後（M の幅の PC 800×1200 のブラウザの戻る。3.5・■34）',
  { tag: ['@pc'] },
  () => {
    test('1件だけの Routine List へ移って行のチェックを押した後の「戻る」は、下の大きく開いた Task List でなく Routine List を畳む（閉じるかは聞かない）', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 800, height: 1200 })
      await jumpToShortThenCheck(page, 'click')
      await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
      await goBack(page)
      await expectCollapsed(page, 'routine', true)
      await expectCollapsed(page, 'task', false)
      await expect(closeDialog(page)).toHaveCount(0)
    })
  },
)
