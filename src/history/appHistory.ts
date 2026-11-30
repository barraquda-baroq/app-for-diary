// アプリの履歴（docs/SPEC.md の 3.1。22. の段階2の終わりの確かめの「画面の外からのフリックの決め」・■22・■23・■25）。HashRouter と同じ
// ハッシュの行き先の履歴（react-router の createHashHistory と同じ形: state は { usr, key, idx }）を自分で持ち、ルーターが書く・戻る所と、
// ブラウザの「戻る」「進む」（popstate）が来た所の両方を、ここ1か所で扱う。src/App.tsx が1つだけ作ってデータのルーターに渡す。
// Android・PC（OS の戻る）だけがこれ。iPhone・iPad（端からのフリック）では、createAppHistory はこれでなく
// src/history/singleEntryHistory.ts（ブラウザの履歴を1つのままにする形。22. の ■31〜■33）を作る
//
// 履歴の形: カレンダーの画面は、いつも1つの履歴（「土台」。state.ds.base がその番号）に置き、その前に「戻る」の印、後ろに「進む」の印の
// 履歴を1つずつ置く（どちらも同じ行き先で、state.ds.mark が back・fwd）。カレンダーの中の行き来（モードの切り替え・‹ ›・なぞる・［今日］・
// イヤーのマスからマンスリーなど）は、どれも土台を置き換えるだけで、履歴は増えない。登録・詳細の画面・MIM・設定は土台の後ろに積み、
// 閉じると1つ戻って土台へ。ほかの画面からカレンダーへ移る時（左のアイコン・［‹ カレンダーに戻る］）も、土台まで戻ってそこを置き換える。
// - 「戻る」「進む」が来たら、出していた画面と端末（src/ui/device.ts）で、することを決める（popRules.ts の decidePop）: カレンダーでは
//   印の履歴へ移った所から土台へ戻し（ルーターには渡さない。途中の行き先を描かない）、Android のブラウザのタブ・PC では閉じるかを
//   聞き（handlers.askExit）、ホーム画面から開いた Android のアプリでは聞かずに、もう一度［戻る］で閉じる所にする（handlers.armExit が
//   書きかけを保存してから armExit を呼ぶ。下）。ほかの画面の「戻る」は1つ戻り（登録の画面の書きかけは、ルーターの所で確かめる）、
//   「進む」は何もしない。S・M で開いているリストを見ている時のカレンダーの「戻る」は、聞かずにそのリストを畳む（handlers.closeList。
//   土台へ戻すだけで、積まない。■34）
// - 自分で戻る・進む（history.go）間に来た popstate は、ルーターに渡さない。書き込み・戻る・進むは1つずつ順に行い、動いている間に
//   来たものは待たせる。すばやく続けた「戻る」「進む」のうち、戻している間に来た物は捨てる（積み上がらず、行ったり来たりしない）
// - 印の履歴を作るのは、押し終えた・キーを打った直後だけ（開いた直後はまだ作らず、最初に押し終えた時（指・マウスを離した時。ドラッグ
//   なら落とし終えた時）に作る）。Chromium は、押していないのに積んだページの履歴を「戻る」ボタンの行き先から外す（history
//   manipulation intervention）。外されると、Android の戻るボタンは聞かずにアプリを閉じる
// - 押している間（指・マウス・ペンが1つでも下りている）・ドラッグの途中（handlers.dragging）は、アプリが自分から履歴を動かさない: 印の
//   履歴を作る・「進む」の印を置く・カレンダーの履歴へ戻る・ルーターの戻る・進む・閉じるは、押し終えてドラッグも終わるまで待つ
//   （指の動き（長押しで掴む・動かす・落とす）の途中で履歴を動かさないため。PC のマウスは押した時（mousedown）から「押した」と数える
//   ので、前は開いて最初にマウスで掴むと、掴む前に印を作っていた。指は離した時（pointerup・touchend）に数えるので、指の長押しでは落とす
//   最中（離した時）に作っていた）。ルーターの置き換え（カレンダーの中の行き来。押している間の週の替わりなど）は、履歴を動かさない
//   （今の物を書き換えるだけ）のでその場で書く。「戻る」「進む」が来た所から出していた所へ戻すのは待たない（押し終えるのを待っている
//   物があっても、その前に行う。待つ間に、もう一度の「戻る」でアプリを離れないように）
// - 離す出来事が来ないまま残った指（画面の端の身振りを端末が取った時など。src/features/calendar/common/useSwipe.ts と同じ）は、次に
//   指を下ろした時・画面に触れている指が無くなった時（touchend）に捨てる。ほかの物も、その物の出来事が PRESS_STALE_MS 来なければ
//   離したとみなす
// - history.scrollRestoration は auto のまま: 設定・MIM から「戻る」でカレンダーへ戻った時のページのスクロールの位置は、ブラウザが
//   戻す（src/ui/Layout.tsx の scrollsToTop は「戻る」「進む」では動かさない）。ただし「戻る」「進む」の印の履歴（と、印を作る・置く時に
//   自分で戻る間の土台）だけは manual にする（押し終えた時に続いているスクロール（払った指の惰性）を、印を積んだ時の位置へ戻さない・
//   「戻る」「進む」で印の履歴へ移った時に、前の位置へ跳ばない）。土台に着いたら auto に戻す
// - 読み込み直した時は、今の履歴の state（idx・ds）をそのまま使う（履歴を増やさない。印の履歴で読み込み直した時は土台へ戻る）
// - アプリを閉じる（leave。「Diary Studio を閉じますか？」の［閉じる］）: アプリの最初の履歴（idx 0）より前へ戻る。前が無い時（ほかの
//   アプリから開いたブラウザのタブなど）は window.close() を試し、それも効かなければ、最初の履歴へ戻って「もう一度［戻る］で閉じる」所に
//   する（Android。下のホーム画面から開いた Android のアプリの所と同じく、押し終えた・キーを打った・押したまま ARM_HOLD_MS たった時に
//   終えて出していた所へ戻る。時間の限りは無い）か、そのまま（PC）
// - もう一度［戻る］で閉じる所（armExit。ホーム画面から開いた Android のアプリのカレンダーでの「戻る」。■25）: 最初の履歴へ戻り、決めた
//   長さ（お知らせを出している間）だけその所にする。その間のもう一度の「戻る」で、ブラウザがアプリの前へ戻る（ホーム画面のアプリは
//   閉じる）。時間が過ぎた・押し終えた・キーを打った・押したまま ARM_HOLD_MS たった（長押しで掴む前）時は、押している間でも待たずに
//   出していた所へ戻る（お知らせが消えた後・掴んでいる間の「戻る」でアプリを離れないように。次の「戻る」でまたその所にする。履歴は
//   増えない）。頼まれてから（書きかけを保存している間に）押し終えた・キーを打った時は、その所にしない
// 画面の決まり（どの行き先がカレンダー・登録・詳細か）は、ここでは持たない（screenOf で受け取る）
import { NavigationType, type Location } from 'react-router-dom'
import {
  encodeHashLocation,
  hashHref,
  hashURL,
  makeKey,
  metaOf,
  readHashLocation,
  stateOf,
  toLocation,
  type EntryState,
  type Listener,
  type Meta,
  type RouterHistory,
  type To,
} from './hashLocation'
import { decidePop, type ExitStyle, type PopSource, type ScreenKind } from './popRules'
import { SingleEntryHistory, type SingleEntryOptions, type SingleHistoryShape } from './singleEntryHistory'
import { swipeLog } from './swipeLog'

