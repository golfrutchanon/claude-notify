// copvang-notify — ส่งต่องานเมื่อแชทใกล้เต็ม (การตัดสินใจล้วนๆ ไม่แตะ $)
//
// ราว 80%  เขียนสรุปงานเก็บเป็นไฟล์เงียบๆ แล้วเขียนทับใหม่ทุก 5%
// ราว 90%  ขึ้นแถบเหนือช่องพิมพ์ ให้เลือก "เคลียร์แล้วทำต่อ" หรือ "คุยต่อ"
// แอปย่อแชทเองก่อนถึง 90% ในแชทที่เพดานเล็ก (วัดจริง 2026-12-22: เพดาน 200K ย่อที่ 83.5% · 300K ที่ 89% · 400K ที่ 91.8%)
// จึงเลื่อนทั้งสองจุดลงมาให้ถามก่อนแอปย่ออย่างน้อย 5% เสมอ
// ไม่เคลียร์เองเด็ดขาด: ต้องมีคนกดปุ่ม และต้องมีสรุปอยู่ในมือก่อน

import type { ContextInput } from './usage.ts'

export const WRITE_AT = 80
export const WRITE_EVERY = 5
export const OFFER_AT = 90
/** ถามก่อนแอปย่อแชทเองกี่ % และเขียนสรุปก่อนถามกี่ % */
const MARGIN = 5

export type Marks = { write: number; offer: number }

/** จุดเขียนสรุปและจุดถามของแชทนี้ · ปิดการย่อเองไว้ หรือไม่รู้จุดย่อ = 80 / 90 */
export function marksOf(c: ContextInput): Marks {
  const at = c.breakdown?.autoCompactThreshold
  const max = c.breakdown?.rawMaxTokens
  const compactAt = at !== undefined && max !== undefined && max > 0 ? (at / max) * 100 : 100
  const offer = Math.min(OFFER_AT, Math.floor(compactAt - MARGIN))
  return { write: Math.min(WRITE_AT, offer - MARGIN), offer }
}

/** ถึงเวลาเขียนสรุปหรือยัง · savedAt = % ตอนเขียนครั้งล่าสุด (0 = ยังไม่เคยในแชทนี้) */
export function shouldWrite(percent: number, savedAt: number, marks: Marks): boolean {
  return percent >= marks.write && (savedAt === 0 || percent >= savedAt + WRITE_EVERY)
}

/** ถึงเวลาถามว่าจะเคลียร์ไหม · snoozedAt = % ตอนกด "คุยต่อ" (0 = ยังไม่เคยกด) */
export function shouldOffer(percent: number, snoozedAt: number, marks: Marks): boolean {
  return percent >= marks.offer && (snoozedAt === 0 || percent >= snoozedAt + WRITE_EVERY)
}

/** หัวข้อที่ขาดไม่ได้: ไม่มีสองข้อนี้ แชทใหม่ไม่รู้ว่าต้องทำอะไรต่อ */
const REQUIRED = ['ค้างอยู่', 'ขั้นต่อไป'] as const
export const isComplete = (summary: string): boolean => REQUIRED.every(h => summary.includes(h))

/**
 * คำสั่งที่ให้ Claude เขียนสรุป (ทำนอกแชท ไม่มีเครื่องมือ ไม่ขึ้นเป็นข้อความในแชท)
 * แนวคิดจาก handoff ของมอส effortless: ขั้นต่อไปข้อแรกลงมือได้เลย · แยกงานที่รอผู้ใช้ · ชี้ไฟล์แทนการคัดลอก
 */
