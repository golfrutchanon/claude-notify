import { describe, expect, mock, test } from 'claude-code/testing'

import { DEFAULTS, apply, parseCommand, settingsOf } from '../hooks/logic.ts'
import { firstMessage, gitSection, handoffPath, isComplete, shouldOffer, shouldWrite } from '../hooks/handoff.ts'

const NOW = Date.parse('2026-12-22T10:00:00Z')
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 100 } }
const BAND = { plugin: 'copvang-notify', component: 'AbovePrompt', surface: 'desktop', props: {} } as never
const FILE = '/Users/a/.claude/handoffs/w-12345678.md'
const SUMMARY = '## ค้างอยู่\nเขียนเทสต์\n## ขั้นต่อไป\n1. รันเทสต์'
const USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

describe('handoff logic', () => {
  test('เขียนสรุปที่ 80% แล้วทุก 5% · ถามที่ 90% · กดคุยต่อแล้วถามอีกทีเมื่อเพิ่ม 5%', async () => {
    expect([79, 80, 95].map(p => shouldWrite(p, 0))).toEqual([false, true, true])
    expect([84, 85].map(p => shouldWrite(p, 80))).toEqual([false, true])
    expect([89, 90].map(p => shouldOffer(p, 0))).toEqual([false, true])
    expect([94, 95].map(p => shouldOffer(p, 90))).toEqual([false, true])
  })

  test('ไฟล์อยู่นอกโปรเจกต์ แยกตามแชท ใช้ได้ทั้ง Mac และ Windows', async () => {
    expect(handoffPath('/Users/a', '/Users/a/apps/my app', 'abcdefgh-1')).toBe('/Users/a/.claude/handoffs/my-app-abcdefgh.md')
    expect(handoffPath('C:\\Users\\a', 'C:\\งานที่ 1', 'abcdefgh-1')).toBe('C:\\Users\\a\\.claude\\handoffs\\งานที่-1-abcdefgh.md')
    expect(gitSection('', '')).toBe('')
    expect(gitSection(Array.from({ length: 40 }, (_, i) => ` M ${i}`).join('\n'), '')).toContain('อีก 10 ไฟล์')
    expect(isComplete(SUMMARY)).toBe(true)
    expect(firstMessage('  สรุป ', undefined)).not.toContain('ไฟล์เก็บไว้')
  })

  test('คำสั่ง /notify handoff และค่าที่เก็บจากเวอร์ชันเก่า', async () => {
    expect(parseCommand('handoff')).toEqual({ kind: 'handoff' })
    expect(parseCommand('ส่งต่อ ปิด')).toEqual({ kind: 'handoff', value: false })
    expect(parseCommand('handoff now')).toEqual({ kind: 'handoffNow' })
    expect(apply(DEFAULTS, { kind: 'handoff' }).handoff).toBe(false)
    expect(settingsOf({ enabled: false, bar: false }).handoff).toBe(true)
  })
})

