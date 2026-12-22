// copvang-notify — แถบ usage ที่แถบล่างของแอป (การคำนวณล้วนๆ ไม่แตะ $)
//
// ตัวอย่างที่ได้ (ช่องขวาล่าง ข้างชื่อโมเดล บรรทัดเดียว):
//   แชท━━━47%  5H━━━10% 2ชม  7D━━━41% 2วัน 3ชม
// ชื่อสั้นและไม่เว้นวรรคระหว่างชื่อ แถบ และ % เพื่อให้พอดีช่อง (เจ้าของเลือก 2026-12-22: 7D · เวลาเป็นเลข+ว / เลข+ชม.)
// ช่องนี้กว้างได้ราว 420px เกินแล้วแอปตัดท้ายเป็น … จึงเขียนสั้น (เจ้าของเลือก: แถบครบ เวลาบอกหน่วยใหญ่สุดหน่วยเดียว)
// ช่องนี้วาดได้แค่ตัวหนังสือ (ลองแล้ว: Svg และกล่องสีไม่ขึ้น) จึงวาดแถบด้วยตัวอักษร ━
// ส่วนที่ใช้ไปเป็นสีฟ้า ที่เหลือสีเทา · ถึง 75% สีส้ม · ถึง 90% สีแดง (เกณฑ์เดียวกับวง usage ของแอป)

export const CELLS = 3
export const BAR = '━'
/** ใช้ไปถึงเท่านี้เปลี่ยนเป็นสีแดง */
export const CRITICAL_AT = 90
/** ใช้ไปถึงเท่านี้เปลี่ยนเป็นสีส้ม · 75/90 มาจากโค้ดของแอป Claude (ตรวจ 2026-12-22) */
export const WARNING_AT = 75
export const COLOR = { normal: '#3b82f6', warning: '#d97706', critical: '#dc2626', rest: '#d4d4d4' } as const
export type Level = 'normal' | 'warning' | 'critical'

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type UsageInput = { contextPercent?: number; rateLimits: readonly Limit[] }
export type ContextInput = { tokens?: number; window: number; percent?: number; breakdown?: { rawMaxTokens?: number; totalTokens?: number; autoCompactThreshold?: number } }

/** หนึ่งช่องบนแถบ: ชื่อ · % ปัดแล้ว · ช่องที่ทึบ · เวลาก่อนรีเซ็ต */
export type Meter = { name: string; percent: number; lit: number; level: Level; reset?: string }

/**
 * % ของแชทให้ตรงกับแอป: เทียบกับจุดที่แอปจะย่อแชท (rawMaxTokens) แบบเดียวกับมอส Skin
 * หลังย่อหรือเคลียร์แชท แอปยังไม่มีจำนวนจริงจนกว่า Claude จะตอบครั้งถัดไป ใช้ค่าประมาณ (totalTokens) ไปก่อน
 * ไม่รู้จุดนั้น ใช้ % ที่แอปส่งมา
 */
export function contextPercent(c: ContextInput): number | undefined {
  const at = c.breakdown?.rawMaxTokens
  const tokens = c.tokens ?? c.breakdown?.totalTokens
  if (tokens !== undefined && at !== undefined && at > 0) return Math.min(100, (tokens / at) * 100)
  return c.percent
}

/** ระดับสีจาก % ที่ปัดแล้ว ให้ตรงกับตัวเลขที่เห็น */
export function levelOf(percent: number): Level {
  const p = Math.round(percent)
  return p >= CRITICAL_AT ? 'critical' : p >= WARNING_AT ? 'warning' : 'normal'
}

/** จำนวนช่องที่ทึบ ปัดตามจริง (0% = ว่างหมด · 100% ขึ้นไป = เต็ม) */
export function litCells(percent: number): number {
  const p = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0))
  return Math.round((p / 100) * CELLS)
}

