// copvang-notify — ส่งต่องานเมื่อแชทใกล้เต็ม (การตัดสินใจล้วนๆ ไม่แตะ $)
//
// ราว 70%  ขึ้นแถบเหนือช่องพิมพ์ ให้กด "ล้างแชท" · ค้างไว้จนกว่าจะกด หรือแอปย่อแชทเอง (ยังไม่สรุป จึงไม่เสียโควตา)
// ราว 80%  เขียนสรุปงานเก็บเป็นไฟล์สำรองเอง แล้วเขียนทับใหม่ทุก 5%
// แอปย่อแชทเองเร็วกว่าปกติในแชทที่เพดานเล็ก (วัดจริง 2026-12-22: เพดาน 200K ย่อที่ 83.5% · 300K ที่ 89% · 400K ที่ 91.8%)
// จึงเลื่อนลงมาให้ถามก่อนแอปย่ออย่างน้อย 5% และเก็บสรุปก่อนแอปย่ออย่างน้อย 10% เสมอ
// ไม่ล้างแชทเองเด็ดขาด: ต้องมีคนกดปุ่มหรือพิมพ์ /cv-noti handoff และต้องมีสรุปอยู่ในมือก่อน

import type { ContextInput } from './usage.ts'

export const WRITE_AT = 80
export const WRITE_EVERY = 5
export const OFFER_AT = 70
/** ถามก่อนแอปย่อแชทเองกี่ % · เก็บสรุปก่อนแอปย่อสองเท่าของค่านี้ */
const MARGIN = 5

export type Marks = { write: number; offer: number }

/** จุดเขียนสรุปและจุดถามของแชทนี้ · ปิดการย่อเองไว้ หรือไม่รู้จุดย่อ = เขียน 80 / ถาม 70 */
export function marksOf(c: ContextInput): Marks {
  const at = c.breakdown?.autoCompactThreshold
  const max = c.breakdown?.rawMaxTokens
  const compactAt = at !== undefined && max !== undefined && max > 0 ? (at / max) * 100 : 100
  const latest = Math.floor(compactAt - MARGIN)
  return { write: Math.min(WRITE_AT, latest - MARGIN), offer: Math.min(OFFER_AT, latest) }
}

/** ถึงเวลาเขียนสรุปหรือยัง · savedAt = % ตอนเขียนครั้งล่าสุด (0 = ยังไม่เคยในแชทนี้) */
export function shouldWrite(percent: number, savedAt: number, marks: Marks): boolean {
  return percent >= marks.write && (savedAt === 0 || percent >= savedAt + WRITE_EVERY)
}

/** ช่องสี่เหลี่ยมที่วิ่งระหว่างสรุป: ขาวเปลี่ยนเป็นดำทีละช่อง เต็มแล้วเริ่มใหม่ · ไม่ใช่ % เพราะไม่มีใครบอกได้ว่าสรุปถึงไหนแล้ว */
export const LOADING_CELLS = 5
export const LOADING_MS = 300
export function loadingText(frame: number): string {
  const lit = (frame % LOADING_CELLS) + 1
  return [...'■'.repeat(lit), ...'□'.repeat(LOADING_CELLS - lit)].join(' ')
}

/** % ลดเกินนี้ = แชทถูกย่อไปแล้ว (แชทเดิมมีแต่โตขึ้น) */
export const isCompacted = (percent: number, before: number): boolean => percent < before - MARGIN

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
ชื่อ และโฟลเดอร์แบบ path เต็ม · ใช้ git อยู่ให้บอกกิ่งด้วย ไม่ได้ใช้ไม่ต้องพูดถึง git
## เป้าหมาย
ผู้ใช้ต้องการอะไร 1-2 บรรทัด
## คำสั่งล่าสุดของผู้ใช้
ยกคำพูดล่าสุดที่ยังทำไม่เสร็จมาตรงๆ ถ้ายาวให้ตัดเฉพาะส่วนที่สั่งงาน
## เสร็จแล้ว
ทำหรือแก้ไฟล์ไหน และตรวจด้วยวิธีไหน · สิ่งที่แค่วางแผน ข้าม หรือยังไม่ได้ตรวจ ห้ามเขียนว่าเสร็จ
## ค้างอยู่
ทำถึงขั้นไหนแล้ว ติดอะไร · งานเบื้องหลังที่ยังรันอยู่ พร้อมคำสั่งและไฟล์ผล · ไม่มีให้เขียนว่าไม่มี
## ขั้นต่อไป
เรียงตามลำดับ · ข้อแรกต้องลงมือได้เลย คือบอกไฟล์ คำสั่ง หรือเรื่องที่ต้องตัดสินใจ · ข้อที่ต้องให้ผู้ใช้อนุมัติ เลือก หรือทำเอง ให้ขึ้นต้นด้วย [รอผู้ใช้] · งานจบหมดแล้วให้เขียนว่า [รอผู้ใช้] รอคำสั่งใหม่
## ตัดสินใจไปแล้ว
เลือกอะไร เพราะอะไร · สิ่งที่ผู้ใช้อนุมัติหรือห้ามไว้
## ห้ามทำซ้ำ
วิธีที่ลองแล้วไม่ได้ผล และสิ่งที่ผู้ใช้ปฏิเสธ
## เปิดอ่านก่อนเริ่ม
ไฟล์บันทึก แผน หรือไฟล์งานที่ต้องใช้ (โค้ด คลิป เสียง ภาพ เอกสาร) พร้อม path · สกิลที่กำลังใช้ · คำสั่งรันและ URL ที่ใช้ดูผล

