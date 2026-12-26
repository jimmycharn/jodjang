import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyAiAccess } from './_authPackage.js';

const SLIP_PROMPT = `วิเคราะห์รูปสลิปธนาคารนี้และดึงข้อมูลออกมาเป็น JSON:
{
  "amount": <number, จำนวนเงินที่โอน>,
  "date_raw": "<string, วันที่ตามที่เห็นในสลิป คัดลอกมาตรงๆ เช่น '18 ก.พ. 2569' หรือ '18/02/69'>",
  "type": "<string, 'expense' ถ้าเป็นการโอนออก/จ่ายเงิน, 'income' ถ้าเป็นการรับเงิน โดยปกติสลิปจะเป็น expense>",
  "note": "<string, ชื่อผู้รับหรือธนาคาร คำอธิบายสั้นๆ>",
  "ref": "<string, เลขอ้างอิงธุรกรรม ถ้าไม่มีให้ใส่ string ว่าง>"
}
ตอบเป็น JSON เท่านั้น ห้ามใส่ markdown หรือข้อความอื่น`;

const getSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    console.error('Read slip environment is not configured. Missing GEMINI_API_KEY');
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const access = await verifyAiAccess(req, supabaseAdmin, 'slip_reader');
  if (!access.ok) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const { base64Image } = req.body || {};
  if (!base64Image || typeof base64Image !== 'string') {
    return res.status(400).json({ success: false, error: 'ข้อมูลรูปภาพไม่ครบถ้วน' });
  }

  // Guard against oversized payloads (~7MB base64 ≈ 5MB binary image)
  if (base64Image.length > 8 * 1024 * 1024) {
    return res.status(413).json({ success: false, error: 'ไฟล์รูปภาพใหญ่เกินไป (ไม่เกิน 5MB)' });
  }

  const base64Data = base64Image.split(',')[1] || base64Image;
  const mimeType = base64Image.includes('data:')
    ? base64Image.split(';')[0].split(':')[1] || 'image/jpeg'
    : 'image/jpeg';

  const startedAt = Date.now();
  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: SLIP_PROMPT },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: base64Data
                }
              }
            ]
          }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      }
    );

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      return res.status(502).json({
        success: false,
        error: `Gemini Error: ${response.status} - ${errorData.error?.message || JSON.stringify(errorData)}`
      });
    }

    const data = await response.json();
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return res.status(502).json({ success: false, error: 'ไม่ได้รับผลลัพธ์จาก Gemini' });
    }

    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = text.match(/```json\n([\s\S]*?)\n```/);
      if (match) {
        parsed = JSON.parse(match[1]);
      }
    }

    if (!parsed) {
      return res.status(502).json({ success: false, error: 'Failed to parse Gemini response as JSON' });
    }

    // Log slip read for daily quota accounting
    try {
      await supabaseAdmin.from('ai_logs').insert({
        id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
        user_id: access.userId,
        provider: 'slip_gemini',
        input_text: '[slip_image]',
        result: parsed,
        latency_ms: Date.now() - startedAt,
        cost_usd: 0,
        success: true
      });
    } catch {
      // ignore if ai_logs table is missing
    }

    return res.status(200).json({ success: true, data: parsed });
  } catch (error) {
    console.error('Read slip failed:', error.message);
    return res.status(502).json({ success: false, error: error.message });
  }
}