/** 使う window の物（単体テストでは作り物を渡す） */
export interface HistoryWindow {
  history: {
    readonly state: unknown
    /** このタブの履歴の数（ほかのページの分も。無ければ数えない） */
    readonly length?: number
    /** 今の履歴へ「戻る」「進む」で来た時に、ブラウザがスクロールの位置を戻すか（この後に積む履歴も同じになる。無ければ変えない） */
    scrollRestoration?: 'auto' | 'manual'
    pushState(data: unknown, unused: string, url?: string | null): void
    replaceState(data: unknown, unused: string, url?: string | null): void
    go(delta: number): void
  }
  location: { readonly href: string; readonly hash: string; readonly origin: string; assign(url: string): void }
  document: {
    querySelector(selector: string): { getAttribute(name: string): string | null } | null
    /** ページが見えているか（隠れた時は、押している物は無い） */
    readonly visibilityState?: string
  }
  addEventListener(type: string, listener: (event: Event) => void, options?: boolean | AddEventListenerOptions): void
  removeEventListener(type: string, listener: (event: Event) => void, options?: boolean | EventListenerOptions): void
  setTimeout(handler: () => void, ms: number): number
  clearTimeout(id: number): void
  close(): void
  /** 次に描く時（無ければ 16ms 後とみなす） */
  requestAnimationFrame?(callback: () => void): number
  navigator?: { userActivation?: { readonly isActive: boolean } }
  /** Navigation API（Chromium など。無いブラウザでは使わない）: 今いる所と続いた、同じ origin の履歴だけを数える */
  navigation?: { readonly currentEntry: { readonly index: number } | null; entries(): ArrayLike<unknown> } | null
}

/** 画面から受け取る動き（App・カレンダーが置く） */
export interface HistoryHandlers {
  /**
   * iPhone・iPad の端からのフリックで、カレンダーのモードを1つ回す（1 = 年→月→週→日→年、-1 = 日→週→月→年→日。
   * src/history/singleEntryHistory.ts が呼ぶ）
   */
  ring?: (dir: 1 | -1) => void
  /** Android のブラウザのタブ・PC のカレンダーでの「戻る」で、アプリを閉じるかを聞く */
  askExit?: () => void
  /**
   * ホーム画面から開いた Android のアプリのカレンダーでの「戻る」で、聞かずに、書きかけを保存してから armExit を呼ぶ（もう一度［戻る］で
   * 閉じる所にして「もう一度［戻る］を押すと閉じます」を出す。src/features/top/closeApp.ts）
   */
  armExit?: () => void
  /**
   * 「戻る」「進む」が来た時に、画面を動かす前に片付ける物があれば片付けて true（出していた所へ戻すだけにする）: 開いている確かめの
   * ダイアログを閉じる（その下の詳細の画面などは閉じない）・掴んでいる間（掴んでから離すまで）は何もしない
   */
  consumePop?: () => boolean
  /** ドラッグの途中か（押し終えても、落とし終えるまで履歴を動かさない。src/App.tsx が dragActive を置く） */
  dragging?: () => boolean
  /**
   * iPhone・iPad の端からのフリックで登録の画面を閉じる直前（ルーターに渡す前）: 書きかけの確かめ（useBlocker）を通さずに捨てる（■27。
   * src/features/item/RegisterSheet.tsx が置き、src/history/singleEntryHistory.ts が呼ぶ。Android・PC の OS の戻るは呼ばない）
   */
  flickDiscard?: () => void
  /**
   * iPhone・iPad の端からのフリックで小さな画面から1つ戻る前: 変換中の欄があれば先に欄から外し、変換が終わってから go を呼ぶ（true。
   * 戻るのは go の中。src/ui/compositionEnd.ts の deferUntilCompositionEnd を src/App.tsx が置き、src/history/singleEntryHistory.ts が
   * 呼ぶ）。無ければ false（すぐ戻る）。Android・PC の OS の戻るは呼ばない
   */
  holdBack?: (go: () => void) => boolean
  /**
   * S・M のカレンダーの画面で、見ている所が開いているリストか（docs/SPEC.md の 3.1・■34。src/features/top/listBack.ts の
   * listOpenNow を src/App.tsx が置く）。true の時の「戻る」（iPhone・iPad は左右どちらのフリックも）は closeList
   */
  listOpen?: () => boolean
  /** 見ている開いたリストを、ページの位置を跳ばさずに畳む（入力欄の打ちかけは捨てる。listBack.ts の closeShownList。履歴は動かさない） */
  closeList?: () => void
}

export interface AppHistoryOptions {
  window: HistoryWindow
  /** popstate が何から来るか（src/ui/device.ts） */
  source: PopSource
  /** カレンダーでの OS の「戻る」の閉じ方（src/ui/device.ts。既定は聞く） */
  exit?: ExitStyle
  /** ［閉じる］で閉じられなかった時に、最初の履歴へ戻って「もう一度［戻る］で閉じる」所にするか（Android） */
  armOnLeaveFail: boolean
  /** 行き先の画面の種類 */
  screenOf: (location: { pathname: string; state: unknown }) => ScreenKind
  /** 今（ミリ秒。テスト用。既定は performance.now: 時計を合わせても・E2E で Date を止めても進む） */
  now?: () => number
}

/** 今の履歴の形（E2E・単体テスト用。Android・PC の印の履歴の形。kind は書かない） */
export interface HistoryShape {
  /** 印の履歴の形（iPhone・iPad の1つの履歴の形 SingleHistoryShape と分ける。AppHistory は書かない） */
  kind?: 'markers'
  /** popstate が何から来るか（端末で決めた物。src/ui/device.ts） */
  source: PopSource
  /** カレンダーでの OS の「戻る」の閉じ方（端末と表示の形で決めた物。src/ui/device.ts） */
  exit: ExitStyle
  /** 履歴を動かしている途中（戻る・進むの popstate を待っている・順番を待っている物がある） */
  busy: boolean
  /** 今いる履歴の idx */
  cur: number
  /** 土台の idx（まだ作っていなければ null） */
  base: number | null
  /** ルーターが出している履歴の idx */
  shownIdx: number
  /** あると分かっている履歴のいちばん大きい idx */
  top: number
  /** 押した時に土台と印の履歴を作る */
  buildPending: boolean
  /** 最初の履歴へ戻った、もう一度「戻る」で閉じる所（閉じられなかった・ホーム画面の Android の1回目の「戻る」） */
  exitArmed: boolean
  /** 押している間・ドラッグの途中（アプリから履歴を動かすのを待っている） */
  held: boolean
}

/** 今の履歴の形（Android・PC の印の履歴の形か、iPhone・iPad の1つの履歴の形 kind: 'single'） */
export type DsHistoryShape = HistoryShape | SingleHistoryShape

/** アプリを閉じた結果: left = 離れた、armed = 最初の履歴へ戻った（もう一度［戻る］で閉じる）、stayed = 離れられなかった */
export type LeaveResult = 'left' | 'armed' | 'stayed'

/**
 * アプリの履歴（react-router の History の形に、画面から受け取る動きなどを足した物）。Android・PC は AppHistory（印の履歴）、
 * iPhone・iPad は SingleEntryHistory（src/history/singleEntryHistory.ts。ブラウザの履歴は1つのまま）。createAppHistory が端末で選ぶ
 */
export interface DsHistory extends RouterHistory {
  /** 画面から受け取る動き（createAppHistory が、setHistoryHandler で置いた物にする） */
  handlers: HistoryHandlers
  /** 履歴を動かし終えるまで待つ（E2E 用） */
  whenIdle(): Promise<void>
  /** 今の履歴の形（E2E・単体テスト用） */
  shape(): DsHistoryShape
  /** アプリを閉じる（「Diary Studio を閉じますか？」の［閉じる］） */
  leave(onArmEnd?: () => void): Promise<LeaveResult>
  /** もう一度［戻る］で閉じる所にする（ホーム画面から開いた Android のアプリ。■25） */
  armExit(ms: number, onEnd: () => void): Promise<boolean>
  /**
   * 利用者の「戻る」「進む」が、その時刻より後に来たか（iPhone・iPad: 端の指を受け取る所 src/history/edgeFlick.ts が聞く）。
   * SingleEntryHistory だけ（AppHistory には無い）
   */
  userPopSince?(t: number): boolean
  /**
   * iPhone・iPad: 画面の端から内へ払った（-1 = 左の端から右へ、1 = 右の端から左へ）。ページの中で受け取った所が呼ぶ。SingleEntryHistory
   * だけ（AppHistory には無い）
   */
  flick?(side: -1 | 1): void
  /**
   * ルーターが行き先（key）を描いた（src/ui/Layout.tsx の ScrollOnNavigate が historyDrawn から呼ぶ）。SingleEntryHistory だけ: 設定・MIM
   * から戻った時のスクロールの位置を、描いてから戻す
   */
  drawn?(key: string): void
  /** 片付ける（テスト用） */
  dispose(): void
}

