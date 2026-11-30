// 時刻の欄を乱数で作った手順で動かす（src/test/timeFieldsFuzz.ts。docs/SPEC.md の 12.4・22. の「段階3の2回目の答えの結合の版（c36306b）を
// 試した答え（入力のキャンセルの後に打てなくなる）」）。iPhone・iPad で変換の途中のまま離れた・選んだ時（WebKit の変換を真似る）と、同じ字を
// 変換を決めてから打った時で、保存した値・決めた物・欄の字・元に戻すの数が同じこと（違ってよいのは、変換を決めてから打った方が、もう
// 決めた字を欄に残したまま決め直す、どの端末でも今までどおりの所だけ。onlyPlainRepeats）。どちらも、打てなくならず、押した欄から
// フォーカスも外れない。Android・PC は、Chromium の変換の3通り（変換を使わない・離れる時に終わりが来る・来ない）で同じになること。
// 種は、検査で食い違いが見つかった物とその近く（速く終わるように少しだけ。たくさん流す時は generate と runSeq で）
import { describe, expect, it, vi } from 'vitest'
import { setupCalendarTests } from '../../../test/renderCalendar'
import { compare, generate, generateMore, onlyPlainRepeats, runSeq } from '../../../test/timeFieldsFuzz'

vi.mock('../../../domain/itemInput', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../../domain/itemInput')>()
  const { commitLog, realEditTimes } = await import('../../../test/timeFieldsFuzzLog')
  realEditTimes.fn = m.editTimes as never
  return {
    ...m,
    editTimes: (cur: Parameters<typeof m.editTimes>[0], patch: Parameters<typeof m.editTimes>[1]) => {
      if (Object.keys(patch).length > 0) commitLog.push({ ...patch })
      return m.editTimes(cur, patch)
    },
  }
})

setupCalendarTests()

/**
 * iPhone・iPad の種（223 のほかは c235a69 で食い違った）: 32（1日の予定の終了の ９ で 24:00 を選び、戻って ９00 と打ち足す）・114（終了の 9 の
 * ままもう一方の欄を押して、そのまま打つ）・223（終了の 000 で離れ、変換が決まる前に戻って打ち直して［登録］）・523（ほかの端末で終了が
 * 0:00 になった後に、終了の ０ のままもう一方の欄を押す）・537（読めない字のまま離れて戻る）。Android・PC の種 0 は、開始を一覧から選んでから打ち直す
 */
const IPHONE_SEEDS = [32, 114, 223, 523, 537]
/**
 * 裏に回る・欄にいるままのほかの端末の変更を混ぜた種（generate の away。c4f7c53 では打てなくなった）: 5084（登録の画面の開始の 2 を
 * 変換の途中のまま裏に回り、0.4秒で戻ってもう一方の欄を押して［登録］）・5191（開始を変換の途中にほかの端末で終了が替わり、続けて
 * 打ち直してから裏に回り、戻って端から払う）
 */
const IPHONE_AWAY_SEEDS = [5084, 5191]
/**
 * 欄の中で変換を決める・印だけ残す・閉じた後に裏に回るなども混ぜた種（generateMore。9cd39f9 では、WebKit が変換を決める時に変換中の字を
 * 消す入力の出来事を人が打った字とみなし、片付けた後に残った字をまた決めた）: 9046（4日の予定の終了の 000 のまま、ほかの端末で終了が
 * 0:00 になり、欄の中で確定を押してから［×］）。同じ形の 9169（一覧から選んで欄に戻った所で変換が決まる）は、速く終わるように
 * leaveWhileComposing.test.tsx の手で書いた手順で見る
 */
const IPHONE_MORE_SEEDS = [9046]
const ANDROID_SEEDS = [0]

/** 違ってよい物（plain がもう決めた字を決め直した時の、保存した値・決めた物・欄の字・元に戻すの数） */
const PLAIN_REPEAT_KINDS = new Set(['stored', 'commits', 'storedMid', 'undo', 'shown'])

describe('時刻の欄: 乱数の手順で、変換の途中のまま離れた時（iPhone・iPad）と変換を決めてから打った時が同じ', () => {
  it.each(IPHONE_SEEDS)(
    '種 %i',
    async (id) => {
      const seq = generate(id)
      const a = await runSeq(seq, 'composing')
      const b = await runSeq(seq, 'plain', a.texts)
      const allowed = onlyPlainRepeats(a, b) ? PLAIN_REPEAT_KINDS : new Set<string>()
      const diffs = compare(a, b, { iphone: true }).filter((d) => !allowed.has(d.kind))
      expect(diffs, JSON.stringify(seq.steps)).toEqual([])
      // 変換の途中のまま離れた方が、決める回数は多くない
      expect(a.commits.length).toBeLessThanOrEqual(b.commits.length)
    },
    30000,
  )
})

describe('時刻の欄: 乱数の手順に裏に回る・欄にいるままのほかの端末の変更を混ぜても、変換の途中のまま（iPhone・iPad）と変換を決めてから打った時が同じ', () => {
  it.each(IPHONE_AWAY_SEEDS)(
    '種 %i',
    async (id) => {
      const seq = generate(id, false, true)
      const a = await runSeq(seq, 'composing')
      const b = await runSeq(seq, 'plain', a.texts)
      const allowed = onlyPlainRepeats(a, b) ? PLAIN_REPEAT_KINDS : new Set<string>()
      const diffs = compare(a, b, { iphone: true }).filter((d) => !allowed.has(d.kind))
      expect(diffs, JSON.stringify(seq.steps)).toEqual([])
      expect(a.commits.length).toBeLessThanOrEqual(b.commits.length)
    },
    30000,
  )
})

describe('時刻の欄: 乱数の手順に欄の中で変換を決める・印だけ残す・閉じた後に裏に回るなども混ぜても、変換の途中のまま（iPhone・iPad）と変換を決めてから打った時が同じ', () => {
  it.each(IPHONE_MORE_SEEDS)(
    '種 %i',
    async (id) => {
      const seq = generateMore(id)
      const a = await runSeq(seq, 'composing')
      const b = await runSeq(seq, 'plain', a.texts)
      const allowed = onlyPlainRepeats(a, b) ? PLAIN_REPEAT_KINDS : new Set<string>()
      const diffs = compare(a, b, { iphone: true }).filter((d) => !allowed.has(d.kind))
      expect(diffs, JSON.stringify(seq.steps)).toEqual([])
      expect(a.commits.length).toBeLessThanOrEqual(b.commits.length)
    },
    30000,
  )
})

describe('時刻の欄: 乱数の手順で、Android・PC の変換の3通りが同じ', () => {
  it.each(ANDROID_SEEDS)(
    '種 %i',
    async (id) => {
      const seq = generate(id, true)
      const plain = await runSeq(seq, 'and-plain')
      for (const mode of ['and-endblur', 'and-noend'] as const) {
        const r = await runSeq(seq, mode)
        expect(compare(r, plain, { iphone: false }), `${mode} ${JSON.stringify(seq.steps)}`).toEqual([])
      }
    },
    30000,
  )
})
