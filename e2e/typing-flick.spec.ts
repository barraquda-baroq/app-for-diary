// 打っている間の端からのフリック（docs/SPEC.md の 3.1・12.1・22. の ■36 の作者の答え）の E2E: iPhone・iPad で、カレンダー・MIM の画面の
// 3つのリストの入力欄・行の中で直している欄で打っている時と、すばやく足すを開いている時に画面の端から払うと、打っていた物をやめて
// 欄（とキーボード）を閉じるだけ: 打ちかけ・チップ・端末の書きかけは消え、欄からフォーカスが外れ、行き先・モード・ページの位置・
// ブラウザの履歴の数は替わらず、リストは開いたまま（作者「入力中の払いは、入力画面のキャンセルのみで、モード移行はなしでいいです」
// 「画面の上下移動もなし、入力のキャンセルと入力ボックスを閉じるだけでいいです」）。打っていない時の次のフリックは今までどおり
// （■34 で見ている開いたリストを畳む・モードを回す）。打っている欄が見える所の上の外にあって、やめて縮んでも、見えている物は動かない
// （WebKit と同じくスクロールの錨を止めて確かめる。錨のある Chromium のままでも、ブラウザが保った分に足して送らない）。欄の上の端が
// 少しだけ隠れている時は隠れていた分だけ送り（［依頼者］の欄で打っている時は、上の書きかけの入力欄の隠れていた分まで）、すばやく
// 足す（S の週の中）も同じく保ち（週の中が溢れていない時は、ページも送らない。週の中がいちばん上で送れない時は、送らず記録もしない）、
// ページのいちばん下ではいちばん下の空きを足して位置を保つ（縮んでページが画面より短くなる時も）。
// やめた時は打っていた所（そのリスト）を表示中にするので、打っていない次のフリックはそのリストをその場で畳む（見出しを指で画面の
// 真ん中まで動かした時も、マンスリーのいちばん上で見出しの［▾］で開いてキーボードの送りで見出しが画面の真ん中ほどに来た時も。
// その間に端に触れただけ・払いにならなかった指でも、ページが動かなければそのまま。2回目の払いの初めが縦に寄っていても、払う指に
// ページがついて動いても。3.5・22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力をやめた後のフリックでリストが畳まれない）」）。
// Android（Pixel 7）・PC の［戻る］は今までどおり（打っていても畳む・閉じるかを聞く）。iPhone は Chromium に iPhone の UA（ブラウザの
// 履歴は1つのまま）、iPad は縦向き（M）・横向き（L）の UA。指は e2e/helpers.ts の
// edgeFlick（iPhone と同じく 12px で pointer を取り消す合成した指）で、打っている欄の上から始めない高さ（欄の上からはフリックに
// しない。3.1）で払う。データは作り物（e2e/fixtures/listData.ts）
import { devices, expect, test, type Locator, type Page } from '@playwright/test'
import type { AppData, Item } from '../src/domain/types'
import { LIST_IDS, listData, LONG_FAVORITE_ID, longFavorites } from './fixtures/listData'
import {
  collectDiagnosticsOnFailure,
  edgeFlick,
  fakeKeyboard,
  fingerScroll,
  goBack,
  historyCalls,
  historySettled,
  historyShape,
  iosCancelledTouch,
  spyHistory,
} from './helpers'
import {
  expectCollapsed,
  LIST_NAMES,
  listFold,
  listInput,
  listSection,
  listTestIds,
  openLists,
  openRowMenu,
  openStackedList,
  pageScrollStill,
  storedDraft,
  type ListName,
} from './listHelpers'
import { imeConfirm, imeRefocused, imeStuck, imeType, installWebkitIme } from './webkitIme'

collectDiagnosticsOnFailure()

const IPHONE_UA = devices['iPhone 14'].userAgent
const IPAD_UA = devices['iPad Pro 11'].userAgent
const MONTH = '/month/2026-11'
const WEEK = '/week/2026-11-08'
const DAY = '/day/2026-11-10'

const hashOf = (page: Page) => page.evaluate(() => window.location.hash.slice(1))
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY))
const historyLength = (page: Page) => page.evaluate(() => history.length)
const focused = (target: Locator) => target.evaluate((el) => el === document.activeElement)
const countByTitle = (page: Page, title: string) =>
  page.evaluate((t) => Object.values(window.__ds.getData().items).filter((i) => i.title === t).length, title)

/** 打った字が端末の書きかけに控えられるまで待つ */
async function draftStored(page: Page, list: ListName, text: string) {
  await expect.poll(() => storedDraft(page, list)).toContain(text)
}

/** 払う高さ: 打っている欄（target）の上から始めない所（欄が画面の下の半分なら上の 1/4、上の半分なら下の 3/4） */
async function flickY(page: Page, target: Locator): Promise<number> {
  const box = await target.boundingBox()
  const h = page.viewportSize()?.height ?? 800
  if (!box) return Math.round(h * 0.5)
  return box.y + box.height / 2 > h / 2 ? Math.round(h * 0.25) : Math.round(h * 0.75)
}

/** 払った後、落ち着くまで（離した所の click を打ち消す間は edgeFlick が待つ） */
async function settled(page: Page) {
  await historySettled(page)
  await pageScrollStill(page)
}

/**
 * 打っている間のフリックが入力をやめるだけだったこと: 欄は空・フォーカスは外れ・端末の書きかけは無く、行き先・ページの位置
 * （±1px）・ブラウザの履歴の数は同じ、リストは開いたまま
 */
async function onlyCancelled(page: Page, list: ListName, before: { hash: string; y: number; length: number }): Promise<void> {
  await expect(listInput(page, list)).toHaveValue('')
  expect(await focused(listInput(page, list))).toBe(false)
  await expect.poll(() => storedDraft(page, list)).toBeNull()
  await settled(page)
  expect(await hashOf(page)).toBe(before.hash)
  expect(Math.abs((await scrollY(page)) - before.y)).toBeLessThanOrEqual(1)
  expect(await historyLength(page)).toBe(before.length)
  await expectCollapsed(page, list, false)
}

/** そのリストの入力欄に打つ（Task List は［締め切り日］も「明日」にして、入力欄へ戻る） */
async function typeInto(page: Page, list: ListName, text: string) {
  const input = listInput(page, list)
  await input.click()
  await page.keyboard.type(text)
  if (list === 'task') {
    await page.getByTestId(listTestIds.taskChip('due')).click()
    await page.getByRole('menuitem', { name: '明日', exact: true }).click()
    await expect(page.getByTestId(listTestIds.taskChip('due'))).not.toHaveText('締め切り日')
    await input.click()
  }
  await expect(input).toBeFocused()
  await draftStored(page, list, text)
}

/**
 * そのリストを切り替えの列で開いて先頭へ（scroll の時は、続けて見出しを画面の真ん中まで指で動かす。本物の指なので、切り替えの列で
 * 移った後の固定も外れ、表示中は見えている高さで決め直す）
 */
async function showList(page: Page, list: ListName, how: 'switch' | 'scroll') {
  await openStackedList(page, list)
  if (how === 'scroll') {
    const top = await listSection(page, list)
      .locator('.list-head')
      .first()
      .evaluate((e) => e.getBoundingClientRect().top)
    await fingerScroll(page, Math.round((page.viewportSize()?.height ?? 800) / 2 - top))
    const moved = await listSection(page, list)
      .locator('.list-head')
      .first()
      .evaluate((e) => e.getBoundingClientRect().top)
    expect(moved, '見出しは画面の真ん中ほど').toBeGreaterThan(top + 150)
  }
  await pageScrollStill(page)
}

/** 端の幅（初めの 44px）の中で、target の上の点（右の端から 40px。target の右の端の 2px 内）。入らなければ落とす */
async function rightEdgePointOn(page: Page, target: Locator): Promise<{ x: number; y: number }> {
  const vw = page.viewportSize()?.width ?? 412
  const box = await target.boundingBox()
  if (!box) throw new Error('押す物が見えません')
  const x = Math.max(box.x + 2, vw - 40)
  expect(x, `右の端の幅（${vw - 44}px から）の中に押す物がある`).toBeLessThanOrEqual(box.x + box.width - 2)
  return { x, y: Math.round(box.y + box.height / 2) }
}

/** その点から左へ 160px 払う（e2e/helpers.ts の iosCancelledTouch。iPhone と同じく少し動いた所で pointer を取り消す。pointer が先の順） */
async function flickLeftFrom(page: Page, from: { x: number; y: number }, stepMs = 12) {
  const points = Array.from({ length: 11 }, (_, i) => ({ x: from.x - 16 * i, y: from.y - i }))
  await iosCancelledTouch(page, points, { stepMs })
  await page.waitForTimeout(320)
}

/** Chromium の変換（IME）で、変換の途中の字を置く（決めていない字） */
async function composeText(page: Page, text: string) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
}

// ---------- iPhone（Chromium に iPhone の UA。ブラウザの履歴は1つのまま） ----------
test.describe('■36 iPhone: 打っている間の端からのフリックは入力をやめるだけ（Chromium に iPhone の UA）', { tag: ['@s'] }, () => {
  test.use({ userAgent: IPHONE_UA })

  for (const list of ['routine', 'task', 'favorite'] as const) {
    for (const how of ['switch', 'scroll'] as const) {
      test(`${list}（${how === 'switch' ? '切り替えの列で開いた' : '見出しを画面の真ん中まで指で動かした'}）: 打って左の端から・右の端から払うと、打ちかけ・チップ・書きかけを消して欄から外すだけ（行き先・モード・ページの位置・履歴の数はそのまま、リストは開いたまま）。打っていない次のフリックは、そのリストをその場で畳む（モードは回さない）`, async ({
        page,
      }) => {
        await spyHistory(page)
        await openLists(page, MONTH)
        const length = await historyLength(page)
        await showList(page, list, how)
        for (const side of ['left', 'right'] as const) {
          await typeInto(page, list, `${side}から払う前の字`)
          const before = { hash: await hashOf(page), y: await scrollY(page), length }
          await edgeFlick(page, side, { y: await flickY(page, listInput(page, list)) })
          await onlyCancelled(page, list, before)
          await expect(page.getByTestId('view-month')).toBeVisible()
          if (list === 'task') await expect(page.getByTestId(listTestIds.taskChip('due'))).toHaveText('締め切り日')
        }
        // 打っていない時のフリック: やめた時に打っていた所（このリスト）を表示中にしているので、このリストをその場で畳む（■34。
        // モードは回さない・ページも動かさない。3.5）
        await expect(page.getByTestId(`top-jump-${list}`)).toHaveAttribute('aria-current', 'true')
        const y = await scrollY(page)
        await edgeFlick(page, 'left', { y: await flickY(page, listInput(page, list)) })
        await expectCollapsed(page, list, true)
        await expect(page.getByTestId('view-month')).toBeVisible()
        await settled(page)
        expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(1)
        await historySettled(page)
        expect(await historyLength(page)).toBe(length)
        expect(await historyCalls(page)).toEqual([])
      })
    }
  }

  test('Task List の行の件名をその場で直している時に払うと、Esc と同じく保存せずにやめて欄から外す（件名はそのまま・モードも位置もそのまま・リストは開いたまま）', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, MONTH)
    const length = await historyLength(page)
    await showList(page, 'task', 'switch')
    const title = page.getByTestId(listTestIds.rowTitle('task', LIST_IDS.quoteReply))
    await title.click()
    const edit = page.getByTestId(listTestIds.rowEdit('task', LIST_IDS.quoteReply))
    await expect(edit).toBeFocused()
    await edit.fill('見積もりの返事を今日送る')
    const before = { hash: await hashOf(page), y: await scrollY(page) }
    await edgeFlick(page, 'left', { y: await flickY(page, edit) })
    await expect(edit).toHaveCount(0)
    await expect(title).toBeVisible()
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/INPUT|TEXTAREA/)
    expect(await page.evaluate((id) => window.__ds.getData().items[id]?.title, LIST_IDS.quoteReply)).toBe('見積もりの返事')
    await settled(page)
    expect(await hashOf(page)).toBe(before.hash)
    expect(Math.abs((await scrollY(page)) - before.y)).toBeLessThanOrEqual(1)
    await expect(page.getByTestId('view-month')).toBeVisible()
    await expectCollapsed(page, 'task', false)
    expect(await historyLength(page)).toBe(length)
    expect(await historyCalls(page)).toEqual([])
  })

  for (const mode of [
    { name: '週', path: WEEK, plus: 'week-add-2026-11-12-work', key: 'diary-studio:draft:quick:2026-11-12:work', next: DAY },
    { name: '日', path: DAY, plus: 'day-add-work', key: 'diary-studio:draft:quick:2026-11-10:work', next: '/year/2026' },
  ]) {
    test(`すばやく足す（${mode.name}）に字を打ったまま左の端から・右の端から払うと、足さずに閉じ、書きかけも消すだけ（モード・行き先・ページの位置はそのまま）。次のフリックでモードを回す`, async ({
      page,
    }) => {
      await spyHistory(page)
      await openLists(page, mode.path)
      const length = await historyLength(page)
      const input = page.getByTestId('quick-add-input')
      const plus = page.getByTestId(mode.plus)
      for (const side of ['left', 'right'] as const) {
        await plus.tap()
        await input.fill(`${side}で捨てる字`)
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), mode.key)).toBe(`${side}で捨てる字`)
        const before = { hash: await hashOf(page), y: await scrollY(page) }
        await edgeFlick(page, side, { y: await flickY(page, input) })
        await expect(input).toHaveCount(0)
        expect(await countByTitle(page, `${side}で捨てる字`)).toBe(0)
        await expect(page.locator('.toast', { hasText: '足しました' })).toHaveCount(0)
        expect(await page.evaluate((k) => localStorage.getItem(k), mode.key)).toBeNull()
        await settled(page)
        expect(await hashOf(page)).toBe(before.hash)
        expect(Math.abs((await scrollY(page)) - before.y)).toBeLessThanOrEqual(1)
      }
      // 開き直すと空
      await plus.tap()
      await expect(input).toHaveValue('')
      await page.keyboard.press('Escape')
      await expect(input).toHaveCount(0)
      // 打っていない時のフリックはモードを回す（左の端から: 週→日・日→年）
      await edgeFlick(page, 'left')
      await expect.poll(() => hashOf(page)).toBe(mode.next)
      await historySettled(page)
      expect(await historyLength(page)).toBe(length)
      expect(await historyCalls(page)).toEqual([])
    })
  }

  test('Task List の入力欄で変換の途中に、右の端の幅の中の［足す］から払っても、打ちかけ（変換の途中の字も）を捨てて欄から外すだけ（［足す］が押した時に変換を決めるため欄から外していても。畳まない・ページも動かない）', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, MONTH)
    const length = await historyLength(page)
    await showList(page, 'task', 'switch')
    const input = listInput(page, 'task')
    await input.click()
    await page.keyboard.type('会議室')
    await draftStored(page, 'task', '会議室')
    await composeText(page, 'よやく')
    await expect(input).toHaveValue('会議室よやく')
    const before = { hash: await hashOf(page), y: await scrollY(page), length }
    await flickLeftFrom(page, await rightEdgePointOn(page, page.getByTestId(listTestIds.add('task'))))
    await onlyCancelled(page, 'task', before)
    expect(await countByTitle(page, '会議室よやく')).toBe(0)
    expect(await historyCalls(page)).toEqual([])
  })

  test('すばやく足すで変換の途中に、右の端の幅の中の［足す］（✓）から払っても、足さずに閉じて書きかけも消すだけ（指を取られてから離すまでが長くても。モードは回さない）', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, WEEK)
    const length = await historyLength(page)
    // いちばん右の「＋」（その✓が右の端の幅に入る）
    const plusId = await page.evaluate(() => {
      const all = [...document.querySelectorAll('[data-testid^="week-add-"]')]
      all.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right)
      return all[0]?.getAttribute('data-testid') ?? ''
    })
    const [, date, kind] = /^week-add-(\d{4}-\d{2}-\d{2})-(\w+)$/.exec(plusId) ?? []
    expect(date).toBeTruthy()
    const key = `diary-studio:draft:quick:${date}:${kind}`
    const plus = page.getByTestId(plusId)
    await plus.scrollIntoViewIfNeeded()
    await plus.tap()
    const input = page.getByTestId('quick-add-input')
    await expect(input).toBeFocused()
    await page.keyboard.type('かい')
    await composeText(page, 'ぎ')
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBe('かいぎ')
    const before = { hash: await hashOf(page), y: await scrollY(page) }
    await flickLeftFrom(page, await rightEdgePointOn(page, page.getByTestId('quick-add-button')), 30)
    await expect(input).toHaveCount(0)
    await page.waitForTimeout(300)
    expect(await countByTitle(page, 'かいぎ')).toBe(0)
    await expect(page.locator('.toast', { hasText: '足しました' })).toHaveCount(0)
    expect(await page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
    await settled(page)
    expect(await hashOf(page)).toBe(before.hash)
    expect(Math.abs((await scrollY(page)) - before.y)).toBeLessThanOrEqual(1)
    expect(await historyLength(page)).toBe(length)
    expect(await historyCalls(page)).toEqual([])
  })
})

