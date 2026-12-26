// copvang-notify — เสียงแจ้งเตือนสไตล์ก๊อปวาง สำหรับ Claude Code (Terminal และแอป Claude Desktop)
//
// เสียงหลัก Glass ×4 แล้วปิดด้วย Hero ×1 ดังเมื่อ:
//   done  Claude ตอบจบจริง และไม่มีงานเบื้องหลัง/งานตั้งเวลาค้าง (classic.Stop)
//   ask   Claude ถามคำถามรอคุณตอบ (tool.call ของ AskUserQuestion)
//   perm  Claude ขออนุญาต (classic.PermissionRequest)
// เสียงสั้นดังครั้งเดียว:
//   fail     คำสั่งล้มเหลว → ตุ๊บ (Basso) ครั้งแรกของแต่ละรอบเท่านั้น
//
// ไม่ใช้ afplay / ไม่เรียกโปรแกรมภายนอก: อ่านไฟล์เสียงมาตรฐานในเครื่อง
// (Mac /System/Library/Sounds · Windows C:\Windows\Media) แล้วเล่นผ่าน $.audio.play
// จึงทำงานได้ทั้งใน Terminal และแอป Claude Desktop · หาไฟล์ไม่เจอ = เงียบ ไม่ error
//
// แถบ usage: แชท (Context Window) = % ที่ใช้ไปของแชท · 5H · 7D (โควตา) พร้อมเวลารีเซ็ต
// วาดในช่องขวาล่างข้างชื่อโมเดล (SessionMode) บรรทัดเดียว ไม่มีชื่อมอสนำหน้า · /cv-noti bar on|off
//
// ส่งต่องาน: แชทถึงราว 70% ขึ้นแถบเหนือช่องพิมพ์ให้กดล้างแชท · ราว 80% เขียนสรุปเก็บเป็นไฟล์สำรองเอง
// ไม่ล้างแชทเอง · /cv-noti handoff on|off
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import {
  DEFAULTS, HELP, LABEL, MAC_DIR, SEQUENCE, SOUND_NAME, TONES, WIN_DIR,
  apply, isOn, openedText, parseCommand, settingsOf, statusText, windowsPlayCommand,
} from './logic.ts'
import type { Part, Settings, Tone } from './logic.ts'
import { GIT_COMMANDS, LOADING_MS, filesSection, firstMessage, gitSection, handoffPath, handoffPrompt, isCompacted, isComplete, isSkipped, loadingText, marksOf, shouldWrite, type WorkFile } from './handoff.ts'
import { buildClips, fromBase64 } from './sound.ts'
import type { Clip } from './sound.ts'
import { BAR, CELLS, COLOR, contextPercent, meters } from './usage.ts'
import type { Meter, UsageInput } from './usage.ts'

// ความจำของ session นี้ (เริ่มใหม่ทุก session.start และหลัง reload)
let settings: Settings = DEFAULTS
let platform: 'mac' | 'win' | undefined
let mainBusyUntil = 0
let failRang = false
const tones = new Map<Tone, Promise<{ name: string; bytes: Uint8Array } | undefined>>()
type Ready = { clips: Clip[]; ms: number[]; paths: string[] }
const clips = new Map<string, Promise<Ready>>()

const quiet = (): undefined => undefined

// ---------------------------------------------------------------------------
// แถบ usage ที่แถบล่าง

let usage: UsageInput | undefined
let ticker: Timer | undefined
let watcher: Timer | undefined
/** จำนวนโทเคนที่เห็นล่าสุด · ว่าง = แชทเพิ่งเริ่ม เพิ่งย่อ หรือเพิ่งล้างแชท */
let seenTokens: number | undefined
let isWatching = false
/** สิ่งที่ช่องขวาล่างวาด · เปลี่ยนค่านี้แล้วแอปวาดใหม่เอง */
const shown = atom({ plugin: 'copvang-notify', key: 'meters' } as const, [] as Meter[])

/** คำนวณช่องใหม่จากค่าล่าสุด · ปิดอยู่หรือยังไม่มีข้อมูล = ว่าง (ช่องขวาล่างกลับเป็นของแอป) */
async function paintBar($: EngineInterface): Promise<void> {
  try {
    const next = settings.bar && usage ? meters(usage, await $.clock.now()) : []
    await update($, shown, () => next)
  } catch {
    // แถบต้องไม่ทำให้งานของ Claude สะดุด
  }
}