/** createAppHistory に渡す物（AppHistory の物と、iPhone・iPad の SingleEntryHistory だけが使う物） */
export type DsHistoryOptions = AppHistoryOptions & Pick<SingleEntryOptions, 'isLoginPath' | 'standalone'>

/** 自分で始めた戻る・進むの popstate を待つ長さの上限（来ない時は、今の履歴の state を読み直して先へ進む） */
export const TRAVEL_TIMEOUT_MS = 1000
/** 閉じる時に、アプリの前の履歴へ移ってページが離れるのを待つ長さ */
export const LEAVE_WAIT_MS = 700
/** window.close() を試してから待つ長さ */
export const CLOSE_WAIT_MS = 300
/** 押した・キーを打った直後とみなす長さ（navigator.userActivation が無いブラウザだけ。WebKit の 10秒・Chromium の 5秒より短く） */
const ACTIVATION_FALLBACK_MS = 4000
/** 押し終えたのにドラッグが続いている（落とした後の片付けの間）時に、もう一度見るまでの長さ */
export const FREE_POLL_MS = 50
/**
 * 押している物（1つずつ）が、これより長くその物の出来事を送ってこなければ、離したのを見落としたとみなす（いつまでも履歴を動かせなく
 * ならないように）
 */
export const PRESS_STALE_MS = 10_000
/**
 * ホーム画面から開いた Android のアプリのもう一度［戻る］で閉じる所で、指（マウス・ペン）を下ろしたまま、これより長くたったら（長押し。
 * 取り消されていない物だけ）、離すのを待たずに出していた所へ戻る。指で掴む（src/features/calendar/week/dnd/gesture.ts の
 * TOUCH_HOLD_MS = 400）・一覧の長押しのメニュー（500）より短く、掴む前に戻る。Android の戻る身振りは、下ろした指を身振りと分かった所で
 * 取り消す見込みなので、身振りの「戻る」では戻らない（開発）
 */
export const ARM_HOLD_MS = 300
/** 聞く出来事（押す・離す・キーを打つ。capture で、アプリの部品より先に聞く） */
const INPUT_EVENTS = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'mousedown',
  'touchstart',
  'touchend',
  'touchcancel',
  'keydown',
  'keyup',
  'click',
] as const
/** 押し終えた出来事（ここで、待っていた物を進め、最初に押し終えた時なら印の履歴を作る） */
const PRESS_END_EVENTS = new Set(['pointerup', 'pointercancel', 'touchend', 'touchcancel', 'keyup', 'click'])

/** 1つの動き（書き込み・戻る・進む。戻る・進むを待つ物は Promise を返す） */
type Op = () => void | Promise<unknown>

/**
 * アプリの履歴（react-router の History の形）。Android・PC で、src/App.tsx が createAppHistory で1つだけ作り、UNSAFE_createRouter に渡す
 * （popstate はいつも OS の戻る・進む: source は os-back）
 */
export class AppHistory implements DsHistory {
  /** 画面から受け取る動き */
  handlers: HistoryHandlers = {}
  private listener: Listener | null = null
  private act: NavigationType = NavigationType.Pop
  /** 今いる履歴の idx（ページの最初の履歴が 0） */
  private cur: number
  /** 土台の idx（まだ作っていなければ null） */
  private base: number | null
  /** あると分かっている履歴のいちばん大きい idx（これより後ろに履歴があるかを見る） */
  private top: number
  /** top は読み込み直した時の当て推量（土台の後ろに1つあるとみなした。アプリが積むまで。閉じる時の近道には使わない） */
  private topGuessed = false
  /** 閉じる途中で、window.close() を試して待っている（その間に来た「戻る」「進む」は何もしない。doLeave が終わりに片付ける） */
  private closing = false
  /** ルーターが出している行き先と、その履歴の idx */
  private shown: Location
  private shownIdx: number
  /** 押した時に土台と印の履歴を作る */
  private buildPending = false
  /** 読み込み直した所が印の履歴だった（ルーターが聞き始めたら土台へ戻る） */
  private startOnMarker = false
  /** 最初の履歴へ戻った、もう一度「戻る」で閉じる所（閉じられなかった・armExit）。押し終えたら土台へ戻る */
  private exitArmed = false
  /** armExit の所を終える時の見張り（決めた長さが過ぎたら土台へ戻る）と、終わった時に知らせる先 */
  private armTimer: number | null = null
  private armEnd: (() => void) | null = null
  /** armExit の所で、下ろしたままの指を見張る（ARM_HOLD_MS） */
  private armHoldTimer: number | null = null
  /**
   * armExit にする「戻る」が来てから、その所にするまで（書きかけを保存している間）: 来た時に押していたか（その押し方を離したのは数えない）と、
   * その後に押し終えた・キーを打ったか（その所にしない）
   */
  private armBack: { held: boolean; pressed: boolean } | null = null
  private leaveGen = 0
  private pageHidden = false
  private lastActivation = -Infinity
  /**
   * 下りている指・マウス・ペン（pointerId → 押し方の種類と、その物の最後の出来事の時刻。離したのを見落とした物は、PRESS_STALE_MS で
   * 外す）
   */
  private readonly pointers = new Map<number | string, { type: string; at: number }>()
  /** 画面に触れている指の数（touch の出来事。ブラウザがスクロールに取った指は pointer では離す）と、その最後の出来事の時刻 */
  private touches = 0
  private touchAt = -Infinity
  /** 押し終えてドラッグも終わるのを待っている物 */
  private readonly freeWaiters: (() => void)[] = []
  /**
   * 「戻る」「進む」が来た所から出していた所へ戻す動き（rush）。順番を待っている物より先に行い、押し終えるのを待っている物があれば、
   * その待つ間に行う
   */
  private readonly urgent: Op[] = []
  private freeTimer: number | null = null
  /** 押し終えた時の印の履歴を作る（置く）動きを、もう順番に入れた */
  private markQueued = false
  /** 自分で始めた戻る・進むの popstate を待っている物（expect は着くはずの idx） */
  private waiting: { finish: (came: boolean) => void; expect: number } | null = null
  /** アプリが作っていない履歴へ来た数（来たら、自分で動いている途中の物はやめる: travelTo・閉じる） */
  private outsideGen = 0
  private readonly queue: Op[] = []
  private running = false
  private readonly idleWaiters: (() => void)[] = []
  private readonly win: HistoryWindow

  /** Android・PC だけ（iPhone・iPad の端からのフリックは SingleEntryHistory。createAppHistory が端末で選ぶ） */
  constructor(private readonly opts: AppHistoryOptions & { source: 'os-back' }) {
    const win = (this.win = opts.window)
    let st = stateOf(win.history.state)
    if (typeof st?.idx !== 'number') {
      win.history.replaceState({ ...st, idx: 0 }, '')
      st = stateOf(win.history.state)
    }
    this.cur = this.top = st?.idx ?? 0
    this.shownIdx = this.cur
    this.shown = this.readLocation()
    const meta = metaOf(st)
    this.base = meta ? meta.base : null
    if (meta?.mark && meta.base !== this.cur) this.startOnMarker = true
    // 読み込み直した土台の後ろには、作った時の印の履歴か、閉じた画面の履歴がある
    if (this.base !== null && this.cur === this.base) this.top = this.cur + 1
    this.topGuessed = this.top > this.cur
    if (this.base === null && this.screen(this.shown) === 'calendar') this.buildPending = true
    win.addEventListener('popstate', this.onPop)
    win.addEventListener('pagehide', this.onPageHide)
    win.addEventListener('pageshow', this.onPageShow)
    win.addEventListener('blur', this.onBlur)
    win.addEventListener('visibilitychange', this.onVisibility)
    for (const type of INPUT_EVENTS) win.addEventListener(type, this.onInput, true)
  }