// ---------- 変換の途中にやめた後に打てなくなる（WebKit の変換を真似る。22. の「段階3の2回目の答えの結合の版（c36306b）を試した答え（入力のキャンセルの後に打てなくなる）」） ----------
test.describe(
  'iPhone: 変換の途中に端から払って入力をやめた後も、どの欄にも打った字が入る（e2e/webkitIme.ts で WebKit の変換を真似る。Chromium に iPhone の UA）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA })

    test('作者の記録と同じ順（S の週のすばやく足す2回・Routine List 2回・Task List 2回。どれも変換の途中に右の端から払う）でやめた後も、Routine・Task の入力欄・週のすばやく足す・ツールバーの＋の登録の画面の件名・日のすばやく足すに打った字が入り、足せる', async ({
      page,
    }) => {
      await installWebkitIme(page)
      await openLists(page, WEEK)
      const quick = page.getByTestId('quick-add-input')
      for (const text of ['かいぎ', 'しりょう']) {
        await page.getByTestId('week-add-2026-11-12-work').tap()
        await expect(quick).toBeFocused()
        expect(await imeType(page, text)).toBe(true)
        await edgeFlick(page, 'right', { y: await flickY(page, quick) })
        await expect(quick).toHaveCount(0)
      }
      for (const list of ['routine', 'task'] as const) {
        await showList(page, list, 'switch')
        const input = listInput(page, list)
        for (const text of ['さんぽ', 'よむ']) {
          await input.click()
          await expect(input).toBeFocused()
          expect(await imeType(page, text)).toBe(true)
          await edgeFlick(page, 'right', { y: await flickY(page, input) })
          await expect(input).toHaveValue('')
          // キーボードが変換を決める時に WebKit が欄へフォーカスを戻しても、捨てた字は戻らず、フォーカスもまた外れる
          await expect.poll(() => imeRefocused(page)).toBeGreaterThan(0)
          await expect(input).not.toBeFocused()
          await expect(input).toHaveValue('')
        }
      }
      expect(await countByTitle(page, 'かいぎ')).toBe(0)

      /** 押して（フォーカスして）text を打ち、候補を押して決める */
      const typeIn = async (target: Locator, text: string) => {
        await target.click()
        await expect(target).toBeFocused()
        expect(await imeType(page, text), `${text} を打つと欄に字が入る`).toBe(true)
        await imeConfirm(page)
        await expect(target).toHaveValue(text)
      }
      await showList(page, 'routine', 'switch')
      await typeIn(listInput(page, 'routine'), '散歩')
      await page.getByTestId(listTestIds.add('routine')).click()
      await expect(listSection(page, 'routine')).toContainText('散歩')
      await showList(page, 'task', 'switch')
      await typeIn(listInput(page, 'task'), '名刺')
      await page.getByTestId(listTestIds.add('task')).click()
      await expect.poll(() => countByTitle(page, '名刺')).toBe(1)
      const plus = page.getByTestId('week-add-2026-11-13-work')
      await plus.scrollIntoViewIfNeeded()
      await plus.tap()
      await typeIn(quick, '会議')
      await page.keyboard.press('Enter')
      await expect.poll(() => countByTitle(page, '会議')).toBe(1)
      await page.keyboard.press('Escape')
      await expect(quick).toHaveCount(0)
      await page.getByTestId('cal-add').click()
      const title = page.getByTestId('item-title')
      await expect(title).toBeFocused()
      await typeIn(title, '眼科の予約')
      await page.getByTestId('item-register').click()
      await expect.poll(() => countByTitle(page, '眼科の予約')).toBe(1)
      await page.evaluate((path) => (window.location.hash = path), DAY)
      await expect(page.getByTestId('view-day')).toBeVisible()
      await page.getByTestId('day-add-work').tap()
      await typeIn(quick, '日の予定')
      await page.keyboard.press('Enter')
      await expect.poll(() => countByTitle(page, '日の予定')).toBe(1)
      expect(await imeStuck(page)).toBe(false)
    })

    test('すばやく足すで変換の途中にツールバーの＋を押す: 見えている字を1回だけ足して閉じ、開いた登録の画面の件名に打った字が入る（打てなくならない）', async ({
      page,
    }) => {
      await installWebkitIme(page)
      await openLists(page, WEEK)
      const quick = page.getByTestId('quick-add-input')
      await page.getByTestId('week-add-2026-11-12-work').tap()
      await expect(quick).toBeFocused()
      expect(await imeType(page, 'かいぎ')).toBe(true)
      await page.getByTestId('cal-add').tap()
      const title = page.getByTestId('item-title')
      await expect(title).toBeVisible()
      await expect(quick).toHaveCount(0)
      await expect.poll(() => countByTitle(page, 'かいぎ')).toBe(1)
      await title.click()
      await expect(title).toBeFocused()
      expect(await imeType(page, 'がんか')).toBe(true)
      await imeConfirm(page)
      await expect(title).toHaveValue('がんか')
      expect(await imeStuck(page)).toBe(false)
    })
  },
)

/** 端からのフリック（後に待たない。変換の終わりを待っている間に、続けてもう一度払う） */
async function quickFlick(page: Page, side: 'left' | 'right', y: number, x0?: number) {
  const w = page.viewportSize()?.width ?? 440
  const from = x0 ?? (side === 'left' ? 3 : w - 3)
  const dx = side === 'left' ? 160 : -160
  const points = Array.from({ length: 11 }, (_, i) => ({ x: Math.round(from + (dx * i) / 10), y: y - Math.round((12 * i) / 10) }))
  await iosCancelledTouch(page, points)
}

test.describe(
  'iPhone 440×956: 変換の途中にやめた後の次のフリック・小さな画面を払って閉じる・行の中の直しから離れる（e2e/webkitIme.ts で WebKit の変換を真似る）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

    test('打っていた欄の上の端が見える所の上にはみ出していて、変換の途中に払ってやめ、変換が決まる前（キーボードが遅く決める）にもう一度払ってそのリストを畳む: 畳んだ後にページは動かない（やめた時に測った戻しを後から当てない）', async ({
      page,
    }) => {
      await installWebkitIme(page, { lateMs: 250 })
      await keepSwipeLog(page)
      await openLists(page, MONTH, { extra: longFavorites() })
      await stopScrollAnchoring(page)
      await openStackedList(page, 'favorite')
      const input = listInput(page, 'favorite')
      await input.click()
      await input.fill(['1行目の書きかけ', '2行目の書きかけ', '3行目の書きかけ', '4行目の書きかけ\n'].join('\n'))
      await expect(input).toBeFocused()
      expect(await imeType(page, 'さんぽ')).toBe(true)
      const lo = await page.getByTestId('top-switcher').evaluate((e) => e.getBoundingClientRect().bottom)
      const above = Math.round((await rectOf(input)).top - (lo - 30))
      await page.evaluate((dy) => window.scrollBy({ top: dy, behavior: 'instant' }), above)
      await pageScrollStill(page)
      expect((await rectOf(input)).top, '入力欄の上の端は見える所の上の外').toBeLessThan(lo - 20)
      await quickFlick(page, 'left', 600)
      await quickFlick(page, 'left', 600)
      await expectCollapsed(page, 'favorite', true)
      const y = await scrollY(page)
      const ys: number[] = []
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(50)
        ys.push(await scrollY(page))
      }
      await pageScrollStill(page)
      ys.push(await scrollY(page))
      expect(
        Math.max(...ys.map((v) => Math.abs(v - y))),
        `畳んだ後にページが動いた（px。${ys.map((v) => v - y).join(',')}）`,
      ).toBeLessThanOrEqual(1)
      await expect(input).toHaveValue('')
      expect(await imeStuck(page)).toBe(false)
      const log = await swipeLogOf(page)
      expect(log.slice(log.lastIndexOf('"action":"list"'))).not.toContain('type-cancel-keep')
    })

    for (const list of LIST_NAMES)
      test(`${list}: 変換の途中に払ってやめ、変換が決まる前に、次の払いを入力欄の上の左の端の幅の中から始める: そのリストを畳み、捨てた字は欄にも書きかけにも戻らない（払う指は mousedown を送らないので、WebKit が戻したフォーカスを人が戻したと見ない）`, async ({
        page,
      }) => {
        await installWebkitIme(page, { lateMs: 250 })
        await openLists(page, MONTH)
        await listFold(page, list).tap()
        await expectCollapsed(page, list, false)
        await pageScrollStill(page)
        const input = listInput(page, list)
        await input.tap()
        await expect(input).toBeFocused()
        await fakeKeyboard(page, KEYBOARD.iphone)
        await pageScrollStill(page)
        expect(await imeType(page, 'さんぽ')).toBe(true)
        const box = (await input.boundingBox())!
        const fy = Math.round(box.y + Math.min(box.height / 2, 14))
        const hit = await page.evaluate(
          ({ x, y }) => (document.elementFromPoint(x, y) as HTMLElement | null)?.dataset?.testid ?? null,
          { x: 40, y: fy },
        )
        expect(hit, '次の払いは入力欄の上から').toBe(listTestIds.input(list))
        await quickFlick(page, 'right', await flickY(page, input))
        await page.waitForTimeout(10)
        await quickFlick(page, 'left', fy, 40)
        await page.waitForTimeout(700)
        await fakeKeyboard(page, 0)
        await settled(page)
        await expectCollapsed(page, list, true)
        await expect(input).toHaveValue('')
        expect(await storedDraft(page, list)).toBeNull()
        expect(await imeStuck(page)).toBe(false)
      })

    test('登録の画面の件名に変換の途中のまま端から払う: 書きかけを聞かずに捨てて閉じ（■27。変換が終わってから）、何も足さず、その後も Routine の入力欄に打った字が入る', async ({
      page,
    }) => {
      await installWebkitIme(page)
      await openLists(page, WEEK)
      await page.getByTestId('cal-add').click()
      const title = page.getByTestId('item-title')
      await expect(title).toBeFocused()
      expect(await imeType(page, 'かいぎ')).toBe(true)
      await edgeFlick(page, 'right', { y: await flickY(page, title) })
      await expect(page.getByTestId('item-sheet')).toHaveCount(0)
      await expect(page.getByRole('dialog', { name: '書きかけを捨てますか？' })).toHaveCount(0)
      expect(await countByTitle(page, 'かいぎ')).toBe(0)
      expect(await imeStuck(page)).toBe(false)
      await showList(page, 'routine', 'switch')
      const input = listInput(page, 'routine')
      await input.click()
      await expect(input).toBeFocused()
      expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
      await imeConfirm(page)
      await expect(input).toHaveValue('散歩')
    })

    test('Task List の行の件名をその場で直していて、変換の途中のまま切り替えの列を押す: 変換が終わってから見えている字で保存して閉じ、その後も打った字が入る', async ({
      page,
    }) => {
      await installWebkitIme(page)
      await openLists(page, WEEK)
      await openStackedList(page, 'task')
      await page.getByTestId(listTestIds.rowTitle('task', LIST_IDS.quoteReply)).click()
      const edit = page.getByTestId(listTestIds.rowEdit('task', LIST_IDS.quoteReply))
      await expect(edit).toBeFocused()
      expect(await imeType(page, 'へんしん')).toBe(true)
      await page.getByTestId('top-jump-calendar').tap()
      await expect(edit).toHaveCount(0)
      await expect
        .poll(() => page.evaluate((id) => window.__ds.getData().items[id]?.title, LIST_IDS.quoteReply))
        .toBe('見積もりの返事へんしん')
      expect(await imeStuck(page)).toBe(false)
      await showList(page, 'routine', 'switch')
      const input = listInput(page, 'routine')
      await input.click()
      expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
      await imeConfirm(page)
      await expect(input).toHaveValue('散歩')
    })

    for (const [list, id, fieldId, removeId] of [
      ['routine', LIST_IDS.stretch, 'routine-panel-title', 'routine-panel-delete'],
      ['favorite', LIST_IDS.bakery, 'favorite-panel-text', 'favorite-panel-remove'],
    ] as const)
      test(`${list}: ［詳しく］の欄を変換の途中のまま［削除］を押す: 変換が終わってからゴミ箱へ移して閉じ、その後も Routine の入力欄に打った字が入る`, async ({
        page,
      }) => {
        await installWebkitIme(page, { lateMs: 150 })
        await openLists(page, WEEK)
        await openStackedList(page, list)
        const menu = await openRowMenu(page, list, id)
        await menu.getByRole('menuitem', { name: '詳しく' }).click()
        await historySettled(page)
        const el = page.getByTestId(fieldId)
        await el.tap()
        await expect(el).toBeFocused()
        expect(await imeType(page, 'かいぎ')).toBe(true)
        await page.getByTestId(removeId).tap()
        await expect(page.locator('.modal')).toHaveCount(0)
        await historySettled(page)
        await expect
          .poll(() =>
            page.evaluate(
              ({ l, rid }) =>
                Boolean(l === 'routine' ? window.__ds.getData().routines[rid] : window.__ds.getData().favorites[rid]),
              { l: list, rid: id },
            ),
          )
          .toBe(false)
        expect(await imeStuck(page)).toBe(false)
        await showList(page, 'routine', 'switch')
        const input = listInput(page, 'routine')
        await input.click()
        expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
        await imeConfirm(page)
        await expect(input).toHaveValue('散歩')
      })

    test('詳細の画面の件名を変換の途中のまま、複製のお知らせの［開く］を押す: 変換が終わってから複製の詳細に替え、その件名にも打った字が入る', async ({
      page,
    }) => {
      await installWebkitIme(page, { lateMs: 150 })
      await openLists(page, WEEK, { extra: { items: { d1: dupItem() } } })
      await page.getByTestId('week-card-d1').locator('.wk-open').click()
      await page.getByTestId('item-duplicate').click()
      await page.getByTestId('dup-start').click()
      await page.getByTestId('item-date-picker').locator('[data-date="2026-11-17"]').click()
      await page.getByTestId('dup-submit').click()
      await expect(page.getByTestId('dup-dialog')).toHaveCount(0)
      const toast = page.locator('.toast', { hasText: '複製しました' })
      await expect(toast).toBeVisible()
      const title = page.getByTestId('item-title')
      await title.tap()
      await expect(title).toBeFocused()
      expect(await imeType(page, 'かいぎ')).toBe(true)
      await toast.getByRole('button', { name: '開く' }).tap()
      await expect(page.getByTestId('item-start')).toHaveText('11月17日（火）')
      await historySettled(page)
      expect(await imeStuck(page)).toBe(false)
      await expect.poll(() => page.evaluate(() => window.__ds.getData().items.d1?.title)).toBe('研修かいぎ')
      const next = page.getByTestId('item-title')
      await next.tap()
      expect(await imeType(page, 'さんぽ'), '複製の件名に字が入る').toBe(true)
      await imeConfirm(page)
      await expect(next).toHaveValue('研修さんぽ')
    })

    for (const which of ['start', 'end'] as const)
      test(`登録の画面の${which === 'start' ? '開始' : '終了'}の時刻を変換の途中のまま（日本語のキーボードの数字）［登録］を押す: 打った時刻で1件だけ足し、その後も打った字が入る`, async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK)
        await page.getByTestId('cal-add').click()
        const title = page.getByTestId('item-title')
        await expect(title).toBeFocused()
        expect(await imeType(page, '会議')).toBe(true)
        await imeConfirm(page)
        const start = page.getByTestId('item-start-time')
        if (which === 'end') {
          await start.fill('9:00')
          await page.locator('.modal h2').click()
          await expect(start).toHaveValue('9:00')
        }
        const field = page.getByTestId(which === 'start' ? 'item-start-time' : 'item-end-time')
        await field.tap()
        await expect(field).toBeFocused()
        expect(await imeType(page, which === 'start' ? '930' : '1030')).toBe(true)
        await page.getByTestId('item-register').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        const added = await page.evaluate(() =>
          Object.values(window.__ds.getData().items)
            .filter((i) => i.title === '会議')
            .map((i) => [i.startTime, i.endTime]),
        )
        expect(added).toEqual([which === 'start' ? ['09:30', null] : ['09:00', '10:30']])
        expect(await imeStuck(page)).toBe(false)
        await showList(page, 'routine', 'switch')
        const input = listInput(page, 'routine')
        await input.click()
        expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
        await imeConfirm(page)
        await expect(input).toHaveValue('散歩')
      })

    test('Task List の行の件名をその場で直していて、変換の途中のままその行のチェックを押す: 変換が終わってから見えている字で保存して済みにし、その後も打った字が入る', async ({
      page,
    }) => {
      await installWebkitIme(page, { lateMs: 80 })
      await openLists(page, WEEK)
      await openStackedList(page, 'task')
      await page.getByTestId(listTestIds.rowTitle('task', LIST_IDS.quoteReply)).click()
      const edit = page.getByTestId(listTestIds.rowEdit('task', LIST_IDS.quoteReply))
      await expect(edit).toBeFocused()
      expect(await imeType(page, 'へんしん')).toBe(true)
      await page.getByTestId(listTestIds.rowCheck('task', LIST_IDS.quoteReply)).tap()
      await expect
        .poll(() =>
          page.evaluate((id) => {
            const it = window.__ds.getData().items[id]
            return [it?.title, it?.done]
          }, LIST_IDS.quoteReply),
        )
        .toEqual(['見積もりの返事へんしん', true])
      await expect(edit).toHaveCount(0)
      expect(await imeStuck(page)).toBe(false)
      const input = listInput(page, 'task')
      await input.click()
      expect(await imeType(page, '散歩'), 'Task の入力欄に字が入る').toBe(true)
      await imeConfirm(page)
      await expect(input).toHaveValue('散歩')
    })
  },
)

