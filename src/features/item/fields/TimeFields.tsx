// 時刻の欄「開始」〜「終了」（docs/SPEC.md の 12.2 の 5・6.4・12.4）。押すと 5分刻みの一覧（TimeList。開始は 0:00〜23:55、終了は 0:05〜23:55 と
// 24:00。0:00 は 24:00 と同じなので終了の一覧に置かない。AMB-ITEMS-06）を、値の所（値が無ければ終了は開始の1時間後・ほかは 9:00 の所）を
// 見せて開く（AMB-ITEMS-07）。打てば `9:07` のように1分単位も入り（`907`・`0907`・`9`・全角も読む。src/domain/itemInput.ts の parseTime）、
// 読めない字は元の値に戻して理由を出す。画面の表記は時の頭の 0 を落とす（9:00。D24）。
// 開始時刻が空の間は終了の欄を押せない（ITEMS-229）。翌日にした時の「翌日 02:00 まで」（hint）、list 生まれでカレンダーに出ていない時に
// 押せなくする所（disabledNote）は包む画面が決める。
// 打った字は、欄を離れた時・Enter で決める。Ctrl+Enter・⌘+Enter（登録）の時も先に決めてから包む所へ渡す（登録の前に打った時刻を入れる）。
// Tab で離れる時は、フォーカスが移る前に決める（開始を打って Tab を押すと、押せるようになった終了へ移る。12.2 の Tab の順）。
// 欄を離れずに閉じた時（Esc・「戻る」）と、画面を閉じる・裏に回る時も、読める字なら決める（詳細の画面で打ちかけの時刻を失わない）。
// iPhone・iPad で、日本語のキーボードで打った数字が変換の途中（下線の付いたまま）の間は、ページは欄の字を書き替えない（WebKit は欄から
// 外れた後に変換を決める。その前に欄の字を書き替えると、その後はどの欄に打っても字が入らなくなる。src/ui/compositionEnd.ts）。決める・
// 読めない字を戻す・一覧から選ぶ・欄の外で値が替わった時は、変換を決めてから同じ字を打った時（Android・PC と同じ）と同じことをその場で
// し（離れた押し方が［登録］なら、その時刻で足す）、欄の字だけを変換が終わってから包む所の今の値（9:30 の形・選んだ時刻。終了の 0:00 なら
// 24:00、終了 = 開始なら空）にする（show）。それまで残る欄の字は、人がまた打つまでは今の値と同じ物とみなす（もう一度決めない。stale）。
// 欄にフォーカスがあるまま値が替わった時（裏に回って打ちかけを決めた・ほかの端末で替わった）は、欄の中で変換が終わるか離れるまで待つ
// （時間では待ち終えない）。WebKit は変換を決める時に、変換中の字を消してから決めた字を書き直す（入力の出来事が2つ来る）ので、残った
// 字を同じ時刻の字で書き直しただけなら人が打った字とみなさない（変換中の字を全部消しただけなら、消した後の字にする）。一覧から選んだ
// 時は先に欄から外す。待っている間に WebKit が変換を決めるために戻したフォーカスはまたすぐ外し、
// 人が押したほかの欄があれば、その後に人がほかの物を押していない時だけ、変換が終わってからそこへ戻す。人が欄を押して戻った時は、続けて
// 打てる（打った字は、変換を決めてから打った時と同じに決める）。Android・PC は今までどおり
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { displayHm } from '../../../domain/dates'
import { parseTime, timeListAnchor, timeOptions } from '../../../domain/itemInput'
import { markDraftClean, markDraftDirty } from '../../../store/draftRegistry'
import {
  afterCompositionEnd,
  isComposingIn,
  noOtherPressSince,
  personInputs,
  refocusedToConfirm,
} from '../../../ui/compositionEnd'
import { currentPopSource } from '../../../ui/device'
import { ClockIcon } from '../../../ui/icons'
import { cls } from '../../calendar/common/parts/itemLook'
import { testIds } from '../../calendar/common/testIds'
import type { TimePatch } from '../itemForm'
import { optionId, OptionList, type Option } from './OptionList'