  get action(): NavigationType {
    return this.act
  }

  get location(): Location {
    return this.readLocation()
  }

  createHref(to: To): string {
    return hashHref(this.win, to)
  }

  createURL(to: To): URL {
    return hashURL(this.win, to)
  }

  encodeLocation(to: To): { pathname: string; search: string; hash: string } {
    return encodeHashLocation(this.win, to)
  }

  listen(listener: Listener): () => void {
    this.listener = listener
    if (this.startOnMarker && this.base !== null) {
      this.startOnMarker = false
      const base = this.base
      this.run(async () => {
        await this.untilFree()
        await this.travelTo(base)
        this.deliver()
      })
    }
    return () => {
      if (this.listener === listener) this.listener = null
    }
  }

  push(to: To, state?: unknown): void {
    const location = this.toLocation(to, state)
    this.run(() => this.write('push', location))
  }

  replace(to: To, state?: unknown): void {
    const location = this.toLocation(to, state)
    this.run(() => this.write('replace', location))
  }

  /**
   * ルーターの戻る・進む（navigate(-1)・書きかけの確かめで止めた「戻る」を戻す・続ける）。ルーターが出している所から数え（土台へ
   * 戻している途中に呼ばれても）、来た所はルーターに渡す
   */
  go(delta: number): void {
    const target = this.shownIdx + delta
    this.run(async () => {
      await this.untilFree()
      // 押し終えるのを待つ間に、利用者の「戻る」「進む」でもうそこを出していた（押している間に［×］と OS の戻るの両方で閉じた時など）
      if (delta !== 0 && this.shownIdx === target && this.cur === target) return
      await this.travelTo(target)
      this.deliver()
    })
  }

  /**
   * アプリを閉じる（「Diary Studio を閉じますか？」の［閉じる］）。閉じられずに、もう一度［戻る］で閉じる所にした時（'armed'）は、その所が
   * 終わった時（押し終えた・長押し・ほかの「戻る」「進む」など。armExit と同じ。時間の限りは無い）に onArmEnd を呼ぶ
   */
  leave(onArmEnd?: () => void): Promise<LeaveResult> {
    return new Promise((resolve) => this.run(() => this.doLeave(onArmEnd).then(resolve)))
  }

  /**
   * もう一度［戻る］で閉じる所にする（ホーム画面から開いた Android のアプリのカレンダーでの「戻る」。docs/SPEC.md の 3.1・■25）:
   * 押し終えてドラッグも終わってから、アプリの最初の履歴（idx 0）へ移り、ms の間だけその所にする（その間のもう一度の「戻る」で、
   * ブラウザがアプリの前へ戻る＝閉じる）。時間が過ぎた・押し終えた・キーを打った・押したまま ARM_HOLD_MS たった・ほかの「戻る」
   * 「進む」が来た・アプリが自分で土台へ戻った・ほかの画面を開いた時に終わり、onEnd を呼んで出していた所へ戻る（次の「戻る」でまたこの
   * 所にする）。返す Promise は、その所にした時 true、できなかった時（カレンダーを出していない・最初の履歴へ移れなかった・「戻る」の後に
   * 押し終えた・キーを打った）false（その時 onEnd は呼ばない）
   */
  armExit(ms: number, onEnd: () => void): Promise<boolean> {
    return new Promise((resolve) =>
      this.run(async () => {
        await this.untilFree()
        // 「戻る」の後に（書きかけを保存している間に）押し終えた・キーを打った: カレンダーを使い続けている
        const pressed = this.armBack?.pressed === true
        this.armBack = null
        if (pressed || this.base === null || this.shownIdx === 0 || this.screen(this.shown) !== 'calendar') {
          resolve(false)
          return
        }
        await this.travelTo(0)
        if (this.cur !== 0) {
          if (this.cur !== this.shownIdx) await this.travelTo(this.shownIdx)
          resolve(false)
          return
        }
        this.exitArmed = true
        this.armEnd = onEnd
        this.armTimer = this.win.setTimeout(() => this.expireArmed(), ms)
        resolve(true)
      }),
    )
  }

  /** 履歴を動かし終えるまで待つ（E2E 用） */
  whenIdle(): Promise<void> {
    if (!this.running && !this.waiting) return Promise.resolve()
    return new Promise((resolve) => this.idleWaiters.push(resolve))
  }

  /** 今の履歴の形（E2E・単体テスト用） */
  shape(): HistoryShape {
    return {
      source: this.opts.source,
      exit: this.opts.exit ?? 'ask',
      busy: this.running || this.waiting !== null,
      cur: this.cur,
      base: this.base,
      shownIdx: this.shownIdx,
      top: this.top,
      buildPending: this.buildPending,
      exitArmed: this.exitArmed,
      held: !this.free(),
    }
  }

  /** 片付ける（テスト用） */
  dispose(): void {
    this.win.removeEventListener('popstate', this.onPop)
    this.win.removeEventListener('pagehide', this.onPageHide)
    this.win.removeEventListener('pageshow', this.onPageShow)
    this.win.removeEventListener('blur', this.onBlur)
    this.win.removeEventListener('visibilitychange', this.onVisibility)
    for (const type of INPUT_EVENTS) this.win.removeEventListener(type, this.onInput, true)
    this.stopFreeTimer()
    if (this.armTimer !== null) this.win.clearTimeout(this.armTimer)
    if (this.armHoldTimer !== null) this.win.clearTimeout(this.armHoldTimer)
    this.armTimer = this.armHoldTimer = null
  }

  // ---------- 中身 ----------

  private now(): number {
    return this.opts.now?.() ?? performance.now()
  }

  private screen(location: { pathname: string; state: unknown }): ScreenKind {
    return this.opts.screenOf({ pathname: location.pathname, state: location.state })
  }

  private idx(): number | null {
    const idx = stateOf(this.win.history.state)?.idx
    return typeof idx === 'number' ? idx : null
  }

  /** 今の window の行き先（react-router の createHashHistory と同じ読み方） */
  private readLocation(): Location {
    return readHashLocation(this.win)
  }

  private toLocation(to: To, state: unknown): Location {
    return toLocation(to, state, this.shown.pathname)
  }

  /** 順に行う（動いていなければすぐ始める: ルーターの書き込みは今までどおりその場で履歴に書く） */
  private run(op: Op): void {
    this.queue.push(op)
    if (!this.running) void this.drain()
  }

  /**
   * 「戻る」「進む」が来た所から出していた所へ戻す: 順番を待っている物より先に行い、押し終えるのを待っている物（untilFree）があれば、
   * その待つ間に行う（押している間に来た「戻る」で印の履歴に残ったままにして、もう一度の「戻る」でアプリを離れないように）
   */
  private rush(op: Op): void {
    this.urgent.push(op)
    if (!this.running) void this.drain()
    else for (const resolve of this.freeWaiters.splice(0)) resolve()
  }

  private async drain(): Promise<void> {
    this.running = true
    try {
      while (this.urgent.length > 0 || this.queue.length > 0) {
        const op = (this.urgent.length > 0 ? this.urgent : this.queue).shift()!
        try {
          const result = op()
          if (result) await result
        } catch (error) {
          console.error('履歴の書き込みに失敗しました', error)
        }
      }
    } finally {
      this.running = false
      if (!this.waiting) for (const resolve of this.idleWaiters.splice(0)) resolve()
    }
  }

  /** この履歴に書く DS の印（土台が無ければ書かない） */
  private meta(): { ds?: Meta } {
    return this.base === null ? {} : { ds: { base: this.base } }
  }

