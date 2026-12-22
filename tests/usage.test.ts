import { describe, expect, mock, test } from 'claude-code/testing'

import { DEFAULTS, apply, parseCommand, settingsOf } from '../hooks/logic.ts'
import { contextPercent, countdown, limitName, litCells, meters, usageLine } from '../hooks/usage.ts'

const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 100 } }
const HOUR = 3_600_000
const NOW = Date.parse('2026-12-21T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
// ข้อมูลจำลอง: ใช้แค่ rawMaxTokens (จุดที่แอปย่อแชท)
const BREAKDOWN = { rawMaxTokens: 200_000 } as never
const FOOTER = { plugin: 'copvang-notify', component: 'SessionMode', props: { modes: [] } } as const

describe('usage line', () => {
  test('แถบ 6 ช่องปัดตามจริง และไม่ล้นขอบ', async () => {
    expect(litCells(0)).toBe(0)
    expect(litCells(10)).toBe(1)
    expect(litCells(47)).toBe(3)
    expect(litCells(100)).toBe(6)
    expect(litCells(130)).toBe(6)
    expect(litCells(-5)).toBe(0)
    expect(litCells(NaN)).toBe(0)
  })

  test('เวลาก่อนรีเซ็ต ไม่มีคำว่า "อีก"', async () => {
    expect(countdown(5 * HOUR + 10 * 60_000 + 59_000)).toBe('5 ชม. 10 น.')
    expect(countdown((2 * 24 + 1) * HOUR + 5 * 60_000)).toBe('2 วัน 1 ชม.')
    expect(countdown(42 * 60_000)).toBe('42 น.')
    expect(countdown(30_000)).toBe('<1 น.')
    expect(countdown(0)).toBe('กำลังรีเซ็ต')
    expect(countdown(-1)).toBe('กำลังรีเซ็ต')
  })

  test('ชื่อช่วงโควตา', async () => {
    expect(limitName('five_hour')).toBe('5 ชม.')
    expect(limitName('seven_day')).toBe('สัปดาห์')
    expect(limitName('spend_limit')).toBe('วงเงิน')
    expect(limitName('seven_day_opus')).toBe('สัปดาห์')
    expect(limitName('other_thing')).toBe('other thing')
  })

  test('% แชทเทียบจุดที่แอปย่อแชท แบบเดียวกับแอป', async () => {
    expect(contextPercent({ tokens: 94_000, window: 1_000_000, percent: 9, breakdown: { rawMaxTokens: 200_000 } })).toBe(47)
    expect(contextPercent({ tokens: 94_000, window: 200_000, percent: 47 })).toBe(47)
    expect(contextPercent({ window: 200_000 })).toBeUndefined()
  })

  test('ชื่อนำหน้า % · แชทก่อน 5 ชม. ก่อนสัปดาห์ · 90% ขึ้นไปเป็นสีแดง · ไม่มีข้อมูล = ว่าง', async () => {
    const list = meters({
      contextPercent: 47,
      rateLimits: [
        { kind: 'seven_day', percentUsed: 92, resetsAt: iso(NOW + (2 * 24 + 1) * HOUR) },
        { kind: 'five_hour', percentUsed: 10.4, resetsAt: iso(NOW + 5 * HOUR + 10 * 60_000) },
      ],
    }, NOW)
    expect(usageLine(list)).toBe('แชท 47% · 5 ชม. 10% 5 ชม. 10 น. · สัปดาห์ 92% 2 วัน 1 ชม.')
    expect(list.map(m => m.warn)).toEqual([false, false, true])
    expect(list[0]).toEqual({ name: 'แชท', percent: 47, lit: 3, warn: false })
    expect(usageLine(meters({ rateLimits: [] }, NOW))).toBeUndefined()
  })

  test('คำสั่ง /notify bar และค่าที่เก็บจากเวอร์ชันเก่า', async () => {
    expect(parseCommand('bar')).toEqual({ kind: 'bar' })
    expect(parseCommand('bar off')).toEqual({ kind: 'bar', value: false })
    expect(parseCommand('แถบ เปิด')).toEqual({ kind: 'bar', value: true })
    expect(apply(DEFAULTS, { kind: 'bar' }).bar).toBe(false)
    // ปิดแถบไม่แตะเสียง
    expect(apply(DEFAULTS, { kind: 'bar', value: false }).enabled).toBe(true)
    // ค่าที่เก็บจาก v0.2.0 ไม่มี bar → เปิดไว้
    expect(settingsOf({ enabled: false, parts: {} }).bar).toBe(true)
    expect(settingsOf({ bar: false }).bar).toBe(false)
  })
})

describe('usage bar in the footer', () => {
  for (const surface of ['terminal', 'desktop'] as const) {
    test(`${surface}: วาดในช่องขวาล่างบรรทัดเดียว ขยับตามตัวเลข เวลาเดินทุกนาที และ /notify bar ปิด-เปิดได้`, async ($, on) => {
      const clock = mock.clock(on, { now: NOW })
      mock.store(on, {})
      let fiveHour = { kind: 'five_hour', percentUsed: 10, resetsAt: iso(NOW + 2 * HOUR) }
      const week = { kind: 'seven_day', percentUsed: 41, resetsAt: iso(NOW + 4 * 24 * HOUR) }
      const status: (string | undefined)[] = []
      on('fs.exists', () => ({ value: false }))
      on('session.start', ($, e) => ({ cwd: e.cwd }))
      on('command.register', ($, e) => ({ value: { command: e.name } }))
      on('ui.status', ($, e) => { status.push(e.text); return { value: undefined } })
      on('session.usage', () => ({
        value: {
          startedAt: NOW,
          context: { tokens: 94_000, window: 1_000_000, percent: 9, breakdown: BREAKDOWN },
          rateLimits: [fiveHour, week],
        },
      }))
      on('session.measure', ($, e) => ({ changed: e.changed }))

      await $.session.start({ surface, isInteractive: true, cwd: '/w' })
      await clock.settle()
      const ui = await $.ui.mount({ ...FOOTER, surface })
      const text = async (name: string) => (await ui.find({ key: `usage-${name}` }))?.text

      // ชื่อนำหน้า % · ไม่มีคำว่า "อีก" · ไม่ใช้บรรทัดสถานะ (ที่มีชื่อมอสนำหน้า) แล้ว
      expect(await text('แชท')).toContain('แชท')
      expect(await text('แชท')).toContain('47%')
      expect(await text('5 ชม.')).toContain('10%')
      expect(await text('5 ชม.')).toContain('2 ชม. 0 น.')
      expect(await text('สัปดาห์')).toContain('4 วัน 0 ชม.')
      expect(await text('สัปดาห์')).not.toContain('อีก')
      expect(status.every(t => t === undefined)).toBe(true)

      // ตัวเลขขยับ: แอปส่ง session.measure มาเอง
      await $.session.measure({
        context: { tokens: 120_000, window: 1_000_000, percent: 12, breakdown: BREAKDOWN },
        rateLimits: [{ ...fiveHour, percentUsed: 25 }, week],
        changed: ['context', 'rateLimits'],
      })
      await clock.settle()
      expect(await text('แชท')).toContain('60%')
      expect(await text('5 ชม.')).toContain('25%')

      // ผ่านไป 1 นาที: เวลารีเซ็ตเดิน
      fiveHour = { ...fiveHour, percentUsed: 25 }
      await clock.advance(60_000)
      await clock.settle()
      expect(await text('5 ชม.')).toContain('1 ชม. 59 น.')

      // ปิดแถบ → ช่องกลับเป็นของแอป
      const off = await $.command.run({ command: 'notify', args: 'bar off', ...RUN })
      expect(off.text).toContain('ปิดแถบ')
      expect(await text('แชท')).toBeUndefined()

      // เปิดกลับ → วาดทันที
      const back = await $.command.run({ command: 'notify', args: 'bar on', ...RUN })
      expect(back.text).toContain('เปิดแถบ')
      expect(await text('5 ชม.')).toContain('25%')
      await ui.unmount()
    })
  }

  test('ใช้ API key (ไม่มีโควตา) และยังไม่รู้ context → ไม่ขึ้นแถบ', async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    on('fs.exists', () => ({ value: false }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [] } }))

    await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' })
    await clock.settle()
    const ui = await $.ui.mount({ ...FOOTER, surface: 'desktop' })
    expect(await ui.find({ key: 'usage-แชท' })).toBeUndefined()
    await ui.unmount()
  })
})