/** 複製のお知らせの［開く］を試す予定（11/10 の 研修） */
function dupItem(): Item {
  const at = Date.parse('2026-10-01T09:00:00+09:00')
  return {
    v: 1,
    kind: 'work',
    origin: 'calendar',
    start: '2026-11-10',
    due: null,
    startTime: null,
    endTime: null,
    listed: false,
    done: false,
    doneAt: null,
    doneOn: null,
    locked: false,
    label: null,
    requester: '',
    memo: '',
    order: at,
    by: 'user',
    ai: null,
    via: null,
    createdAt: at,
    updatedAt: at,
    id: 'd1',
    title: '研修',
  }
}

/** 時刻を試す予定（4日の 11/10〜11/13 の 9:00〜18:00・1日の 11/10 の 9:00〜10:00） */
const TIMED: Record<string, Item> = {
  m4: { ...dupItem(), id: 'm4', title: '出張', due: '2026-11-13', startTime: '09:00', endTime: '18:00' },
  o1: { ...dupItem(), id: 'o1', title: '面談', startTime: '09:00', endTime: '10:00' },
}
const whenOf = (page: Page, id: string) =>
  page.evaluate((i) => {
    const it = window.__ds.getData().items[i]
    return it ? `${it.start}..${it.due} ${it.startTime}-${it.endTime}` : null
  }, id)

/** アプリを裏に回す（hidden）・戻す（visible） */
const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

async function openTimedDetail(page: Page, id: string) {
  const bar = page.getByTestId(`week-start-${id}`)
  if (await bar.count()) await bar.first().click()
  else await page.getByTestId(`week-card-${id}`).locator('.wk-open').click()
  await expect(page.getByTestId('item-sheet')).toBeVisible()
  await historySettled(page)
}

// ---------- iPhone・iPad: 時刻の欄を変換の途中に離れた・一覧から選んだ後に、決めた時刻をもう一度決めない ----------
test.describe(
  'iPhone・iPad: 時刻の欄を変換の途中に離れた・一覧から選んだ時は、その時刻を1回だけ決める（e2e/webkitIme.ts で WebKit の変換を真似る）',
  { tag: ['@s'] },
  () => {
    for (const [dev, use] of [
      ['iPhone', { userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } }],
      ['iPad', { userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }],
    ] as const)
      test.describe(dev, () => {
        test.use(use)
        for (const [how, label] of [
          ['leave', '外を押してから［×］'],
          ['close', '［×］'],
          ['flick', '端から払う'],
        ] as const) {
          if (dev === 'iPad' && how !== 'leave') continue
          test(`詳細の画面: 4日の予定（11/10〜11/13）の終了に 0 を変換の途中のまま${label}: 締め切り日は1日だけ前（11/12）で終了は 24:00、その後も打った字が入る`, async ({
            page,
          }) => {
            await installWebkitIme(page)
            await openLists(page, WEEK, { extra: { items: { m4: TIMED.m4 } } })
            await openTimedDetail(page, 'm4')
            const end = page.getByTestId('item-end-time')
            await end.tap()
            await end.fill('')
            expect(await imeType(page, '0')).toBe(true)
            if (how === 'leave') {
              await page.locator('.modal h2').first().tap()
              await expect(end).toHaveValue('24:00')
              await page.waitForTimeout(400)
              expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
              await expect(end).toHaveValue('24:00')
              await page.getByTestId('modal-close').tap()
            } else if (how === 'close') await page.getByTestId('modal-close').tap()
            else await edgeFlick(page, 'right', { y: 120 })
            await expect(page.getByTestId('item-sheet')).toHaveCount(0)
            await historySettled(page)
            await page.waitForTimeout(400)
            expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
            expect(await imeStuck(page)).toBe(false)
            await showList(page, 'routine', 'switch')
            const input = listInput(page, 'routine')
            await input.click()
            expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
            await imeConfirm(page)
            await expect(input).toHaveValue('散歩')
          })
        }
      })

    test.describe('iPhone 440×956', () => {
      test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

      test('登録の画面（11/10〜11/12・開始 9:00）: 終了に 0 を変換の途中のまま、メモを押してから［登録］: 11/10〜11/11 の 9:00〜24:00 で1件だけ足す', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK)
        await page.getByTestId('cal-add').click()
        await expect(page.getByTestId('item-title')).toBeFocused()
        await page.keyboard.type('研修')
        await page.getByTestId('item-due').click()
        await page.getByTestId('item-date-picker').locator('[data-date="2026-11-12"]').click()
        const start = page.getByTestId('item-start-time')
        await start.fill('9:00')
        await page.locator('.modal h2').first().click()
        const end = page.getByTestId('item-end-time')
        await end.tap()
        await end.fill('')
        expect(await imeType(page, '0')).toBe(true)
        await page.getByTestId('item-memo').tap()
        await expect(end).toHaveValue('24:00')
        await page.waitForTimeout(400)
        await page.getByTestId('item-register').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        const added = await page.evaluate(() =>
          Object.values(window.__ds.getData().items)
            .filter((i) => i.title === '研修')
            .map((i) => `${i.start}..${i.due} ${i.startTime}-${i.endTime}`),
        )
        expect(added).toEqual(['2026-11-10..2026-11-11 09:00-24:00'])
        expect(await imeStuck(page)).toBe(false)
      })

      test('詳細の画面: 1日の予定（9:00〜10:00）の終了に 900 を変換の途中のまま離れると、終了は空になり欄も空。開始を 8:00 にして閉じても、終了は空のまま', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
        await openTimedDetail(page, 'o1')
        const end = page.getByTestId('item-end-time')
        await end.tap()
        await end.fill('')
        expect(await imeType(page, '900')).toBe(true)
        await page.locator('.modal h2').first().tap()
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 09:00-null')
        await expect(end).toHaveValue('')
        const start = page.getByTestId('item-start-time')
        await start.tap()
        await start.fill('8:00')
        await page.locator('.modal h2').first().tap()
        await expect.poll(() => whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-null')
        await page.getByTestId('modal-close').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-null')
        expect(await imeStuck(page)).toBe(false)
      })

      test('登録の画面: 開始に 11 を打ち、変換の途中のまま一覧の 12:00 を選んで、変換が決まる前（キーボードが遅く決める）に［登録］: 選んだ 12:00 で1件だけ足す', async ({
        page,
      }) => {
        await installWebkitIme(page, { lateMs: 250 })
        await openLists(page, WEEK)
        await page.getByTestId('cal-add').click()
        await expect(page.getByTestId('item-title')).toBeFocused()
        await page.keyboard.type('じこく')
        const start = page.getByTestId('item-start-time')
        await start.tap()
        expect(await imeType(page, '11')).toBe(true)
        await page.getByTestId('item-time-list-start').getByRole('option', { name: '12:00' }).tap()
        await page.waitForTimeout(60)
        await expect(start).toHaveValue('11')
        await page.getByTestId('item-register').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        const added = await page.evaluate(() =>
          Object.values(window.__ds.getData().items)
            .filter((i) => i.title === 'じこく')
            .map((i) => i.startTime),
        )
        expect(added).toEqual(['12:00'])
        expect(await imeStuck(page)).toBe(false)
      })

      test('登録の画面: 開始に 11 を打ち、変換の途中のまま一覧の 12:00 を選び、変換が決まる前に欄を押して戻って 00 を続けて打ち（1100）、［登録］: 打った 11:00 で1件だけ足す', async ({
        page,
      }) => {
        await installWebkitIme(page, { lateMs: 250 })
        await openLists(page, WEEK)
        await page.getByTestId('cal-add').click()
        await expect(page.getByTestId('item-title')).toBeFocused()
        await page.keyboard.type('じこく')
        const start = page.getByTestId('item-start-time')
        await start.tap()
        expect(await imeType(page, '11')).toBe(true)
        await page.getByTestId('item-time-list-start').getByRole('option', { name: '12:00' }).tap()
        await start.tap()
        await expect(start).toBeFocused()
        expect(await page.evaluate(() => [window.__wkIme!.type('110'), window.__wkIme!.type('1100')])).toEqual([true, true])
        await expect(start).toHaveValue('1100')
        await page.getByTestId('item-register').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        const added = await page.evaluate(() =>
          Object.values(window.__ds.getData().items)
            .filter((i) => i.title === 'じこく')
            .map((i) => i.startTime),
        )
        expect(added).toEqual(['11:00'])
        expect(await imeStuck(page)).toBe(false)
      })

      test('詳細の画面: 4日の予定（11/10〜11/13）の終了に 0 を変換の途中のまま、アプリを裏に回して戻り、外を押して［×］: 締め切り日は1日だけ前（11/12）で欄は 24:00', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { m4: TIMED.m4 } } })
        await openTimedDetail(page, 'm4')
        const end = page.getByTestId('item-end-time')
        await end.tap()
        await end.fill('')
        expect(await imeType(page, '0')).toBe(true)
        const visibility = (state: 'hidden' | 'visible') =>
          page.evaluate((s) => {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
            document.dispatchEvent(new Event('visibilitychange'))
          }, state)
        // 裏に回る時に、打ちかけの時刻を決める（src/store/lifecycle.ts）
        await visibility('hidden')
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        await page.waitForTimeout(100)
        await visibility('visible')
        await page.locator('.modal h2').first().tap()
        await expect(end).toHaveValue('24:00')
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        await page.getByTestId('modal-close').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        expect(await imeStuck(page)).toBe(false)
      })

      test('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して 1.5秒たってから戻る: 欄は 0 のままで打てなくならず、外を押すと締め切り日は1日だけ前（11/12）で欄は 24:00、件名にも打てる', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { m4: TIMED.m4 } } })
        await openTimedDetail(page, 'm4')
        const end = page.getByTestId('item-end-time')
        await end.tap()
        await end.fill('')
        expect(await imeType(page, '0')).toBe(true)
        await setVisibility(page, 'hidden')
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        // 変換の終わりを待つ上限（0.3秒）より長く裏にいる。欄にフォーカスがあるまま変換の途中なので、欄の字は替えない
        await page.waitForTimeout(1500)
        await setVisibility(page, 'visible')
        await expect(end).toHaveValue('0')
        expect(await imeStuck(page)).toBe(false)
        await page.locator('.modal h2').first().tap()
        await expect(end).toHaveValue('24:00')
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        expect(await imeStuck(page)).toBe(false)
        await page.getByTestId('item-title').tap()
        expect(await imeType(page, 'あ'), '件名に字が入る').toBe(true)
      })

      test('詳細の画面: 1日の予定（9:00〜10:00）の開始に 93 を変換の途中のまま、ほかの端末で開始が 8:00 に替わり、0.6秒止まる: 欄は 93 のままで打てなくならず、外を押すと 8:00（93 は決めない）', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
        await openTimedDetail(page, 'o1')
        const start = page.getByTestId('item-start-time')
        await start.tap()
        await start.fill('')
        expect(await imeType(page, '93')).toBe(true)
        await page.evaluate(() => window.__ds.actions.updateItem('o1', { startTime: '08:00' }))
        await page.waitForTimeout(600)
        await expect(start).toHaveValue('93')
        expect(await imeStuck(page)).toBe(false)
        await page.locator('.modal h2').first().tap()
        await expect(start).toHaveValue('8:00')
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-10:00')
        expect(await imeStuck(page)).toBe(false)
      })

      // WebKit は変換を決める時に、変換中の字を消してから決めた字を書き直す（e2e/webkitIme.ts）。片付けた後に残った字を同じ字で
      // 書き直しただけなら、人が打った字とみなさない
      test('詳細の画面: 4日の予定の終了に 0 を変換の途中のまま、アプリを裏に回して 1.5秒たってから戻り、欄の中で候補を押して決める: 欄は 24:00 になり、外を押しても締め切り日は1日だけ前（11/12）のまま', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { m4: TIMED.m4 } } })
        await openTimedDetail(page, 'm4')
        const end = page.getByTestId('item-end-time')
        await end.tap()
        await end.fill('')
        expect(await imeType(page, '0')).toBe(true)
        await setVisibility(page, 'hidden')
        await page.waitForTimeout(1500)
        await setVisibility(page, 'visible')
        await expect(end).toHaveValue('0')
        expect(await imeConfirm(page)).toBe(true)
        await expect(end).toHaveValue('24:00')
        await page.locator('.modal h2').first().tap()
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        await expect(end).toHaveValue('24:00')
        await page.getByTestId('modal-close').tap()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        await historySettled(page)
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
        expect(await imeStuck(page)).toBe(false)
      })

      test('詳細の画面: 1日の予定（9:00〜10:00）の開始に 930 を変換の途中のまま、ほかの端末で開始が 8:00 に替わり、欄の中で候補を押して決める: 欄は 8:00 になり、外を押しても 8:00（930 は決めない）', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
        await openTimedDetail(page, 'o1')
        const start = page.getByTestId('item-start-time')
        await start.tap()
        await start.fill('')
        expect(await imeType(page, '930')).toBe(true)
        await page.evaluate(() => window.__ds.actions.updateItem('o1', { startTime: '08:00' }))
        await page.waitForTimeout(600)
        await expect(start).toHaveValue('930')
        expect(await imeConfirm(page)).toBe(true)
        await expect(start).toHaveValue('8:00')
        await page.locator('.modal h2').first().tap()
        await page.waitForTimeout(400)
        expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-10:00')
        await expect(start).toHaveValue('8:00')
        expect(await imeStuck(page)).toBe(false)
      })

      for (const next of ['end', 'memo'] as const)
        test(`詳細の画面: 1日の予定（9:00〜10:00）の開始に 8 を変換の途中のまま、${next === 'end' ? '終了の欄' : 'メモ'}を押す: 変換が終わった後も押した欄にフォーカスがあり${next === 'end' ? '（一覧も開いたまま）' : ''}、続けて打てる`, async ({
          page,
        }) => {
          await installWebkitIme(page)
          await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
          await openTimedDetail(page, 'o1')
          const start = page.getByTestId('item-start-time')
          await start.tap()
          await start.fill('')
          expect(await imeType(page, '8')).toBe(true)
          const target = page.getByTestId(next === 'end' ? 'item-end-time' : 'item-memo')
          await target.tap()
          await page.waitForTimeout(300)
          expect(await imeRefocused(page)).toBe(1)
          await expect(target).toBeFocused()
          await expect(start).toHaveValue('8:00')
          expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-10:00')
          if (next === 'end') {
            await expect(page.getByTestId('item-time-list-end')).toBeVisible()
            await target.fill('')
            expect(await imeType(page, '1130')).toBe(true)
            await page.locator('.modal h2').first().tap()
            await page.waitForTimeout(400)
            expect(await whenOf(page, 'o1')).toBe('2026-11-10..null 08:00-11:30')
            await expect(target).toHaveValue('11:30')
          } else {
            expect(await imeType(page, 'めも')).toBe(true)
            await imeConfirm(page)
            await expect(target).toHaveValue('めも')
          }
          expect(await imeStuck(page)).toBe(false)
        })
    })
  },
)