export type TimeWhich = 'start' | 'end'

export interface TimeFieldsProps {
  startTime: string | null
  endTime: string | null
  /** 欄を決めた（打って離れた・Enter・一覧で選んだ。読めた値だけ） */
  onTimes: (patch: TimePatch) => void
  /** 翌日までにした時の「翌日 02:00 まで」（無ければ null） */
  hint?: string | null
  /** 時刻を入れられない時の理由（list 生まれでカレンダーに出ていない時の「締め切り日を入れると時刻を入れられます」。無ければ null） */
  disabledNote?: string | null
}

/** 読めない時刻を打った時の文（元の値に戻す。AMB-ITEMS-07） */
export const TIME_UNREADABLE = '読めない時刻なので元に戻しました（9:30・930・9 のように打てます）'
/** 読めない時刻の文の data-testid */
export const TIME_ERROR_TEST_ID = 'item-time-error'
/** 時刻の一覧の data-testid（開始・終了） */
export const timeListTestId = (which: TimeWhich) => `item-time-list-${which}`

const CAPTION: Record<TimeWhich, string> = { start: '開始', end: '終了' }
const FIELD: Record<TimeWhich, 'startTime' | 'endTime'> = { start: 'startTime', end: 'endTime' }
const TEST_ID: Record<TimeWhich, string> = { start: testIds.itemStartTime, end: testIds.itemEndTime }

const shown = (hm: string | null) => (hm === null ? '' : displayHm(hm))

/** 一覧の選び肢（値は保存の形、字は時の頭の 0 を落とす） */
const OPTIONS: Record<TimeWhich, Option[]> = {
  start: timeOptions('start').map((v) => ({ value: v, label: displayHm(v) })),
  end: timeOptions('end').map((v) => ({ value: v, label: displayHm(v) })),
}

/** a と b が同じ時刻の字か（同じ字、または同じ時刻に読める字。全角の候補など） */
function sameTime(a: string, b: string, which: TimeWhich): boolean {
  if (a === b) return true
  const t = parseTime(a, which)
  return t !== undefined && t === parseTime(b, which)
}

/** 日本語の変換中の Enter（変換を決めるだけ。Safari は isComposing を付けず keyCode 229） */
const composing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229

interface TimeInputProps {
  which: TimeWhich
  value: string | null
  /** 開始の時刻（終了の一覧を開く所を決める） */
  startTime: string | null
  disabled: boolean
  labelledBy: string
  onCommit: (value: string | null) => void
  /** 読めない字を打った（true）・読めた（false） */
  onUnreadable: (bad: boolean) => void
}

