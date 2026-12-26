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

/** enabled = สวิตช์ใหญ่ของเสียง · bar = แถบ usage ที่แถบล่าง · handoff = ส่งต่องานเมื่อแชทใกล้เต็ม (สองตัวหลังแยกจากเสียง) */
export type Settings = { enabled: boolean; parts: Record<Part, boolean>; bar: boolean; handoff: boolean }

export const DEFAULTS: Settings = {
  enabled: true,
  parts: { done: true, ask: true, perm: true, fail: true },
  bar: true,
  handoff: true,
}

/** อ่านค่าที่เก็บไว้ (อาจมาจากเวอร์ชันเก่าหรือเสีย) ให้เป็นค่าตั้งที่ใช้ได้เสมอ */
export function settingsOf(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { enabled?: unknown; parts?: unknown; bar?: unknown; handoff?: unknown }
  const p = (r.parts && typeof r.parts === 'object' ? r.parts : {}) as Record<string, unknown>
  const parts = { ...DEFAULTS.parts }
  for (const k of PARTS) if (typeof p[k] === 'boolean') parts[k] = p[k] as boolean
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : DEFAULTS.enabled,
    parts,
    bar: typeof r.bar === 'boolean' ? r.bar : DEFAULTS.bar,
    handoff: typeof r.handoff === 'boolean' ? r.handoff : DEFAULTS.handoff,
  }
}

export const isOn = (s: Settings, part: Part): boolean => s.enabled && s.parts[part]

// ---------------------------------------------------------------------------
// คำสั่ง /cv-noti

const ALIAS: Record<string, Part> = {
  done: 'done', stop: 'done', end: 'done', finish: 'done', จบ: 'done', ตอบจบ: 'done', เสร็จ: 'done',
  ask: 'ask', question: 'ask', ถาม: 'ask', คำถาม: 'ask',
  perm: 'perm', permission: 'perm', allow: 'perm', อนุญาต: 'perm', ขออนุญาต: 'perm',
  fail: 'fail', error: 'fail', ล้มเหลว: 'fail', พัง: 'fail', ผิดพลาด: 'fail',
}
const BAR_WORDS = new Set(['bar', 'usage', 'limit', 'แถบ', 'โควตา', 'ยูสเสจ'])
const HANDOFF_WORDS = new Set(['handoff', 'ส่งต่อ', 'ส่งต่องาน'])
const NOW = new Set(['now', 'เลย', 'เดี๋ยวนี้'])
const ON = new Set(['on', 'เปิด', '1', 'true', 'yes'])
const OFF = new Set(['off', 'ปิด', '0', 'false', 'no'])

export type Command =
  | { kind: 'all'; value: boolean }
  | { kind: 'test' }
  | { kind: 'status' }
  | { kind: 'help' }
  | { kind: 'part'; part: Part; value?: boolean }
  | { kind: 'bar'; value?: boolean }
  | { kind: 'handoff'; value?: boolean }
  | { kind: 'handoffNow' }
  | { kind: 'unknown'; word: string }

export function parseCommand(args: string): Command {
  const words = args.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const [a, b] = words
  // พิมพ์เฉยๆ = เปิด ไม่ใช่สลับ: คนพิมพ์เพราะอยากให้ขึ้น ถ้าสลับจะกลายเป็นปิดโดยไม่ตั้งใจ
  if (a === undefined || ON.has(a)) return { kind: 'all', value: true }
  if (OFF.has(a)) return { kind: 'all', value: false }
  if (a === 'test' || a === 'ทดสอบ' || a === 'ลอง' || a === 'ฟัง') return { kind: 'test' }
  if (a === 'status' || a === 'สถานะ' || a === 'list') return { kind: 'status' }
  if (a === 'help' || a === 'ช่วย' || a === 'วิธีใช้' || a === '?') return { kind: 'help' }
  if (BAR_WORDS.has(a)) {
    if (b !== undefined && ON.has(b)) return { kind: 'bar', value: true }
    if (b !== undefined && OFF.has(b)) return { kind: 'bar', value: false }
    return { kind: 'bar' }
  }
  if (HANDOFF_WORDS.has(a)) {
    if (b !== undefined && NOW.has(b)) return { kind: 'handoffNow' }
    if (b !== undefined && ON.has(b)) return { kind: 'handoff', value: true }
    if (b !== undefined && OFF.has(b)) return { kind: 'handoff', value: false }
    return { kind: 'handoff' }
  }
  const part = ALIAS[a]
  if (!part) return { kind: 'unknown', word: a }
  if (b !== undefined && ON.has(b)) return { kind: 'part', part, value: true }
  if (b !== undefined && OFF.has(b)) return { kind: 'part', part, value: false }
  return { kind: 'part', part }
}

