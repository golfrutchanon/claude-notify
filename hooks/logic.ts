// copvang-notify — การตัดสินใจล้วนๆ: ค่าตั้ง, คำสั่ง /cv-noti, ไฟล์เสียงที่ใช้

/** จังหวะที่มีเสียง */
export const PARTS = ['done', 'ask', 'perm', 'fail'] as const
export type Part = (typeof PARTS)[number]

export const LABEL: Record<Part, string> = {
  done: 'Claude ตอบจบ (ไม่มีงานเบื้องหลังค้าง)',
  ask: 'Claude ถามคำถามรอคุณตอบ',
  perm: 'Claude ขออนุญาต',
  fail: 'คำสั่งล้มเหลว (ดังครั้งแรกของแต่ละรอบ)',
}

/** ชื่อเสียงที่ผู้ใช้ได้ยินในแต่ละจังหวะ */
export const SOUND_NAME: Record<Part, string> = {
  done: 'Glass ×4 + Hero',
  ask: 'Glass ×4 + Hero',
  perm: 'Glass ×4 + Hero',
  fail: 'ตุ๊บ (Basso)',
}

/** สวิตช์เดียวทั้งมอส: เสียง แถบ % และส่งต่องาน เปิดปิดพร้อมกัน */
export type Settings = { enabled: boolean }

export const DEFAULTS: Settings = { enabled: true }

/** อ่านค่าที่เก็บไว้ (อาจมาจากเวอร์ชันเก่าหรือเสีย) · ค่าแยกส่วนของรุ่นก่อน 0.7.0 ไม่ใช้แล้ว */
export function settingsOf(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { enabled?: unknown }
  return { enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULTS.enabled }
}

// ---------------------------------------------------------------------------
// คำสั่ง /cv-noti

const ON = new Set(['on', 'เปิด'])
const OFF = new Set(['off', 'ปิด'])
const HANDOFF = new Set(['handoff', 'ส่งต่อ', 'ส่งต่องาน'])
const NOW = new Set(['now', 'เลย', 'เดี๋ยวนี้'])
const TEST = new Set(['test', 'ทดสอบ', 'ลอง', 'ฟัง'])
const LOOK = new Set(['help', 'ช่วย', 'วิธีใช้', '?', 'status', 'สถานะ'])

export type Command =
  | { kind: 'switch'; value: boolean }
  | { kind: 'handoff' }
  | { kind: 'test' }
  | { kind: 'help' }
  | { kind: 'unknown'; word: string }

export function parseCommand(args: string): Command {
  const words = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const [a, b] = words
  // พิมพ์เฉยๆ = เปิด ไม่ใช่สลับ: คนพิมพ์เพราะอยากให้ขึ้น ถ้าสลับจะกลายเป็นปิดโดยไม่ตั้งใจ
  if (a === undefined || ON.has(a)) return { kind: 'switch', value: true }
  if (OFF.has(a)) return { kind: 'switch', value: false }
  // มีคำอื่นต่อท้าย เช่น handoff off ของรุ่นเก่า = ไม่ทำอะไร ห้ามล้างแชทของคนที่ตั้งใจจะปิด
  if (HANDOFF.has(a) && (b === undefined || NOW.has(b))) return { kind: 'handoff' }
  if (TEST.has(a)) return { kind: 'test' }
  if (LOOK.has(a)) return { kind: 'help' }
  return { kind: 'unknown', word: words.join(' ') }
}

const FEATURES = [
  '  🔔 เสียง เมื่อ Claude ตอบจบ ถามคำถาม ขออนุญาต หรือคำสั่งล้มเหลว',
  '  📊 แถบ % ที่ขวาล่าง (แชท · 5H · 7D)',
  '  🧹 ส่งต่องาน ขึ้นปุ่มที่ราว 70% · เก็บสรุปเป็นไฟล์เองที่ราว 80%',
]

/** ข้อความหลัง /cv-noti */
export function openedText(before: Settings): string {
  return [
    before.enabled ? '✅ copvang-notify เปิดอยู่แล้ว' : '✅ เปิด copvang-notify แล้ว',
    ...FEATURES,
    'อยากส่งต่องานตอนนี้พิมพ์ /cv-noti handoff · ปิดทั้งมอสพิมพ์ /cv-noti off',
  ].join('\n')
}

/** วิธีใช้พร้อมสถานะ · ไม่เปลี่ยนอะไร */
export function helpText(s: Settings): string {
  return [
    s.enabled ? '🔔 copvang-notify เปิดอยู่' : '🔕 copvang-notify ปิดอยู่',
    '  /cv-noti           เปิดทั้งมอส (เสียง · แถบ % · ส่งต่องาน)',
    '  /cv-noti off       ปิดทั้งมอส',
    '  /cv-noti handoff   สรุปงาน ล้างแชท แล้วเริ่มแชทใหม่ทำต่อทันที',
    '  /cv-noti test      ลองฟังเสียง',
  ].join('\n')
}

// ---------------------------------------------------------------------------
// ไฟล์เสียงมาตรฐานในเครื่อง (ไม่แจกไปกับ Mod)

export const MAC_DIR = '/System/Library/Sounds/'
export const WIN_DIR = 'C:\\Windows\\Media\\'

export type Tone = 'glass' | 'hero' | 'basso'

/** ไฟล์ของแต่ละเสียง: Mac 1 ไฟล์ · Windows ไล่หาไฟล์แรกที่มี */
export const TONES: Record<Tone, { mac: string; win: readonly string[] }> = {
  glass: { mac: 'Glass.aiff', win: ['Windows Notify System Generic.wav', 'chimes.wav', 'notify.wav'] },
  hero: { mac: 'Hero.aiff', win: ['tada.wav', 'Windows Logon.wav'] },
  basso: { mac: 'Basso.aiff', win: ['Windows Background.wav', 'chord.wav', 'Windows Critical Stop.wav'] },
}

/**
 * คำสั่ง PowerShell ที่เล่นไฟล์ WAV ต่อกันจนจบ (System.Media.SoundPlayer มีในทุก Windows)
 * ชื่อไฟล์อยู่ในเครื่องหมาย ' จึงต้องเปลี่ยน ' ในชื่อเป็น ''
 */
export function windowsPlayCommand(paths: readonly string[]): string[] {
  const list = paths.map(p => `'${p.replace(/'/g, "''")}'`).join(',')
  const script = `$ErrorActionPreference='Stop'; foreach ($f in @(${list})) { (New-Object System.Media.SoundPlayer $f).PlaySync() }`
  return ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]
}

/** ลำดับเสียงของแต่ละจังหวะ */
export const SEQUENCE: Record<Part, readonly Tone[]> = {
  done: ['glass', 'glass', 'glass', 'glass', 'hero'],
  ask: ['glass', 'glass', 'glass', 'glass', 'hero'],
  perm: ['glass', 'glass', 'glass', 'glass', 'hero'],
  fail: ['basso'],
}