  private replaceHere(location: Location): void {
    swipeLog('replace', { idx: this.cur })
    this.win.history.replaceState(
      { usr: location.state, key: location.key, idx: this.cur, ...this.meta() },
      '',
      this.createHref(location),
    )
    this.shown = location
    this.shownIdx = this.cur
  }

  private pushHere(location: Location): void {
    const idx = this.cur + 1
    const url = this.createHref(location)
    // 積む画面と、今の履歴（土台など。戻った時にブラウザが位置を戻す）は auto にする（印を作る・置く時に manual にした所を、土台へ
    // 戻り終える前に利用者の「戻る」「進む」が来て auto に戻せなかった時の念のため。印の履歴は替えない）
    const h = this.win.history
    if (h.scrollRestoration === 'manual' && !metaOf(h.state)?.mark) {
      try {
        h.scrollRestoration = 'auto'
      } catch {
        // 変えられない
      }
    }
    swipeLog('push', { idx })
    try {
      this.win.history.pushState({ usr: location.state, key: location.key, idx, ...this.meta() }, '', url)
    } catch (error) {
      // react-router と同じ: 積めない時（Safari の回数の上限など）は、ページごとその行き先を開く
      if ((error as { name?: string } | null)?.name === 'DataCloneError') throw error
      this.win.location.assign(url)
      return
    }
    this.cur = this.top = idx
    this.topGuessed = false
    this.shown = location
    this.shownIdx = idx
  }

  private write(kind: 'push' | 'replace', location: Location): void | Promise<void> {
    this.act = kind === 'push' ? NavigationType.Push : NavigationType.Replace
    const screen = this.screen(location)
    if (screen === 'calendar') return this.writeCalendar(location)
    if (this.exitArmed && this.cur !== this.shownIdx) {
      // もう一度［戻る］で閉じる所（最初の履歴）でほかの画面を開いた（押したまま開いた時など）: 終えて、出していた所へ戻ってから書く
      // （最初の履歴の後ろに積んで、土台と「進む」の印を書きつぶさないように）
      this.endArmed()
      return this.travelTo(this.shownIdx).then(() => this.write(kind, location))
    }
    if (kind === 'replace') this.replaceHere(location)
    else this.pushHere(location)
  }

  /** カレンダーの行き先は、いつも土台に置く（積まずに置き換える。積んだ画面から移る時は土台まで戻ってから） */
  private writeCalendar(location: Location): void | Promise<void> {
    if (this.base === null) {
      // 押している間（掴んだまま端で週が替わった時など）は今の履歴を置き換え、押し終えた時に作る
      if (this.activated() && this.free()) return this.build(location)
      this.replaceHere(location)
      this.buildPending = true
      return
    }
    if (this.cur === this.base) {
      this.replaceHere(location)
      return
    }
    const base = this.base
    return this.untilFree().then(async () => {
      await this.travelTo(base)
      // 戻れなかった時は、今いる所を土台にする
      if (this.cur !== base) this.base = this.cur
      this.replaceHere(location)
    })
  }

  /**
   * 土台と印の履歴を作る: 今の履歴を「戻る」の印に替え、その後ろに土台（この行き先）と「進む」の印を積んで、土台へ1つ戻る。
   * 押し終えた・キーを打った直後で、押している物もドラッグも無い時だけ（ブラウザに外されないように・指の動きを邪魔しないように）
   */
  private build(location: Location): Promise<void> | void {
    if (this.base !== null) return
    this.buildPending = false
    const at = this.cur
    const base = at + 1
    const href = this.createHref(location)
    const h = this.win.history
    // 「戻る」の印・土台・「進む」の印は、スクロールの位置を戻させない（この後に積む物も同じになる）。土台へ戻り終えたら、土台だけ戻す
    const restore = this.manualScroll()
    swipeLog('build', { base })
    h.replaceState({ usr: location.state, key: location.key, idx: at, ds: { base, mark: 'back' } }, '', href)
    h.pushState({ usr: location.state, key: location.key, idx: base, ds: { base } }, '', href)
    this.cur = base
    h.pushState({ usr: null, key: makeKey(), idx: base + 1, ds: { base, mark: 'fwd' } }, '', href)
    this.base = base
    this.cur = this.top = base + 1
    this.shown = location
    this.shownIdx = base
    return this.travelTo(base).then(() => restore(base))
  }

  /** 今の履歴の後ろに「進む」の印を積んで、1つ戻る（印は、スクロールの位置を戻させない。build と同じ） */
  private addForward(): Promise<void> {
    const back = this.cur
    const restore = this.manualScroll()
    swipeLog('push', { idx: back + 1, mark: 'fwd' })
    this.win.history.pushState(
      { usr: null, key: makeKey(), idx: back + 1, ds: { base: this.base ?? back, mark: 'fwd' } },
      '',
      this.win.location.href,
    )
    this.cur = this.top = back + 1
    return this.travelTo(back).then(() => restore(back))
  }

  /**
   * 今の履歴（とこの後に積む履歴）を、「戻る」「進む」で来た時にスクロールの位置を戻させない（manual）にする。返す関数は、戻り終えた
   * 履歴（idx が target の物）を元（auto）に戻す: ブラウザは戻る・進むを終えた後（popstate を送った後）に位置を戻すので、次の処理まで
   * 待ってから（その間に来たルーターの書き込みは順番を待つ。積んだ履歴に manual を写さないように）。その間に利用者の「戻る」「進む」で
   * ほかの履歴へ移っていたら、そこ（印の履歴）は替えない
   */
  private manualScroll(): (target: number) => Promise<void> | void {
    const h = this.win.history
    const before = h.scrollRestoration
    if (before === undefined || before === 'manual') return () => {}
    try {
      h.scrollRestoration = 'manual'
    } catch {
      return () => {}
    }
    return (target) =>
      this.wait(0).then(() => {
        if (this.idx() !== target) return
        try {
          h.scrollRestoration = before
        } catch {
          // 変えられない
        }
      })
  }

  /**
   * その idx の履歴へ移る（来た popstate はルーターに渡さない。思った所と違えば、もう2回まで移り直す。アプリが作っていない履歴が来たら
   * （利用者の行き先として描いた）、そこで止める）
   */
  private async travelTo(target: number): Promise<void> {
    const outside = this.outsideGen
    for (let attempt = 0; attempt < 3 && this.cur !== target && outside === this.outsideGen; attempt++) {
      if (!(await this.traverse(target - this.cur, TRAVEL_TIMEOUT_MS))) break
    }
    // 「もう一度［戻る］で閉じる」所は、最初の履歴にいる間だけ（自分で土台へ戻った時（今日へ戻すなど）も、押した時と同じく外す）
    if (this.cur !== 0 && this.exitArmed) this.endArmed()
  }

  /** 「もう一度［戻る］で閉じる」所を終える（見張りを止め、armExit の onEnd に知らせる。出していた所へ戻すのは呼んだ所） */
  private endArmed(): void {
    this.exitArmed = false
    if (this.armTimer !== null) {
      this.win.clearTimeout(this.armTimer)
      this.armTimer = null
    }
    if (this.armHoldTimer !== null) {
      this.win.clearTimeout(this.armHoldTimer)
      this.armHoldTimer = null
    }
    const end = this.armEnd
    this.armEnd = null
    try {
      end?.()
    } catch (error) {
      console.error('もう一度［戻る］で閉じる所の片付けに失敗しました', error)
    }
  }

  /** armExit の長さが過ぎた（もう一度の「戻る」が来なかった）: 出していた所へ戻る */
  private expireArmed(): void {
    this.armTimer = null
    if (this.exitArmed) this.leaveArmed()
  }

  /**
   * もう一度［戻る］で閉じる所を終えて、出していた所へ戻る。押している間・ドラッグの途中でも待たない（rush。お知らせが消えた後・掴んでいる間に、
   * 最初の履歴に残ったまま、もう一度の「戻る」でアプリを離れないように）
   */
  private leaveArmed(): void {
    this.endArmed()
    const shownIdx = this.shownIdx
    this.rush(() => this.travelTo(shownIdx))
  }