// ---------- iPhone・iPad: 詳細の画面のメモを変換の途中のまま離れる・閉じる ----------
test.describe(
  'iPhone・iPad: 詳細の画面のメモを変換の途中のまま離れる・閉じる時は、入力欄のまま変換の終わりを待ってから文章に戻す（e2e/webkitIme.ts で WebKit の変換を真似る）',
  { tag: ['@s'] },
  () => {
    for (const [dev, use, leaves] of [
      ['iPhone', { userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } }, ['outside', 'title', 'close', 'flick']],
      ['iPad', { userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true }, ['outside']],
    ] as const)
      test.describe(dev, () => {
        test.use(use)
        for (const leave of leaves)
          test(`メモに打ち、変換の途中のまま${{ outside: '見出しを押す', title: '件名を押す', close: '［×］を押す', flick: '端から払う' }[leave]}: 見えていた字で保存し、その後も打った字が入る`, async ({
            page,
          }) => {
            await installWebkitIme(page)
            await openLists(page, WEEK, { extra: { items: { o1: { ...TIMED.o1, memo: '前のメモ' } } } })
            await openTimedDetail(page, 'o1')
            await page.getByTestId('item-memo-view').tap()
            const memo = page.getByTestId('item-memo')
            await expect(memo).toBeFocused()
            expect(await imeType(page, 'めも')).toBe(true)
            if (leave === 'outside') await page.locator('.modal h2').first().tap()
            else if (leave === 'title') await page.getByTestId('item-title').tap()
            else if (leave === 'close') await page.getByTestId('modal-close').tap()
            else await edgeFlick(page, 'right', { y: 120 })
            await page.waitForTimeout(400)
            expect(await imeStuck(page), '打てなくなっていない').toBe(false)
            expect(await page.evaluate(() => window.__ds.getData().items.o1?.memo)).toBe('前のメモめも')
            if (leave === 'outside' || leave === 'title') {
              await expect(page.getByTestId('item-memo-view')).toHaveText('前のメモめも')
              await page.getByTestId('item-title').tap()
              expect(await imeType(page, 'かく'), '件名に字が入る').toBe(true)
              await imeConfirm(page)
              await expect(page.getByTestId('item-title')).toHaveValue('面談かく')
            } else {
              await expect(page.getByTestId('item-sheet')).toHaveCount(0)
              await historySettled(page)
              await showList(page, 'routine', 'switch')
              const input = listInput(page, 'routine')
              await input.click()
              expect(await imeType(page, '散歩'), 'Routine の入力欄に字が入る').toBe(true)
              await imeConfirm(page)
              await expect(input).toHaveValue('散歩')
            }
          })
      })
  },
)

// ---------- iPhone・iPad: 欄が残る物から変換の途中にほかの欄・物を押した時と、画面が替わる押し方 ----------
/** 今フォーカスのある物の data-testid（無ければ要素の名前・body） */
const focusedId = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body) return 'body'
    return el.getAttribute('data-testid') ?? el.tagName
  })
/** 欄に印を付ける（向きを変えた後も同じ欄か＝作り直していないかを見る） */
const markField = (target: Locator) =>
  target.evaluate((el) => {
    ;(el as HTMLElement & { __fix9a?: boolean }).__fix9a = true
  })
const sameField = (target: Locator) =>
  target.evaluate((el) => (el as HTMLElement & { __fix9a?: boolean }).__fix9a === true && el.isConnected)

/** 押した所（指で押して離す） */
async function fingerTapAt(page: Page, target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error('押す物が見えません')
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

/** Task（リストに出す物）の「件名|依頼者」 */
const listedTasks = (page: Page) =>
  page.evaluate(() =>
    Object.values(window.__ds.getData().items)
      .filter((i) => i.listed)
      .map((i) => `${i.title}|${i.requester}`),
  )

test.describe(
  'iPhone・iPad: 変換の途中にほかの欄・物を押しても、押した欄にフォーカスが残り打った字はそこへ入る。画面が替わる押し方は変換が終わってから替える（e2e/webkitIme.ts で WebKit の変換を真似る）',
  { tag: ['@s'] },
  () => {
    test.describe('iPhone 440×956', () => {
      test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

      for (const lateMs of [40, 250]) {
        test(`Task List の入力欄に かいぎ を変換の途中のまま［依頼者］を押し、さとう を打って Enter を2回: かいぎ・さとう の Task を1件足す（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, WEEK)
          const before = await listedTasks(page)
          await openStackedList(page, 'task')
          const input = listInput(page, 'task')
          await input.click()
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await page.getByTestId(listTestIds.taskChip('requester')).tap()
          await page.waitForTimeout(lateMs + 150)
          expect(await focusedId(page)).toBe('task-chip-requester-input')
          expect(await imeType(page, 'さとう'), '依頼者の欄に字が入る').toBe(true)
          await imeConfirm(page)
          await page.keyboard.press('Enter')
          await expect(input).toBeFocused()
          await page.keyboard.press('Enter')
          await expect.poll(async () => (await listedTasks(page)).filter((t) => !before.includes(t))).toEqual(['かいぎ|さとう'])
          expect(await imeStuck(page)).toBe(false)
        })

        test(`Task List の入力欄に さんぽ を変換の途中のまま週の＋を押す: すばやく足すが開いたままで、打った字はすばやく足すに入る（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, WEEK)
          await openStackedList(page, 'task')
          const input = listInput(page, 'task')
          await input.click()
          expect(await imeType(page, 'さんぽ')).toBe(true)
          const plus = page.getByTestId('week-add-2026-11-12-work')
          await plus.scrollIntoViewIfNeeded()
          await plus.tap()
          await page.waitForTimeout(lateMs + 150)
          const quick = page.getByTestId('quick-add-input')
          await expect(quick).toBeFocused()
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await imeConfirm(page)
          await expect(quick).toHaveValue('かいぎ')
          await expect(input).toHaveValue('さんぽ')
          expect(await imeStuck(page)).toBe(false)
        })

        test(`すばやく足すに かいぎ を変換の途中のまま、ツールバーの［元に戻す］でほかの週へ移る: 足さずに閉じて、その後も打てる（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, WEEK)
          const dot = page.getByTestId(`done-${LIST_IDS.dentist}`).first()
          await dot.scrollIntoViewIfNeeded()
          await dot.tap()
          await expect.poll(() => page.evaluate((id) => window.__ds.getData().items[id].done, LIST_IDS.dentist)).toBe(true)
          await page.getByTestId('cal-next').tap()
          await expect(page.getByTestId('week-col-2026-11-17')).toBeVisible()
          const plus = page.getByTestId('week-add-2026-11-17-work')
          await plus.scrollIntoViewIfNeeded()
          await plus.tap()
          const quick = page.getByTestId('quick-add-input')
          await expect(quick).toBeFocused()
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await page.getByTestId('cal-undo').tap()
          await expect.poll(() => page.evaluate((id) => window.__ds.getData().items[id].done, LIST_IDS.dentist)).toBe(false)
          await expect(page.getByTestId('week-col-2026-11-12')).toBeVisible()
          await expect(quick).toHaveCount(0)
          await page.waitForTimeout(400)
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
          expect(await countByTitle(page, 'かいぎ')).toBe(0)
          await openStackedList(page, 'task')
          await listInput(page, 'task').click()
          expect(await imeType(page, 'さんぽ'), 'Task List の入力欄に字が入る').toBe(true)
        })
      }

      for (const [what, testId, hash] of [
        ['［MIM］', 'open-mim', '#/mim'],
        ['設定の歯車', 'open-settings', '#/settings'],
      ] as const)
        test(`Routine List の入力欄に さんぽ を変換の途中のまま${what}を押す: 変換が終わってから移り、その後も打てる`, async ({
          page,
        }) => {
          await installWebkitIme(page)
          await openLists(page, WEEK)
          if (testId === 'open-settings') {
            // 設定の画面の部品を先に読んでおく（2回目に開く時と同じく、押すとすぐ替わる）
            await page.getByTestId(testId).click()
            await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash)
            await page.getByTestId('brand').click()
            await page.goto(`#${WEEK}`)
            await expect(page.getByTestId('top-page')).toBeVisible()
            await historySettled(page)
          }
          await openStackedList(page, 'routine')
          await listInput(page, 'routine').click()
          expect(await imeType(page, 'さんぽ')).toBe(true)
          await page.getByTestId(testId).tap()
          await expect.poll(() => page.evaluate(() => location.hash)).toBe(hash)
          await page.waitForTimeout(300)
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        })

      test('詳細の画面の件名に かい を変換の途中のままメモを押す: メモにフォーカスが残り、打った字はメモに入る（件名は 面談かい）', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
        await openTimedDetail(page, 'o1')
        const title = page.getByTestId('item-title')
        await title.tap()
        expect(await imeType(page, 'かい')).toBe(true)
        const memo = page.getByTestId('item-memo')
        await memo.tap()
        await page.waitForTimeout(200)
        await expect(memo).toBeFocused()
        expect(await imeType(page, 'めも')).toBe(true)
        await imeConfirm(page)
        await page.locator('.modal h2').first().tap()
        await expect.poll(() => page.evaluate(() => window.__ds.getData().items.o1?.memo)).toBe('めも')
        await expect.poll(() => page.evaluate(() => window.__ds.getData().items.o1?.title)).toBe('面談かい')
        expect(await imeStuck(page)).toBe(false)
      })

      test('詳細の画面のメモに めも を変換の途中のまま、見出しの「メモ」の字を押す: メモは入力欄のまま続けて打て、打てなくならない', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK, { extra: { items: { o1: { ...TIMED.o1, memo: '前のメモ' } } } })
        await openTimedDetail(page, 'o1')
        await page.getByTestId('item-memo-view').tap()
        const memo = page.getByTestId('item-memo')
        await expect(memo).toBeFocused()
        expect(await imeType(page, 'めも')).toBe(true)
        const id = await memo.getAttribute('id')
        await page.locator(`label[for="${id}"]`).tap()
        await page.waitForTimeout(300)
        expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        await expect(memo).toBeFocused()
        expect(await imeType(page, 'を'), 'メモに続けて字が入る').toBe(true)
        await imeConfirm(page)
        await expect(memo).toHaveValue('前のメモめもを')
      })

      for (const confirmFirst of [false, true])
        test(`Task List の入力欄に かいぎ を${confirmFirst ? '打って決めてから' : '変換の途中のまま'}設定の歯車を2回押す（2回目は 120ms 後・lateMs 250）: 設定は1回だけ開き（履歴の深さは変換を決めてから押した時と同じ）、端から払って1つ戻るとカレンダー`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs: 250 })
          await openLists(page, WEEK)
          // 設定の画面の部品を先に読んでおく（2回目に開く時と同じく、押すとすぐ替わる）
          await page.getByTestId('open-settings').click()
          await expect.poll(() => page.evaluate(() => location.hash)).toBe('#/settings')
          await page.getByTestId('brand').click()
          await page.goto(`#${WEEK}`)
          await expect(page.getByTestId('top-page')).toBeVisible()
          await historySettled(page)
          const depth0 = (await historyShape(page))?.depth
          await openStackedList(page, 'task')
          await listInput(page, 'task').click()
          expect(await imeType(page, 'かいぎ')).toBe(true)
          if (confirmFirst) await imeConfirm(page)
          const gear = page.getByTestId('open-settings').first()
          await fingerTapAt(page, gear)
          await page.waitForTimeout(120)
          await fingerTapAt(page, gear)
          await page.waitForTimeout(750)
          await historySettled(page)
          expect(await hashOf(page)).toBe('/settings')
          expect((await historyShape(page))?.depth, '設定は1回だけ積む').toBe((depth0 ?? 0) + 1)
          await edgeFlick(page, 'left')
          await historySettled(page)
          await expect.poll(() => hashOf(page)).toBe(WEEK)
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        })

      for (const lateMs of [40, 250])
        for (const confirmFirst of [false, true])
          test(`詳細の画面の件名に かいぎ を${confirmFirst ? '打って決めてから' : '変換の途中のまま'}横向きにする（956×440 は L。小さな画面の欄は並べ直しても作り直さない。lateMs ${lateMs}）: 件名にフォーカスが残り、続けて を を打って決め、外を押すと 面談かいぎを を保存する（変換を決めてから向きを変えた時と同じ）`, async ({
            page,
          }) => {
            await installWebkitIme(page, { lateMs })
            await openLists(page, WEEK, { extra: { items: { o1: TIMED.o1 } } })
            await openTimedDetail(page, 'o1')
            const title = page.getByTestId('item-title')
            await title.tap()
            await expect(title).toBeFocused()
            await markField(title)
            expect(await imeType(page, 'かいぎ')).toBe(true)
            if (confirmFirst) await imeConfirm(page)
            await page.setViewportSize({ width: 956, height: 440 })
            await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'L')
            await page.waitForTimeout(lateMs + 500)
            expect(await sameField(title), '件名の欄は作り直さない').toBe(true)
            expect(await focusedId(page), 'フォーカスは件名のまま').toBe('item-title')
            expect(await imeRefocused(page)).toBe(0)
            expect(await imeType(page, confirmFirst ? 'を' : 'かいぎを'), '件名に続けて字が入る').toBe(true)
            await imeConfirm(page)
            await expect(title).toHaveValue('面談かいぎを')
            await page.locator('.modal h2').first().tap()
            await expect.poll(() => page.evaluate(() => window.__ds.getData().items.o1?.title)).toBe('面談かいぎを')
            expect(await imeStuck(page), '打てなくなっていない').toBe(false)
          })

      test('Task List の入力欄に かいぎ を変換の途中のまま横向きにする（956×440 は L）: 変換が終わってから L にし、打てなくならない', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK)
        await openStackedList(page, 'task')
        await listInput(page, 'task').click()
        expect(await imeType(page, 'かいぎ')).toBe(true)
        await page.setViewportSize({ width: 956, height: 440 })
        await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'L')
        await page.waitForTimeout(300)
        expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        await expect(listInput(page, 'task')).toHaveValue('かいぎ')
      })

      for (const lateMs of [40, 250])
        test(`週のすばやく足すに かいぎ を変換の途中のまま横向きにする（956×440 は L。すばやく足すは並べ直しで消える）: 足さず、書きかけに残り、打てなくならない（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, WEEK)
          const plus = page.getByTestId('week-add-2026-11-12-work')
          await plus.scrollIntoViewIfNeeded()
          await plus.tap()
          const quick = page.getByTestId('quick-add-input')
          await expect(quick).toBeFocused()
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await page.setViewportSize({ width: 956, height: 440 })
          await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'L')
          await page.waitForTimeout(lateMs + 500)
          expect(await countByTitle(page, 'かいぎ'), '向きを変えただけでは足さない').toBe(0)
          expect(await page.evaluate(() => localStorage.getItem('diary-studio:draft:quick:2026-11-12:work'))).toContain('かいぎ')
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
          await listInput(page, 'task').click()
          expect(await imeType(page, 'さんぽ'), 'Task List の入力欄に字が入る').toBe(true)
        })
    })

    test.describe('iPhone 390×844（縦は S・横は M）', () => {
      test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
      for (const lateMs of [40, 250])
        test(`日のすばやく足すに かいぎ を変換の途中のまま横向きにする（844×390 は M。S・M のデイリーは同じ物を並べ直すだけで、すばやく足すは作り直さない）: 待たず外さずに並べ直し、入力欄にフォーカスが残って続けて打て、Enter で かいぎを を1回だけ足す（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, DAY)
          await page.getByTestId('day-add-work').tap()
          const quick = page.getByTestId('quick-add-input')
          await expect(quick).toBeFocused()
          await markField(quick)
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await page.setViewportSize({ width: 844, height: 390 })
          await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
          await page.waitForTimeout(lateMs + 500)
          expect(await countByTitle(page, 'かいぎ'), '向きを変えただけでは足さない').toBe(0)
          expect(await sameField(quick), 'すばやく足すは作り直さない').toBe(true)
          await expect(quick).toBeFocused()
          expect(await imeRefocused(page)).toBe(0)
          expect(await imeType(page, 'かいぎを'), 'すばやく足すに続けて字が入る').toBe(true)
          await imeConfirm(page)
          await page.keyboard.press('Enter')
          await expect.poll(() => countByTitle(page, 'かいぎを')).toBe(1)
          expect(await countByTitle(page, 'かいぎ')).toBe(0)
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        })

      for (const lateMs of [40, 250])
        test(`Task List の入力欄に かいぎ を変換の途中のまま横向きにする（844×390 は M。リストの欄は作り直さない）: 入力欄にフォーカスが残り、続けて打って Enter で かいぎを の Task を1件足す（lateMs ${lateMs}）`, async ({
          page,
        }) => {
          await installWebkitIme(page, { lateMs })
          await openLists(page, WEEK)
          await openStackedList(page, 'task')
          const input = listInput(page, 'task')
          await input.click()
          await markField(input)
          expect(await imeType(page, 'かいぎ')).toBe(true)
          await page.setViewportSize({ width: 844, height: 390 })
          await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
          await page.waitForTimeout(lateMs + 500)
          expect(await sameField(input), 'Task List の入力欄は作り直さない').toBe(true)
          await expect(input).toBeFocused()
          expect(await imeType(page, 'かいぎを'), '入力欄に続けて字が入る').toBe(true)
          await imeConfirm(page)
          await page.keyboard.press('Enter')
          await expect.poll(async () => (await listedTasks(page)).filter((t) => t.startsWith('かいぎを|'))).toHaveLength(1)
          expect(await imeStuck(page), '打てなくなっていない').toBe(false)
        })
    })

    test.describe('iPad 820×1180（縦は M・横は L）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
      test('Routine List の［詳しく］の名前に さんぽ を変換の途中のまま横向きにする（1180×820 は L。小さな画面は右の列の上のパネルに替わるだけで、欄は作り直さない）: 名前にフォーカスが残り、続けて打てる', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK)
        await openStackedList(page, 'routine')
        const menu = await openRowMenu(page, 'routine', LIST_IDS.stretch)
        await menu.getByRole('menuitem', { name: '詳しく' }).click()
        await historySettled(page)
        const name = page.getByTestId('routine-panel-title')
        await name.tap()
        await expect(name).toBeFocused()
        await markField(name)
        expect(await imeType(page, 'さんぽ')).toBe(true)
        await page.setViewportSize({ width: 1180, height: 820 })
        await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'L')
        await page.waitForTimeout(500)
        expect(await sameField(name), '名前の欄は作り直さない').toBe(true)
        await expect(name).toBeFocused()
        expect(await imeType(page, 'さんぽを'), '名前に続けて字が入る').toBe(true)
        await imeConfirm(page)
        await expect(name).toHaveValue('ストレッチさんぽを')
        expect(await imeStuck(page), '打てなくなっていない').toBe(false)
      })
    })

    test.describe('iPad 1180×820（L）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })
      test('右の列の Task List の入力欄に かいぎ を変換の途中のまま Routine の入力欄を押す: 打った字は Routine に入る', async ({
        page,
      }) => {
        await installWebkitIme(page)
        await openLists(page, WEEK)
        const task = listInput(page, 'task')
        await task.click()
        expect(await imeType(page, 'かいぎ')).toBe(true)
        const routine = listInput(page, 'routine')
        await routine.tap()
        await page.waitForTimeout(200)
        await expect(routine).toBeFocused()
        expect(await imeType(page, 'さんぽ')).toBe(true)
        await imeConfirm(page)
        await expect(routine).toHaveValue('さんぽ')
        await expect(task).toHaveValue('かいぎ')
        expect(await imeStuck(page)).toBe(false)
      })
    })
  },
)

