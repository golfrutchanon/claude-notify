import { describe, expect, mock, test } from 'claude-code/testing'

import { filesSection, firstMessage, gitSection, handoffPath, isCompacted, isComplete, loadingText, marksOf, shouldWrite } from '../hooks/handoff.ts'

const NOW = Date.parse('2026-12-22T10:00:00Z')
const RUN = { origin: { kind: 'composer' as const }, presentation: { isFullscreen: false, columns: 100 } }
const BAND = { plugin: 'copvang-notify', component: 'AbovePrompt', surface: 'desktop', props: {} } as never
const FILE = '/Users/a/.claude/handoffs/w-12345678.md'
const SUMMARY = '## ค้างอยู่\nเขียนเทสต์\n## ขั้นต่อไป\n1. รันเทสต์'
const USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

describe('handoff logic', () => {
  test('เขียนสรุปที่ 80% แล้วทุก 5% · % ลดฮวบ = แชทถูกย่อ', async () => {
    const m = { write: 80, offer: 70 }
    expect([79, 80, 95].map(p => shouldWrite(p, 0, m))).toEqual([false, true, true])
    expect([84, 85].map(p => shouldWrite(p, 80, m))).toEqual([false, true])
    expect([84, 85, 93].map(p => isCompacted(p, 90))).toEqual([true, false, false])
  })

  test('ถามก่อนแอปย่อแชทเองเสมอ (จุดย่อวัดจาก Claude Code จริง)', async () => {
    const at = (rawMaxTokens: number, autoCompactThreshold?: number) =>
      marksOf({ window: 1_000_000, breakdown: { rawMaxTokens, autoCompactThreshold } })
    expect(at(1_000_000, 967_000)).toEqual({ write: 80, offer: 70 })
    expect(at(400_000, 367_000)).toEqual({ write: 80, offer: 70 })
    expect(at(300_000, 267_000)).toEqual({ write: 79, offer: 70 })
    expect(at(200_000, 167_000)).toEqual({ write: 73, offer: 70 })
    // แอปย่อเร็วมาก: ปุ่มต้องเลื่อนลงมาขึ้นก่อนแอปย่อ
    expect(at(100_000, 67_000)).toEqual({ write: 57, offer: 62 })
    // ปิดการย่อเอง หรือไม่รู้จุดย่อ
    expect(at(1_000_000)).toEqual({ write: 80, offer: 70 })
    expect(marksOf({ window: 200_000 })).toEqual({ write: 80, offer: 70 })
  })

  test('ช่องที่วิ่งระหว่างสรุปมี 5 ช่องเสมอ', async () => {
    expect([0, 2, 4, 5].map(loadingText)).toEqual(['■ □ □ □ □', '■ ■ ■ □ □', '■ ■ ■ ■ ■', '■ □ □ □ □'])
  })

  test('ไฟล์อยู่นอกโปรเจกต์ แยกตามแชท ใช้ได้ทั้ง Mac และ Windows', async () => {
    expect(handoffPath('/Users/a', '/Users/a/apps/my app', 'abcdefgh-1')).toBe('/Users/a/.claude/handoffs/my-app-abcdefgh.md')
    expect(handoffPath('C:\\Users\\a', 'C:\\งานที่ 1', 'abcdefgh-1')).toBe('C:\\Users\\a\\.claude\\handoffs\\งานที่-1-abcdefgh.md')
    expect(gitSection('', '')).toBe('')
    expect(gitSection(Array.from({ length: 40 }, (_, i) => ` M ${i}`).join('\n'), '')).toContain('อีก 10 ไฟล์')
    expect(isComplete(SUMMARY)).toBe(true)
    expect(firstMessage('  สรุป ', undefined)).not.toContain('ไฟล์เก็บไว้')
  })

})

