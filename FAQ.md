# FAQ — copvang-notify

**ติดตั้งยังไง?** `/plugin marketplace add golfrutchanon/claude-notify` แล้ว `/plugin install copvang-notify@claude-notify` แล้ว `/reload-plugins`

**ลองฟังเสียง?** `/cv-noti test`

**ทำไมตอบจบแล้วไม่ดัง?** มีงานเบื้องหลังหรือ /loop ค้าง หรือปิดเสียงไว้ (`/cv-noti status`)

**ส่งต่องานมีกี่โหมด?** โหมดเดียว เป็นแบบเร็ว: Claude สรุปครั้งเดียวจากแชท แล้วมอสแนบสถานะจริงให้ · ไม่มีแบบ Full เหมือน effortless

**ไม่ใช้ git ส่งต่องานได้ไหม?** ได้ ไม่ต้องตั้งอะไร · โฟลเดอร์มี git แนบสถานะ git · ไม่มี git แนบรายชื่อไฟล์ที่แก้ล่าสุดแทน

**ทำไมคำสั่งเป็น `/cv-noti` ไม่ใช่ `/notify` หรือ `/copvang-…`?** มีชื่อแบรนด์ (CV) ติดไปด้วย และไม่ปนกับสกิลของเจ้าของที่ขึ้นต้น `copvang-` ทั้งหมด · ตั้งแต่ 0.5.0 `/notify` ใช้ไม่ได้แล้ว
