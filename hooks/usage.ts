// copvang-notify — แถบ usage ที่แถบล่างของแอป (การคำนวณล้วนๆ ไม่แตะ $)
//
// ตัวอย่างที่ได้:
//   แชท ▰▰▰▰▱▱▱▱ 47% · 5 ชม. ▰▱▱▱▱▱▱▱ 10% (อีก 5ชม.10น.) · สัปดาห์ ▰▰▰▱▱▱▱▱ 41% (อีก 3วัน23ชม.)
// แถบล่างรับแค่ตัวหนังสือ จึงวาดแถบด้วยตัวอักษร ▰ ▱ แทนวงกลมของแอป

export const CELLS = 8
const FULL = '▰'
const EMPTY = '▱'
/** ใช้ไปถึงเท่านี้ขึ้น ⚠️ หน้าชื่อ */
export const WARN_AT = 90

export type Limit = { kind: string; percentUsed: number; resetsAt?: string }
export type UsageInput = { contextPercent?: number; rateLimits: readonly Limit[] }

/** แถบตัวอักษร 8 ช่อง ปัดเศษตามจริง (0% = ว่างหมด · 100% ขึ้นไป = เต็ม) */
export function bar(percent: number): string {
  const p = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0))
  const full = Math.round((p / 100) * CELLS)
  return FULL.repeat(full) + EMPTY.repeat(CELLS - full)
}

/** เวลาที่เหลือก่อนรีเซ็ต แบบสั้น: 3วัน23ชม. · 5ชม.10น. · 42น. · <1น. */
export function countdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return 'กำลังรีเซ็ต'
  const totalMin = Math.floor(ms / 60_000)
  if (totalMin < 1) return '<1น.'
  const days = Math.floor(totalMin / 1440)
  const hours = Math.floor((totalMin % 1440) / 60)
  const mins = totalMin % 60
  if (days > 0) return `${days}วัน${hours}ชม.`
  if (hours > 0) return `${hours}ชม.${mins}น.`
  return `${mins}น.`
}

/** ชื่อของแต่ละช่วงโควตา · ชนิดที่ไม่รู้จักใช้ชื่อเดิม */
export function limitName(kind: string): string {
  const k = kind.toLowerCase()
  if (k.includes('five') || k.includes('5h') || k.includes('5_h')) return '5 ชม.'
  if (k.includes('seven') || k.includes('7d') || k.includes('week')) return 'สัปดาห์'
  if (k.includes('spend')) return 'วงเงิน'
  return kind.replace(/_/g, ' ')
}

/** 5 ชม. มาก่อนสัปดาห์ แล้วตามด้วยแบบอื่น */
const ORDER = (kind: string): number => {
  const n = limitName(kind)
  return n === '5 ชม.' ? 0 : n === 'สัปดาห์' ? 1 : 2
}

function item(name: string, percent: number, extra = ''): string {
  const shown = Math.round(percent)
  const warn = percent >= WARN_AT ? '⚠️' : ''
  return `${warn}${name} ${bar(percent)} ${shown}%${extra}`
}

/** ข้อความทั้งบรรทัด · ไม่มีอะไรให้แสดง = undefined (ล้างแถบ) */
export function usageLine(u: UsageInput, now: number, showContext = true): string | undefined {
  const parts: string[] = []
  if (showContext && typeof u.contextPercent === 'number' && Number.isFinite(u.contextPercent)) {
    parts.push(item('แชท', u.contextPercent))
  }
  const limits = [...u.rateLimits].sort((a, b) => ORDER(a.kind) - ORDER(b.kind))
  for (const l of limits) {
    if (!Number.isFinite(l.percentUsed)) continue
    const at = l.resetsAt === undefined ? NaN : Date.parse(l.resetsAt)
    const left = Number.isNaN(at) ? '' : ` (อีก ${countdown(at - now)})`
    parts.push(item(limitName(l.kind), l.percentUsed, left))
  }
  return parts.length > 0 ? parts.join(' · ') : undefined
}