กติกา: เขียนเฉพาะสถานะล่าสุด ถ้าเรื่องไหนเปลี่ยนใจกลางทางให้เอาอันสุดท้าย · ชี้ไปที่ไฟล์แทนการคัดลอกเนื้อหา · ไม่เกินราว 50 บรรทัด · ห้ามใส่รหัสผ่าน คีย์ หรือค่าลับใดๆ · เนื้อหาใช้ภาษาเดียวกับที่ผู้ใช้คุย · ไม่มีเครื่องมือให้ใช้ ให้ตอบจากสิ่งที่เห็นในแชททันที · ตอบเป็นตัวสรุปอย่างเดียว ไม่ต้องเกริ่นหรือปิดท้าย`

const GIT_HEAD = '## สถานะ git จริงตอนสรุป'
const FILES_HEAD = '## ไฟล์ที่แก้ล่าสุดในโฟลเดอร์งาน'

/** กดปุ่มตอนที่มีไฟล์สรุปอยู่แล้ว: ให้เขียนต่อจากฉบับเดิม · ไม่มีฉบับเดิม = สรุปใหม่ทั้งหมด */
export function handoffPrompt(previous: string | undefined): string {
  // ตัดสถานะที่มอสแนบไว้ท้ายไฟล์ออก เพราะเก่าแล้วและจะแนบของใหม่ให้เอง
  const body = previous?.split(`\n${GIT_HEAD}`)[0]!.split(`\n${FILES_HEAD}`)[0]!.trim()
  if (!body) return HANDOFF_PROMPT
  return `${HANDOFF_PROMPT}

ด้านล่างคือสรุปฉบับก่อนของแชทนี้ เขียนไว้ก่อนหน้านี้ จึงอาจไม่ทันเรื่องล่าสุด ให้เขียนฉบับใหม่เต็มฉบับ โดยเก็บเรื่องที่ยังจริงไว้ เพิ่มสิ่งที่เกิดหลังจากนั้น และแก้ข้อที่เปลี่ยนไปแล้ว ถ้าขัดกับแชทให้ยึดแชท

<สรุปฉบับก่อน>
${body}
</สรุปฉบับก่อน>`
}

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
    `\n\n${GIT_HEAD}`,
    ...lines.slice(0, GIT_LINES),
    ...(more > 0 ? [`… อีก ${more} ไฟล์`] : []),
    ...(log.trim() ? ['commit ล่าสุด:', log.trim()] : []),
  ].join('\n')
}

/** ไฟล์ในโฟลเดอร์งาน · path นับจากโฟลเดอร์งาน */
export type WorkFile = { path: string; size: number; mtimeMs: number }

const FILE_LINES = 20

/**
 * โฟลเดอร์ที่ไม่ต้องเข้าไปดู: ซ่อนอยู่ · ของที่โปรแกรมสร้างเอง ·
 * โฟลเดอร์ที่ Mac แสดงเป็นไฟล์เดียว เช่น คลัง Final Cut (.fcpbundle) ข้างในมีไฟล์ย่อยหลักพัน
 */
export const isSkipped = (name: string): boolean =>
  name.startsWith('.') || /^(node_modules|__pycache__|venv)$/.test(name) || /\.(\w*bundle|\w*library|app)$/i.test(name)

function sizeText(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB'] as const
  let n = bytes
  let i = 0
  for (; n >= 1024 && i < units.length - 1; i++) n /= 1024
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`
}

function agoText(ms: number): string {
  const min = Math.floor(Math.max(0, ms) / 60_000)
  if (min < 1) return 'เมื่อครู่'
  if (min < 60) return `${min} นาทีก่อน`
  return min < 1440 ? `${Math.floor(min / 60)} ชั่วโมงก่อน` : `${Math.floor(min / 1440)} วันก่อน`
}

/** โฟลเดอร์ที่ไม่มี git: แนบไฟล์ที่เพิ่งแก้ล่าสุดแทน · ไม่มีไฟล์ = ว่าง */
export function filesSection(files: readonly WorkFile[], now: number): string {
  if (files.length === 0) return ''
  const latest = [...files].sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, FILE_LINES)
  return [
    `\n\n${FILES_HEAD} (ดูจากเครื่องจริงตอนสรุป ใหม่สุดอยู่บน)`,
    ...latest.map(f => `- ${f.path} · ${sizeText(f.size)} · ${agoText(now - f.mtimeMs)}`),
  ].join('\n')
}

/** ข้อความแรกของแชทใหม่ */
export function firstMessage(summary: string, path: string | undefined): string {
  return [
    `สรุปส่งต่อจากแชทก่อนหน้า (ผู้ใช้สั่งล้างแชท)${path ? ` · ไฟล์เก็บไว้ที่ ${path}` : ''}`,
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