/** อ่านตัวเลขล่าสุดจากแอป (ไม่เสียโทเคน) แล้ววาด · ใช้ตอนเริ่มและทุกนาทีให้เวลารีเซ็ตเดิน */
async function refreshBar($: EngineInterface): Promise<void> {
  try {
    const asked = await read($, offer)
    if (settings.bar || settings.handoff || asked) {
      const u = await $.session.usage({ breakdown: 'summary' })
      usage = { contextPercent: contextPercent(u.context), rateLimits: u.rateLimits }
      // แถบล้างแชทค้างอยู่: ให้ % ตรงกับแถบล่างเสมอ · แชทถูกย่อแล้วก็หายไปเอง
      const percent = Math.round(usage.contextPercent ?? 0)
      if (asked?.stage === 'offer' && isCompacted(percent, asked.percent)) await resetHandoff($)
      else if (percent > 0) {
        // ถึงจุดแล้วขึ้นแถบเลย ไม่รอ Claude ตอบจบ: รอบยาวๆ แอปอาจย่อแชทไปก่อน และหลัง reload ไม่มีรอบให้จบ
        // ไม่มี tokens = เพิ่งย่อหรือล้างแชท ตัวเลขยังเป็นค่าประมาณ ห้ามขึ้นแถบจากค่านี้
        const isDue = settings.handoff && u.context.tokens !== undefined && percent >= marksOf(u.context).offer
        await update($, offer, o =>
          o?.stage === 'offer' ? { ...o, percent } : o === null && isDue ? { stage: 'offer' as const, percent, hasBackground } : o)
      }
    }
  } catch {
    // อ่านไม่ได้ ใช้ค่าเดิม
  }
  await paintBar($)
}

// ---------------------------------------------------------------------------
// ส่งต่องานเมื่อแชทใกล้เต็ม

type Offer = { stage: 'offer' | 'working'; percent: number; hasBackground: boolean }
/** แถบเหนือช่องพิมพ์ */
const offer = atom({ plugin: 'copvang-notify', key: 'handoff' } as const, null)
/** จังหวะของช่องที่วิ่งระหว่างสรุป · เดินเฉพาะตอนกำลังสรุป */
const frame = atom({ plugin: 'copvang-notify', key: 'frame' } as const, 0)
/** สรุปล่าสุดของแชทนี้ · ว่าง = ยังไม่มี หรือคุยต่อไปแล้วจนสรุปเก่า */
let summary: { text: string; path: string | undefined } | undefined
let savedAt = 0
let hasBackground = false
let writing: Promise<typeof summary> | undefined
/** นับรอบการคุย ใช้ดูว่ามีข้อความใหม่แทรกระหว่างเขียนสรุปไหม */
let turns = 0

async function resetHandoff($: EngineInterface): Promise<void> {
  summary = undefined
  savedAt = 0
  await update($, offer, () => null)
}

/** สถานะจริงของงานตอนนี้ (คนเขียนสรุปไม่มีเครื่องมือ จึงให้มอสอ่านเอง) · มี git ใช้ git · ไม่มีใช้รายการไฟล์ */
async function readState($: EngineInterface): Promise<string> {
  return (await readGit($)) || (await readFiles($))
}

/** ไม่ใช่โฟลเดอร์ git หรืออ่านไม่ได้ = ว่าง */
async function readGit($: EngineInterface): Promise<string> {
  try {
    // ห้ามเรียก git ถ้าไม่ใช่โฟลเดอร์ git: Mac ที่ไม่เคยลงจะเด้งหน้าต่างให้ติดตั้งเครื่องมือนักพัฒนา
    if ((await $.session.repo()) === null) return ''
    const root = await $.session.root()
    const out = await Promise.all(
      GIT_COMMANDS.map(async args => {
        const r = await $.process.run(['git', '-C', root, ...args], { timeoutMs: 5000 })
        return r.exitCode === 0 ? r.stdout : ''
      }),
    )
    return gitSection(out[0] ?? '', out[1] ?? '')
  } catch {
    return ''
  }
}

const MAX_DEPTH = 3
const MAX_FOLDERS = 80