export const HANDOFF_PROMPT = `เขียนสรุปส่งต่องานจากแชทนี้ ให้ Claude ในแชทใหม่ที่ไม่เห็นอะไรเลยทำงานต่อได้ทันที

ใช้หัวข้อตามนี้ทุกตัวอักษร เรียงตามนี้:
## โปรเจกต์
ชื่อ โฟลเดอร์แบบ path เต็ม และกิ่ง git
## เป้าหมาย
ผู้ใช้ต้องการอะไร 1-2 บรรทัด
## คำสั่งล่าสุดของผู้ใช้
ยกคำพูดล่าสุดที่ยังทำไม่เสร็จมาตรงๆ ถ้ายาวให้ตัดเฉพาะส่วนที่สั่งงาน
## เสร็จแล้ว
แก้ไฟล์ไหน และตรวจด้วยวิธีไหน · สิ่งที่แค่วางแผน ข้าม หรือยังไม่ได้ตรวจ ห้ามเขียนว่าเสร็จ
## ค้างอยู่
ทำถึงขั้นไหนแล้ว ติดอะไร · งานเบื้องหลังที่ยังรันอยู่ พร้อมคำสั่งและไฟล์ผล · ไม่มีให้เขียนว่าไม่มี
## ขั้นต่อไป
เรียงตามลำดับ · ข้อแรกต้องลงมือได้เลย คือบอกไฟล์ คำสั่ง หรือเรื่องที่ต้องตัดสินใจ · ข้อที่ต้องให้ผู้ใช้อนุมัติ เลือก หรือทำเอง ให้ขึ้นต้นด้วย [รอผู้ใช้] · งานจบหมดแล้วให้เขียนว่า [รอผู้ใช้] รอคำสั่งใหม่
## ตัดสินใจไปแล้ว
เลือกอะไร เพราะอะไร · สิ่งที่ผู้ใช้อนุมัติหรือห้ามไว้
## ห้ามทำซ้ำ
วิธีที่ลองแล้วไม่ได้ผล และสิ่งที่ผู้ใช้ปฏิเสธ
## เปิดอ่านก่อนเริ่ม
ไฟล์บันทึก สเปก แผน หรือไฟล์โค้ดที่ต้องใช้ พร้อม path · สกิลที่กำลังใช้ · คำสั่งรันและ URL ที่ใช้ดูผล

กติกา: เขียนเฉพาะสถานะล่าสุด ถ้าเรื่องไหนเปลี่ยนใจกลางทางให้เอาอันสุดท้าย · ชี้ไปที่ไฟล์แทนการคัดลอกเนื้อหา · ไม่เกินราว 50 บรรทัด · ห้ามใส่รหัสผ่าน คีย์ หรือค่าลับใดๆ · เนื้อหาใช้ภาษาเดียวกับที่ผู้ใช้คุย · ไม่มีเครื่องมือให้ใช้ ให้ตอบจากสิ่งที่เห็นในแชททันที · ตอบเป็นตัวสรุปอย่างเดียว ไม่ต้องเกริ่นหรือปิดท้าย`

/** อ่านอย่างเดียว ไม่แก้อะไรใน repo */
export const GIT_COMMANDS = [
  ['--no-optional-locks', 'status', '--short', '--branch'],
  ['log', '-5', '--oneline'],
] as const

const GIT_LINES = 30

/** สถานะ git จริงต่อท้ายสรุป · ไม่มีข้อมูล = ว่าง */
export function gitSection(status: string, log: string): string {
  const lines = status.trimEnd().split('\n').filter(Boolean)
  if (lines.length === 0) return ''
  const more = lines.length - GIT_LINES
  return [
    '\n\n## สถานะ git จริงตอนสรุป',
    ...lines.slice(0, GIT_LINES),
    ...(more > 0 ? [`… อีก ${more} ไฟล์`] : []),
    ...(log.trim() ? ['commit ล่าสุด:', log.trim()] : []),
  ].join('\n')
}

/** ข้อความแรกของแชทใหม่ */
export function firstMessage(summary: string, path: string | undefined): string {
  return [
    `สรุปส่งต่อจากแชทก่อนหน้า (ผู้ใช้กดปุ่มเคลียร์แล้วทำต่อ)${path ? ` · ไฟล์เก็บไว้ที่ ${path}` : ''}`,
    summary.trim(),
    'เปิดไฟล์ในหัวข้อ "เปิดอ่านก่อนเริ่ม" แล้วทำต่อจาก "ขั้นต่อไป" ข้อแรกได้เลย · ข้อที่ขึ้นต้นด้วย [รอผู้ใช้] ให้ถามแล้วรอ ห้ามทำเอง · สรุปอาจเก่ากว่าไฟล์จริง ตรวจก่อนแก้ · อย่าถามซ้ำเรื่องที่ตัดสินใจไปแล้ว',
  ].join('\n\n')
}

/** ที่เก็บไฟล์สรุป: โฟลเดอร์กลางของเครื่อง ไม่อยู่ในโปรเจกต์ จึงไม่ปนใน git · แชทละ 1 ไฟล์ */
export function handoffPath(home: string, root: string, sessionId: string): string {
  const sep = home.includes('\\') ? '\\' : '/'
  const project = (root.split(/[\\/]/).filter(Boolean).at(-1) ?? 'chat').replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
  return [home, '.claude', 'handoffs', `${project}-${sessionId.slice(0, 8)}.md`].join(sep)
}
