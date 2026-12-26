// สิ่งที่ copvang-notify เก็บใน $.state: ช่องของแถบ usage ที่ช่องขวาล่างวาด และแถบส่งต่องานเหนือช่องพิมพ์
// (รูปเดียวกับ Meter ใน hooks/usage.ts · ไฟล์นี้ต้องอยู่ได้ด้วยตัวเอง ห้าม import)
declare module 'claude-code' {
  interface PluginState {
    'copvang-notify': {
      meters: { name: string; percent: number; lit: number; level: 'normal' | 'warning' | 'critical'; reset?: string }[]
      /** null = ไม่ขึ้นแถบ · offer = รอผู้ใช้เลือก · working = กำลังสรุปแล้วล้างแชท */
      handoff: { stage: 'offer' | 'working'; percent: number; hasBackground: boolean } | null
      /** จังหวะของช่องสี่เหลี่ยมที่วิ่งระหว่างสรุปงาน */
      frame: number
    }
  }
}