/** ไฟล์ที่แก้ล่าสุดในโฟลเดอร์งาน ลึกไม่เกิน 3 ชั้น · เกิน 3 วินาทีใช้เท่าที่ได้ (โฟลเดอร์บนคลาวด์อาจช้า) */
async function readFiles($: EngineInterface): Promise<string> {
  const files: WorkFile[] = []
  try {
    const root = await $.session.root()
    const sep = root.includes('\\') ? '\\' : '/'
    const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
    // เปิดที่โฟลเดอร์บ้านของเครื่อง: ดูแค่ชั้นแรก ไม่ไปค้น Desktop/Documents จน Mac เด้งขอสิทธิ์
    const depth = root === home ? 0 : MAX_DEPTH
    let level = ['']
    const walk = async (): Promise<void> => {
      for (let d = 0, seen = 0; d <= depth && level.length > 0 && seen < MAX_FOLDERS; d++) {
        const folders = level.slice(0, MAX_FOLDERS - seen)
        seen += folders.length
        const next: string[] = []
        await Promise.all(
          folders.map(async folder => {
            for (const f of await $.fs.list(folder ? `${root}${sep}${folder}` : root).catch(() => [])) {
              if (isSkipped(f.name)) continue
              const path = folder ? `${folder}${sep}${f.name}` : f.name
              if (f.kind === 'dir') next.push(path)
              else if (f.kind === 'file') files.push({ path, size: f.size, mtimeMs: f.mtimeMs })
            }
          }),
        )
        level = next
      }
    }
    await Promise.race([walk(), $.clock.sleep(3000)])
    return filesSection(files, await $.clock.now())
  } catch {
    return ''
  }
}

/** ที่เก็บไฟล์สรุปของแชทนี้ · ไม่รู้โฟลเดอร์บ้านของเครื่อง = undefined */
async function summaryPath($: EngineInterface): Promise<string | undefined> {
  // USERPROFILE ก่อน: บน Windows ค่า HOME อาจเป็น /c/Users/… ซึ่งเขียนไฟล์ผิดที่ · Mac ไม่มี USERPROFILE
  const home = (await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))
  return home ? handoffPath(home, await $.session.root(), await $.session.id()) : undefined
}

/** ไฟล์สรุปเดิมของแชทนี้ · ยังไม่มีหรืออ่านไม่ได้ = undefined */
async function readSummaryFile($: EngineInterface): Promise<string | undefined> {
  try {
    const path = await summaryPath($)
    return path ? await $.fs.read(path) : undefined
  } catch {
    return undefined
  }
}

/** สรุปที่ทันปัจจุบัน · กำลังเขียนอยู่ให้รอ แล้วเขียนใหม่ถ้าคุยต่อไปแล้ว · ไม่สำเร็จ = undefined */
async function writeSummary($: EngineInterface, previous?: string): Promise<typeof summary> {
  while (writing) {
    await writing
    if (summary) return summary
  }
  writing = makeSummary($, previous).finally(() => {
    writing = undefined
  })
  return writing
}

/** ให้ Claude สรุปแชทนี้แบบแยกออกไป (ไม่เพิ่มข้อความในแชท) แล้วเก็บเป็นไฟล์ */
async function makeSummary($: EngineInterface, previous?: string): Promise<typeof summary> {
  const turn = turns
  try {
    let text = ''
    // ขาด "ค้างอยู่" หรือ "ขั้นต่อไป" แชทใหม่จะไปต่อไม่ถูก: ให้เขียนใหม่ 1 ครั้ง
    for (let i = 0; i < 2 && !isComplete(text); i++) {
      const reply = await $.model.fork({ prompt: handoffPrompt(previous) })
      if (!reply.isAnswered) return undefined
      text = reply.text.trim()
    }
    if (!isComplete(text)) return undefined
    text += await readState($)
    let path: string | undefined
    try {
      const to = await summaryPath($)
      if (to) {
        await $.fs.write(to, `${text}\n`)
        path = to
      }
    } catch {
      // เขียนไฟล์ไม่ได้ ยังมีสรุปในความจำ ใช้ส่งต่อได้
    }
    const made = { text, path }
    if (turn === turns) summary = made
    return made
  } catch {
    return undefined
  }
}

