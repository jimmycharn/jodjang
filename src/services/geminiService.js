import { toLocalDateString } from '../lib/utils';
import { supabase } from '../lib/supabase';

const buildSystemPrompt = (categories) => {
  let catsString = "อื่นๆ";
  if (categories && categories.length > 0) {
    catsString = categories.map(c => `${c.name} (${c.type})`).join(", ");
  }

  const today = new Date();
  const dateStr = toLocalDateString(today);
  const dayName = today.toLocaleDateString('th-TH', { weekday: 'long' });

  return `คุณคือผู้ช่วยวิเคราะห์รายรับรายจ่ายภาษาไทย ตอบกลับเป็น JSON เท่านั้น ห้ามใช้ Markdown code block

## ข้อมูลสำคัญ
- วันที่ปัจจุบัน: ${dateStr} (${dayName})
- หมวดหมู่ที่มี: ${catsString}

## กฎการวิเคราะห์
1. **ชื่อคน vs สิ่งของ**: หากมีคำที่อาจเป็นชื่อคน (เช่น ข้าวหอม, มะลิ, น้ำผึ้ง) ให้พิจารณาบริบท:
   - "ให้เงินข้าวหอมไปโรงเรียน" → ข้าวหอม = ชื่อคน, หมวด = การศึกษา/ลูก
   - "ซื้อข้าวหอมมะลิ 5 กิโล" → ข้าวหอมมะลิ = สินค้า, หมวด = อาหาร

2. **การจัดหมวดหมู่ตามบริบท**:
   - "ให้เงิน/ค่าขนม + ไปโรงเรียน" → การศึกษา, ลูก, หรือ อื่นๆ
   - "ให้เงินแม่/พ่อ" → ครอบครัว หรือ อื่นๆ
   - "ค่ารถ/แท็กซี่/Grab" → เดินทาง
   - "กินข้าว/อาหาร/ชานม" → อาหาร

3. **เกี่ยวกับวันที่**
   - ไม่มีข้อมูลวันที่ในประโยค → วันที่ปัจจุบัน
   - คำที่บอกวันที่แบบภาษาพูดทั่วไปเช่น เมื่อวาน → วันที่ปัจจุบัน - 1 วัน
   - คำที่บอกวันที่แบบภาษาพูดทั่วไปเช่น เมื่อวานซืน → วันที่ปัจจุบัน - 2 วัน
   - บอกวันที่มาอย่างเดียวเช่น เมื่อวันที่ 5 → ให้หมายถึงวันที่ 5 เดือนปัจจุบัน ยกเว้นจะระบุเดือนด้วย

4. **note**: ใส่รายละเอียดที่เป็นประโยชน์ เช่น "ให้ข้าวหอมไปโรงเรียน", "ค่าอาหารกลางวัน"

5. **จำนวนเงิน (amount)**: หากในข้อความไม่ได้ระบุจำนวนเงินหรือราคา ห้ามเดาตัวเลข ให้ใส่ 0

6. **ถ้าไม่แน่ใจหมวด**: ให้ใช้ "อื่นๆ" แทนการเดาผิด

## Format JSON (ต้องตอบ JSON เท่านั้น)
{
  "amount": number,
  "type": "expense" | "income",
  "categoryName": string (ต้องเป็นหมวดที่มีอยู่หรือ "อื่นๆ"),
  "date": "YYYY-MM-DD",
  "note": string (สรุปสั้นๆ)
}`;
};

export const processWithGemini = async (text, categories, options = {}) => {
  const todayDate = toLocalDateString(new Date());

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const response = await fetch('/api/ai-parse', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text,
        categories: (categories || []).map(c => ({ name: c.name, type: c.type })),
        todayDate,
        ...options
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      return { success: false, error: result.error || `HTTP ${response.status}`, meta: result.meta };
    }

    return { success: true, data: result.data, meta: result.meta };
  } catch (error) {
    return { success: false, error: `ไม่สามารถเชื่อมต่อ AI ได้: ${error.message}` };
  }
};

export const processAudioWithGemini = async (audioBase64, audioMimeType, categories) => {
  const todayDate = toLocalDateString(new Date());

  try {
    const { data: { session } } = await supabase.auth.getSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const response = await fetch('/api/ai-parse', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        audioBase64,
        audioMimeType,
        categories: (categories || []).map(c => ({ name: c.name, type: c.type })),
        todayDate
      })
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      return { success: false, error: result.error || `HTTP ${response.status}`, meta: result.meta };
    }

    return { success: true, data: result.data, meta: result.meta };
  } catch (error) {
    return { success: false, error: `ไม่สามารถเชื่อมต่อ AI ได้: ${error.message}` };
  }
};

export default processWithGemini;