/** ใช้คำสั่งกับค่าตั้ง ได้ค่าตั้งใหม่ (ไม่แก้ของเดิม) · ปิดได้เฉพาะเมื่อพิมพ์ off ไม่มีคำสั่งไหนสลับเปิด-ปิด */
export function apply(s: Settings, c: Command): Settings {
  if (c.kind === 'all') {
    // จังหวะที่ปิดไว้เองคงเดิม · ปิดครบทุกจังหวะ = เปิดแล้วก็ยังเงียบ จึงเปิดคืนให้
    const parts = c.value && !PARTS.some(p => s.parts[p]) ? { ...DEFAULTS.parts } : s.parts
    return { enabled: c.value, parts, bar: c.value, handoff: c.value }
  }
  if (c.kind === 'part') {
    const value = c.value ?? true
    // เปิดจังหวะใดจังหวะหนึ่ง = ตั้งใจอยากได้ยิน จึงเปิดสวิตช์ใหญ่ให้ด้วย
    return { ...s, enabled: value ? true : s.enabled, parts: { ...s.parts, [c.part]: value } }
  }
  if (c.kind === 'bar') return { ...s, bar: c.value ?? true }
  if (c.kind === 'handoff') return { ...s, handoff: c.value ?? true }
  return s
}

/** ข้อความหลัง /cv-noti (เปิดทั้ง Mod) : บอกว่าเพิ่งเปิดอะไร แล้วต่อด้วยสถานะ */
export function openedText(before: Settings, after: Settings): string {
  const opened = [
    !before.enabled || !PARTS.some(p => before.parts[p]) ? 'เสียง' : '',
    before.bar ? '' : 'แถบ %',
    before.handoff ? '' : 'ส่งต่องาน',
  ].filter(Boolean)
  const head = opened.length > 0 ? `✅ เปิด copvang-notify แล้ว (${opened.join(' · ')})` : '✅ copvang-notify เปิดอยู่แล้ว'
  return `${head} · ปิดพิมพ์ /cv-noti off\n${statusText(after)}`
}

export function statusText(s: Settings): string {
  const head = s.enabled ? '🔔 เสียงแจ้งเตือน: เปิด' : '🔕 เสียงแจ้งเตือน: ปิดทั้งหมด (พิมพ์ /cv-noti เพื่อเปิด)'
  const rows = PARTS.map(p => `  ${s.parts[p] ? '✅' : '⬜'} ${p.padEnd(7)} ${LABEL[p]} — ${SOUND_NAME[p]}`)
  const bar = `${s.bar ? '✅' : '⬜'} แถบ usage ที่แถบล่าง (แชท · 5H · 7D) — ${s.bar ? 'ปิด: /cv-noti bar off' : 'เปิด: /cv-noti bar on'}`
  const handoff = `${s.handoff ? '✅' : '⬜'} ส่งต่องานเมื่อแชทใกล้เต็ม (ขึ้นปุ่มล้างแชทที่ราว 70% · เก็บสรุปเป็นไฟล์เองที่ราว 80%) — ${s.handoff ? 'ปิด: /cv-noti handoff off' : 'เปิด: /cv-noti handoff on'}`
  return [head, ...rows, bar, handoff].join('\n')
}

export const HELP = [
  '🔔 copvang-notify — วิธีใช้',
  '  /cv-noti              เปิดทุกอย่าง (เสียง · แถบ % · ส่งต่องาน) แล้วบอกสถานะ',
  '  /cv-noti off          ปิดทุกอย่าง',
  '  /cv-noti test         ลองฟังทุกเสียง',
  '  /cv-noti status       ดูสถานะอย่างเดียว ไม่เปลี่ยนอะไร',
  '  /cv-noti <จังหวะ> on|off   เปิด-ปิดทีละจังหวะ เช่น /cv-noti fail off · /cv-noti done on',
  `  จังหวะ: ${PARTS.join(' · ')}`,
  '  /cv-noti bar on|off   เปิด-ปิดแถบ usage (แชท · 5H · 7D) ที่แถบล่าง',
  '  /cv-noti handoff on|off   เปิด-ปิดส่งต่องานเมื่อแชทใกล้เต็ม',
  '  /cv-noti handoff now   สรุปงานตอนนี้ แล้วขึ้นปุ่มล้างแชท',
].join('\n')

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