/** หลังตอบจบแต่ละรอบ: ดู % แล้วเขียนสรุปหรือถาม · force = ผู้ใช้สั่ง /cv-noti handoff now */
async function checkHandoff($: EngineInterface, force = false): Promise<void> {
  try {
    if (!force && !(await loadSettings($)).handoff) return
    if ((await read($, offer))?.stage === 'working') return
    const turn = turns
    const { context } = await $.session.usage({ breakdown: 'summary' })
    const percent = Math.round(contextPercent(context) ?? 0)
    const marks = marksOf(context)
    if (percent < Math.min(marks.write, marks.offer) && !force) return await resetHandoff($)
    const willOffer = force || percent >= marks.offer
    if (force || shouldWrite(percent, savedAt, marks)) {
      const made = await writeSummary($)
      if (made) {
        savedAt = percent
        if (!force) $.ui.toast(`📝 แชทใช้ไป ${percent}% · ${made.path ? 'เก็บสรุปงานไว้เป็นไฟล์แล้ว' : 'สรุปงานไว้แล้ว แต่เก็บเป็นไฟล์ไม่ได้'}`)
      } else if (force) {
        $.ui.toast('⚠️ ยังสรุปงานไม่ได้ ลองใหม่หลัง Claude ตอบจบ')
        return
      }
    }
    // ผู้ใช้ส่งข้อความใหม่ไปแล้ว: รอถามตอนจบรอบนั้น · กดล้างแชทไปแล้วระหว่างเขียน: ห้ามถามซ้ำ
    if (willOffer && turn === turns)
      await update($, offer, o => (o?.stage === 'working' ? o : { stage: 'offer' as const, percent, hasBackground }))
  } catch {
    // ส่งต่องานต้องไม่ทำให้งานของ Claude สะดุด
  }
}

/**
 * มีงานรันอยู่ไหม · คำสั่งล้างแชทจะรอคิวจนว่าง ถ้าสั่งตอนนี้มันจะไปล้างทีหลัง โดยที่คุณอาจพิมพ์คุยไปแล้ว
 */
async function isBusy($: EngineInterface): Promise<boolean> {
  const status = (await $.session.info().catch(quiet))?.state?.status
  if (status === undefined || status === 'idle') return false
  $.ui.toast('Claude หรือ Agent ย่อยยังทำงานอยู่ จึงยังไม่ล้างแชท รอจบแล้วกดใหม่')
  return true
}

/** ผู้ใช้กดปุ่ม: สรุปตอนนั้นเสมอ (ต่อจากไฟล์เดิมถ้ามี) → ล้างแชท → ส่งสรุปเข้าแชทใหม่ */
async function clearAndContinue($: EngineInterface, asked: Offer): Promise<void> {
  const turn = turns
  let message: string | undefined
  let isCleared = false
  const loading = $.clock.every(LOADING_MS, () => void update($, frame, n => n + 1).catch(quiet))
  try {
    if (await isBusy($)) return
    const previous = await readSummaryFile($)
    summary = undefined // สรุปที่เขียนไว้เบื้องหลังใช้เป็นฉบับก่อนเท่านั้น
    const made = await writeSummary($, previous)
    if (!made) {
      $.ui.toast('⚠️ สรุปงานไม่สำเร็จ จึงยังไม่ล้างแชท')
      return
    }
    if (turn !== turns) {
      $.ui.toast('มีข้อความใหม่ระหว่างสรุป จึงยังไม่ล้างแชท')
      return
    }
    if (await isBusy($)) return // เช็กอีกครั้ง เพราะสรุปใช้เวลา
    message = firstMessage(made.text, made.path)
    await $.command.run({ command: 'clear', args: '' })
    isCleared = true
    await resetHandoff($)
    await $.prompt.submit({ text: message })
  } catch {
    if (isCleared && message) {
      // ล้างแชทแล้วแต่ส่งไม่ได้: วางไว้ในช่องพิมพ์ให้กดส่งเอง
      const filled = await $.prompt.fill({ text: message }).catch(() => ({ isFilled: false }))
      if (filled.isFilled) $.ui.toast('ล้างแชทแล้ว สรุปอยู่ในช่องพิมพ์ กดส่งได้เลย')
      else $.ui.log(`⚠️ ล้างแชทแล้วแต่ส่งสรุปเข้าแชทใหม่ไม่ได้ คัดลอกข้อความนี้ไปส่งเอง\n\n${message}`)
    } else $.ui.toast('⚠️ ล้างแชทไม่สำเร็จ แชทเดิมยังอยู่ครบ')
  } finally {
    loading.cancel()
    await update($, frame, () => 0).catch(quiet)
    // ยังไม่ได้ล้างแชท: แถบอยู่ต่อให้กดใหม่ได้
    await update($, offer, () => (isCleared ? null : asked)).catch(quiet)
  }
}