// ---------- Android・PC: 時刻の欄を変換の途中に離れても今までどおり（CDP の Input.imeSetComposition） ----------
test.describe(
  'Android・PC: 時刻の欄に変換の途中の字を残して離れても、今までどおりその場で1回だけ決める',
  { tag: ['@s', '@pc'] },
  () => {
    test('詳細の画面: 4日の予定（11/10〜11/13）の終了に変換の途中の 0 を打って外を押し、［×］: 締め切り日は1日だけ前（11/12）で終了は 24:00', async ({
      page,
    }) => {
      await openLists(page, WEEK, { extra: { items: { m4: TIMED.m4 } } })
      await openTimedDetail(page, 'm4')
      const end = page.getByTestId('item-end-time')
      await end.click()
      await end.fill('')
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.imeSetComposition', { text: '0', selectionStart: 1, selectionEnd: 1 })
      await cdp.detach()
      await page.locator('.modal h2').first().click()
      await expect(end).toHaveValue('24:00')
      expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
      await page.getByTestId('modal-close').click()
      await expect(page.getByTestId('item-sheet')).toHaveCount(0)
      await historySettled(page)
      expect(await whenOf(page, 'm4')).toBe('2026-11-10..2026-11-12 09:00-24:00')
    })
  },
)

// ---------- Android・PC: Chromium の本物の変換（CDP の Input.imeSetComposition）。変換の途中に時刻を一覧から選んだ後も今までどおり ----------
test.describe(
  'Android・PC: 変換の途中に時刻を一覧から選んだ後（Chromium は字を書き替えた欄に compositionend を送らない）に打ち直して［登録］を押すと、欄の字のとおりに足す',
  { tag: ['@s', '@pc'] },
  () => {
    for (const [after, typed, saved] of [
      ['空にして', '', null],
      ['1330 と打ち直して', '1330', '13:30'],
    ] as const)
      test(`開始を変換の途中に 12:00 から選び、${after}［登録］`, async ({ page }) => {
        await openLists(page, WEEK)
        await page.getByTestId('cal-add').click()
        const title = page.getByTestId('item-title')
        await expect(title).toBeFocused()
        await page.keyboard.type('じこく')
        const start = page.getByTestId('item-start-time')
        await start.click()
        const cdp = await page.context().newCDPSession(page)
        await cdp.send('Input.imeSetComposition', { text: '11', selectionStart: 2, selectionEnd: 2 })
        await cdp.detach()
        await page.getByTestId('item-time-list-start').getByRole('option', { name: '12:00' }).click()
        await expect(start).toHaveValue('12:00')
        await expect(start).toBeFocused()
        await page.keyboard.press('End')
        for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace')
        await expect(start).toHaveValue('')
        if (typed) await page.keyboard.type(typed)
        await page.getByTestId('item-register').click()
        await expect(page.getByTestId('item-sheet')).toHaveCount(0)
        const added = await page.evaluate(() =>
          Object.values(window.__ds.getData().items)
            .filter((i) => i.title === 'じこく')
            .map((i) => i.startTime),
        )
        expect(added).toEqual([saved])
      })
  },
)

// ---------- iPad の縦向き（M。リストは画面の下へ並ぶ） ----------
test.describe('■36 iPad の縦向き（820×1180・M。Chromium に iPad の UA）', { tag: ['@s'] }, () => {
  test.use({ userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

  test('Favorite List の入力欄に打ったまま払うと入力をやめるだけ。すばやく足す（週）も足さずに閉じるだけ（モードは回さない）。MIM の横のリストで打っている時も、MIM のまま入力をやめるだけ', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, MONTH)
    const length = await historyLength(page)
    await expect(page.getByTestId('top-page')).toHaveAttribute('data-width', 'M')
    await showList(page, 'favorite', 'switch')
    await typeInto(page, 'favorite', 'iPad の縦で打つ')
    const before = { hash: await hashOf(page), y: await scrollY(page), length }
    await edgeFlick(page, 'left', { y: await flickY(page, listInput(page, 'favorite')) })
    await onlyCancelled(page, 'favorite', before)

    await openLists(page, WEEK)
    const plus = page.getByTestId('week-add-2026-11-12-work')
    await plus.tap()
    const quick = page.getByTestId('quick-add-input')
    await quick.fill('縦で捨てる字')
    await edgeFlick(page, 'right', { y: await flickY(page, quick) })
    await expect(quick).toHaveCount(0)
    expect(await countByTitle(page, '縦で捨てる字')).toBe(0)
    expect(await page.evaluate(() => localStorage.getItem('diary-studio:draft:quick:2026-11-12:work'))).toBeNull()
    await settled(page)
    expect(await hashOf(page)).toBe(WEEK)

    await openLists(page, '/mim')
    await showList(page, 'task', 'switch')
    const task = listInput(page, 'task')
    await task.click()
    await page.keyboard.type('MIM の横で打つ')
    await draftStored(page, 'task', 'MIM の横で打つ')
    await edgeFlick(page, 'left', { y: await flickY(page, task) })
    await expect(task).toHaveValue('')
    expect(await focused(task)).toBe(false)
    await expect.poll(() => storedDraft(page, 'task')).toBeNull()
    await settled(page)
    expect(await hashOf(page)).toBe('/mim')
    expect(await historyCalls(page)).toEqual([])
  })
})

// ---------- iPad の横向き（L。右の列） ----------
test.describe('■36 iPad の横向き（1180×820・L の右の列。Chromium に iPad の UA）', { tag: ['@s'] }, () => {
  test.use({ userAgent: IPAD_UA, viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })

  test('右の列の Task List の入力欄に打ったまま払うと、入力をやめるだけ（モードは回さない）。次のフリックでモードを回す', async ({
    page,
  }) => {
    await spyHistory(page)
    await openLists(page, WEEK)
    const length = await historyLength(page)
    await expectCollapsed(page, 'task', false)
    const input = listInput(page, 'task')
    await input.click()
    await page.keyboard.type('右の列で打つ')
    await draftStored(page, 'task', '右の列で打つ')
    // 右の列は右の端の近くなので、左の端から払う
    await edgeFlick(page, 'left', { y: await flickY(page, input) })
    await expect(input).toHaveValue('')
    expect(await focused(input)).toBe(false)
    await expect.poll(() => storedDraft(page, 'task')).toBeNull()
    await historySettled(page)
    expect(await hashOf(page)).toBe(WEEK)
    await expect(page.getByTestId('view-week')).toBeVisible()
    await edgeFlick(page, 'left')
    await expect.poll(() => hashOf(page)).toBe(DAY)
    expect(await historyLength(page)).toBe(length)
    expect(await historyCalls(page)).toEqual([])
  })
})

// ---------- 打っている欄が見える所の上にはみ出している時（iPhone・iPad の WebKit にはスクロールの錨が無い） ----------

/** リストの入る所: S・M はページ、L は右の列（.top-side） */
type Where = 'page' | 'side'

/** 見える所の上下の端（画面の上から。S・M はヘッダーと切り替えの列の下から画面の下の端まで、L は右の列の中） */
function visibleBox(page: Page, where: Where): Promise<{ lo: number; hi: number }> {
  return page.evaluate((w) => {
    if (w === 'side') {
      const side = document.querySelector('.top-side')!
      const lo = side.getBoundingClientRect().top + side.clientTop
      return { lo, hi: lo + side.clientHeight }
    }
    return { lo: document.querySelector('[data-testid="top-switcher"]')!.getBoundingClientRect().bottom, hi: window.innerHeight }
  }, where)
}

/** リストの入る所のスクロールの位置 */
const listScroll = (page: Page, where: Where) =>
  page.evaluate((w) => (w === 'side' ? document.querySelector('.top-side')!.scrollTop : window.scrollY), where)

/** リストの入る所を dy だけすぐ（なめらかにせず）スクロールする */
async function scrollListBy(page: Page, where: Where, dy: number): Promise<void> {
  await page.evaluate(
    ({ w, dy }) => {
      if (w === 'side') document.querySelector('.top-side')!.scrollBy({ top: dy, behavior: 'instant' })
      else window.scrollBy({ top: dy, behavior: 'instant' })
    },
    { w: where, dy },
  )
}

/** リストの入る所のスクロールの位置が、続けて読んで2回同じになるまで待つ */
async function listScrollStill(page: Page, where: Where): Promise<void> {
  let last = Number.NaN
  let still = 0
  await expect
    .poll(
      async () => {
        const y = await listScroll(page, where)
        still = y === last ? still + 1 : 0
        last = y
        return still
      },
      { intervals: [60] },
    )
    .toBeGreaterThanOrEqual(2)
}