function TimeInput({ which, value, startTime, disabled, labelledBy, onCommit, onUnreadable }: TimeInputProps) {
  const [text, setText] = useState(shown(value))
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const ref = useRef<HTMLInputElement>(null)
  const listId = useId()
  const options = OPTIONS[which]
  const pending = useRef({ text, value, onCommit })
  pending.current = { text, value, onCommit }
  const draftKey = useRef(Symbol('time'))
  /**
   * iPhone・iPad: 欄の字が、変換の途中に片付けた（決めた・読めずに戻した・一覧で選んだ・欄の外で値が替わった）後に、変換が終わるまで
   * 書き替えられずに残っている字か。人がまた打つまでは包む所の今の値と同じ物とみなし、決めない（変換が終わったら今の値にする）
   */
  const stale = useRef(false)
  /** stale にした時に欄に残っていた字（WebKit が変換を決める時に書き直す字が、これと同じ時刻なら人が打った字ではない） */
  const staleText = useRef('')
  /**
   * stale の間に、WebKit が変換中の字を消した（deleteCompositionText）後、まだ書き直していない（変換の終わりまで書き直さなければ、人が
   * 変換中の字を全部消した）
   */
  const staleCut = useRef(false)
  /** 変換が終わるのを待っている間（待つのをやめる関数） */
  const closing = useRef<(() => void) | null>(null)
  /** 待っている間に WebKit が変換を決めるために戻したフォーカスで、人が押したほかの欄から外れた時のその欄（変換が終わったら戻す） */
  const resume = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  useEffect(
    () => () => {
      closing.current?.()
      closing.current = null
      resume.current = null
    },
    [],
  )
  /** 残っていた字を包む所の今の値にする */
  const settleText = () => {
    if (!stale.current) return
    stale.current = false
    staleCut.current = false
    setText(shown(pending.current.value))
  }
  /**
   * 欄の字を next にする。iPhone・iPad でこの欄がまだ変換の途中なら、字は替えず（stale）、変換が終わってから今の値にする（その時、
   * WebKit が戻したフォーカスで外れた欄があれば、離れた後に人がほかの物を押していなければ、そこへ戻す）。欄にフォーカスがあるまま
   * （裏に回って決めた・ほかの端末で替わった）なら時間では待ち終えず、欄の中で変換が終わった時（onCompositionEnd）か、離れた時
   * （onBlur の commitText がまたここへ来る）に今の値にする（変換の終わりを待つ上限は、欄から外れた後の物。人は変換の途中のまま、
   * いくらでも止まっていられる）
   */
  const show = (next: string) => {
    const el = ref.current
    if (el && isComposingIn(el) && currentPopSource() === 'edge-flick') {
      if (!stale.current) staleText.current = el.value
      stale.current = true
      staleCut.current = false
      markDraftClean(draftKey.current)
      closing.current?.()
      closing.current = null
      if (document.activeElement === el) {
        resume.current = null
        return
      }
      const since = personInputs()
      closing.current = afterCompositionEnd(el, () => {
        closing.current = null
        flushSync(settleText)
        const back = resume.current
        resume.current = null
        const now = document.activeElement
        // 離れた後に人がほかの物（一覧の時刻・ボタンなど）を押していたら戻さない（人が選んだ所を替えない）
        if (
          back &&
          back.isConnected &&
          !back.disabled &&
          (now === null || now === document.body) &&
          noOtherPressSince(back, since)
        ) {
          back.focus({ preventScroll: true })
          // 押すと一覧を開く欄（時刻・依頼者）は、押した時に開いた一覧が外れた時に閉じたので、開き直す
          if (back.getAttribute('role') === 'combobox') back.click()
        }
      })
      return
    }
    stale.current = false
    staleCut.current = false
    setText(next)
  }
  // 欄の外で値が変わった（開始を空にして終了も消えた・翌日にした・一覧で選んだ）時は、その値を出す
  useEffect(() => show(shown(value)), [value])

  // 打ちかけの字（まだ欄を離れていない・Enter を押していない）は、欄を離れずに閉じた時（Esc・「戻る」で部品が消える）と、画面を
  // 閉じる・裏に回る時（src/store/lifecycle.ts の flushAllDrafts）にも決める（詳細の画面は直したそばから保存する。ITEMS-208）。
  // 読めない字はそのまま残す（決める時に元へ戻すのは、欄を離れた・Enter の時だけ）。変換の途中に片付けた後に残った字（stale）は決めない
  const flushTyped = useRef(() => {
    const p = pending.current
    markDraftClean(draftKey.current)
    if (stale.current || p.text === shown(p.value)) return
    const parsed = parseTime(p.text, which)
    if (parsed === undefined || parsed === p.value) return
    p.value = parsed
    p.onCommit(parsed)
  }).current
  useEffect(() => {
    if (!stale.current && text !== shown(value) && parseTime(text, which) !== undefined)
      markDraftDirty(draftKey.current, flushTyped)
    else markDraftClean(draftKey.current)
  }, [text, value, which, flushTyped])
  useEffect(() => flushTyped, [flushTyped])
  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])
  const anchorValue = useMemo(() => timeListAnchor(which, value, startTime), [which, value, startTime])

  /** 打った字を決める（読めない字は元の値に戻す）。描いた時の字ではなく今の字。変換の途中に片付けた後に残った字は、今の値とみなす */
  const commitText = () => {
    const { text, value, onCommit } = pending.current
    const parsed = stale.current ? value : parseTime(text, which)
    if (parsed === undefined) {
      show(shown(value))
      onUnreadable(true)
      return
    }
    onUnreadable(false)
    if (parsed === value) {
      show(shown(value))
      return
    }
    show(shown(parsed))
    onCommit(parsed)
  }
  const pick = (v: string) => {
    const el = ref.current
    // iPhone・iPad で変換の途中（一覧はフォーカスを欄に残す）: 先に欄から外す（キーボードを閉じ、WebKit に変換を決めてもらう。この
    // blur では決めない）。選んだ時刻は今までどおりすぐ決める（欄の字は show が変換の終わりを待って替える）
    if (el && document.activeElement === el && isComposingIn(el) && currentPopSource() === 'edge-flick') {
      committedOnTab.current = true
      el.blur()
    }
    setOpen(false)
    setActive(-1)
    onUnreadable(false)
    show(shown(v))
    if (v !== pending.current.value) pending.current.onCommit(v)
  }
  const openList = () => {
    if (disabled) return
    setOpen(true)
  }
  /** Tab を押した時に決めた（続く onBlur で決め直さない。また打つと外す） */
  const committedOnTab = useRef(false)

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Tab: ブラウザが次の行き先を選ぶ前に、打った字を決めて描き終える。欄を離れた時（onBlur）に決めると、開始時刻が空の間は
    // 押せない終了の欄がまだ押せないので、開始を打って Tab を押すと終了を飛ばしてメモへ移っていた（12.2 の Tab の順）。
    // 続く onBlur では決め直さない（決め直すと、戻した空の字を読めたと見て、読めない字の理由を消してしまう）
    if (e.key === 'Tab' && !composing(e)) {
      flushSync(() => {
        setOpen(false)
        setActive(-1)
        commitText()
      })
      committedOnTab.current = true
      return
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        openList()
        setActive(options.findIndex((o) => o.value === anchorValue))
        return
      }
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => {
        const from = i >= 0 ? i : options.findIndex((o) => o.value === anchorValue)
        return Math.max(0, Math.min(options.length - 1, from + step))
      })
      return
    }
    if (e.key !== 'Enter' || composing(e)) return
    // Ctrl・⌘+Enter（登録）は、打った時刻を決めてから包む所（登録の画面）へそのまま渡す
    if (e.ctrlKey || e.metaKey) {
      setOpen(false)
      commitText()
      return
    }
    e.preventDefault()
    if (open && active >= 0) pick(options[active].value)
    else {
      setOpen(false)
      commitText()
    }
  }

  return (
    <div className={cls('it-time', which === 'start' ? 'it-a' : 'it-b')}>
      <ClockIcon />
      <input
        ref={ref}
        className="input"
        value={text}
        disabled={disabled}
        role="combobox"
        aria-labelledby={labelledBy}
        aria-autocomplete="none"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(listId, active) : undefined}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(e) => {
          const type = (e.nativeEvent as InputEvent).inputType
          // WebKit が変換を決める時の、変換中の字を消す・決めた字を書き直す入力の出来事（残った字を同じ時刻の字で書き直しただけなら、
          // 人が打った字ではない。残った字は今の値とみなしたまま、変換の終わりに今の値にする）
          if (stale.current && type === 'deleteCompositionText') staleCut.current = true
          else if (stale.current && type === 'insertFromComposition' && sameTime(e.target.value, staleText.current, which))
            staleCut.current = false
          else {
            committedOnTab.current = false
            stale.current = false
            staleCut.current = false
          }
          setText(e.target.value)
          setActive(-1)
        }}
        onClick={openList}
        onFocus={(e) => {
          const el = ref.current
          // 待っている間のフォーカスだけ（ほかの所がもう外していたら何もしない）
          if (!closing.current || !el || document.activeElement !== el) return
          // WebKit が変換を決めるために戻したフォーカス: またすぐ外す（キーボードを開き直さない。この blur では決めない）。人が押した
          // ほかの欄（終了・メモなど）から外れたなら、変換が終わってからそこへ戻す（変換を決めている間に移すと、決めた字がそちらへ入る
          // 見込みがあるので、終わってから）
          if (refocusedToConfirm(el)) {
            const from = e.relatedTarget
            committedOnTab.current = true
            el.blur()
            if ((from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement) && from !== el) resume.current = from
            return
          }
          // 人が欄を押して戻った: 待つのをやめ、続けて打てる（残った字は、打てばその字・打たずに離れれば今の値のまま）
          closing.current()
          closing.current = null
          if (!isComposingIn(el)) settleText()
        }}
        onCompositionEnd={() => {
          // 人が戻った後（待つのはもうやめた）に、欄の中で変換が終わった: 残った字を今の値にする（WebKit が決めた字を書いた後に）。
          // 変換中の字を消した後に書き直さずに終わった（人が変換中の字を全部消した）時は、消した後の字を人が打った字にする
          if (staleCut.current && !closing.current) {
            staleCut.current = false
            stale.current = false
            committedOnTab.current = false
            // 打ちかけ（閉じる・裏に回る時に決める）にする（欄の字は消した時にもう替わっているので、上の useEffect は動かない）
            const t = ref.current?.value ?? ''
            if (t !== shown(pending.current.value) && parseTime(t, which) !== undefined)
              markDraftDirty(draftKey.current, flushTyped)
            return
          }
          if (!stale.current || closing.current) return
          setTimeout(() => {
            const el = ref.current
            if (el && !isComposingIn(el)) settleText()
          }, 0)
        }}
        onBlur={() => {
          setOpen(false)
          setActive(-1)
          if (committedOnTab.current) committedOnTab.current = false
          else commitText()
        }}
        onKeyDown={onKeyDown}
        data-testid={TEST_ID[which]}
      />
      {open ? (
        <OptionList
          id={listId}
          anchor={ref.current}
          label={`${CAPTION[which]}の時刻`}
          options={options}
          selected={value}
          active={active}
          anchorValue={anchorValue}
          onPick={pick}
          onClose={() => {
            setOpen(false)
            setActive(-1)
          }}
          testId={timeListTestId(which)}
        />
      ) : null}
    </div>
  )
}

