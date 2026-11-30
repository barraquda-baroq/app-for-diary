// S・M の「開いているリスト」（src/features/top/stackModel.ts の listToClose。docs/SPEC.md の 3.1・3.5・■34）: S・M だけで、S の全面の
// MIM でない時に、見ている所（切り替えの列で選ばれた物）が開いているリストの時だけそのリスト。幅・全面の MIM・見ている所・畳んだ
// 状態の組み合わせを全部確かめる。表示中（shownPane。3.5）は、見えている所に見えている高さがいちばん大きい区切り（測った形で確かめる）
import { describe, expect, it } from 'vitest'
import type { ListKey, PaneKey, WidthClass } from '../calendar/common/types'
import { listToClose, seenHeight, shownPane, type PaneBox } from './stackModel'

const WIDTHS: WidthClass[] = ['S', 'M', 'L']
const PANES: PaneKey[] = ['calendar', 'routine', 'task', 'favorite']
const LISTS: ListKey[] = ['routine', 'task', 'favorite']

/** 3つのリストの畳んだ状態の8通り */
const COLLAPSED: Record<ListKey, boolean>[] = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => ({
  routine: Boolean(n & 1),
  task: Boolean(n & 2),
  favorite: Boolean(n & 4),
}))

describe('S3 listToClose（S3-FRAME-007〜010）', () => {
  it('S・M で全面の MIM でなく、見ている所が開いているリストの時だけ、そのリスト（全部の組み合わせ）', () => {
    for (const width of WIDTHS)
      for (const fullMim of [false, true])
        for (const shown of PANES)
          for (const collapsed of COLLAPSED) {
            const expected =
              width !== 'L' && !fullMim && shown !== 'calendar' && !collapsed[shown as ListKey] ? (shown as ListKey) : null
            expect(listToClose({ width, fullMim, shown, collapsed }), JSON.stringify({ width, fullMim, shown, collapsed })).toBe(
              expected,
            )
          }
  })

  it('S で Task List を見ていて開いていれば task。ほかのリストが開いていても、見ている物だけ', () => {
    const open = { routine: false, task: false, favorite: false }
    expect(listToClose({ width: 'S', fullMim: false, shown: 'task', collapsed: open })).toBe('task')
    for (const list of LISTS) expect(listToClose({ width: 'M', fullMim: false, shown: list, collapsed: open })).toBe(list)
  })

  it('L（iPad の横向きも）は、見ている所・畳んだ状態に関わらず null（右の列のリストはいつも出ているので、モードを回す・閉じるか聞くのまま）', () => {
    const open = { routine: false, task: false, favorite: false }
    for (const shown of PANES) expect(listToClose({ width: 'L', fullMim: false, shown, collapsed: open })).toBeNull()
  })

  it('カレンダーを見ている時・見ているリストを畳んでいる時・S の全面の MIM は null', () => {
    const open = { routine: false, task: false, favorite: false }
    expect(listToClose({ width: 'S', fullMim: false, shown: 'calendar', collapsed: open })).toBeNull()
    expect(listToClose({ width: 'S', fullMim: false, shown: 'task', collapsed: { ...open, task: true } })).toBeNull()
    expect(listToClose({ width: 'S', fullMim: true, shown: 'task', collapsed: open })).toBeNull()
  })
})

/** 区切りの縦の位置（[上, 下]）から PaneBox の並び（PANES の順） */
function boxes(p: Partial<Record<PaneKey, [number, number]>>): PaneBox[] {
  return PANES.filter((k) => p[k]).map((k) => ({ key: k, top: p[k]![0], bottom: p[k]![1] }))
}

describe('表示中の決め方（shownPane。3.5）: 見えている所に見えている高さがいちばん大きい区切り', () => {
  it('iPhone（440×956）: 見出しの［▾］で開いた Routine List に打ってキーボードの送りで見出しが画面の真ん中に来た後は routine（前の決め方はカレンダー）', () => {
    const view = { top: 92, bottom: 956 }
    const panes = boxes({ calendar: [5, 437], routine: [461, 1066], task: [1090, 1136], favorite: [1160, 1206] })
    expect(shownPane(view, panes)).toBe('routine')
  })

  it('iPad（820×1180）: 見出しの［▾］で開いた Task List の見出しが画面の真ん中ほど（カレンダー 481px と Task 513px）でも task', () => {
    const view = { top: 92, bottom: 1180 }
    expect(shownPane(view, boxes({ calendar: [11, 573], routine: [597, 643], task: [667, 1200] }))).toBe('task')
  })

  it('いちばん上で、開いた Routine List が下に見えていても、カレンダーの方が大きく見えていればカレンダー', () => {
    const view = { top: 92, bottom: 956 }
    expect(shownPane(view, boxes({ calendar: [108, 540], routine: [564, 1169], task: [1193, 1239] }))).toBe('calendar')
  })

  it('Routine List と Task List を両方開いて、Task List の見出しが4分の1ほど下にある時は task（前の決め方は上の routine）', () => {
    const view = { top: 92, bottom: 956 }
    expect(shownPane(view, boxes({ calendar: [-1400, -900], routine: [-876, 284], task: [308, 1400] }))).toBe('task')
  })

  it('同じ高さなら上の物: その場で畳んで見出しの行だけが並ぶ時は、いちばん上に見えている畳んだリスト', () => {
    const view = { top: 92, bottom: 956 }
    const panes = boxes({ calendar: [-400, 80], routine: [104, 150], task: [174, 220], favorite: [244, 290] })
    expect(shownPane(view, panes)).toBe('routine')
    // 上の端に少しだけかかった物より、全部見えている物
    expect(shownPane(view, boxes({ calendar: [-400, 120], routine: [144, 190], task: [214, 260] }))).toBe('routine')
  })

  it('どれも見えていなければ、上の端が見えている所の上の端より上の物のうちいちばん下の物（jsdom の 0 ばかりの時は favorite。前と同じ）。それも無ければカレンダー', () => {
    expect(shownPane({ top: 0, bottom: 768 }, boxes({ calendar: [0, 0], routine: [0, 0], task: [0, 0], favorite: [0, 0] }))).toBe(
      'favorite',
    )
    expect(
      shownPane({ top: 92, bottom: 956 }, boxes({ calendar: [-900, -500], routine: [-476, -430], task: [-406, -360] })),
    ).toBe('task')
    expect(shownPane({ top: 92, bottom: 956 }, boxes({ calendar: [1000, 1400], routine: [1424, 1470] }))).toBe('calendar')
    expect(shownPane({ top: 92, bottom: 956 }, [])).toBe('calendar')
  })

  it('見えている高さ（seenHeight）: 見えている所と重なる高さ（重ならなければ 0）', () => {
    const view = { top: 92, bottom: 956 }
    expect(seenHeight(view, { top: 461, bottom: 1066 })).toBe(495)
    expect(seenHeight(view, { top: 5, bottom: 437 })).toBe(345)
    expect(seenHeight(view, { top: 1000, bottom: 1100 })).toBe(0)
    expect(seenHeight(view, { top: -100, bottom: 50 })).toBe(0)
  })
})