describe('handoff in the chat', () => {
  /** แชทจำลอง: ปรับ % ได้ และจดทุกอย่างที่มอสสั่งแอป */
  async function chat($: any, on: any, o: { reply?: string; submitFails?: boolean; writeFails?: boolean } = {}) {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    const log = { did: [] as string[], toasts: [] as string[], files: {} as Record<string, string>, forks: 0 }
    const state = { percent: 10, reply: 'reply' in o ? o.reply : SUMMARY, tokens: undefined as number | undefined, onFork: async () => {} }
    on('fs.exists', () => ({ value: false }))
    on('fs.write', (_: any, e: any) => {
      if (o.writeFails) throw new Error('EACCES')
      log.files[e.path] = e.data ?? e.text ?? e.content
      return { value: undefined }
    })
    on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? '/Users/a' : undefined }))
    on('session.root', () => ({ value: '/w' }))
    on('session.id', () => ({ value: '12345678-aaaa' }))
    on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
    on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
    on('session.usage', () => ({
      value: { startedAt: NOW, context: { window: 200_000, percent: state.percent, tokens: state.tokens }, rateLimits: [] },
    }))
    on('model.fork', async () => {
      log.forks++
      await state.onFork()
      return {
        value: state.reply
          ? { isAnswered: true, text: state.reply, usage: USAGE }
          : { isAnswered: false, reason: 'nothing-to-fork' },
      }
    })
    on('process.run', (_: any, e: any) => ({
      value: { exitCode: 0, stdout: e.argv.includes('status') ? '## feat/x\n M a.ts\n' : 'abc123 feat: งานเดิม\n', stderr: '' },
    }))
    on('ui.toast', (_: any, e: any) => { log.toasts.push(e.text); return { value: undefined } })
    on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
    on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
    on('command.run', (_: any, e: any) => { log.did.push(`/${e.command}`); return {} })
    on('prompt.submit', (_: any, e: any) => {
      if (o.submitFails) throw new Error('busy')
      log.did.push(`submit:${e.text}`)
      return { text: e.text }
    })
    on('prompt.fill', (_: any, e: any) => { log.did.push(`fill:${e.text}`); return { isFilled: true } })

    await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' })
    await clock.settle()
    const ui = await $.ui.mount(BAND)
    const turn = async (percent: number, more: object = {}) => {
      state.percent = percent
      await $.turn.start({ turnId: 't', ...more })
      await $.turn.complete({ turnId: 't', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer', ...more })
      await clock.advance(400)
      await clock.settle()
    }
    const press = async (key: string) => {
      await ui.press({ key })
      await clock.advance(100)
      await clock.settle()
    }
    const band = async () => (await ui.find({ key: 'handoff' }))?.text as string | undefined
    return { log, state, turn, press, band, clock, ui }
  }

  test('80% เก็บไฟล์เงียบๆ · 90% ถาม · กดแล้วเคลียร์และส่งสรุปต่อ', async ($, on) => {
    const c = await chat($, on)
    await c.turn(79)
    expect(c.log.forks).toBe(0)
    await c.turn(81)
    expect(c.log.files[FILE]).toContain('## ขั้นต่อไป')
    // แนบสถานะ git จริง ไม่ใช่แค่ที่ Claude จำได้
    expect(c.log.files[FILE]).toContain('## feat/x\n M a.ts')
    expect(c.log.files[FILE]).toContain('abc123')
    expect(await c.band()).toBeUndefined()
    await c.turn(83)
    expect(c.log.forks).toBe(1)
    await c.turn(91)
    expect(await c.band()).toContain('91%')
    // ยังไม่กด = ยังไม่เคลียร์
    expect(c.log.did).toEqual([])
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toContain('1. รันเทสต์')
    expect(c.log.did[1]).toContain(FILE)
    expect(c.log.did.length).toBe(2)
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('คุยต่อ: ไม่เคลียร์ และเงียบจนกว่าจะเพิ่มอีก 5% · แชทถูกย่อแล้วเริ่มนับใหม่', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    await c.press('handoff-stay')
    expect(await c.band()).toBeUndefined()
    await c.turn(93)
    expect(await c.band()).toBeUndefined()
    await c.turn(95)
    expect(await c.band()).toContain('95%')
    await c.turn(20)
    expect(await c.band()).toBeUndefined()
    await c.turn(90)
    expect(await c.band()).toContain('90%')
    expect(c.log.did).toEqual([])
    await c.ui.unmount()
  })

  test('คุยไปแล้วสรุปเก่า: กดเคลียร์ต้องสรุปใหม่ก่อน', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    await c.turn(91)
    c.state.reply = `${SUMMARY} สรุปล่าสุด`
    await c.press('handoff-go')
    expect(c.log.did[1]).toContain('สรุปล่าสุด')
    await c.ui.unmount()
  })

  test('สรุปไม่สำเร็จ → ห้ามเคลียร์', async ($, on) => {
    const c = await chat($, on, { reply: undefined })
    await c.turn(92)
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    expect(c.log.toasts.join()).toContain('ยังไม่เคลียร์')
    await c.ui.unmount()
  })

  test('สรุปขาดขั้นต่อไป → เขียนใหม่ 1 ครั้ง ยังขาดอยู่ห้ามเคลียร์', async ($, on) => {
    const c = await chat($, on, { reply: 'ทำไปหลายอย่างแล้ว' })
    await c.turn(81)
    expect(c.log.forks).toBe(2)
    expect(c.log.files[FILE]).toBeUndefined()
    await c.turn(92)
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    await c.ui.unmount()
  })

  test('แชทถูกย่อระหว่างที่แถบถามค้างอยู่ → แถบหายเอง', async ($, on) => {
    const c = await chat($, on)
    c.state.tokens = 180_000
    await c.turn(90)
    await c.clock.advance(1000)
    expect(await c.band()).toContain('90%')
    c.state.tokens = undefined
    await c.clock.advance(1000)
    await c.clock.settle()
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('มีข้อความใหม่แทรกระหว่างสรุป → ห้ามเคลียร์', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    await c.turn(91)
    c.state.onFork = async () => { await $.turn.start({ turnId: 'new' } as never) }
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    expect(c.log.toasts.join()).toContain('มีข้อความใหม่')
    await c.ui.unmount()
  })

  test('เคลียร์แล้วส่งไม่ได้ → วางสรุปในช่องพิมพ์ · เก็บไฟล์ไม่ได้ก็ยังส่งต่อได้', async ($, on) => {
    const c = await chat($, on, { submitFails: true, writeFails: true })
    await c.turn(90)
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toMatch(/^fill:[\s\S]*รันเทสต์/)
    await c.ui.unmount()
  })

  test('ปิดไว้ หรือเป็น Agent ย่อย → ไม่ทำอะไร · สั่ง now ได้ทุก %', async ($, on) => {
    const c = await chat($, on)
    await c.turn(95, { agentId: 'sub' })
    expect(c.log.forks).toBe(0)
    await $.command.run({ command: 'notify', args: 'handoff off', ...RUN })
    await c.turn(95)
    expect(c.log.forks).toBe(0)
    c.state.percent = 30
    await $.command.run({ command: 'notify', args: 'handoff now', ...RUN })
    await c.clock.advance(400)
    await c.clock.settle()
    expect(await c.band()).toContain('30%')
    expect(c.log.did).toEqual([])
    await c.ui.unmount()
  })

  test('มีงานเบื้องหลังค้าง → เตือนในแถบ', async ($, on) => {
    on('classic.Stop', () => ({}))
    const c = await chat($, on)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: '1' }] } as never)
    await c.turn(90)
    expect(await c.band()).toContain('งานเบื้องหลัง')
    await c.ui.unmount()
  })
})
