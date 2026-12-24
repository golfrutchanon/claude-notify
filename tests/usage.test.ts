import { describe, expect, mock, test } from 'claude-code/testing'

import { DEFAULTS, apply, parseCommand, settingsOf } from '../hooks/logic.ts'
import { contextPercent, countdown, levelOf, limitName, litCells, longCountdown, meters, usageLine } from '../hooks/usage.ts'

const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 100 } }
const HOUR = 3_600_000
const NOW = Date.parse('2026-12-21T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()
// ข้อมูลจำลอง: ใช้แค่ rawMaxTokens (จุดที่แอปย่อแชท)
const BREAKDOWN = { rawMaxTokens: 200_000 } as never
const FOOTER = { plugin: 'copvang-notify', component: 'SessionMode', props: { modes: [] } } as const

describe('usage line', () => {
  test('แถบ 3 ช่องปัดตามจริง และไม่ล้นขอบ', async () => {
    expect(litCells(0)).toBe(0)
    expect(litCells(10)).toBe(0)
    expect(litCells(47)).toBe(1)
    expect(litCells(60)).toBe(2)
    expect(litCells(100)).toBe(3)
    expect(litCells(130)).toBe(3)
    expect(litCells(-5)).toBe(0)
    expect(litCells(NaN)).toBe(0)
  })

  test('เวลาก่อนรีเซ็ต สั้นหน่วยเดียว ไม่มีคำว่า "อีก"', async () => {
    expect(countdown(5 * HOUR + 10 * 60_000 + 59_000)).toBe('5ชม')
    expect(countdown((2 * 24 + 1) * HOUR + 5 * 60_000)).toBe('2วัน 1ชม')
    expect(countdown(2 * 24 * HOUR)).toBe('2วัน')
    expect(countdown(42 * 60_000)).toBe('42น')
    expect(countdown(30_000)).toBe('<1น')
    expect(longCountdown((47 * 60 + 32) * 60_000, 'seven_day')).toBe('1วัน 23ชั่วโมง 32นาที - รีเซ็ตรอบสัปดาห์')
    expect(longCountdown(2 * HOUR, 'five_hour')).toBe('2ชั่วโมง - รีเซ็ตรอบ 5 ชั่วโมง')
    expect(countdown(0)).toBe('กำลังรีเซ็ต')
    expect(countdown(-1)).toBe('กำลังรีเซ็ต')
  })

  test('สีตามเกณฑ์ของแอป: ฟ้า → ส้ม 75% → แดง 90%', async () => {
    expect([0, 74, 75, 89, 90, 100].map(levelOf)).toEqual(['normal', 'normal', 'warning', 'warning', 'critical', 'critical'])
  })

  test('ชื่อช่วงโควตา', async () => {
    expect(limitName('five_hour')).toBe('5H')
    expect(limitName('seven_day')).toBe('7D')
    expect(limitName('spend_limit')).toBe('วงเงิน')
    expect(limitName('seven_day_opus')).toBe('7D')
    expect(limitName('other_thing')).toBe('other thing')
  })

  test('% แชทเทียบจุดที่แอปย่อแชท แบบเดียวกับแอป', async () => {
    expect(contextPercent({ tokens: 94_000, window: 1_000_000, percent: 9, breakdown: { rawMaxTokens: 200_000 } })).toBe(47)
    expect(contextPercent({ tokens: 94_000, window: 200_000, percent: 47 })).toBe(47)
    expect(contextPercent({ window: 1_000_000, breakdown: { rawMaxTokens: 400_000, totalTokens: 20_000 } })).toBe(5)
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
    expect(usageLine(list)).toBe('แชท 47% · 5H 10% 5ชม · 7D 92% 2วัน 1ชั่วโมง - รีเซ็ตรอบสัปดาห์')
    expect(list.map(m => m.level)).toEqual(['normal', 'normal', 'critical'])
    expect(list[0]).toEqual({ name: 'แชท', percent: 47, lit: 1, level: 'normal' })
    expect(usageLine(meters({ rateLimits: [] }, NOW))).toBeUndefined()
  })

  test('คำสั่ง /cv-noti bar และค่าที่เก็บจากเวอร์ชันเก่า', async () => {
    expect(parseCommand('bar')).toEqual({ kind: 'bar' })
    expect(parseCommand('bar off')).toEqual({ kind: 'bar', value: false })
    expect(parseCommand('แถบ เปิด')).toEqual({ kind: 'bar', value: true })
    expect(apply(DEFAULTS, { kind: 'bar' }).bar).toBe(true)
    // ปิดแถบไม่แตะเสียง
    expect(apply(DEFAULTS, { kind: 'bar', value: false }).enabled).toBe(true)
    // ค่าที่เก็บจาก v0.2.0 ไม่มี bar → เปิดไว้
    expect(settingsOf({ enabled: false, parts: {} }).bar).toBe(true)
    expect(settingsOf({ bar: false }).bar).toBe(false)
  })
})

describe('usage bar in the footer', () => {
  for (const surface of ['terminal', 'desktop'] as const) {
    test(`${surface}: วาดในช่องขวาล่างบรรทัดเดียว ขยับตามตัวเลข เวลาเดินทุกนาที และ /cv-noti bar ปิด-เปิดได้`, async ($, on) => {
      const clock = mock.clock(on, { now: NOW })
      mock.store(on, {})
      let fiveHour = { kind: 'five_hour', percentUsed: 10, resetsAt: iso(NOW + 2 * HOUR) }
      const week = { kind: 'seven_day', percentUsed: 41, resetsAt: iso(NOW + 4 * 24 * HOUR) }
      const status: (string | undefined)[] = []
      on('fs.exists', () => ({ value: false }))
      on('session.start', ($, e) => ({ cwd: e.cwd }))
      on('command.register', ($, e) => ({ value: { command: e.name } }))
      on('ui.status', ($, e) => { status.push(e.text); return { value: undefined } })
      let tokens = 94_000
      on('session.usage', ($, e) => ({
        value: {
          startedAt: NOW,
          context: { tokens, window: 1_000_000, percent: 9, ...(e.breakdown ? { breakdown: BREAKDOWN } : {}) },
          rateLimits: [fiveHour, week],
        },
      }))
      on('session.measure', ($, e) => ({ changed: e.changed }))

      await $.session.start({ surface, isInteractive: true, cwd: '/w' })
      await clock.settle()
      const ui = await $.ui.mount({ ...FOOTER, surface })
      const line = async () => (await ui.find({ key: 'usage' }))?.text

      // ชื่อนำหน้า % · เวลาสั้น ไม่มีคำว่า "อีก" · ไม่ใช้บรรทัดสถานะ (ที่มีชื่อมอสนำหน้า) แล้ว
      expect(await line()).toContain('แชท')
      expect(await line()).toContain('47%')
      expect(await line()).toContain('10% 2ชม')
      expect(await line()).toMatch(/41% 4วัน.* - รีเซ็ตรอบสัปดาห์/)
      expect(await line()).not.toContain('อีก')
      expect(status.every(t => t === undefined)).toBe(true)

      // ตัวเลขขยับ: แอปส่ง session.measure มาเอง (ของจริงไม่มี breakdown มาด้วย)
      tokens = 120_000
      fiveHour = { ...fiveHour, percentUsed: 25 }
      await $.session.measure({
        context: { tokens, window: 1_000_000, percent: 12 },
        rateLimits: [fiveHour, week],
        changed: ['context', 'rateLimits'],
      })
      await clock.settle()
      expect(await line()).toContain('60%')
      expect(await line()).toContain('25%')

      // ผ่านไป 1 นาที: เวลารีเซ็ตเดิน (2 ชม. → 1 ชม. 59 น. ปัดลงเป็น 1ชม)
      await clock.advance(60_000)
      await clock.settle()
      expect(await line()).toContain('25% 1ชม')

      // ปิดแถบ → ช่องกลับเป็นของแอป
      const off = await $.command.run({ command: 'cv-noti', args: 'bar off', ...RUN })
      expect(off.text).toContain('ปิดแถบ')
      expect(await line()).toBeUndefined()

      // เปิดกลับ → วาดทันที
      const back = await $.command.run({ command: 'cv-noti', args: 'bar on', ...RUN })
      expect(back.text).toContain('เปิดแถบ')
      expect(await line()).toContain('25%')
      await ui.unmount()
    })
  }

  test('ย่อแชทกลางรอบ: แถบเปลี่ยนเองใน 1 วินาที ไม่ต้องรอจบรอบ และขยับต่อเมื่อ Claude ตอบ', async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    // ค่าที่วัดจาก Claude Code จริง: หลังย่อแชท tokens/percent หายไป เหลือค่าประมาณ totalTokens
    let context: { tokens?: number; percent?: number } = { tokens: 178_000, percent: 18 }
    let totalTokens = 178_000
    let heavy = 0
    on('fs.exists', () => ({ value: false }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('session.usage', ($, e) => {
      if (e.breakdown) heavy++
      const breakdown = { rawMaxTokens: 200_000, totalTokens } as never
      return { value: { startedAt: NOW, context: { window: 1_000_000, ...context, ...(e.breakdown ? { breakdown } : {}) }, rateLimits: [] } }
    })
    await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' })
    await clock.settle()
    const ui = await $.ui.mount({ ...FOOTER, surface: 'desktop' })
    const line = async () => (await ui.find({ key: 'usage' }))?.text
    expect(await line()).toContain('89%')

    context = {}
    totalTokens = 32_000
    await clock.advance(1000)
    await clock.settle()
    expect(await line()).toContain('16%')

    context = { tokens: 40_000, percent: 4 }
    await clock.advance(1000)
    await clock.settle()
    expect(await line()).toContain('20%')

    // ไม่มีอะไรเปลี่ยน = ไม่คำนวณหนักซ้ำ
    const before = heavy
    await clock.advance(10_000)
    await clock.settle()
    expect(heavy).toBe(before)
    await ui.unmount()
  })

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
    expect(await ui.find({ key: 'usage' })).toBeUndefined()
    await ui.unmount()
  })

  test('เปิดหรือปิดจากแชทอื่น: แชทนี้ตามเองใน 1 นาที', async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    let saved = { ...DEFAULTS, enabled: false, bar: false, handoff: false }
    on('store.get', () => ({ value: saved }))
    on('fs.exists', () => ({ value: false }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('session.usage', () => ({
      value: { startedAt: NOW, context: { tokens: 94_000, window: 200_000, percent: 47 }, rateLimits: [] },
    }))
    await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' })
    await clock.settle()
    const ui = await $.ui.mount({ ...FOOTER, surface: 'desktop' })
    expect(await ui.find({ key: 'usage' })).toBeUndefined()
    saved = DEFAULTS
    await clock.advance(60_000)
    await clock.settle()
    expect((await ui.find({ key: 'usage' }))?.text).toContain('แชท')
    saved = { ...DEFAULTS, bar: false }
    await clock.advance(60_000)
    await clock.settle()
    expect(await ui.find({ key: 'usage' })).toBeUndefined()
    await ui.unmount()
  })
})