/**
 * ดูทุก 1 วินาทีว่าแชทเปลี่ยนไหม (อ่านในเครื่อง ไม่เสียโทเคน) เปลี่ยนแล้วค่อยวาดใหม่
 * ต้องดูเอง เพราะแอปส่ง session.measure เฉพาะตอนจบรอบ: ย่อแชทกลางรอบแล้วแถบจะค้างเลขเดิม
 */
async function watchChat($: EngineInterface): Promise<void> {
  if (isWatching) return
  isWatching = true
  try {
    const { tokens } = (await $.session.usage()).context
    if (tokens === seenTokens) return
    seenTokens = tokens
    await refreshBar($)
    // แชทถูกย่อหรือถูกล้าง: สรุปและแถบเดิมใช้ไม่ได้แล้ว
    if (tokens === undefined && (await read($, offer))?.stage !== 'working') await resetHandoff($)
  } catch {
    // อ่านไม่ได้ รอรอบหน้า
  } finally {
    isWatching = false
  }
}

async function loadSettings($: EngineInterface): Promise<Settings> {
  try {
    settings = settingsOf(await $.store.get('settings'))
  } catch {
    // อ่านไม่ได้ ใช้ค่าในความจำ
  }
  return settings
}

async function saveSettings($: EngineInterface, s: Settings): Promise<void> {
  settings = s
  await $.store.set('settings', s).catch(quiet)
}

async function detectPlatform($: EngineInterface): Promise<void> {
  try {
    const p = (await $.session.info()).platform
    platform = p === 'macos' ? 'mac' : p === 'windows' ? 'win' : undefined
  } catch {
    platform = undefined
  }
}

/** ไฟล์เสียงแรกที่มีจริงในเครื่อง · ไม่มี = undefined (เงียบ) */
function loadTone($: EngineInterface, tone: Tone): Promise<{ name: string; bytes: Uint8Array } | undefined> {
  let found = tones.get(tone)
  if (!found) {
    found = (async () => {
      const mac = [MAC_DIR + TONES[tone].mac]
      const win = TONES[tone].win.map(n => WIN_DIR + n)
      const order = platform === 'win' ? [...win, ...mac] : [...mac, ...win]
      for (const path of order) {
        try {
          if (!(await $.fs.exists(path))) continue
          const { base64 } = await $.fs.read(path, { as: 'bytes' })
          return { name: path, bytes: fromBase64(base64) }
        } catch {
          // ไฟล์นี้อ่านไม่ได้ ลองไฟล์ถัดไป
        }
      }
      return undefined
    })()
    tones.set(tone, found)
  }
  return found
}

function prepare($: EngineInterface, part: Part): Promise<Ready> {
  const key = SEQUENCE[part].join('+')
  let ready = clips.get(key)
  if (!ready) {
    ready = (async () => {
      const files = (await Promise.all(SEQUENCE[part].map(t => loadTone($, t)))).filter(
        (f): f is { name: string; bytes: Uint8Array } => f !== undefined,
      )
      return { ...buildClips(files), paths: files.map(f => f.name) }
    })().catch(() => ({ clips: [], ms: [], paths: [] }))
    clips.set(key, ready)
  }
  return ready
}

