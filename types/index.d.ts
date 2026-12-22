// สิ่งที่ copvang-notify เก็บใน $.state: ช่องของแถบ usage ที่ช่องขวาล่างวาด
// (รูปเดียวกับ Meter ใน hooks/usage.ts · ไฟล์นี้ต้องอยู่ได้ด้วยตัวเอง ห้าม import)
declare module 'claude-code' {
  interface PluginState {
    'copvang-notify': {
      meters: { name: string; percent: number; lit: number; level: 'normal' | 'warning' | 'critical'; reset?: string }[]
    }
  }
}