/** その物の上下の端（画面の上から）と高さ */
const rectOf = (target: Locator) =>
  target.evaluate((e) => {
    const r = e.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, height: r.height }
  })

/**
 * WebKit（iPhone・iPad の Safari・Chrome）と同じく、スクロールの錨（中身の高さが替わった時に、ブラウザがページの位置を替えて見えて
 * いる物を保つ。Chromium にはあり、WebKit には無い）を止める
 */
const stopScrollAnchoring = (page: Page) =>
  page.addStyleTag({ content: 'html, body, .top-side { overflow-anchor: none !important; }' })

/** 端からのフリックの記録を取る（設定の「開発」と同じ。開く前に） */
const keepSwipeLog = (page: Page) => page.addInitScript(() => localStorage.setItem('diary-studio:swipe-log', '1'))
/** 記録（1行に1つ） */
const swipeLogOf = (page: Page) => page.evaluate(() => window.__ds.swipeLog())

/** 長い物（61行）の「続き」「畳む」 */
const longMore = (page: Page) => page.getByTestId(listTestIds.favoriteMore(LONG_FAVORITE_ID))

/**
 * 長い Favorite List（fixtures/listData の longFavorites）を出し、いちばん上の長い物を「続き」で全部見せ、入力欄に4行の書きかけを打って
 * から、開いた物を下まで読み進めて（「畳む」を見える所の下の端の 40px 上に）、打っている入力欄を見える所の上の外へ出す（anchoring が
 * false の時は、開いてすぐ WebKit と同じくスクロールの錨を止める）
 */
async function draftAboveView(page: Page, where: Where, anchoring: boolean): Promise<void> {
  await keepSwipeLog(page)
  await openLists(page, MONTH, { extra: longFavorites() })
  if (!anchoring) await stopScrollAnchoring(page)
  if (where === 'page') await openStackedList(page, 'favorite')
  await longMore(page).tap()
  await expect(longMore(page)).toHaveText('畳む')
  const input = listInput(page, 'favorite')
  await input.click()
  const one = (await rectOf(input)).height
  await input.fill(['1行目の書きかけ', '2行目の書きかけ', '3行目の書きかけ', '4行目の書きかけ'].join('\n'))
  await draftStored(page, 'favorite', '4行目の書きかけ')
  expect((await rectOf(input)).height, '書きかけで入力欄が伸びた').toBeGreaterThan(one + 40)
  const view = await visibleBox(page, where)
  await scrollListBy(page, where, Math.round((await rectOf(longMore(page))).bottom - (view.hi - 40)))
  await listScrollStill(page, where)
  await expect(input).toBeFocused()
  expect((await rectOf(input)).bottom, '入力欄は見える所の上の外').toBeLessThan(view.lo)
}

/**
 * 払った後: 入力をやめただけ（欄は空・フォーカスは外れ・書きかけは無く・行き先はそのまま・リストは開いたまま）で、欄が縮んでも
 * 見えている物（mark。払う前の上の端 top）は動かない（±1px）
 */
async function keptInView(page: Page, where: Where, mark: Locator, top: number, hash: string): Promise<void> {
  await historySettled(page)
  await listScrollStill(page, where)
  await expect(listInput(page, 'favorite')).toHaveValue('')
  expect(await focused(listInput(page, 'favorite'))).toBe(false)
  await expect.poll(() => storedDraft(page, 'favorite')).toBeNull()
  expect(Math.abs((await rectOf(mark)).top - top), '見えている物が動いた（px）').toBeLessThanOrEqual(1)
  expect(await hashOf(page)).toBe(hash)
  await expectCollapsed(page, 'favorite', false)
}

/**
 * 4行の書きかけの入力欄を見える所の上の外へ出して払う（anchoring が false の時は、WebKit と同じくスクロールの錨を止めて。その時は
 * アプリが縮んだ分だけ送って戻し、記録の type-cancel-keep に控える。打った字は控えない）
 */
async function flickDraftAboveView(page: Page, where: Where, anchoring: boolean): Promise<void> {
  await draftAboveView(page, where, anchoring)
  const top = (await rectOf(longMore(page))).top
  const hash = await hashOf(page)
  await edgeFlick(page, 'left', { y: Math.round((page.viewportSize()?.height ?? 800) * 0.5) })
  await keptInView(page, where, longMore(page), top, hash)
  await expect(longMore(page)).toHaveText('畳む')
  const log = await swipeLogOf(page)
  if (!anchoring) expect(log).toMatch(/ type-cancel-keep \{"kind":"list-input","list":"favorite","moved":-\d/)
  expect(log).not.toContain('書きかけ')
}

const ABOVE_TITLE =
  '入力欄に4行の書きかけを打ったまま、開いた長い物を下まで読み進めて入力欄が見える所の上に隠れている時に払うと、入力をやめるだけで、欄が縮んでも見えている物は動かない（「画面の上下移動もなし」）'

test.describe(
  '■36 打っている欄が見える所の上にはみ出している時のフリック（Chromium に iPhone・iPad の UA）',
  { tag: ['@s'] },
  () => {
    test.describe('iPhone（S）', () => {
      test.use({ userAgent: IPHONE_UA })

      test(`Favorite List: ${ABOVE_TITLE}（スクロールの錨なし: WebKit と同じ）`, async ({ page }) => {
        await flickDraftAboveView(page, 'page', false)
      })

      test(`Favorite List: ${ABOVE_TITLE}（Chromium のスクロールの錨あり: ブラウザが保った分に足して送らない）`, async ({
        page,
      }) => {
        await flickDraftAboveView(page, 'page', true)
      })

      test('行の中で直している Favorite List の本文（開いた長い物）が見える所の上の外にある時に払うと、保存せずにやめるだけで、欄が縮んで3行に戻っても見えている物は動かない（スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, MONTH, { extra: longFavorites() })
        await stopScrollAnchoring(page)
        await openStackedList(page, 'favorite')
        await longMore(page).tap()
        await expect(longMore(page)).toHaveText('畳む')
        const title = (await page.getByTestId(listTestIds.rowTitle('favorite', LONG_FAVORITE_ID)).boundingBox())!
        await page.touchscreen.tap(title.x + 30, title.y + 20)
        const edit = page.getByTestId(listTestIds.rowEdit('favorite', LONG_FAVORITE_ID))
        await expect(edit).toBeFocused()
        // 下の短い物（11件目）を見える所の真ん中へ: 直している欄は見える所の上の外
        const mark = page.getByTestId(listTestIds.row('favorite', 'list-f-short-10'))
        const view = await visibleBox(page, 'page')
        await scrollListBy(page, 'page', Math.round((await rectOf(mark)).top - (view.lo + view.hi) / 2))
        await listScrollStill(page, 'page')
        await expect(edit).toBeFocused()
        expect((await rectOf(edit)).bottom, '直している欄は見える所の上の外').toBeLessThan(view.lo)
        const top = (await rectOf(mark)).top
        const hash = await hashOf(page)
        const text = await page.evaluate((id) => window.__ds.getData().favorites[id]?.text, LONG_FAVORITE_ID)
        await edgeFlick(page, 'left', { y: Math.round((page.viewportSize()?.height ?? 800) * 0.5) })
        await historySettled(page)
        await listScrollStill(page, 'page')
        await expect(edit).toHaveCount(0)
        await expect(longMore(page)).toHaveText('続き')
        expect(await page.evaluate((id) => window.__ds.getData().favorites[id]?.text, LONG_FAVORITE_ID)).toBe(text)
        expect(Math.abs((await rectOf(mark)).top - top), '見えている物が動いた（px）').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        await expectCollapsed(page, 'favorite', false)
        expect(await swipeLogOf(page)).toMatch(/ type-cancel-keep \{"kind":"inline-edit","list":"favorite","moved":-\d/)
      })
    })

    test.describe('iPad の縦向き（820×1180・M）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

      test(`Favorite List: ${ABOVE_TITLE}（スクロールの錨なし）`, async ({ page }) => {
        await flickDraftAboveView(page, 'page', false)
      })
    })

    test.describe('iPad の横向き（1180×820・L の右の列）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })

      test(`右の列の Favorite List: ${ABOVE_TITLE}（スクロールの錨なし）`, async ({ page }) => {
        await flickDraftAboveView(page, 'side', false)
      })
    })
  },
)

/**
 * 長い Favorite List を出して入力欄に4行の書きかけを打ち、欄の上の端が見える所の上の端より hidden px だけ上になる所へ送る
 * （anchoring が false の時は、開いてすぐ WebKit と同じくスクロールの錨を止める）。送った後に本当に隠れている px を返す
 */
async function draftPartlyAbove(page: Page, where: Where, anchoring: boolean, hidden: number): Promise<number> {
  await keepSwipeLog(page)
  await openLists(page, MONTH, { extra: longFavorites() })
  if (!anchoring) await stopScrollAnchoring(page)
  if (where === 'page') await openStackedList(page, 'favorite')
  const input = listInput(page, 'favorite')
  await input.click()
  await input.fill(['1行目の書きかけ', '2行目の書きかけ', '3行目の書きかけ', '4行目の書きかけ'].join('\n'))
  await draftStored(page, 'favorite', '4行目の書きかけ')
  const view = await visibleBox(page, where)
  await scrollListBy(page, where, Math.round((await rectOf(input)).top - (view.lo - hidden)))
  await listScrollStill(page, where)
  await expect(input).toBeFocused()
  return view.lo - (await rectOf(input)).top
}

/** 記録の type-cancel-keep の moved（px。無ければ null） */
async function keptMoved(page: Page): Promise<number | null> {
  const m = / type-cancel-keep \{[^}]*"moved":(-?[\d.]+)/.exec(await swipeLogOf(page))
  return m ? Number(m[1]) : null
}

/** S の週を長くする予定（水〜土に8件ずつ。作り物） */
function manyWeekItems(): Record<string, Item> {
  const base = listData().items[LIST_IDS.dentist]
  const items: Record<string, Item> = {}
  for (const date of ['2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14'])
    for (let i = 0; i < 8; i++) {
      const id = `week-long-${date}-${i}`
      items[id] = {
        ...base,
        id,
        title: `打ち合わせ ${date.slice(8)}-${i + 1}`,
        kind: 'work',
        start: date,
        startTime: null,
        endTime: null,
        listed: false,
        order: 1000 + i,
      }
    }
  return items
}

/** 見える所の中の点（x, y の並び）にある物に印を付け、その上の端を返す（後で movedMarks で、動いた px を見る） */
async function markAt(page: Page, x: number, ys: number[]): Promise<number[]> {
  return page.evaluate(
    ({ x, ys }) =>
      ys.map((y, i) => {
        const el = document.elementFromPoint(x, y) as HTMLElement | null
        if (!el) return Number.NaN
        el.dataset.e2eMark = String(i)
        return el.getBoundingClientRect().top
      }),
    { x, ys },
  )
}
const movedMarks = (page: Page, tops: number[]) =>
  page.evaluate(
    (tops) =>
      tops.map((top, i) => {
        const el = document.querySelector(`[data-e2e-mark="${i}"]`)
        return el ? el.getBoundingClientRect().top - top : Number.NaN
      }),
    tops,
  )