/** เล่นเสียงของจังหวะนั้นจนจบ (ไม่โยน error) */
async function playSequence($: EngineInterface, part: Part): Promise<void> {
  const { clips: list, ms, paths } = await prepare($, part)
  // Windows: เครื่องเล่นเสียงของ Claude Code ไม่มีบน Windows จึงให้ PowerShell เล่นไฟล์เอง
  if (paths.length > 0 && paths.every(p => p.startsWith(WIN_DIR)) && (await playOnWindows($, paths))) return
  for (let i = 0; i < list.length; i++) {
    const started = await $.clock.now()
    try {
      await $.audio.play(list[i]!)
    } catch {
      return // เครื่องนี้เล่นเสียงไม่ได้: เงียบ
    }
    // เครื่องเล่นบางที่ตอบกลับทันทีไม่รอจบ: รอให้ครบความยาวก่อนเล่นชิ้นถัดไป
    if (i < list.length - 1) {
      const left = ms[i]! - ((await $.clock.now()) - started)
      if (left > 50) await $.clock.sleep(left)
    }
  }
}

/** เล่นไฟล์ WAV ต่อกันด้วย PowerShell (มีในทุกเครื่อง Windows) · สำเร็จคืน true */
async function playOnWindows($: EngineInterface, paths: readonly string[]): Promise<boolean> {
  try {
    const r = await $.process.run(windowsPlayCommand(paths), { timeoutMs: 60_000 })
    return r.exitCode === 0
  } catch {
    return false // เรียก PowerShell ไม่ได้: ลองเครื่องเล่นของ Claude Code แทน
  }
}

/** เสียงตามค่าตั้ง · เสียงหลักไม่ซ้อนกัน (ถาม + ขออนุญาต พร้อมกันจะดังชุดเดียว) */
async function ring($: EngineInterface, part: Part): Promise<void> {
  try {
    if (!isOn(await loadSettings($), part)) return
    if (SEQUENCE[part].length > 1) {
      const now = await $.clock.now()
      if (now < mainBusyUntil) return
      const { ms } = await prepare($, part)
      mainBusyUntil = now + Math.max(1000, ms.reduce((a, b) => a + b, 0))
    }
    await playSequence($, part)
  } catch {
    // เสียงต้องไม่ทำให้งานของ Claude สะดุด
  }
}

async function test($: EngineInterface): Promise<void> {
  for (const part of ['done', 'fail'] as const) {
    await playSequence($, part).catch(quiet)
    await $.clock.sleep(700).catch(quiet)
  }
}