export function TimeFields({ startTime, endTime, onTimes, hint, disabledNote }: TimeFieldsProps) {
  const id = useId()
  const [unreadable, setUnreadable] = useState(false)
  const disabled = Boolean(disabledNote)
  const input = (which: TimeWhich, value: string | null, off: boolean) => (
    <TimeInput
      which={which}
      value={value}
      startTime={startTime}
      disabled={off}
      labelledBy={`${id}-${which}`}
      onCommit={(v) => onTimes({ [FIELD[which]]: v })}
      onUnreadable={setUnreadable}
    />
  )
  return (
    <div className="it-pair" role="group" aria-label="時刻">
      <span className="it-cap it-a" id={`${id}-start`}>
        {CAPTION.start}
      </span>
      <span className="it-cap it-b" id={`${id}-end`}>
        {CAPTION.end}
      </span>
      {input('start', startTime, disabled)}
      <span className="it-sep" aria-hidden="true">
        〜
      </span>
      {input('end', endTime, disabled || startTime === null)}
      {hint ? (
        <span className="it-note it-b" role="status" data-testid={testIds.itemTimeHint}>
          {hint}
        </span>
      ) : null}
      {unreadable ? (
        <p className="it-note it-wide" role="alert" data-testid={TIME_ERROR_TEST_ID}>
          {TIME_UNREADABLE}
        </p>
      ) : null}
      {disabledNote ? <p className="it-note it-wide">{disabledNote}</p> : null}
    </div>
  )
}
