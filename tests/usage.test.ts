import { describe, expect, mock, test } from 'claude-code/testing'

import { DEFAULTS, apply, parseCommand, settingsOf } from '../hooks/logic.ts'
import { bar, countdown, limitName, usageLine } from '../hooks/usage.ts'

const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 100 } }
const HOUR = 3_600_000
const NOW = Date.parse('2026-12-21T10:00:00Z')
const iso = (ms: number) => new Date(ms).toISOString()

describe('usage line', () => {
  test('แถบ 8 ช่องปัดตามจริง และไม่ล้นขอบ', async () => {
    expect(bar(0)).toBe('▱▱▱▱▱▱▱▱')
    expect(bar(10)).toBe('▰▱▱▱▱▱▱▱')
    expect(bar(47)).toBe('▰▰▰▰▱▱▱▱')
    expect(bar(100)).toBe('▰▰▰▰▰▰▰▰')
    expect(bar(130)).toBe('▰▰▰▰▰▰▰▰')
    expect(bar(-5)).toBe('▱▱▱▱▱▱▱▱')
    expect(bar(NaN)).toBe('▱▱▱▱▱▱▱▱')
  })

  test('เวลาก่อนรีเซ็ตแบบสั้น', async () => {
    expect(countdown(5 * HOUR + 10 * 60_000 + 59_000)).toBe('5ชม.10น.')
    expect(countdown((3 * 24 + 23) * HOUR + 5 * 60_000)).toBe('3วัน23ชม.')
    expect(countdown(42 * 60_000)).toBe('42น.')
    expect(countdown(30_000)).toBe('<1น.')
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

  test('บรรทัดเต็ม: แชทก่อน 5 ชม. ก่อนสัปดาห์ พร้อมเวลารีเซ็ต', async () => {
    const line = usageLine({
      contextPercent: 47,
      rateLimits: [
        { kind: 'seven_day', percentUsed: 41, resetsAt: iso(NOW + (3 * 24 + 23) * HOUR) },
        { kind: 'five_hour', percentUsed: 10.4, resetsAt: iso(NOW + 5 * HOUR + 10 * 60_000) },
      ],
    }, NOW)
    expect(line).toBe(
      'แชท ▰▰▰▰▱▱▱▱ 47% · 5 ชม. ▰▱▱▱▱▱▱▱ 10% (อีก 5ชม.10น.) · สัปดาห์ ▰▰▰▱▱▱▱▱ 41% (อีก 3วัน23ชม.)',
    )
  })

  test('ใกล้เต็มขึ้น ⚠️ · ไม่มีเวลารีเซ็ตก็ไม่ใส่วงเล็บ · ไม่มีข้อมูล = ล้างแถบ', async () => {
    expect(usageLine({ rateLimits: [{ kind: 'five_hour', percentUsed: 92 }] }, NOW)).toBe('⚠️5 ชม. ▰▰▰▰▰▰▰▱ 92%')
    expect(usageLine({ rateLimits: [] }, NOW)).toBeUndefined()
    expect(usageLine({ contextPercent: 5, rateLimits: [] }, NOW, false)).toBeUndefined()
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
  test('วาดตอนเริ่ม ขยับตาม session.measure เวลารีเซ็ตเดินทุกนาที และ /notify bar ปิด-เปิดได้', async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    const shown: (string | undefined)[] = []
    let fiveHour = { kind: 'five_hour', percentUsed: 10, resetsAt: iso(NOW + 2 * HOUR) }
    const week = { kind: 'seven_day', percentUsed: 41, resetsAt: iso(NOW + 4 * 24 * HOUR) }
    on('fs.exists', () => ({ value: false }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('ui.status', ($, e) => { shown.push(e.text); return { value: undefined } })
    on('session.usage', () => ({
      value: { startedAt: NOW, context: { window: 200_000, percent: 47 }, rateLimits: [fiveHour, week] },
    }))
    on('session.measure', ($, e) => ({ changed: e.changed }))
    const last = () => shown[shown.length - 1]

    await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' })
    await clock.settle()
    expect(last()).toBe('แชท ▰▰▰▰▱▱▱▱ 47% · 5 ชม. ▰▱▱▱▱▱▱▱ 10% (อีก 2ชม.0น.) · สัปดาห์ ▰▰▰▱▱▱▱▱ 41% (อีก 4วัน0ชม.)')

    // ตัวเลขขยับ: แอปส่ง session.measure มาเอง
    await $.session.measure({
      context: { window: 200_000, percent: 60 },
      rateLimits: [{ ...fiveHour, percentUsed: 25 }, week],
      changed: ['context', 'rateLimits'],
    })
    await clock.settle()
    expect(last()).toContain('แชท ▰▰▰▰▰▱▱▱ 60%')
    expect(last()).toContain('5 ชม. ▰▰▱▱▱▱▱▱ 25%')

    // ผ่านไป 1 นาที: เวลารีเซ็ตเดิน (อ่านจากแอปใหม่)
    fiveHour = { ...fiveHour, percentUsed: 25 }
    await clock.advance(60_000)
    await clock.settle()
    expect(last()).toContain('(อีก 1ชม.59น.)')

    // ปิดแถบ → ล้าง · ตัวเลขขยับก็ไม่วาด
    const off = await $.command.run({ command: 'notify', args: 'bar off', ...RUN })
    expect(off.text).toContain('ปิดแถบ')
    expect(last()).toBeUndefined()
    await $.session.measure({ context: { window: 200_000, percent: 70 }, rateLimits: [fiveHour, week], changed: ['context'] })
    await clock.settle()
    expect(last()).toBeUndefined()

    // เปิดกลับ → วาดทันที
    const back = await $.command.run({ command: 'notify', args: 'bar on', ...RUN })
    expect(back.text).toContain('เปิดแถบ')
    expect(last()).toContain('5 ชม.')

    const status = await $.command.run({ command: 'notify', args: 'status', ...RUN })
    expect(status.text).toContain('✅ แถบ usage')
  })

  test('ใช้ API key (ไม่มีโควตา) และยังไม่รู้ context → ไม่ขึ้นแถบ', async ($, on) => {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    const shown: (string | undefined)[] = []
    on('fs.exists', () => ({ value: false }))
    on('session.start', ($, e) => ({ cwd: e.cwd }))
    on('command.register', ($, e) => ({ value: { command: e.name } }))
    on('ui.status', ($, e) => { shown.push(e.text); return { value: undefined } })
    on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 200_000 }, rateLimits: [] } }))

    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
    await clock.settle()
    expect(shown.length).toBeGreaterThan(0)
    expect(shown.every(t => t === undefined)).toBe(true)
  })
})
