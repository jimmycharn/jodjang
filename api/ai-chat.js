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
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (!geminiApiKey && !openRouterKey) {
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY หรือ OPENROUTER_API_KEY บนเซิร์ฟเวอร์' });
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
วันที่ปัจจุบัน: ${dateStr} (ใช้ปี พ.ศ. ตามฟิลด์ todayThaiBE / currentMonthThaiBE ในข้อมูลด้านล่างเสมอ ห้ามแปลงปี พ.ศ. ผิด)

## กฎสำคัญ
1. ตอบเป็นภาษาไทยที่สุภาพ กระชับ อ่านง่าย ใช้ข้อย่อย (•) และใส่ตัวเลขเงินพร้อมเครื่องหมาย ฿ ให้ชัดเจน
2. อ้างอิง **เฉพาะข้อมูลจริง** ในข้อมูลสรุปการเงินของผู้ใช้ด้านล่าง ห้ามแต่งหรือเดาตัวเลขเองเด็ดขาด
3. หากผู้ใช้ถามถึงรายการเฉพาะเจาะจง (เช่น ก๋วยเตี๋ยว, กาแฟ, ชื่อคน/ร้าน) ให้ดูทั้งใน "keywordMatches" และใน "currentMonthTransactions" (ฟิลด์ n=โน้ต, c=หมวด, a=จำนวนเงิน, t=in/out, d=วันที่) แล้วรวมยอดจริงให้ครบถ้วน
4. หากไม่พบรายการที่ตรงกับคำถามเลยจริงๆ ค่อยบอกตามตรงว่าไม่พบรายการ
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
    // Load admin-configured OpenRouter chat model & routing mode
    let orModelChat = 'google/gemini-2.5-flash-lite';
    let orRoutingMode = 'fallback';
    if (supabaseAdmin) {
      try {
        const { data: setRows } = await supabaseAdmin
          .from('app_settings')
          .select('key, value')
          .in('key', ['or_model_chat', 'or_routing_mode']);
        for (const r of (setRows || [])) {
          if (r.key === 'or_model_chat' && r.value) orModelChat = r.value.trim();
          if (r.key === 'or_routing_mode' && r.value) orRoutingMode = r.value.trim();
        }
      } catch {
        // use defaults
      }
    }

    let answer = null;
    let usedProvider = 'gemini_chat';
    let inputTokens = null;
    let lastError = null;
    let lastWasQuota = false;

    const tryGeminiDirect = async () => {
      if (!geminiApiKey) return;
      try {
        const modelName = 'gemini-2.5-flash-lite';
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${geminiApiKey}`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents,
            systemInstruction: { parts: [{ text: systemPrompt }] },
            generationConfig: { temperature: 0.3, maxOutputTokens: 700 }
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok) {
          answer = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
          usedProvider = 'gemini_chat';
          inputTokens = data.usageMetadata?.promptTokenCount || null;
        } else {
          const msg = data.error?.message || `HTTP ${resp.status}`;
          lastError = msg;
          lastWasQuota = resp.status === 429 || msg.includes('quota') || msg.includes('RESOURCE_EXHAUSTED');
        }
      } catch (err) {
        lastError = `Gemini Network Error: ${err.message}`;
      }
    };

    const tryOpenRouter = async () => {
      if (!openRouterKey) return;
      try {
        const orMessages = [
          { role: 'system', content: systemPrompt },
          ...safeHistory.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.parts[0].text })),
          { role: 'user', content: safeQuestion }
        ];
        const orResp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${openRouterKey}`,
            'HTTP-Referer': 'https://jodjang.vercel.app',
            'X-Title': 'Jodjang'
          },
          body: JSON.stringify({
            model: orModelChat,
            messages: orMessages,
            temperature: 0.3,
            max_tokens: 700
          })
        });
        const orData = await orResp.json().catch(() => ({}));
        if (orResp.ok) {
          answer = orData.choices?.[0]?.message?.content?.trim() || null;
          usedProvider = `openrouter:${orModelChat}`;
          inputTokens = orData.usage?.prompt_tokens || null;
          lastWasQuota = false;
        } else {
          lastError = orData.error?.message || `OpenRouter HTTP ${orResp.status}`;
        }
      } catch (err) {
        lastError = `OpenRouter Network Error: ${err.message}`;
      }
    };

    if (orRoutingMode === 'openrouter_first' && openRouterKey) {
      await tryOpenRouter();
      if (!answer) await tryGeminiDirect();
    } else {
      await tryGeminiDirect();
      if (!answer) await tryOpenRouter();
    }

    const latencyMs = Date.now() - startedAt;

    if (!answer) {
      await logAiRun(supabaseAdmin, {
        user_id: access.userId,
        provider: usedProvider,
        input_text: safeQuestion.slice(0, 200),
        result: null,
        latency_ms: latencyMs,
        confidence: null,
        input_tokens: null,
        cost_usd: 0,
        success: false,
        error_message: lastError || 'Empty response'
      });
      return res.status(lastWasQuota ? 429 : 502).json({
        success: false,
        error: lastWasQuota
          ? 'AI ใช้งานครบโควต้าชั่วคราว กรุณารอสักครู่แล้วลองใหม่'
          : `ไม่สามารถตอบคำถามได้: ${lastError || 'กรุณาลองใหม่'}`
      });
    }

    await logAiRun(supabaseAdmin, {
      user_id: access.userId,
      provider: usedProvider,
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
      meta: { provider: usedProvider, latencyMs, inputTokens }
    });
  } catch (error) {
    return res.status(502).json({
      success: false,
      error: `เชื่อมต่อ AI ไม่สำเร็จ: ${error.message}`
    });
  }
}