test.describe(
  '■36 打っている欄が見える所の上の端に掛かっている・すばやく足す・ページの終わりのフリック（Chromium に iPhone・iPad の UA）',
  { tag: ['@s'] },
  () => {
    /**
     * 欄の上の端が少しだけ隠れている時に払う: 隠れていた分だけ送って欄の上の端を見える所の上の端に合わせるだけで、欄より上の物は
     * 下ろさない（縮んだ残りの分は、下の物が上がってくる。欄が全部見えている時と同じ）
     */
    async function flickPartlyAbove(page: Page, where: Where, anchoring: boolean, hidden: number) {
      const gap = await draftPartlyAbove(page, where, anchoring, hidden)
      const input = listInput(page, 'favorite')
      const view = await visibleBox(page, where)
      const before = await rectOf(input)
      expect(gap, '欄の上の端は見える所の上の端より上').toBeGreaterThan(0)
      expect(gap, '欄の大部分は見えている').toBeLessThan(before.height - 40)
      const row = page.getByTestId(listTestIds.row('favorite', LONG_FAVORITE_ID))
      const rowTop = (await rectOf(row)).top
      const y0 = await listScroll(page, where)
      const hash = await hashOf(page)
      await edgeFlick(page, 'left', { y: Math.round((page.viewportSize()?.height ?? 800) * 0.6) })
      await historySettled(page)
      await listScrollStill(page, where)
      await expect(input).toHaveValue('')
      expect(await focused(input)).toBe(false)
      await expect.poll(() => storedDraft(page, 'favorite')).toBeNull()
      const after = await rectOf(input)
      const shrink = before.height - after.height
      expect(shrink, '欄が縮んだ').toBeGreaterThan(gap + 10)
      // 送ったのは隠れていた分だけ（欄より上の物は下りてこない）
      expect(Math.abs((await listScroll(page, where)) - (y0 - gap)), 'ページ（右の列）を送った px').toBeLessThanOrEqual(1)
      expect(Math.abs(after.top - view.lo), '欄の上の端は見える所の上の端').toBeLessThanOrEqual(1)
      // 縮んだ残りの分だけ、下の物が上がってくる
      expect(Math.abs((await rectOf(row)).top - (rowTop - (shrink - gap))), '下の行').toBeLessThanOrEqual(1)
      expect(await hashOf(page)).toBe(hash)
      await expectCollapsed(page, 'favorite', false)
      const moved = await keptMoved(page)
      expect(moved, '記録の type-cancel-keep').not.toBeNull()
      expect(Math.abs((moved ?? 0) + gap)).toBeLessThanOrEqual(1)
    }

    test.describe('iPhone（S）', () => {
      test.use({ userAgent: IPHONE_UA })

      test('Favorite List: 4行の書きかけの入力欄の上の端が見える所の上の端より 2px だけ上に隠れている時に払うと、隠れていた 2px だけ送って欄の上の端を見える所の上の端に合わせ、欄より上の物は下ろさない（スクロールの錨なし）', async ({
        page,
      }) => {
        await flickPartlyAbove(page, 'page', false, 2)
      })

      test('Favorite List: 4行の書きかけの入力欄の上の端が見える所の上の端より 30px 上に隠れている時に払うと、隠れていた 30px だけ送る（Chromium のスクロールの錨あり: ブラウザは欄を目印にして送らないので、同じく送る）', async ({
        page,
      }) => {
        await flickPartlyAbove(page, 'page', true, 30)
      })

      test('すばやく足す（S の週）: 字を打ったまま週の中を送って入力欄が見える所の上の外にある時に払うと、足さずに閉じるだけで、「＋」の行に戻って縮んでも見えている週の物は動かない（週の中のスクロールの錨も止めて）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, WEEK, { extra: { items: manyWeekItems() } })
        await page.addStyleTag({ content: '*, *::before, *::after { overflow-anchor: none !important; }' })
        await page.getByTestId('week-add-2026-11-08-work').tap()
        const quick = page.getByTestId('quick-add-input')
        await expect(quick).toBeFocused()
        await page.keyboard.type('買い物')
        const key = 'diary-studio:draft:quick:2026-11-08:work'
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toContain('買い物')
        const week = page.locator('.wk-v')
        // 週の見える所の上の端は、上に固定した名札の行（.wk-vtags）の下
        const lo = await page.locator('.wk-vtags').evaluate((e) => e.getBoundingClientRect().bottom)
        const hi = await week.evaluate((e) => e.getBoundingClientRect().top + e.clientHeight)
        const dy = Math.round((await rectOf(quick)).bottom - (lo - 40))
        await week.evaluate((e, dy) => e.scrollBy({ top: dy, behavior: 'instant' }), dy)
        await expect.poll(() => week.evaluate((e) => e.scrollTop)).toBeGreaterThan(dy - 2)
        await expect(quick).toBeFocused()
        expect((await rectOf(quick)).bottom, '入力欄は週の見える所の上の外').toBeLessThan(lo)
        const x = Math.round(((await quick.boundingBox())?.x ?? 0) + 20)
        const tops = await markAt(page, x, [lo + (hi - lo) * 0.33, lo + (hi - lo) * 0.66, hi - 8])
        const y0 = await scrollY(page)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((lo + hi) / 2) })
        await historySettled(page)
        await expect(quick).toHaveCount(0)
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
        await page.waitForTimeout(200)
        for (const d of await movedMarks(page, tops)) expect(Math.abs(d), '見えている週の物が動いた（px）').toBeLessThanOrEqual(1)
        expect(Math.abs((await scrollY(page)) - y0)).toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        expect(await swipeLogOf(page)).toMatch(/ type-cancel-keep \{"kind":"quick-add","list":null,"moved":-\d/)
        expect(await swipeLogOf(page)).not.toContain('買い物')
      })

      test('Task List: 4行の書きかけの入力欄が全部見えていて、ページをいちばん下まで読み進めていた時に払うと、縮んだ分だけブラウザに位置を上へ止め直させず（いちばん下の空きを足す）、欄も欄より上の物も下りてこない（スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, MONTH)
        await stopScrollAnchoring(page)
        await openStackedList(page, 'task')
        const input = listInput(page, 'task')
        await input.click()
        await input.fill(['1行目の頼まれ事', '2行目', '3行目', '4行目'].join('\n'))
        await draftStored(page, 'task', '4行目')
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
        await listScrollStill(page, 'page')
        await expect(input).toBeFocused()
        const view = await visibleBox(page, 'page')
        const before = await rectOf(input)
        expect(before.top, '欄は全部見えている').toBeGreaterThanOrEqual(view.lo)
        const y0 = await listScroll(page, 'page')
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(y0 + 1)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((page.viewportSize()?.height ?? 800) * 0.75) })
        await historySettled(page)
        await listScrollStill(page, 'page')
        await expect(input).toHaveValue('')
        await expect.poll(() => storedDraft(page, 'task')).toBeNull()
        expect((await rectOf(input)).height, '欄が縮んだ').toBeLessThan(before.height - 40)
        expect(Math.abs((await listScroll(page, 'page')) - y0), 'ページの位置').toBeLessThanOrEqual(1)
        expect(Math.abs((await rectOf(input)).top - before.top), '欄の上の端').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        await expectCollapsed(page, 'task', false)
        expect(await swipeLogOf(page)).toMatch(/ type-cancel-keep \{"kind":"list-input","list":"task","moved":\d[^}]*"space":\d/)
      })

      test('Task List: 4行の書きかけの入力欄の下の［依頼者］の欄で打っていて、依頼者の欄の上の端だけが見える所の上の端より 2px 上に隠れている（書きかけの入力欄は上の外）時に払うと、縮むのは見える所の上の入力欄と箱なので、縮んだ分を全部送り、見えている下の物は動かない（スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, MONTH, { extra: longFavorites() })
        await stopScrollAnchoring(page)
        // Task List の下を長くする（Favorite List の長い物を全部見せる）
        await openStackedList(page, 'favorite')
        await longMore(page).tap()
        await expect(longMore(page)).toHaveText('畳む')
        await openStackedList(page, 'task')
        const input = listInput(page, 'task')
        await input.click()
        await input.fill(['1行目の頼まれ事', '2行目', '3行目', '4行目'].join('\n'))
        await draftStored(page, 'task', '4行目')
        await page.getByTestId(listTestIds.taskChip('requester')).click()
        const requester = page.getByTestId('task-chip-requester-input')
        await expect(requester).toBeFocused()
        await page.keyboard.type('総務')
        const view = await visibleBox(page, 'page')
        await scrollListBy(page, 'page', Math.round((await rectOf(requester)).top - (view.lo - 2)))
        await listScrollStill(page, 'page')
        await expect(requester).toBeFocused()
        const gap = view.lo - (await rectOf(requester)).top
        expect(gap, '依頼者の欄の上の端は見える所の上の端より上').toBeGreaterThan(0)
        expect(gap, '依頼者の欄の大部分は見えている').toBeLessThan(10)
        expect((await rectOf(input)).bottom, '書きかけの入力欄は見える所の上の外').toBeLessThan(view.lo)
        const box = page.locator('[data-list="task"] .list-input-box')
        const boxBefore = await rectOf(box)
        const x = Math.round((page.viewportSize()?.width ?? 390) / 2)
        const tops = await markAt(page, x, [view.lo + 60, (view.lo + view.hi) / 2, view.hi - 20])
        const y0 = await scrollY(page)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((view.lo + view.hi) / 2) })
        await historySettled(page)
        await listScrollStill(page, 'page')
        await expect(input).toHaveValue('')
        await expect(requester).toHaveCount(0)
        await expect.poll(() => storedDraft(page, 'task')).toBeNull()
        const shrink = boxBefore.height - (await rectOf(box)).height
        expect(shrink, '入力の箱が縮んだ').toBeGreaterThan(gap + 40)
        for (const d of await movedMarks(page, tops)) expect(Math.abs(d), '見えている物が動いた（px）').toBeLessThanOrEqual(1)
        expect(Math.abs((await scrollY(page)) - (y0 - shrink)), '縮んだ分だけ送った').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        await expectCollapsed(page, 'task', false)
        const moved = await keptMoved(page)
        expect(moved, '記録の type-cancel-keep').not.toBeNull()
        expect(Math.abs((moved ?? 0) + shrink)).toBeLessThanOrEqual(1)
        expect(await swipeLogOf(page)).not.toContain('総務')
      })

      test('すばやく足す（S の週に物が少なく、週の中が溢れていない時）: ページを送って入力欄がヘッダーと切り替えの列の下に隠れている時に払うと、足さずに閉じるだけで、縮むのは高さの決まった週の中だけなので、ページは送らず、週の下のリストは動かない（スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, '/week/2026-12-06')
        await page.addStyleTag({ content: '*, *::before, *::after { overflow-anchor: none !important; }' })
        await page.getByTestId('week-add-2026-12-06-work').tap()
        const quick = page.getByTestId('quick-add-input')
        await expect(quick).toBeFocused()
        await page.keyboard.type('買い物')
        const key = 'diary-studio:draft:quick:2026-12-06:work'
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toContain('買い物')
        expect(
          await page.locator('.wk-v').evaluate((e) => e.scrollHeight - e.clientHeight),
          '週の中は溢れていない',
        ).toBeLessThanOrEqual(0)
        const view = await visibleBox(page, 'page')
        await scrollListBy(page, 'page', Math.round((await rectOf(quick)).top - (view.lo - 20)))
        await listScrollStill(page, 'page')
        await expect(quick).toBeFocused()
        expect((await rectOf(quick)).top, '入力欄の上の端はヘッダーと切り替えの列の下').toBeLessThan(view.lo)
        const routine = page.getByTestId(listTestIds.fold('routine'))
        const top = (await rectOf(routine)).top
        expect(top, '週の下の Routine List の見出しは見えている').toBeLessThan(view.hi)
        const y0 = await scrollY(page)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((view.lo + view.hi) / 2) })
        await historySettled(page)
        await expect(quick).toHaveCount(0)
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
        await page.waitForTimeout(200)
        expect(Math.abs((await scrollY(page)) - y0), 'ページの位置').toBeLessThanOrEqual(1)
        expect(Math.abs((await rectOf(routine)).top - top), '週の下のリストが動いた（px）').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        const log = await swipeLogOf(page)
        expect(log).toMatch(/ type-cancel \{"kind":"quick-add"/)
        expect(log).not.toContain('type-cancel-keep')
        expect(log).not.toContain('買い物')
      })

      test('すばやく足す（S の週の中は溢れているが、週の中がいちばん上にある時）: ページを送って入力欄がヘッダーと切り替えの列の下に隠れている時に払うと、足さずに閉じるだけで、週の中はいちばん上より上へは送れないので送らず、記録にも送ったと書かない（ページも送らない。スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        await openLists(page, WEEK)
        await page.addStyleTag({ content: '*, *::before, *::after { overflow-anchor: none !important; }' })
        await page.getByTestId('week-add-2026-11-08-work').tap()
        const quick = page.getByTestId('quick-add-input')
        await expect(quick).toBeFocused()
        await page.keyboard.type('買い物')
        const key = 'diary-studio:draft:quick:2026-11-08:work'
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toContain('買い物')
        const week = page.locator('.wk-v')
        expect(await week.evaluate((e) => e.scrollHeight - e.clientHeight), '週の中は溢れている').toBeGreaterThan(20)
        await week.evaluate((e) => e.scrollTo({ top: 0, behavior: 'instant' }))
        const view = await visibleBox(page, 'page')
        await scrollListBy(page, 'page', Math.round((await rectOf(quick)).top - (view.lo - 20)))
        await listScrollStill(page, 'page')
        await expect(quick).toBeFocused()
        expect(await week.evaluate((e) => e.scrollTop), '週の中はいちばん上').toBe(0)
        expect((await rectOf(quick)).top, '入力欄の上の端はヘッダーと切り替えの列の下').toBeLessThan(view.lo)
        const routine = page.getByTestId(listTestIds.fold('routine'))
        const top = (await rectOf(routine)).top
        const y0 = await scrollY(page)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((view.lo + view.hi) / 2) })
        await historySettled(page)
        await expect(quick).toHaveCount(0)
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), key)).toBeNull()
        await page.waitForTimeout(200)
        expect(await week.evaluate((e) => e.scrollTop), '週の中').toBe(0)
        expect(Math.abs((await scrollY(page)) - y0), 'ページの位置').toBeLessThanOrEqual(1)
        expect(Math.abs((await rectOf(routine)).top - top), '週の下のリストが動いた（px）').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        const log = await swipeLogOf(page)
        expect(log).toMatch(/ type-cancel \{"kind":"quick-add"/)
        expect(log).not.toContain('type-cancel-keep')
        expect(log).not.toContain('買い物')
      })
    })

    test.describe('iPad の縦向き（820×1180・M）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

      test('Task List: ページをいちばん下まで読み進めて、全部見えている6行の書きかけの入力欄で払い、縮むとページが画面より短くなる時も、いちばん下の空きを足して位置を保ち、欄も欄より上の物も下りてこない（スクロールの錨なし）', async ({
        page,
      }) => {
        await keepSwipeLog(page)
        const all = listData().items
        const items = { [LIST_IDS.quoteReply]: all[LIST_IDS.quoteReply], [LIST_IDS.roomBooking]: all[LIST_IDS.roomBooking] }
        await openLists(page, MONTH, { lists: false, extra: { items } })
        await stopScrollAnchoring(page)
        // 見出しのボタンで開く（切り替えの列で飛ばないので、いちばん下の空きは 0 のまま）
        await page.getByTestId(listTestIds.fold('task')).tap()
        await expectCollapsed(page, 'task', false)
        const input = listInput(page, 'task')
        await input.click()
        await input.fill(['1行目', '2行目', '3行目', '4行目', '5行目', '6行目'].join('\n'))
        await draftStored(page, 'task', '6行目')
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
        await listScrollStill(page, 'page')
        await expect(input).toBeFocused()
        const view = await visibleBox(page, 'page')
        const before = await rectOf(input)
        expect(before.top, '欄は全部見えている').toBeGreaterThanOrEqual(view.lo)
        const y0 = await listScroll(page, 'page')
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(y0 + 1)
        // 縮む分（6行から1行へ）が、いちばん下の位置より大きい: 縮むとページは画面より短くなる
        expect(before.height - 48, '縮むとページが画面より短くなる').toBeGreaterThan(y0)
        const hash = await hashOf(page)
        await edgeFlick(page, 'left', { y: Math.round((view.lo + before.top) / 2) })
        await historySettled(page)
        await listScrollStill(page, 'page')
        await expect(input).toHaveValue('')
        await expect.poll(() => storedDraft(page, 'task')).toBeNull()
        expect((await rectOf(input)).height, '欄が縮んだ').toBeLessThan(before.height - 80)
        expect(Math.abs((await listScroll(page, 'page')) - y0), 'ページの位置').toBeLessThanOrEqual(1)
        expect(Math.abs((await rectOf(input)).top - before.top), '欄の上の端').toBeLessThanOrEqual(1)
        expect(await hashOf(page)).toBe(hash)
        await expectCollapsed(page, 'task', false)
        expect(await swipeLogOf(page)).toMatch(/ type-cancel-keep \{"kind":"list-input","list":"task","moved":\d[^}]*"space":\d/)
      })
    })

    test.describe('iPad の横向き（1180×820・L の右の列）', () => {
      test.use({ userAgent: IPAD_UA, viewport: { width: 1180, height: 820 }, hasTouch: true, isMobile: true })

      test('右の列の Favorite List: 4行の書きかけの入力欄の上の端が右の列の見える所の上の端より 30px 上に隠れている時に払うと、隠れていた 30px だけ右の列を送る（スクロールの錨なし）', async ({
        page,
      }) => {
        await flickPartlyAbove(page, 'side', false, 30)
      })
    })
  },
)

// ---------- キーボード（作り物の visualViewport。src/ui/keyboardInset.ts） ----------

/** 欄の下の端（見えている所の上から） */
const bottomOf = (target: Locator) => target.evaluate((e) => e.getBoundingClientRect().bottom)

// ---------- 作者の流れ: 見出しの［▾］で開いたリストに打ち、払ってやめてから、もう一度払う（3.5・22. の「段階3の2回目の答えの結合の版
// （c36306b）を試した答え（入力をやめた後のフリックでリストが畳まれない）」） ----------

/**
 * キーボードの高さ（px。iPhone 440×956 は✓の列も入れて 336、iPad の縦向きは 400。iPad にキーボードをつないでいる時は、画面の下に
 * 出る候補の列だけの 70）
 */
const KEYBOARD = { iphone: 336, ipad: 400, ipadBar: 70 } as const

/** 2回目の払い（打っていない）の前にする事: 端に触れるだけ・短すぎて払いにならない指（どちらもページは動かない） */
type BeforeSecond = 'tap' | 'short'

/**
 * 2回目の払いの形（右の端から左へ。押した所からの [横, 縦] の点。縦は下が正）: steep は払い始めの 24px が水平から 30° より縦に
 * 寄っている（全体は 13° ほどの払い）。steepDrift は払い始めが 72° で、指が 55px 下へ逸れる（全体は 17°）。mild は払い始めが 32° で、
 * 指が 60px 下へ逸れる（全体は 25°。作者の記録の dy・dx に近い）。steepDrift・mild は、iPhone の WebKit と同じく指の縦の動きに
 * ページもついて動く（e2e/helpers.ts の iosCancelledTouch の follow）
 */
const SECOND_PATHS = {
  steep: [
    [0, 0],
    [-5, 10],
    [-10, 22],
    [-40, 27],
    [-80, 31],
    [-120, 35],
    [-167, 38],
  ],
  steepDrift: [
    [0, 0],
    [-4, 12],
    [-8, 25],
    [-10, 38],
    [-30, 45],
    [-70, 50],
    [-110, 52],
    [-150, 54],
    [-180, 55],
  ],
  mild: [
    [0, 0],
    [-10, 6],
    [-20, 13],
    [-22, 14],
    [-50, 30],
    [-80, 45],
    [-110, 55],
    [-130, 60],
  ],
} as const
type SecondFlick = 'plain' | keyof typeof SECOND_PATHS

