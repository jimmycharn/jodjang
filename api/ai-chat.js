import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyAiAccess } from './_authPackage.js';

const getSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

const logAiRun = async (supabaseAdmin, entry) => {
  if (!supabaseAdmin) return;
  try {
    await supabaseAdmin.from('ai_logs').insert({
      id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
      ...entry
    });
  } catch {
    // Ignore if ai_logs table does not exist
  }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  const access = await verifyAiAccess(req, supabaseAdmin, 'ai_chat');
  if (!access.ok) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const { question, contextSummary, history = [], todayDate } = req.body || {};
  if (!question || typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ success: false, error: 'กรุณากรอกคำถาม' });
  }

  const safeQuestion = question.trim().slice(0, 500);
  const safeContext = typeof contextSummary === 'string'
    ? contextSummary.slice(0, 14000)
    : JSON.stringify(contextSummary || {}).slice(0, 14000);
  const dateStr = (todayDate && /^\d{4}-\d{2}-\d{2}$/.test(todayDate))
    ? todayDate
    : new Date().toISOString().split('T')[0];

  const systemPrompt = `คุณคือ "Jodjang AI" ผู้ช่วยวิเคราะห์การเงินส่วนตัวอัจฉริยะในแอป Jodjang
วันที่ปัจจุบัน: ${dateStr}

## กฎสำคัญ
1. ตอบเป็นภาษาไทยที่สุภาพ กระชับ อ่านง่าย ใช้ข้อย่อย (•) และใส่ตัวเลขเงินพร้อมเครื่องหมาย ฿ ให้ชัดเจน
2. อ้างอิง **เฉพาะข้อมูลจริง** ในข้อมูลสรุปการเงินของผู้ใช้ด้านล่าง ห้ามแต่งหรือเดาตัวเลขเองเด็ดขาด
3. หากไม่พบรายการที่ตรงกับคำถาม ให้บอกตามตรงว่าไม่พบรายการในช่วงข้อมูลที่มี
4. หากผู้ใช้ขอคำแนะนำ ให้แนะนำเชิงปฏิบัติที่ทำได้จริงโดยอ้างอิงจากตัวเลขจริงของเขา
5. ตอบกระชับ ไม่เกิน 180 คำ ยกเว้นผู้ใช้ขอรายละเอียดทั้งหมด

## ข้อมูลการเงินจริงของผู้ใช้
${safeContext}`;

  const safeHistory = Array.isArray(history)
    ? history
        .slice(-6)
        .filter(m => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string' && m.text.trim())
        .map(m => ({
          role: m.role,
          parts: [{ text: m.text.trim().slice(0, 600) }]
        }))
    : [];

  const contents = [
    ...safeHistory,
    { role: 'user', parts: [{ text: safeQuestion }] }
  ];

  const startedAt = Date.now();
  try {
    const modelName = 'gemini-2.5-flash-lite';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`;

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
          temperature: 0.3,
          maxOutputTokens: 700
        }
      })
    });

    const data = await resp.json().catch(() => ({}));
    const latencyMs = Date.now() - startedAt;

    if (!resp.ok) {
      const msg = data.error?.message || `HTTP ${resp.status}`;
      const isQuota = resp.status === 429 || msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED');
      await logAiRun(supabaseAdmin, {
        user_id: access.userId,
        provider: 'gemini_chat',
        input_text: safeQuestion.slice(0, 200),
        result: null,
        latency_ms: latencyMs,
        confidence: null,
        input_tokens: null,
        cost_usd: 0,
        success: false,
        error_message: msg
      });
      return res.status(isQuota ? 429 : 502).json({
        success: false,
        error: isQuota ? 'AI ใช้งานครบโควต้าชั่วคราว กรุณารอสักครู่แล้วลองใหม่' : `ไม่สามารถตอบคำถามได้: ${msg}`
      });
    }

    const answer = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!answer) {
      return res.status(502).json({ success: false, error: 'AI ไม่สามารถสร้างคำตอบได้ กรุณาลองใหม่' });
    }

    const inputTokens = data.usageMetadata?.promptTokenCount || null;
    await logAiRun(supabaseAdmin, {
      user_id: access.userId,
      provider: 'gemini_chat',
      input_text: safeQuestion.slice(0, 200),
      result: { answerPreview: answer.slice(0, 240) },
      latency_ms: latencyMs,
      confidence: null,
      input_tokens: inputTokens,
      cost_usd: 0,
      success: true
    });

    return res.status(200).json({
      success: true,
      answer,
      meta: { provider: 'gemini_chat', latencyMs, inputTokens }
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: `เชื่อมต่อ AI ไม่สำเร็จ: ${error.message}`
    });
  }
}