/** เวลาก่อนรีเซ็ต: 2วัน 3ชม · 2วัน (ไม่มีชั่วโมงเหลือก็ตัด 0ชม ออก) · 5ชม · 42น · <1น */
export function countdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'กำลังรีเซ็ต'
  const totalMin = Math.floor(ms / 60_000)
  if (totalMin < 1) return '<1น'
  const days = Math.floor(totalMin / 1440)
  const hours = Math.floor((totalMin % 1440) / 60)
  if (days > 0) return hours > 0 ? `${days}วัน ${hours}ชม` : `${days}วัน`
  if (hours > 0) return `${hours}ชม`
  return `${totalMin}น`
}

/** เวลาแบบเต็มของช่องสุดท้าย: 1วัน 23ชั่วโมง 32นาที - รีเซ็ตรอบสัปดาห์ */
export function longCountdown(ms: number, kind: string): string {
  if (!Number.isFinite(ms) || ms < 60_000) return countdown(ms)
  const totalMin = Math.floor(ms / 60_000)
  const days = Math.floor(totalMin / 1440)
  const hours = Math.floor((totalMin % 1440) / 60)
  const mins = totalMin % 60
  const time = [days && `${days}วัน`, hours && `${hours}ชั่วโมง`, mins && `${mins}นาที`].filter(Boolean).join(' ')
  const name = limitName(kind)
  return `${time} - รีเซ็ต${name === '7D' ? 'รอบสัปดาห์' : name === '5H' ? 'รอบ 5 ชั่วโมง' : name}`
}

/** ชื่อของแต่ละช่วงโควตา · ชนิดที่ไม่รู้จักใช้ชื่อเดิม */
export function limitName(kind: string): string {
  const k = kind.toLowerCase()
  if (k.includes('five') || k.includes('5h') || k.includes('5_h')) return '5H'
  if (k.includes('seven') || k.includes('7d') || k.includes('week')) return '7D'
  if (k.includes('spend')) return 'วงเงิน'
  return kind.replace(/_/g, ' ')
}

/** 5H มาก่อน 7D แล้วตามด้วยแบบอื่น */
const ORDER = (kind: string): number => {
  const n = limitName(kind)
  return n === '5H' ? 0 : n === '7D' ? 1 : 2
}

function meter(name: string, percent: number, reset?: string): Meter {
  return {
    name,
    percent: Math.round(percent),
    lit: litCells(percent),
    level: levelOf(percent),
    ...(reset === undefined ? {} : { reset }),
  }
}

/** ช่องทั้งหมดที่จะแสดง เรียง แชท → 5H → 7D · ไม่มีอะไร = [] */
export function meters(u: UsageInput, now: number): Meter[] {
  const out: Meter[] = []
  if (typeof u.contextPercent === 'number' && Number.isFinite(u.contextPercent)) {
    out.push(meter('แชท', u.contextPercent))
  }
  const limits = u.rateLimits
    .filter(l => Number.isFinite(l.percentUsed))
    .sort((a, b) => ORDER(a.kind) - ORDER(b.kind))
  // ช่องสุดท้ายใช้เวลาแบบเต็ม: แอปตัดท้ายเป็น … และกล่องตอนชี้เมาส์โชว์ข้อความทั้งช่อง จึงห้ามใส่ข้อมูลซ้ำ
  for (const [i, l] of limits.entries()) {
    const text = (ms: number) => (i === limits.length - 1 ? longCountdown(ms, l.kind) : countdown(ms))
    const at = l.resetsAt === undefined ? NaN : Date.parse(l.resetsAt)
    out.push(meter(limitName(l.kind), l.percentUsed, Number.isNaN(at) ? undefined : text(at - now)))
  }
  return out
}

/** ข้อความเดียวกับแถบ ใช้ในเทสต์ และเป็นคำอ่านให้โปรแกรมอ่านหน้าจอ */
export function usageLine(list: readonly Meter[]): string | undefined {
  if (list.length === 0) return undefined
  return list.map(m => `${m.name} ${m.percent}%${m.reset ? ` ${m.reset}` : ''}`).join(' · ')
}