/** Routine・Task・Favorite に1件ずつだけ（カレンダーの方が大きく見える短いリスト） */
function oneRowEach(): Partial<AppData> {
  const d = listData()
  return {
    items: { [LIST_IDS.printDocs]: d.items[LIST_IDS.printDocs] },
    routines: { [LIST_IDS.stretch]: d.routines[LIST_IDS.stretch] },
    routineChecks: {},
    favorites: { [LIST_IDS.bakery]: d.favorites[LIST_IDS.bakery] },
  }
}

/** 区切りごとの、見えている所（切り替えの列の下の端から画面の下の端まで）に見えている高さ */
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

/** ページの縦の位置のいちばん小さい所を、ここから控え始める（指についてページが動いたかを後で読む） */
const watchLowestY = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __lowestY: number }
    w.__lowestY = window.scrollY
    window.addEventListener('scroll', () => (w.__lowestY = Math.min(w.__lowestY, window.scrollY)), { passive: true })
  })
const lowestY = (page: Page) => page.evaluate(() => Math.round((window as unknown as { __lowestY: number }).__lowestY))

/**
 * マンスリーのいちばん上（スクロールしていない）で、そのリストを見出しの［▾］で開き（切り替えの列では移らない）、入力欄を押して
 * キーボードを出し（作り物の visualViewport。入力欄がキーボードの上まで送られ、見出しは画面の真ん中ほどに来る。reveal が false の時は、
 * キーボードが低くて送らない。null の時は確かめない）、字を打ってから端から払う（入力をやめるだけ）。キーボードを閉じた後も切り替えの
 * 列の下線はそのリストで、もう一度払うとそのリストをその場で畳む（モードはそのまま・ページも動かない）。前の決め方では、見出しが
 * 切り替えの列のすぐ下に無いので下線はカレンダーで、モードが替わった。before の時は、2回目の払いの前に端に触れるだけ・短すぎる払いを
 * して、ページが動かず下線もそのリストのままのこと。second は2回目の払いの形（SECOND_PATHS。指がページを動かす形は、離した後の
 * ページの位置を確かめない）。data の時は、作り物のリストのデータの代わりにそれを置く
 */
async function typedThenFold(
  page: Page,
  list: ListName,
  keyboard: number,
  {
    reveal = true,
    before,
    second = 'plain',
    data,
    smaller = false,
  }: {
    reveal?: boolean | null
    before?: BeforeSecond
    second?: SecondFlick
    data?: Partial<AppData>
    smaller?: boolean
  } = {},
) {
  await spyHistory(page)
  await openLists(page, MONTH, data ? { lists: false, extra: data } : {})
  const length = await historyLength(page)
  expect(await scrollY(page)).toBe(0)
  await listFold(page, list).tap()
  await expectCollapsed(page, list, false)
  await pageScrollStill(page)
  const input = listInput(page, list)
  await input.tap()
  await expect(input).toBeFocused()
  const y0 = await scrollY(page)
  await expect.poll(() => fakeKeyboard(page, keyboard)).toBe(`${keyboard}px`)
  await pageScrollStill(page)
  if (reveal === true) expect(await scrollY(page), 'キーボードの上まで入力欄を送った').toBeGreaterThan(y0)
  else if (reveal === false) expect(await scrollY(page), 'キーボードが低いので送らない').toBe(y0)
  await page.keyboard.type('払ってやめる字')
  await draftStored(page, list, '払ってやめる字')
  const cancelled = { hash: await hashOf(page), y: await scrollY(page), length }
  await edgeFlick(page, 'right', { y: await flickY(page, input) })
  await onlyCancelled(page, list, cancelled)
  // キーボードが閉じる
  expect(await fakeKeyboard(page, 0)).toBe('0px')
  await pageScrollStill(page)
  await expect(page.getByTestId(`top-jump-${list}`)).toHaveAttribute('aria-current', 'true')
  if (smaller) {
    const seen = await seenHeights(page)
    expect(seen.calendar, `カレンダーの方が大きく見えている ${JSON.stringify(seen)}`).toBeGreaterThan(seen[list])
  }
  const y = await scrollY(page)
  const fy = await flickY(page, input)
  const x0 = (page.viewportSize()?.width ?? 390) - 3
  if (before) {
    const points =
      before === 'tap'
        ? [{ x: x0, y: fy }]
        : [0, 10, 20, 33].map((dx) => ({
            x: x0 - dx,
            y: fy,
          }))
    await iosCancelledTouch(page, points)
    await page.waitForTimeout(400)
    await pageScrollStill(page)
    expect(await scrollY(page), 'ページは動かない').toBe(y)
    await expect(page.getByTestId(`top-jump-${list}`)).toHaveAttribute('aria-current', 'true')
    expect(await hashOf(page)).toBe(MONTH)
    await expectCollapsed(page, list, false)
  }
  const drifts = second === 'steepDrift' || second === 'mild'
  if (drifts) await watchLowestY(page)
  if (second === 'plain') await edgeFlick(page, 'left', { y: fy })
  else {
    const points = SECOND_PATHS[second].map(([dx, dy]) => ({ x: x0 + dx, y: fy + dy }))
    await iosCancelledTouch(page, points, { follow: drifts, stepMs: 20 })
    await page.waitForTimeout(400)
  }
  await expectCollapsed(page, list, true)
  await expect(page.getByTestId('view-month')).toBeVisible()
  await settled(page)
  expect(await hashOf(page)).toBe(MONTH)
  if (!drifts) expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(1)
  expect(await historyLength(page)).toBe(length)
  expect(await historyCalls(page)).toEqual([])
  return { y, lowest: drifts ? await lowestY(page) : y }
}

test.describe(
  '作者の流れ: マンスリーのいちばん上で見出しの［▾］で開いたリストに打って払ってやめた後、もう一度払うとそのリストを畳む（iPhone 440×956。Chromium に iPhone の UA）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

    for (const list of LIST_NAMES) {
      // Routine List の物は CI の WebKit でも流す
      test(
        `${list}: キーボードの送りで見出しが画面の真ん中ほどに来ていても、やめた後の下線は ${list} で、次のフリックで畳む（モードは回さない）`,
        list === 'routine' ? { tag: ['@ios'] } : {},
        async ({ page, browserName }) => {
          test.slow(browserName === 'webkit', 'CI の WebKit はソフトウェアの描画で重い')
          await typedThenFold(page, list, KEYBOARD.iphone)
        },
      )
    }
  },
)

test.describe(
  '作者の流れ: 見出しの［▾］で開いたリストに打って払ってやめた後、もう一度払うとそのリストを畳む（iPad の縦向き 820×1180・M。Chromium に iPad の UA）',
  { tag: ['@m'] },
  () => {
    test.use({ userAgent: IPAD_UA, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })

    for (const list of LIST_NAMES) {
      test(`${list}: キーボードの高さで見え方が半分ずつほどでも、やめた後の下線は ${list} で、次のフリックで畳む（モードは回さない）`, async ({
        page,
      }) => {
        await typedThenFold(page, list, KEYBOARD.ipad)
      })
    }

    test('キーボードをつないでいて候補の列（70px）だけが出る時: 入力欄は送られず、カレンダーの方が大きく見えたままでも、やめた後の下線は打っていた Routine List で、次のフリックで畳む（キーボードの高さに頼らない）', async ({
      page,
    }) => {
      await typedThenFold(page, 'routine', KEYBOARD.ipadBar, { reveal: false })
    })

    for (const before of ['tap', 'short'] as const) {
      test(`候補の列（70px）だけが出る時: やめた後に端に${before === 'tap' ? '触れただけ' : '短すぎて払いにならない指で払った'}（ページは動かない）後も、下線は打っていた Routine List のままで、次のフリックで畳む`, async ({
        page,
      }) => {
        await typedThenFold(page, 'routine', KEYBOARD.ipadBar, { reveal: false, before })
      })
    }

    test('候補の列（70px）だけが出る時: やめた後の2回目の払いの初めの 24px が縦に寄っていても（全体は払い）、打っていた Routine List を畳む', async ({
      page,
    }) => {
      await typedThenFold(page, 'routine', KEYBOARD.ipadBar, { reveal: false, second: 'steep' })
    })

    test('画面のキーボード（400px）: Task List に打ってやめた後、2回目の払いの初めが縦に寄っていて、指が下へ逸れてページがついて動き、カレンダーの方が大きく見える所になっても、指を置いた時の表示中（Task List）を畳む', async ({
      page,
    }) => {
      const { y, lowest } = await typedThenFold(page, 'task', KEYBOARD.ipad, { second: 'steepDrift' })
      expect(lowest, 'ページは払う指についていった').toBeLessThan(y - 20)
    })
  },
)

test.describe(
  '作者の流れ: 短いリスト（1件ずつ。Task List・Favorite List はやめた後もカレンダーの方が大きく見える）に打って払ってやめた後、次のフリックでそのリストを畳む（iPhone 440×956。Chromium に iPhone の UA）',
  { tag: ['@s'] },
  () => {
    test.use({ userAgent: IPHONE_UA, viewport: { width: 440, height: 956 } })

    for (const list of LIST_NAMES) {
      test(`${list}: やめた後に端に触れただけ（ページは動かない）でも、下線は ${list} のままで、次のフリックで畳む`, async ({
        page,
      }) => {
        await typedThenFold(page, list, KEYBOARD.iphone, {
          reveal: null,
          data: oneRowEach(),
          before: 'tap',
          smaller: list !== 'routine',
        })
      })

      test(`${list}: やめた後の2回目の払いの初めが 30° を少し超えて縦に寄り、指が下へ逸れていても（全体は払い）、${list} を畳む`, async ({
        page,
      }) => {
        await typedThenFold(page, list, KEYBOARD.iphone, {
          reveal: null,
          data: oneRowEach(),
          second: 'mild',
          smaller: list !== 'routine',
        })
      })
    }
  },
)

test.describe('■36 キーボードが出た時の送り方（作り物の visualViewport。■36 の報告の直し）', { tag: ['@s'] }, () => {
  test.use({ userAgent: IPHONE_UA })

  test('キーボードが出た時は、打っているリストの入力欄・すばやく足すの入力欄をキーボードの上 16px まで送る。出たまま指で動かして見えている所も動いた時は、欄へ送り直さない（--kb は替わる）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'routine', 'switch')
    // 送れる所を残すため、見出しを 250px 下へ（ページを上へ）
    await page.evaluate(() => window.scrollBy(0, -250))
    await pageScrollStill(page)
    const vh = await page.evaluate(() => window.innerHeight)
    const input = listInput(page, 'routine')
    await input.click()
    // キーボードが出る: 欄の下の端より 40px 上まで隠す高さ
    const by = Math.round(vh - (await bottomOf(input)) + 40)
    const y0 = await scrollY(page)
    await expect.poll(() => fakeKeyboard(page, by)).toBe(`${by}px`)
    await pageScrollStill(page)
    expect(await scrollY(page)).toBeGreaterThan(y0)
    expect(await bottomOf(input)).toBeLessThanOrEqual(vh - by - 16 + 1)
    // 出たまま指でページを上へ戻し（欄はキーボードの下へ隠れる）、見えている所も動いた（何度か）: --kb は替わるが、欄へ送り直さない
    await page.evaluate(() => window.scrollBy(0, -200))
    await pageScrollStill(page)
    const y1 = await scrollY(page)
    for (const top of [60, 140, 30]) {
      expect(await fakeKeyboard(page, by, top, 'scroll')).toBe(`${by - top}px`)
      await pageScrollStill(page)
      expect(Math.abs((await scrollY(page)) - y1)).toBeLessThanOrEqual(1)
    }
    // キーボードを閉じる
    expect(await fakeKeyboard(page, 0)).toBe('0px')

    // すばやく足す（週の火曜）: 開いた欄が隠れる高さのキーボードが出ると、欄をキーボードの上まで送る（週の中）。出たまま週の中を
    // 指で戻して見えている所も動いた時は、送り直さない
    await openLists(page, WEEK)
    await page.getByTestId('week-add-2026-11-10-work').tap()
    const quick = page.getByTestId('quick-add-input')
    await expect(quick).toBeFocused()
    const qby = Math.round(vh - (await bottomOf(quick)) + 40)
    await expect.poll(() => fakeKeyboard(page, qby)).toBe(`${qby}px`)
    await expect.poll(() => bottomOf(quick)).toBeLessThanOrEqual(vh - qby - 16 + 1)
    // 欄の入っている、いちばん近いスクロールする所（無ければページ）を指で戻す
    const back = () =>
      quick.evaluate((el) => {
        let p = el.parentElement
        while (p) {
          const { overflowY } = getComputedStyle(p)
          if ((overflowY === 'auto' || overflowY === 'scroll') && p.scrollHeight > p.clientHeight) break
          p = p.parentElement
        }
        const box = p ?? document.scrollingElement!
        box.scrollBy({ top: -120, behavior: 'instant' })
        return Math.round(box.scrollTop)
      })
    await back()
    await page.waitForTimeout(100)
    const placed = await bottomOf(quick)
    for (const top of [50, 120]) {
      await fakeKeyboard(page, qby, top, 'scroll')
      await page.waitForTimeout(250)
      expect(Math.abs((await bottomOf(quick)) - placed)).toBeLessThanOrEqual(1)
    }
  })
})

// ---------- Android（Pixel 7）・PC: 今までどおり ----------
test.describe('■36 Android の［戻る］は打っていても今までどおり（Pixel 7 のタブ）', { tag: ['@s'] }, () => {
  test('Routine List の入力欄に打ったまま［戻る］を押すと、今までどおり Routine List を畳んで打ちかけを捨てる（閉じるかは聞かない。■34）', async ({
    page,
  }) => {
    await openLists(page, MONTH)
    await showList(page, 'routine', 'switch')
    const input = listInput(page, 'routine')
    await input.click()
    await page.keyboard.type('朝の体操')
    await draftStored(page, 'routine', '朝の体操')
    await expect(input).toBeFocused()
    await goBack(page)
    await expectCollapsed(page, 'routine', true)
    await expect.poll(() => storedDraft(page, 'routine')).toBeNull()
    await expect(page.getByRole('dialog', { name: 'Diary Studio を閉じますか？' })).toHaveCount(0)
    expect(await hashOf(page)).toBe(MONTH)
  })
})

test.describe('■36 PC の戻るは打っていても今までどおり（L の右の列）', { tag: ['@pc'] }, () => {
  test('右の列の Task List の入力欄に打ったまま戻ると、今までどおり閉じるかを聞き（打ちかけも欄のフォーカスも残る）、［キャンセル］でそのまま', async ({
    page,
  }) => {
    await openLists(page, WEEK)
    const input = listInput(page, 'task')
    await input.click()
    await page.keyboard.type('PC で打つ')
    await draftStored(page, 'task', 'PC で打つ')
    await goBack(page)
    const dialog = page.getByRole('dialog', { name: 'Diary Studio を閉じますか？' })
    await expect(dialog).toBeVisible()
    await page.getByTestId('app-close-cancel').click()
    await expect(dialog).toHaveCount(0)
    await expect(input).toHaveValue('PC で打つ')
    expect(await storedDraft(page, 'task')).toContain('PC で打つ')
    await expect(listSection(page, 'task')).toBeVisible()
    expect(await hashOf(page)).toBe(WEEK)
  })
})