  /**
   * もう一度［戻る］で閉じる所で指を下ろした: 下ろしたまま ARM_HOLD_MS たったら（長押し。取り消された指・離した指は見ない）、出していた
   * 所へ戻る
   */
  private watchArmHold(id: number | string): void {
    if (this.armHoldTimer !== null) this.win.clearTimeout(this.armHoldTimer)
    this.armHoldTimer = this.win.setTimeout(() => {
      this.armHoldTimer = null
      if (this.exitArmed && (this.pointers.has(id) || this.handlers.dragging?.())) this.leaveArmed()
    }, ARM_HOLD_MS)
  }

  /** 戻る・進む（delta）。popstate が来たら true（来ないまま timeout を過ぎたら、今の state を読み直して false） */
  private traverse(delta: number, timeout: number): Promise<boolean> {
    return new Promise((resolve) => {
      let done = false
      const finish = (came: boolean) => {
        if (done) return
        done = true
        this.win.clearTimeout(timer)
        if (this.waiting === waiting) this.waiting = null
        if (!came) this.cur = this.idx() ?? this.cur
        this.top = Math.max(this.top, this.cur)
        resolve(came)
      }
      const waiting = { finish, expect: this.cur + delta }
      this.waiting = waiting
      const timer = this.win.setTimeout(() => finish(false), timeout)
      swipeLog('go', { delta, from: this.cur })
      this.win.history.go(delta)
    })
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => this.win.setTimeout(resolve, ms))
  }

  /**
   * 押している物（指・マウス・ペン）があるか（離したのを見落とした物は、その物の最後の出来事から PRESS_STALE_MS で外す。ほかの物を
   * 押し続けても、外す時は延びない）
   */
  private pressing(): boolean {
    if (this.pointers.size === 0 && this.touches === 0) return false
    const now = this.now()
    for (const [id, p] of this.pointers) if (now - p.at > PRESS_STALE_MS) this.pointers.delete(id)
    if (this.touches > 0 && now - this.touchAt > PRESS_STALE_MS) this.touches = 0
    return this.pointers.size > 0 || this.touches > 0
  }

  /** 押している物もドラッグも無い（アプリから履歴を動かしてよい） */
  private free(): boolean {
    return !this.pressing() && !this.handlers.dragging?.()
  }

  /**
   * 押し終えてドラッグも終わるまで待つ（今そうなら、すぐ）。順番の中の動き（run）からだけ呼ぶ: 待つ間に来た「戻る」「進む」から戻す
   * 動き（rush）は、待ったままにせず、ここで先に行う。待った・戻す動きを行った時は true（すぐ返した時は false）
   */
  private async untilFree(): Promise<boolean> {
    let waited = false
    for (;;) {
      while (this.urgent.length > 0) {
        waited = true
        const op = this.urgent.shift()!
        try {
          const result = op()
          if (result) await result
        } catch (error) {
          console.error('履歴の書き込みに失敗しました', error)
        }
      }
      if (this.free()) return waited
      waited = true
      await new Promise<void>((resolve) => {
        this.freeWaiters.push(resolve)
        this.watchFree()
      })
    }
  }

  /** 指の pointer で残っている物を捨てる（離す出来事が来ないまま残った物。画面に触れている指が無い・新しく下ろした指が最初の1本） */
  private dropTouchPointers(): void {
    for (const [id, p] of this.pointers) if (p.type === 'touch') this.pointers.delete(id)
  }

  /** touch の出来事の、画面に触れている指の数（touchend・touchcancel で 0 になったら、指の pointer の残りも捨てる） */
  private countTouches(event: Event, ended: boolean): void {
    this.touches = (event as TouchEvent).touches?.length ?? 0
    this.touchAt = this.now()
    if (ended && this.touches === 0) this.dropTouchPointers()
  }

  /** 待っている物がある間、押し終えるのを見落とさないように、少しずつ見直す（落とした後の片付け・離したのを見落とした物） */
  private watchFree(): void {
    if (this.freeTimer !== null) return
    this.freeTimer = this.win.setTimeout(() => {
      this.freeTimer = null
      this.afterPress()
    }, FREE_POLL_MS)
  }

  private stopFreeTimer(): void {
    if (this.freeTimer === null) return
    this.win.clearTimeout(this.freeTimer)
    this.freeTimer = null
  }

  /**
   * 押し終えた（離した・キーを離した・押した物の click）時と、その後に見直す時: 押している物もドラッグも無くなっていれば、待っていた物を
   * 進め、押し終えた直後なら印の履歴を作る・「進む」の印を置く。まだなら少し後に見直す
   */
  private afterPress(): void {
    if (!this.free()) {
      if (this.freeWaiters.length > 0 || this.buildPending) this.watchFree()
      return
    }
    this.stopFreeTimer()
    for (const resolve of this.freeWaiters.splice(0)) resolve()
    if (this.markQueued || !this.activated()) return
    const atBase = this.base !== null && this.cur === this.base && this.shownIdx === this.base && this.top <= this.base
    if (!this.buildPending && !(atBase && !this.running)) return
    this.markQueued = true
    this.run(() => this.markAfterPress())
  }

  /**
   * 押し終えた後の印: まだ土台が無ければ土台と印の履歴を作り、土台の後ろに履歴が無ければ「進む」の印を置く。順番が来た時に、もう一度
   * 確かめる（その間にまた押した・ブラウザが「押した直後」と数えなくなった時は、次に押し終えた時に）
   */
  private markAfterPress(): void | Promise<void> {
    this.markQueued = false
    if (!this.free() || !this.activated()) return
    if (this.buildPending) {
      if (!this.canBuild()) return
      return this.build(this.shown)
    }
    if (this.base === null || this.cur !== this.shownIdx || this.top > this.cur) return
    // 土台の後ろに履歴が無い（アドレス欄から来た所を土台にした時など）
    if (this.cur === this.base) return this.addForward()
  }

  /** 土台と印の履歴を作れる（まだ無く、ルーターが出している所にいて、カレンダーを出している） */
  private canBuild(): boolean {
    return this.base === null && this.cur === this.shownIdx && this.screen(this.shown) === 'calendar'
  }

  /** 押した・キーを打った直後か（この後に積む履歴を、ブラウザが行き先から外さないか） */
  private activated(): boolean {
    const ua = this.win.navigator?.userActivation
    if (ua) return ua.isActive
    return this.now() - this.lastActivation < ACTIVATION_FALLBACK_MS
  }

  /** ルーターに渡す（描く）。今いる履歴の行き先を、出していた所からの差と一緒に */
  private deliver(): void {
    const location = this.readLocation()
    const delta = this.cur - this.shownIdx
    this.shown = location
    this.shownIdx = this.cur
    this.act = NavigationType.Pop
    const meta = metaOf(this.win.history.state)
    if (this.base === null && meta) this.base = meta.base
    if (this.base === null && this.screen(location) === 'calendar') this.buildPending = true
    this.listener?.({ action: NavigationType.Pop, location, delta })
  }

  private async doLeave(onArmEnd?: () => void): Promise<LeaveResult> {
    await this.untilFree()
    const gen = ++this.leaveGen
    const outside = this.outsideGen
    this.pageHidden = false
    // アプリの最初の履歴（idx 0）より前に、ほかのページの履歴が無いと分かる時（knownNothingBefore。ほかのアプリから開いたブラウザの
    // タブなど。ホーム画面から開いた Android のアプリもいつもこれだが、そこでは聞かずに armExit にするので、ここへは来ない）は、前へ
    // 戻って待つのを省く。window.close() も、履歴が2つ以上あるので効かない（試すだけ）
    let nothingBefore = this.knownNothingBefore()
    if (!nothingBefore) {
      // アプリの最初の履歴（idx 0）より前へ
      const came = await this.traverse(-(this.cur + 1), LEAVE_WAIT_MS)
      if (gen !== this.leaveGen || this.pageHidden) return 'left'
      // ページの中の履歴へ来た: 前へは戻れず（前が無い）、待つ間に利用者が「戻る」「進む」を押した（その「戻る」でアプリの最初の
      // 履歴へ来ていても、離れようとしたのと同じ）
      if (came) nothingBefore = true
    }
    try {
      this.win.close()
    } catch {
      // 閉じられない
    }
    if (!nothingBefore) {
      this.closing = true
      await this.wait(CLOSE_WAIT_MS)
      this.closing = false
      if (gen !== this.leaveGen || this.pageHidden) return 'left'
    }
    // 待つ間にアプリが作っていない履歴が来た（利用者の行き先として描いた）時は、そこに残る
    if (this.opts.armOnLeaveFail && outside === this.outsideGen) {
      await this.travelTo(0)
      this.exitArmed = this.cur === 0 && this.cur !== this.shownIdx
      if (this.exitArmed) {
        this.armEnd = onArmEnd ?? null
        return 'armed'
      }
    }
    // 待つ間に来た「戻る」「進む」で動いていたら、出していた所へ戻る
    if (this.cur !== this.shownIdx) await this.travelTo(this.shownIdx)
    return 'stayed'
  }

  /**
   * アプリの最初の履歴（idx 0）より前に、ほかのページの履歴が無いと分かるか: タブの履歴の数が、あると分かっているアプリの分だけの時
   * （読み込み直してからアプリがまだ積んでいない時は、土台の後ろの数は当て推量（topGuessed）なので、今いる所までで数える）。
   * Navigation API（Chromium）があれば、タブの履歴がどれもこのページの物（同じ origin で続いた物だけを数える entries() が、タブの
   * 履歴の数と同じ）で、今いる所の前がアプリの分だけの時も（読み込み直した後でも分かる）
   */
  private knownNothingBefore(): boolean {
    const length = this.win.history.length
    if (typeof length !== 'number') return false
    if (length <= (this.topGuessed ? this.cur : this.top) + 1) return true
    try {
      const nav = this.win.navigation
      return nav?.currentEntry?.index === this.cur && nav.entries().length === length
    } catch {
      return false
    }
  }

  private readonly onPop = (event: Event): void => {
    const st = stateOf(this.win.history.state)
    const idx = typeof st?.idx === 'number' ? st.idx : null
    const waiting = this.waiting
    const ua = (event as Event & { hasUAVisualTransition?: boolean }).hasUAVisualTransition
    swipeLog('pop', { idx, from: this.cur, ua: ua ?? null, expect: waiting?.expect ?? null })
    if (waiting) {
      if (idx === null) {
        // 自分で始めた戻る・進むを待つ間に、アプリが作っていない履歴が来た（アドレス欄・ページの location.hash で # を書き換えた。
        // ブラウザは新しく積み、待っていた動きは来ないか、書き換えた所から後で来る: その時は利用者の「戻る」「進む」と同じに扱う）:
        // 待っていた動きでなく利用者の行き先なので、外から来た物として描き（自分で動いている途中の物はやめる）、待つのを終える
        this.arriveFromOutside(st)
        waiting.finish(true)
        if (!this.running) for (const resolve of this.idleWaiters.splice(0)) resolve()
        return
      }
      // 自分で始めた戻る・進む。思った所と違っても（すばやく続けた「戻る」「進む」が先に来た）、今いる所から続ける
      this.cur = idx
      waiting.finish(true)
      if (!this.running) for (const resolve of this.idleWaiters.splice(0)) resolve()
      return
    }
    if (idx === null) {
      this.arriveFromOutside(st)
      return
    }
    const meta = metaOf(st)
    if (this.base === null && meta) this.base = meta.base
    const from = this.cur
    this.cur = idx
    this.top = Math.max(this.top, idx)
    // 閉じる途中（window.close() を試して待つ間）に来た「戻る」「進む」: 閉じるかを聞き直さない（doLeave が終わりに、Android は
    // 最初の履歴で「もう一度［戻る］で閉じる」所にし、PC は出していた所へ戻る）
    if (this.closing) return
    if (this.exitArmed) {
      this.endArmed()
      if (from === 0) {
        // もう一度［戻る］で閉じる所（最初の履歴）から、アプリの中へ動いた（「進む」など）: 何もせず、出していた所へ戻る
        const shownIdx = this.shownIdx
        this.rush(() => this.travelTo(shownIdx))
        return
      }
    }
    if (idx === this.shownIdx) return
    if (this.base === null) {
      this.deliver()
      return
    }
    if (this.handlers.consumePop?.()) {
      // 確かめのダイアログを閉じた・掴んでいる間: 画面は動かさず、出していた所へ戻す
      const shownIdx = this.shownIdx
      this.rush(() => this.travelTo(shownIdx))
      return
    }
    const screen = this.screen(this.shown)
    const action = decidePop(
      this.opts.source,
      screen,
      idx < this.shownIdx ? 'back' : 'forward',
      this.opts.exit ?? 'ask',
      screen === 'calendar' && (this.handlers.listOpen?.() ?? false),
    )
    const shownIdx = this.shownIdx
    // 出していた所へ戻す（rush: 押し終えるのを待っている物があっても、待たない）。モードを回す（ring）は端からのフリックだけで、
    // OS の戻る・進むでは来ない（popRules.ts の表）
    switch (action.kind) {
      case 'stay':
        this.rush(() => this.travelTo(shownIdx))
        return
      case 'ask-exit':
        this.rush(() => this.travelTo(shownIdx))
        this.handlers.askExit?.()
        return
      case 'arm-exit':
        // 聞かない。書きかけを保存してから、もう一度［戻る］で閉じる所にする（保存している間の「戻る」は、ここへまた来て土台へ戻る。
        // この後に押し終えた・キーを打った時は、その所にしない。今押している物を離したのは数えない）
        this.rush(() => this.travelTo(shownIdx))
        this.armBack = { held: this.pressing(), pressed: false }
        this.handlers.armExit?.()
        return
      case 'close-list':
        // S・M で見ている開いたリストを畳む（■34）: 出していた所（土台）へ戻し、閉じるかを聞かない・もう一度［戻る］で閉じる所にも
        // しない。積まない（履歴の形は「戻る」の前と同じ）
        this.rush(() => this.travelTo(shownIdx))
        this.handlers.closeList?.()
        return
      case 'back-one': {
        // 登録の画面の書きかけは、ルーターに渡した所で確かめる（useBlocker）
        const target = shownIdx - 1
        if (this.cur === target) {
          this.deliver()
          return
        }
        this.rush(async () => {
          await this.travelTo(target)
          this.deliver()
        })
      }
    }
  }

  /** アプリが作っていない履歴（アドレス欄で # の後ろを書き換えた時など。state.idx が無い）に、今の次の番号を付ける */
  private adoptOutside(st: EntryState | null): number {
    const idx = this.cur + 1
    this.win.history.replaceState({ ...st, usr: st?.usr ?? null, key: st?.key ?? makeKey(), idx, ...this.meta() }, '')
    this.top = idx
    this.topGuessed = false
    return idx
  }

  /** アプリが作っていない履歴へ来た: 今の次に積まれた物として番号を付けて描く（カレンダーなら、そこを新しい土台にする） */
  private arriveFromOutside(st: EntryState | null): void {
    this.outsideGen += 1
    const location = this.readLocation()
    if (this.base !== null && this.screen(location) === 'calendar') this.base = this.cur + 1
    this.cur = this.adoptOutside(st)
    this.deliver()
  }

  private readonly onInput = (event: Event): void => {
    const type = event.type
    const pointer = event as PointerEvent
    const pointerType = pointer.pointerType
    // ブラウザが「押した」と数える出来事（navigator.userActivation が無いブラウザだけ使う）
    if (
      type === 'keydown' ||
      type === 'mousedown' ||
      type === 'touchend' ||
      type === 'click' ||
      (type === 'pointerdown' && pointerType === 'mouse') ||
      (type === 'pointerup' && pointerType !== 'mouse')
    ) {
      this.lastActivation = this.now()
    }
    // 押している物を数える（pointerId の無い出来事は、押し方の種類で数える）
    const id = typeof pointer.pointerId === 'number' ? pointer.pointerId : (pointerType ?? 'pointer')
    switch (type) {
      case 'pointerdown':
        // 最初の1本の指（isPrimary）を下ろした: 前の指で、離す出来事が来ないまま残った物（画面の端の身振りを端末が取った時など。
        // src/features/calendar/common/useSwipe.ts と同じ）は捨てる
        if (pointerType === 'touch' && pointer.isPrimary) this.dropTouchPointers()
        this.pointers.set(id, { type: pointerType ?? '', at: this.now() })
        break
      case 'pointermove': {
        const pressed = this.pointers.get(id)
        if (pressed === undefined) return
        // マウスで押していて、マウスのボタンが離れている（離した pointerup を見落とした: ウインドウの外で離したなど）。同じ番号の、
        // マウスでない押し方の物（テストの合成した指）は、マウスの動きでは離さない
        if (pressed.type === 'mouse' && pointerType === 'mouse' && pointer.buttons === 0) {
          this.pointers.delete(id)
          this.afterPress()
        } else {
          pressed.at = this.now()
          // 動いている指は、画面に触れている指の数も新しい（touchmove は聞かない）
          if (pressed.type === 'touch') this.touchAt = pressed.at
        }
        return
      }
      case 'pointerup':
      case 'pointercancel':
        this.pointers.delete(id)
        break
      case 'touchstart': {
        this.countTouches(event, false)
        // touch の出来事は、いつも押した所の要素へ送られ、その要素が描き直しで外れると window まで来ない（掴んで動かしたカードなど）。
        // 離したのを見落とさないように、押した要素でも聞く
        const target = event.target as EventTarget | null
        if (target && target !== (this.win as unknown as EventTarget) && typeof target.addEventListener === 'function') {
          target.addEventListener('touchend', this.onTouchEnd, { once: true })
          target.addEventListener('touchcancel', this.onTouchEnd, { once: true })
        }
        break
      }
      case 'touchend':
      case 'touchcancel':
        this.countTouches(event, true)
        break
    }
    const pressEnd = type === 'pointerup' || type === 'touchend' || type === 'keydown'
    if (this.exitArmed) {
      // もう一度［戻る］で閉じる所（最初の履歴。ホーム画面から開いた Android のアプリの1回目の「戻る」の後（■25）と、ブラウザのタブで
      // ［閉じる］で閉じられなかった後。どちらも同じ）で、押し終えた（指・マウスを離した。スクロールに取られた指は touchend）・キーを
      // 打った: 出していた所へ戻り、それから押した物を動かす（capture で、アプリの部品より先に聞く。押した物の行き先の書き込みは、戻り
      // 終えるまで順番を待つ）。下ろしただけ・取り消された押し方（pointercancel・touchcancel）では戻らない: Android の戻る身振りは、
      // ページに指を下ろした出来事が来た後、身振りと分かった所で取り消す見込み（その身振りの「戻る」で閉じられるように）。下ろしたまま
      // ARM_HOLD_MS たった時（長押し）は、離すのを待たずに戻る
      if (pressEnd) this.leaveArmed()
      else if (type === 'pointerdown') this.watchArmHold(id)
    }
    const armBack = this.armBack
    if (armBack && pressEnd) {
      // armExit にする「戻る」の後に押し終えた・キーを打った（「戻る」が来た時に押していた物を離したのは数えない）
      if (type === 'keydown' || !armBack.held) armBack.pressed = true
      else if (!this.pressing()) armBack.held = false
    }
    if (PRESS_END_EVENTS.has(type)) this.afterPress()
  }

  /** 押した要素で聞いた touchend・touchcancel（外れた要素から window まで来なかった物。来た物と同じ数え方なので、2回来てもよい） */
  private readonly onTouchEnd = (event: Event): void => {
    this.countTouches(event, true)
    this.afterPress()
  }

  /** ウインドウから離れた（ほかのアプリへ移った）: 押している物は無い（離したのが届かないことがある） */
  private readonly onBlur = (): void => {
    this.pointers.clear()
    this.touches = 0
    this.afterPress()
  }

  /** ページが隠れた（ほかのアプリ・タブへ移った）: 押している物は無い */
  private readonly onVisibility = (): void => {
    if (this.win.document.visibilityState !== 'hidden') return
    swipeLog('hidden')
    this.pointers.clear()
    this.touches = 0
  }

  private readonly onPageHide = (): void => {
    this.pageHidden = true
    this.pointers.clear()
    this.touches = 0
  }

  private readonly onPageShow = (event: Event): void => {
    if (!(event as PageTransitionEvent).persisted) return
    // 閉じてほかのページへ移った後に「進む」で戻って来た（ページがそのまま残っていた）: 出していた所へ戻る
    this.leaveGen++
    this.pageHidden = false
    if (this.exitArmed) this.endArmed()
    this.waiting?.finish(false)
    this.cur = this.idx() ?? this.cur
    if (this.cur !== this.shownIdx) {
      const shownIdx = this.shownIdx
      this.run(async () => {
        await this.untilFree()
        await this.travelTo(shownIdx)
      })
    }
  }
}