describe('handoff in the chat', () => {
  /** แชทจำลอง: ปรับ % ได้ และจดทุกอย่างที่มอสสั่งแอป */
  async function chat($: any, on: any, o: { reply?: string; submitFails?: boolean; fillFails?: boolean; writeFails?: boolean; compactAt?: number; env?: Record<string, string>; noGit?: boolean; gitFails?: boolean; root?: string; dirs?: Record<string, any[]>; hangs?: string } = {}) {
    const clock = mock.clock(on, { now: NOW })
    mock.store(on, {})
    const log = { did: [] as string[], toasts: [] as string[], lines: [] as string[], files: {} as Record<string, string>, forks: 0, prompts: [] as string[], runs: 0, listed: [] as string[] }
    const state = { percent: 10, reply: 'reply' in o ? o.reply : SUMMARY, tokens: undefined as number | undefined, status: 'idle', onFork: async () => {}, onClear: async () => {} }
    on('fs.exists', () => ({ value: false }))
    on('fs.write', (_: any, e: any) => {
      if (o.writeFails) throw new Error('EACCES')
      log.files[e.path] = e.data ?? e.text ?? e.content
      return { value: undefined }
    })
    on('env.get', (_: any, e: any) => ({ value: (o.env ?? { HOME: '/Users/a' })[e.name] }))
    on('session.info', () => ({ value: { transcriptPath: '', platform: 'macos', state: { status: state.status } } }) as never)
    on('ui.log', (_: any, e: any) => { log.lines.push(e.text); return { value: undefined } })
    on('session.root', () => ({ value: o.root ?? '/w' }))
    on('session.repo', () => ({ value: o.noGit ? null : { root: '/w', remote: null, internal: false, name: null } }))
    on('fs.list', async (_: any, e: any) => {
      log.listed.push(e.path)
      if (e.path === o.hangs) await new Promise(() => {})
      if (!o.dirs?.[e.path]) throw new Error('EACCES')
      return { value: o.dirs[e.path] } as never
    })
    on('session.id', () => ({ value: '12345678-aaaa' }))
    on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
    on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
    on('session.usage', (_: any, e: any) => ({
      value: {
        startedAt: NOW,
        context: {
          window: 200_000,
          percent: state.percent,
          tokens: state.tokens,
          ...(o.compactAt && e.breakdown ? { breakdown: { rawMaxTokens: 200_000, totalTokens: state.percent * 2000, autoCompactThreshold: o.compactAt } } : {}),
        },
        rateLimits: [],
      } as never,
    }))
    on('fs.read', (_: any, e: any) => {
      if (log.files[e.path] === undefined) throw new Error('ENOENT')
      return { value: log.files[e.path] } as never
    })
    on('model.fork', async (_: any, e: any) => {
      log.forks++
      log.prompts.push(e.prompt)
      await state.onFork()
      return {
        value: state.reply
          ? { isAnswered: true, text: state.reply, usage: USAGE }
          : { isAnswered: false, reason: 'nothing-to-fork' },
      }
    })
    on('process.run', (_: any, e: any) => {
      log.runs++
      const stdout = o.gitFails ? '' : e.argv.includes('status') ? '## feat/x\n M a.ts\n' : 'abc123 feat: งานเดิม\n'
      return { value: { exitCode: o.gitFails ? 128 : 0, stdout, stderr: '' } }
    })
    on('ui.toast', (_: any, e: any) => { log.toasts.push(e.text); return { value: undefined } })
    on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
    on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
    on('command.run', async (_: any, e: any) => { log.did.push(`/${e.command}`); await state.onClear(); return {} })
    on('prompt.submit', (_: any, e: any) => {
      if (o.submitFails) throw new Error('busy')
      log.did.push(`submit:${e.text}`)
      return { text: e.text }
    })
    on('prompt.fill', (_: any, e: any) => { log.did.push(`fill:${e.text}`); return { isFilled: !o.fillFails } })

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

  test('70% ขึ้นปุ่มโดยยังไม่สรุป · 80% เก็บไฟล์เอง · กดแล้วล้างแชทและส่งสรุปต่อ', async ($, on) => {
    const c = await chat($, on)
    await c.turn(69)
    expect(await c.band()).toBeUndefined()
    await c.turn(70)
    expect(await c.band()).toContain('70%')
    // ขึ้นปุ่มอย่างเดียว ยังไม่เสียโควตาสรุป
    await c.turn(79)
    expect(c.log.forks).toBe(0)
    await c.turn(81)
    expect(c.log.toasts.join()).toContain('เก็บสรุปงานไว้เป็นไฟล์แล้ว')
    expect(c.log.files[FILE]).toContain('## ขั้นต่อไป')
    // แนบสถานะ git จริง ไม่ใช่แค่ที่ Claude จำได้
    expect(c.log.files[FILE]).toContain('## feat/x\n M a.ts')
    expect(c.log.files[FILE]).toContain('abc123')
    expect(c.log.listed).toEqual([])
    await c.turn(83)
    expect(c.log.forks).toBe(1)
    await c.turn(91)
    expect(await c.band()).toContain('91%')
    // ยังไม่กด = ยังไม่ล้างแชท
    expect(c.log.did).toEqual([])
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toContain('1. รันเทสต์')
    expect(c.log.did[1]).toContain(FILE)
    expect(c.log.did.length).toBe(2)
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('แถบค้างไว้ไม่มีปุ่มปิด: คุยต่อก็ยังอยู่ % ขยับตาม · แชทถูกย่อแล้วหายเอง', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    // ข้อความแนะนำชี้ไปที่ปุ่ม และมีปุ่มเดียว
    expect(await c.band()).toContain('90% แนะนำให้กดปุ่มด้านขวาเพื่อ →')
    expect((await c.ui.find({ key: 'handoff-go' }))?.text).toBe('📝สรุป→🧹ล้างแชท→📦ส่งงาน→🆕แชทใหม่')
    expect(await c.ui.find({ key: 'handoff-stay' })).toBeUndefined()
    // ระหว่างที่ Claude กำลังตอบก็ยังอยู่
    await $.turn.start({ turnId: 'x' } as never)
    expect(await c.band()).toContain('90%')
    c.state.percent = 92
    await c.clock.advance(60_000)
    expect(await c.band()).toContain('92%')
    // % ลดฮวบกลางรอบ = แอปย่อแชทเองแล้ว
    c.state.percent = 20
    await c.clock.advance(60_000)
    expect(await c.band()).toBeUndefined()
    await c.turn(90)
    expect(await c.band()).toContain('90%')
    expect(c.log.did).toEqual([])
    await c.ui.unmount()
  })

  test('ถึง 70% กลางรอบ: แถบขึ้นเลยไม่รอตอบจบ และยังไม่เสียโควตาสรุป', async ($, on) => {
    const c = await chat($, on)
    await $.turn.start({ turnId: 'long' } as never)
    c.state.percent = 69
    c.state.tokens = 138_000
    await c.clock.advance(1000)
    expect(await c.band()).toBeUndefined()
    c.state.percent = 71
    c.state.tokens = 142_000
    await c.clock.advance(1000)
    expect(await c.band()).toContain('71%')
    expect(c.log.forks).toBe(0)
    await c.ui.unmount()
  })

  test('โหลดมอสใหม่ตอนแชทเกิน 70% อยู่แล้ว: แถบขึ้นเอง · ปิดมอสแล้วแถบหายทันทีและไม่กลับมา', async ($, on) => {
    const c = await chat($, on)
    c.state.percent = 78
    c.state.tokens = 156_000
    const reload = async () => {
      await $.session.start({ surface: 'desktop', isInteractive: true, cwd: '/w' } as never)
      await c.clock.settle()
    }
    await reload()
    expect(await c.band()).toContain('78%')
    await $.command.run({ command: 'cv-noti', args: 'off', ...RUN })
    expect(await c.band()).toBeUndefined()
    await reload()
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('คุยไปแล้วสรุปเก่า: กดล้างแชทต้องสรุปใหม่ก่อน', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    await c.turn(91)
    c.state.reply = `${SUMMARY} สรุปล่าสุด`
    await c.press('handoff-go')
    expect(c.log.did[1]).toContain('สรุปล่าสุด')
    await c.ui.unmount()
  })

  test('กดปุ่มเมื่อไหร่สรุปเมื่อนั้น: มีไฟล์สรุปแล้วก็สรุปใหม่ต่อจากไฟล์เดิม แล้วค่อยล้างแชท', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    expect(c.log.forks).toBe(1)
    c.state.reply = `${SUMMARY} ตอนกดปุ่ม`
    // ตอนล้างแชท ไฟล์ต้องเป็นฉบับใหม่แล้ว
    let atClear: string | undefined
    c.state.onClear = async () => { atClear = c.log.files[FILE] }
    await c.press('handoff-go')
    expect(c.log.forks).toBe(2)
    expect(c.log.prompts[0]).not.toContain('ฉบับก่อน')
    expect(c.log.prompts[1]).toContain('ฉบับก่อน')
    expect(c.log.prompts[1]).toContain('1. รันเทสต์')
    // สถานะ git ของเดิมเก่าแล้ว ไม่ส่งให้สรุปซ้ำ
    expect(c.log.prompts[1]).not.toContain('## feat/x')
    expect(atClear).toContain('ตอนกดปุ่ม')
    expect(c.log.did[1]).toContain('ตอนกดปุ่ม')
    await c.ui.unmount()
  })

  test('ยังไม่มีไฟล์สรุปเลย: กดแล้วสรุปใหม่ทั้งหมด · สรุปตอนกดไม่สำเร็จ ห้ามล้างแชทแม้มีของเดิม', async ($, on) => {
    const c = await chat($, on, { writeFails: true })
    await c.turn(90)
    c.state.reply = undefined
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    expect(c.log.toasts.join()).toContain('ยังไม่ล้างแชท')
    c.state.reply = SUMMARY
    await c.press('handoff-go')
    expect(c.log.prompts.at(-1)).not.toContain('ฉบับก่อน')
    expect(c.log.did[0]).toBe('/clear')
    await c.ui.unmount()
  })

  test('สรุปไม่สำเร็จ → ห้ามล้างแชท', async ($, on) => {
    const c = await chat($, on, { reply: undefined })
    await c.turn(92)
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    expect(c.log.toasts.join()).toContain('ยังไม่ล้างแชท')
    // แถบยังอยู่ กดใหม่ได้ทันที ไม่ต้องรอรอบหน้า
    expect(await c.band()).toContain('92%')
    c.state.reply = SUMMARY
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    await c.ui.unmount()
  })

  test('สรุปขาดขั้นต่อไป → เขียนใหม่ 1 ครั้ง ยังขาดอยู่ห้ามล้างแชท', async ($, on) => {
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

  test('มีข้อความใหม่แทรกระหว่างสรุป → ห้ามล้างแชท', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    await c.turn(91)
    c.state.onFork = async () => { await $.turn.start({ turnId: 'new' } as never) }
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    expect(c.log.toasts.join()).toContain('มีข้อความใหม่')
    expect(await c.band()).toContain('91%')
    await c.ui.unmount()
  })

  test('ล้างแชทแล้วส่งไม่ได้ → วางสรุปในช่องพิมพ์ · เก็บไฟล์ไม่ได้ก็ยังส่งต่อได้', async ($, on) => {
    const c = await chat($, on, { submitFails: true, writeFails: true })
    await c.turn(90)
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toMatch(/^fill:[\s\S]*รันเทสต์/)
    await c.ui.unmount()
  })

  test('ปิดมอสไว้ หรือเป็น Agent ย่อย → ไม่ทำอะไร', async ($, on) => {
    const c = await chat($, on)
    await c.turn(95, { agentId: 'sub' })
    expect(c.log.forks).toBe(0)
    await $.command.run({ command: 'cv-noti', args: 'off', ...RUN })
    await c.turn(95)
    expect(c.log.forks).toBe(0)
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('/cv-noti handoff ส่งต่องานจนจบได้ทุก % ไม่ต้องกดปุ่ม และสรุปครั้งเดียว', async ($, on) => {
    const c = await chat($, on)
    await c.turn(30)
    const said = await $.command.run({ command: 'cv-noti', args: 'handoff', ...RUN })
    expect(said.text).toContain('แชทใหม่')
    // เห็นทันทีว่ากำลังทำ
    expect(await c.band()).toContain('ไม่ต้องกดหรือพิมพ์อะไร')
    // พิมพ์ซ้ำระหว่างทำ: ไม่เริ่มซ้อน
    expect((await $.command.run({ command: 'cv-noti', args: 'handoff', ...RUN })).text).toContain('กำลังส่งต่องานอยู่แล้ว')
    await c.clock.advance(400)
    await c.clock.settle()
    expect(c.log.forks).toBe(1)
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toContain('1. รันเทสต์')
    expect(c.log.did.length).toBe(2)
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('/cv-noti handoff สรุปไม่ได้ หรือ Claude ยังทำงานอยู่ → ไม่ล้างแชท และไม่ทิ้งแถบค้าง', async ($, on) => {
    const c = await chat($, on, { reply: undefined })
    const go = async () => {
      await $.command.run({ command: 'cv-noti', args: 'handoff', ...RUN })
      await c.clock.advance(400)
      await c.clock.settle()
    }
    await c.turn(30)
    await go()
    expect(c.log.toasts.join()).toContain('ยังไม่ล้างแชท')
    expect(await c.band()).toBeUndefined()
    c.state.reply = SUMMARY
    c.state.status = 'busy'
    const forks = c.log.forks
    await go()
    expect(c.log.forks).toBe(forks)
    expect(c.log.did).toEqual([])
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('ล้างแชทแล้วส่งไม่ได้และวางไม่ได้ → แสดงสรุปเต็มในแชทให้คัดลอก', async ($, on) => {
    const c = await chat($, on, { submitFails: true, fillFails: true, writeFails: true })
    await c.turn(90)
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.lines.join()).toContain('1. รันเทสต์')
    await c.ui.unmount()
  })

  test('เพดานแชทเล็ก: ขึ้นปุ่มและเก็บสรุปก่อนแอปย่อเอง', async ($, on) => {
    const c = await chat($, on, { compactAt: 134_000 })
    await c.turn(58)
    expect(c.log.files[FILE]).toContain('ขั้นต่อไป')
    expect(await c.band()).toBeUndefined()
    await c.turn(62)
    expect(await c.band()).toContain('62%')
    await c.ui.unmount()
  })

  test('Claude ยังทำงานอยู่ตอนจะล้างแชท → ไม่ล้างแชท และแถบกลับมาให้กดใหม่', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    c.state.status = 'busy'
    const forks = c.log.forks
    await $.turn.start({ turnId: 'x' } as never)
    await c.press('handoff-go')
    expect(c.log.did).toEqual([])
    // ไม่เสียโควตาสรุปทิ้งเปล่าๆ
    expect(c.log.forks).toBe(forks)
    expect(await c.band()).toContain('90%')
    // Agent ย่อยเริ่มทำงานระหว่างที่กำลังสรุป
    c.state.status = 'idle'
    c.state.onFork = async () => { c.state.status = 'busy' }
    await c.press('handoff-go')
    expect(c.log.forks).toBe(forks + 1)
    expect(c.log.did).toEqual([])
    c.state.status = 'idle'
    c.state.onFork = async () => {}
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    await c.ui.unmount()
  })

  test('กดล้างแชทระหว่างที่กำลังเขียนสรุปอยู่ → รอสรุปนั้น ไม่ใช่บอกว่าล้มเหลว', async ($, on) => {
    const c = await chat($, on)
    await c.turn(90)
    // คุยต่อจนถึงจุดเก็บสรุปรอบถัดไป แล้วสรุปเบื้องหลังค้างอยู่
    let finish = () => {}
    c.state.onFork = () => new Promise<void>(r => { finish = r })
    await c.turn(95)
    const before = c.log.forks
    expect(before).toBe(2)
    // ระหว่างล้างแชท ปุ่มต้องไม่โผล่กลับมาให้กดซ้ำ
    let during: string | undefined
    c.state.onClear = async () => { during = await c.band() }
    await c.ui.press({ key: 'handoff-go' })
    await c.clock.advance(100)
    expect(c.log.did).toEqual([])
    // ระหว่างรอ: บอกว่าไม่ต้องทำอะไร และช่องวิ่งไปเรื่อยๆ จนเต็มแล้วเริ่มใหม่
    expect(await c.band()).toContain('ไม่ต้องกดหรือพิมพ์อะไร')
    expect(await c.band()).toContain('■ □ □ □ □')
    await c.clock.advance(300)
    expect(await c.band()).toContain('■ ■ □ □ □')
    await c.clock.advance(900)
    expect(await c.band()).toContain('■ ■ ■ ■ ■')
    await c.clock.advance(300)
    expect(await c.band()).toContain('■ □ □ □ □')
    finish()
    await c.clock.settle()
    expect(c.log.forks).toBe(before)
    expect(during).toContain('กำลังสรุปงาน')
    expect(c.log.did.filter(d => d === '/clear')).toEqual(['/clear'])
    expect(c.log.toasts.join()).not.toContain('ไม่สำเร็จ')
    expect(await c.band()).toBeUndefined()
    await c.ui.unmount()
  })

  test('Windows: เก็บไฟล์ใต้ USERPROFILE แม้มี HOME แบบ Git Bash', async ($, on) => {
    const c = await chat($, on, { env: { HOME: '/c/Users/a', USERPROFILE: 'C:\\Users\\a' } })
    await c.turn(81)
    // เทสต์บน Mac เติมโฟลเดอร์ปัจจุบันนำหน้า path แบบ Windows จึงดูแค่ส่วนท้าย
    expect(Object.keys(c.log.files).join()).toMatch(/C:\\Users\\a\\\.claude\\handoffs\\w-12345678\.md$/)
    await c.ui.unmount()
  })

  const file = (name: string, minutesAgo: number, size = 2_000_000) => ({ name, kind: 'file', size, mtimeMs: NOW - minutesAgo * 60_000, isLink: false })
  const dir = (name: string) => ({ name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false })
  const VIDEO = {
    '/w': [file('.DS_Store', 1), file('script.md', 90, 900), dir('raw'), dir('.cache'), dir('EP1.fcpbundle')],
    '/w/raw': [file('clip.mp4', 3000, 2_400_000_000), file('ซับ.srt', 5), dir('ลึก')],
    '/w/raw/ลึก': [dir('a')],
    '/w/raw/ลึก/a': [file('d3.txt', 7), dir('b')],
    '/w/raw/ลึก/a/b': [file('d4.txt', 1)],
  }

  test('โฟลเดอร์ไม่มี git (เช่นงานตัดต่อ): ไม่เรียก git เลย แนบไฟล์ที่แก้ล่าสุดแทน แล้วส่งต่อได้ครบ', async ($, on) => {
    const c = await chat($, on, { noGit: true, dirs: VIDEO })
    await c.turn(90)
    const text = c.log.files[FILE]!
    expect(c.log.runs).toBe(0)
    expect(text).not.toContain('git')
    expect(text.slice(text.indexOf('- '))).toMatch(/^- raw\/ซับ\.srt · 1\.9 MB · 5 นาทีก่อน\n- raw\/ลึก\/a\/d3\.txt .*\n- script\.md · 900 B · 1 ชั่วโมงก่อน\n- raw\/clip\.mp4 · 2\.2 GB · 2 วันก่อน\n$/)
    // ไม่เข้าโฟลเดอร์ซ่อน คลัง Final Cut หรือลึกเกิน 3 ชั้น
    expect(c.log.listed.sort()).toEqual(['/w', '/w/raw', '/w/raw/ลึก', '/w/raw/ลึก/a'])
    await c.press('handoff-go')
    expect(c.log.did[0]).toBe('/clear')
    expect(c.log.did[1]).toContain('raw/ซับ.srt')
    await c.ui.unmount()
  })

  test('มี git: ใช้ git อย่างเดียว · git อ่านไม่ได้: ใช้รายการไฟล์แทน', async ($, on) => {
    const c = await chat($, on, { gitFails: true, dirs: VIDEO })
    await c.turn(81)
    expect(c.log.runs).toBe(2)
    expect(c.log.files[FILE]).toContain('raw/clip.mp4')
    await c.ui.unmount()
  })

  test('เปิดที่โฟลเดอร์บ้านของเครื่อง: ดูแค่ชั้นแรก ไม่ไปค้น Desktop/Documents', async ($, on) => {
    const c = await chat($, on, { noGit: true, root: '/Users/a', dirs: { '/Users/a': [dir('Documents'), dir('Desktop'), file('note.txt', 2)] } })
    await c.turn(81)
    expect(c.log.listed).toEqual(['/Users/a'])
    expect(Object.values(c.log.files).join()).toContain('note.txt')
    await c.ui.unmount()
  })

  test('โฟลเดอร์คลาวด์ค้าง: รอไม่เกิน 3 วินาที ใช้เท่าที่ได้ · ว่างเปล่าก็ยังส่งต่อได้', async ($, on) => {
    const c = await chat($, on, { noGit: true, dirs: VIDEO, hangs: '/w/raw' })
    await c.turn(90)
    expect(c.log.files[FILE]).toBeUndefined()
    await c.clock.advance(3000)
    await c.clock.settle()
    expect(c.log.files[FILE]).toContain('script.md')
    expect(await c.band()).toContain('90%')
    expect(filesSection([], NOW)).toBe('')
    await c.ui.unmount()
  })

  test('มีงานเบื้องหลังค้าง → เตือนในแถบ', async ($, on) => {
    on('classic.Stop', () => ({}))
    const c = await chat($, on)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [{ id: '1' }] } as never)
    await c.turn(90)
    expect(await c.band()).toContain('90% · ⚠️ มีงานเบื้องหลังค้าง')
    // งานยังไม่จบ ห้ามแนะนำให้กด
    expect(await c.band()).not.toContain('แนะนำ')
    await c.ui.unmount()
  })
})