const isUserStop = (text: string | undefined): boolean =>
  /doesn't want to proceed|rejected|interrupted|user denied|ผู้ใช้ปฏิเสธ/i.test(text ?? '')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const started = await next(e)
    failRang = false
    mainBusyUntil = 0
    await resetHandoff($).catch(quiet)
    await detectPlatform($)
    await loadSettings($)
    // แถบ usage: วาดทันที แล้วเดินเวลารีเซ็ตทุก 1 นาที · อ่านค่าตั้งใหม่ด้วย เผื่อเปิดหรือปิดจากแชทอื่น
    ticker?.cancel()
    ticker = $.clock.every(60_000, () => void loadSettings($).then(() => refreshBar($)))
    watcher?.cancel()
    watcher = $.clock.every(1000, () => void watchChat($))
    seenTokens = (await $.session.usage().catch(quiet))?.context.tokens
    await refreshBar($)
    await $.command.register({
      name: 'cv-noti',
      description: 'เปิดเสียง แถบ % และส่งต่องาน แล้วบอกสถานะ · /cv-noti off ปิดทั้งหมด · /cv-noti handoff now ส่งงานไปแชทใหม่',
      argumentHint: '[test | status | on | off | bar | handoff | <จังหวะ> on|off]',
      immediate: true,
    }).catch(quiet)
    // เตรียมเสียงหลักไว้ก่อน จะได้ดังทันทีตอนต้องใช้
    void prepare($, 'done')
    return started
  })

  on('command.run', { command: 'cv-noti' }, async ($, e) => {
    const cmd = parseCommand(e.args)
    const now = await loadSettings($)
    if (cmd.kind === 'test') {
      void test($)
      const order = ['done', 'fail'] as const
      return {
        text: [
          '🔊 กำลังเล่นทุกเสียงตามลำดับ (ราว 10 วินาที):',
          ...order.map((p, i) => `  ${i + 1}. ${SOUND_NAME[p]} — ${LABEL[p]}${p === 'done' ? ' / ถามคำถาม / ขออนุญาต' : ''}`),
          now.enabled ? '' : '⚠️ ตอนนี้เสียงปิดอยู่ (ทดสอบดังได้) · พิมพ์ /cv-noti เพื่อเปิดใช้งานจริง',
        ].filter(Boolean).join('\n'),
      }
    }
    if (cmd.kind === 'handoffNow') {
      // เริ่มจากตัวตั้งเวลา เพราะคำสั่งต้องจบก่อน
      $.clock.after(300, () => void checkHandoff($, true))
      return { text: '📝 กำลังสรุปงาน เสร็จแล้วปุ่มล้างแชทจะขึ้นเหนือช่องพิมพ์' }
    }
    if (cmd.kind === 'status') return { text: statusText(now) }
    if (cmd.kind === 'help') return { text: HELP }
    if (cmd.kind === 'unknown') return { text: `ไม่รู้จัก "${cmd.word}"\n${HELP}` }
    const s = apply(now, cmd)
    await saveSettings($, s)
    if (cmd.kind === 'bar') {
      await refreshBar($)
      return {
        text: s.bar
          ? '📊 เปิดแถบ usage ที่แถบล่างแล้ว (แชท · 5H · 7D พร้อมเวลารีเซ็ต)'
          : '⬜ ปิดแถบ usage ที่แถบล่างแล้ว · /cv-noti bar on เพื่อเปิด',
      }
    }
    if (cmd.kind === 'handoff') {
      if (!s.handoff) await update($, offer, () => null)
      return {
        text: s.handoff
          ? '📝 เปิดส่งต่องานแล้ว · แชทถึงราว 70% มีปุ่มล้างแชทขึ้นเหนือช่องพิมพ์ · ราว 80% เก็บสรุปเป็นไฟล์ให้เอง'
          : '⬜ ปิดส่งต่องานแล้ว · /cv-noti handoff on เพื่อเปิด',
      }
    }
    if (cmd.kind === 'part') {
      const isPartOn = s.parts[cmd.part]
      return { text: `${isPartOn ? '✅ เปิด' : '⬜ ปิด'}เสียง: ${LABEL[cmd.part]}${isPartOn && !now.enabled ? '\n(เปิดสวิตช์ใหญ่ให้แล้วด้วย)' : ''}` }
    }
    // /cv-noti (on) หรือ /cv-noti off: มีผลกับแถบและส่งต่องานด้วย
    await refreshBar($)
    if (s.enabled) return { text: openedText(now, s) }
    await update($, offer, () => null)
    return { text: '🔕 ปิด copvang-notify แล้ว (เสียง · แถบ % · ส่งต่องาน) · พิมพ์ /cv-noti เพื่อเปิด' }
  })

  // ตัวเลข usage ขยับ (หลังแต่ละรอบ หรือโควตาขยับ 1%): วาดแถบใหม่
  on('session.measure', async ($, e, next) => {
    const result = await next(e)
    // อ่านใหม่ทั้งชุด: ตัวเลขที่มากับเหตุการณ์นี้ไม่บอกจุดที่แอปจะย่อแชท
    await refreshBar($)
    return result
  })

  // ช่องขวาล่างข้างชื่อโมเดล: ชื่อ · แถบ ━ สีฟ้า/เทา (75% ขึ้นไปสีส้ม · 90% ขึ้นไปสีแดง) · % ตัวหนา · เวลารีเซ็ต
  // ช่องนี้วาดได้แค่ตัวหนังสือ จึงใช้ตัวอักษรแทนกราฟิก · ป้ายเดิมของแอปต่อท้ายไว้เหมือนเดิม
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    const list = await read($, shown)
    const engine = await next(e)
    if (list.length === 0) return engine
    const { Box, Text } = $.ui.resolve(e)
    // ตัวหนังสือก้อนเดียว ไม่มีช่องว่างของกล่องคั่น เพื่อให้ใส่ในช่องแคบได้มากที่สุด
    const runs = list.flatMap((m, i) => {
      const color = COLOR[m.level]
      return [
        Text({ children: `${i > 0 ? '  ' : ''}${m.name}` }),
        Text({ color, children: BAR.repeat(m.lit) }),
        Text({ color: COLOR.rest, children: BAR.repeat(CELLS - m.lit) }),
        Text({ bold: true, color, children: `${m.percent}%` }),
        m.reset ? Text({ children: ` ${m.reset}` }) : null,
      ]
    })
    return Box({
      flexDirection: 'row',
      gap: 'md',
      alignItems: 'center',
      children: [Box({ key: 'usage', children: Text({ wrap: 'truncate-end', children: runs }) }), engine],
    })
  })

  // รอบใหม่ของการคุย (ไม่ใช่ Agent ย่อย): เสียงล้มเหลวกลับมาดังได้อีก 1 ครั้ง
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      failRang = false
      turns++
      summary = undefined // คุยต่อแล้วสรุปเก่า · แถบล้างแชทค้างไว้ตามเดิม
    }
    return next(e)
  })

  // จบรอบ: ค่อยดูว่าแชทใกล้เต็มไหม (ทำนอก hook เพราะสรุปได้หลังรอบจบแล้วเท่านั้น)
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && e.reason === 'answer') $.clock.after(300, () => void checkHandoff($))
    return result
  })

  // แถบส่งต่องานเหนือช่องพิมพ์ · ขึ้นเฉพาะตอนต้องเลือก
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const o = await read($, offer)
    if (o === null || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    if (o.stage === 'working') {
      // ผู้ใช้เคยไม่แน่ใจว่าต้องทำอะไรต่อ: ตัวใหญ่ อยู่กลาง มีช่องวิ่ง และบอกว่าแค่รอ
      return Box({
        key: 'handoff',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        gap: 'sm',
        paddingY: 'md',
        children: [
          Text({ size: 'title', weight: 'bold', color: 'text', children: '📝 กำลังสรุปงาน…' }),
          Text({ size: 'title', weight: 'bold', color: 'text', children: loadingText(await read($, frame)) }),
          Text({ size: 'heading', weight: 'semibold', color: 'text', children: 'รอสักครู่ ไม่ต้องกดหรือพิมพ์อะไร' }),
          Text({ color: 'text', children: 'เสร็จแล้วจะล้างแชท และเริ่มแชทใหม่ทำงานต่อให้เอง' }),
        ],
      })
    }
    return Box({
      key: 'handoff',
      flexDirection: 'row',
      gap: 'md',
      alignItems: 'center',
      justifyContent: 'space-between',
      children: [
        Text({
          children: o.hasBackground
            ? `แชทใช้ไป ${o.percent}% · ⚠️ มีงานเบื้องหลังค้าง`
            : `แชทใช้ไป ${o.percent}% แนะนำให้กดปุ่มด้านขวาเพื่อ →`,
        }),
        Button({
          key: 'handoff-go',
          label: '📝สรุป→🧹ล้างแชท→📦ส่งงาน→🆕แชทใหม่',
          variant: 'primary',
          onPress: async () => {
            await update($, offer, () => ({ ...o, stage: 'working' as const }))
            $.clock.after(50, () => void clearAndContinue($, o))
          },
        }),
      ],
    })
  })

  // (ข) Claude ถามคำถาม: ดังก่อนกล่องคำถามขึ้น (next รอจนคุณตอบ)
  on('tool.call', { tool: 'AskUserQuestion' }, ($, e, next) => {
    void ring($, 'ask')
    return next(e)
  })

  // คำสั่งล้มเหลว: ตุ๊บครั้งแรกของรอบ · คุณกดปฏิเสธ/หยุดเอง ไม่นับ
  on('tool.call', async ($, e, next) => {
    const ran = await next(e)
    if (ran.isError === true && !failRang && !isUserStop(ran.text)) {
      failRang = true
      void ring($, 'fail')
    }
    return ran
  })

  // (ค) ขออนุญาต
  on('classic.PermissionRequest', ($, e, next) => {
    void ring($, 'perm')
    return next(e)
  })

  // (ก) ตอบจบจริง: ไม่มีงานเบื้องหลัง ไม่มีงานตั้งเวลา และไม่มี hook อื่นสั่งให้ทำต่อ
  on('classic.Stop', async ($, e, next) => {
    const result = await next(e)
    const isBlocked = (result as { decision?: unknown } | undefined)?.decision === 'block'
    const isWaiting = (e.background_tasks?.length ?? 0) > 0 || (e.session_crons?.length ?? 0) > 0
    hasBackground = isWaiting
    if (!isBlocked && !isWaiting) void ring($, 'done')
    return result
  })
}