/** アプリの履歴（src/App.tsx が1つだけ作る。単体テストは自分で作る） */
let current: DsHistory | null = null
/** 画面から受け取る動き（履歴を作る前に置かれても渡す） */
const handlers: HistoryHandlers = {}

/**
 * アプリの履歴を作る（アプリで1回だけ）。iPhone・iPad（端からのフリック）はブラウザの履歴を1つのままにする SingleEntryHistory
 * （22. の ■31〜■33）、Android・PC（OS の戻る）は今までと同じ AppHistory（同じ物を渡す）
 */
export function createAppHistory(opts: DsHistoryOptions): DsHistory {
  current?.dispose()
  if (opts.source === 'edge-flick') current = new SingleEntryHistory(opts)
  else {
    const { isLoginPath: _isLoginPath, standalone: _standalone, ...base } = opts
    current = new AppHistory({ ...base, source: opts.source })
  }
  current.handlers = handlers
  return current
}

/** 画面から受け取る動きを置く（undefined で外す）。返す関数で、置いた物を外す */
export function setHistoryHandler<K extends keyof HistoryHandlers>(key: K, handler: HistoryHandlers[K]): () => void {
  handlers[key] = handler
  return () => {
    if (handlers[key] === handler) delete handlers[key]
  }
}

/**
 * アプリを閉じる（アプリの履歴が無い時（テストのメモリーのルーター）は離れない）。もう一度［戻る］で閉じる所にした時は、その所が終わった
 * 時に onArmEnd を呼ぶ（AppHistory.leave）
 */
export function leaveApp(onArmEnd?: () => void): Promise<LeaveResult> {
  return current ? current.leave(onArmEnd) : Promise.resolve('stayed')
}

/** もう一度［戻る］で閉じる所にする（AppHistory.armExit。アプリの履歴が無い時は false） */
export function armExitApp(ms: number, onEnd: () => void): Promise<boolean> {
  return current ? current.armExit(ms, onEnd) : Promise.resolve(false)
}

/** 履歴を動かし終えるまで待つ（E2E の window.__ds.historyIdle） */
export function whenHistoryIdle(): Promise<void> {
  return current ? current.whenIdle() : Promise.resolve()
}

/** 今の履歴の形（E2E の window.__ds.historyShape） */
export function historyShape(): DsHistoryShape | null {
  return current?.shape() ?? null
}

/**
 * ルーターが行き先（key）を描いた（src/ui/Layout.tsx の ScrollOnNavigate が、行き先が替わった描画の直後・絵にする前に呼ぶ）。
 * iPhone・iPad の1つの履歴の形が、設定・MIM から戻った時のスクロールの位置を戻し始める（Android・PC の AppHistory は何もしない）
 */
export function historyDrawn(key: string): void {
  current?.drawn?.(key)
}
