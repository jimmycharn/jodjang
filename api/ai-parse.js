import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyAiAccess } from './_authPackage.js';

const buildServerSystemPrompt = (categories, todayDate) => {
  const catsString = (categories && categories.length > 0)
    ? categories.slice(0, 50).map(c => `${String(c.name || '').slice(0, 40)} (${c.type === 'income' ? 'income' : 'expense'})`).join(', ')
    : 'อื่นๆ';

  const dateStr = (todayDate && /^\d{4}-\d{2}-\d{2}$/.test(todayDate))
    ? todayDate
    : new Date().toISOString().split('T')[0];

  return `คุณคือผู้ช่วยวิเคราะห์รายรับรายจ่ายภาษาไทย ตอบกลับเป็น JSON เท่านั้น ห้ามใช้ Markdown code block

## ข้อมูลสำคัญ
- วันที่ปัจจุบัน: ${dateStr}
- หมวดหมู่ที่มี: ${catsString}

## กฎการวิเคราะห์
1. **ชื่อคน vs สิ่งของ**: หากมีคำที่อาจเป็นชื่อคน (เช่น ข้าวหอม, มะลิ, น้ำผึ้ง) ให้พิจารณาบริบท
2. **การจัดหมวดหมู่ตามบริบท**: เลือกจากหมวดหมู่ที่มีเท่านั้น ถ้าไม่แน่ใจใช้ "อื่นๆ"
3. **เกี่ยวกับวันที่**: ไม่มีข้อมูลวันที่ → วันที่ปัจจุบัน, เมื่อวาน → -1 วัน, เมื่อวานซืน → -2 วัน
4. **note**: ใส่รายละเอียดสั้นๆ ที่เป็นประโยชน์
5. **จำนวนเงิน (amount)**: หากไม่ได้ระบุจำนวนเงินหรือราคา ห้ามเดาตัวเลข ให้ใส่ 0

## Format JSON (ต้องตอบ JSON เท่านั้น)
{
  "amount": number,
  "type": "expense" | "income",
  "categoryName": string,
  "date": "YYYY-MM-DD",
  "note": string
}`;
};

const getSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

const getAiConfig = async (supabaseAdmin) => {
  const defaults = {
    provider: 'gemini_groq',
    confidenceThreshold: 75,
    orRoutingMode: 'fallback',
    orModelText: 'google/gemini-2.5-flash-lite',
    orModelAudio: 'google/gemini-2.5-flash-lite'
  };
  if (!supabaseAdmin) return defaults;
  try {
    const { data } = await supabaseAdmin
      .from('app_settings')
      .select('key, value')
      .in('key', ['ai_provider', 'jev_confidence_threshold', 'or_routing_mode', 'or_model_text', 'or_model_audio']);
    const rows = data || [];
    const provider = rows.find(r => r.key === 'ai_provider')?.value || defaults.provider;
    const rawThreshold = parseInt(rows.find(r => r.key === 'jev_confidence_threshold')?.value || '75', 10);
    const confidenceThreshold = !isNaN(rawThreshold) && rawThreshold >= 30 && rawThreshold <= 100 ? rawThreshold : 75;
    const orRoutingMode = rows.find(r => r.key === 'or_routing_mode')?.value || defaults.orRoutingMode;
    const orModelText = rows.find(r => r.key === 'or_model_text')?.value || defaults.orModelText;
    const orModelAudio = rows.find(r => r.key === 'or_model_audio')?.value || defaults.orModelAudio;
    return { provider, confidenceThreshold, orRoutingMode, orModelText, orModelAudio };
  } catch {
    return defaults;
  }
};

const logAiRun = async (supabaseAdmin, entry) => {
  if (!supabaseAdmin) return;
  try {
    await supabaseAdmin.from('ai_logs').insert({
      id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
      ...entry
    });
  } catch {
    // Ignore if ai_logs table is not created yet
  }
};

const callGemini = async (text, systemPrompt, apiKey) => {
  const modelName = 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  const payload = {
    contents: [{ parts: [{ text }] }],
    systemInstruction: { parts: [{ text: systemPrompt }] },
    generationConfig: { response_mime_type: 'application/json' }
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const result = await response.json();

  if (!response.ok) {
    const errorMsg = result.error?.message || '';
    if (response.status === 429 || errorMsg.includes('quota') || errorMsg.includes('RESOURCE_EXHAUSTED')) {
      throw new Error('QUOTA_EXCEEDED');
    }
    throw new Error(errorMsg || `HTTP ${response.status}`);
  }

  if (result.candidates && result.candidates.length > 0) {
    return JSON.parse(result.candidates[0].content.parts[0].text);
  }

  throw new Error('No response from Gemini');
};

const callGeminiAudio = async (audioBase64, audioMimeType, systemPrompt, apiKey) => {
  const modelName = 'gemini-2.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  const audioInstruction = `${systemPrompt}

## คำสั่งเพิ่มเติมสำหรับไฟล์เสียง
- ฟังเสียงพูดภาษาไทยจากไฟล์เสียงแนบ ถอดข้อความที่พูดใส่ในฟิลด์ "transcript" แล้ววิเคราะห์เป็นรายรับหรือรายจ่ายตามกฎด้านบน
- หากไฟล์เสียงเงียบ ไม่มีเสียงพูด หรือฟังไม่รู้เรื่อง ให้ใส่ "transcript": "" และ "amount": 0
- ตอบ JSON เท่านั้น โดยมีฟิลด์: "transcript", "amount", "type", "categoryName", "date", "note"`;

  const payload = {
    contents: [
      {
        parts: [
          {
            inlineData: {
              mimeType: audioMimeType || 'audio/webm',
              data: audioBase64
            }
          },
          {
            text: 'ฟังเสียงภาษาไทยนี้ ถอดคำพูดเป็นข้อความ และวิเคราะห์เป็น JSON รายรับรายจ่าย'
          }
        ]
      }
    ],
    systemInstruction: { parts: [{ text: audioInstruction }] },
    generationConfig: { response_mime_type: 'application/json' }
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (resp.status === 429) {
    throw new Error('QUOTA_EXCEEDED');
  }
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error?.message || `HTTP ${resp.status}`);
  }

  const data = await resp.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) throw new Error('No response from Gemini');

  return JSON.parse(rawText);
};

const callGroq = async (text, systemPrompt, apiKey) => {
  const url = 'https://api.groq.com/openai/v1/chat/completions';

  const payload = {
    model: 'openai/gpt-oss-20b',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text }
    ],
    response_format: { type: 'json_object' },
    temperature: 0.3
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(payload)
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error?.message || `HTTP ${response.status}`);
  }

  if (result.choices && result.choices.length > 0) {
    return JSON.parse(result.choices[0].message.content);
  }

  throw new Error('No response from Groq');
};

// TypeSafe Jev 1.13 via OpenRouter Alpha Decisions API
const callJevClassify = async (text, categories, openRouterKey) => {
  const expenseCats = (categories || []).filter(c => c.type === 'expense');
  const incomeCats = (categories || []).filter(c => c.type === 'income');

  const allCategoryCriteria = {};
  (categories || []).forEach(c => {
    allCategoryCriteria[c.name] = `หมวดหมู่ "${c.name}" (${c.type === 'income' ? 'รายรับ' : 'รายจ่าย'})`;
  });
  if (Object.keys(allCategoryCriteria).length === 0) {
    allCategoryCriteria['อื่นๆ'] = 'หมวดหมู่อื่นๆ';
  }

  const requestBody = {
    model: 'typesafe/jev-1.13',
    state: {
      user_text: text,
      expense_categories: expenseCats.map(c => c.name),
      income_categories: incomeCats.map(c => c.name)
    },
    questions: {
      tx_type: {
        type: 'choice',
        instructions: 'ข้อความนี้เป็นรายจ่าย (expense) หรือรายรับ (income)?',
        criteria: {
          expense: 'การจ่ายเงิน ซื้อของ ค่าอาหาร ค่ารถ ให้เงินคนอื่น โอนออก ชำระค่าบริการ',
          income: 'การรับเงิน เงินเดือน โบนัส ขายของได้ รับจ้าง รายได้ โอนเข้า'
        }
      },
      category: {
        type: 'choice',
        instructions: 'เลือกหมวดหมู่ที่เหมาะสมที่สุดจากรายการที่มีให้ตรงกับบริบทข้อความภาษาไทย',
        criteria: allCategoryCriteria
      }
    }
  };

  const response = await fetch('https://openrouter.ai/api/alpha/decisions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${openRouterKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://jodjang.vercel.app',
      'X-OpenRouter-Title': 'Jodjang'
    },
    body: JSON.stringify(requestBody)
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.answers) {
    throw new Error(result.error?.message || `Jev HTTP ${response.status}`);
  }

  const txTypeAns = result.answers.tx_type || {};
  const catAns = result.answers.category || {};
  const chosenType = txTypeAns.choice === 'income' ? 'income' : 'expense';
  const chosenCategory = catAns.choice || 'อื่นๆ';

  const typeProb = txTypeAns.probabilities?.[chosenType] ?? null;
  const catProb = catAns.probabilities?.[chosenCategory] ?? null;
  const confidence = catProb !== null && typeProb !== null
    ? Number(((typeProb + catProb) / 2).toFixed(4))
    : (catProb ?? typeProb ?? null);

  // Extract token count & USD cost (TypeSafe Jev 1.13 = $0.042 / 1M input tokens, output = $0)
  const usage = result.usage || {};
  const inputTokens = Number(usage.prompt_tokens ?? usage.input_tokens) || Math.ceil(JSON.stringify(requestBody).length / 3);
  const costUsd = usage.cost !== undefined && usage.cost !== null
    ? Number(usage.cost)
    : Number(((inputTokens * 0.042) / 1_000_000).toFixed(8));

  return {
    type: chosenType,
    categoryName: chosenCategory,
    confidence,
    inputTokens,
    costUsd,
    probabilities: {
      type: txTypeAns.probabilities || null,
      category: catAns.probabilities || null
    }
  };
};

// Lightweight Thai amount + relative date extractor for Jev-only mode
const extractAmountAndDate = (text, todayDate) => {
  const cleanText = String(text || '').replace(/,/g, '');
  // Prefer number next to บาท/฿ or the last standalone number
  const bahtMatch = cleanText.match(/(\d+(?:\.\d{1,2})?)\s*(?:บาท|฿)/);
  const allNums = cleanText.match(/\d+(?:\.\d{1,2})?/g);
  const amount = bahtMatch
    ? parseFloat(bahtMatch[1])
    : (allNums && allNums.length > 0 ? parseFloat(allNums[allNums.length - 1]) : 0);

  // Relative Thai dates
  const baseDate = todayDate && /^\d{4}-\d{2}-\d{2}$/.test(todayDate)
    ? new Date(Number(todayDate.slice(0, 4)), Number(todayDate.slice(5, 7)) - 1, Number(todayDate.slice(8, 10)))
    : new Date();

  if (text.includes('เมื่อวานซืน')) {
    baseDate.setDate(baseDate.getDate() - 2);
  } else if (text.includes('เมื่อวาน')) {
    baseDate.setDate(baseDate.getDate() - 1);
  } else {
    const dayMatch = text.match(/วันที่\s*(\d{1,2})/);
    if (dayMatch) {
      const dNum = parseInt(dayMatch[1], 10);
      if (dNum >= 1 && dNum <= 31) baseDate.setDate(dNum);
    }
  }

  const date = `${baseDate.getFullYear()}-${String(baseDate.getMonth() + 1).padStart(2, '0')}-${String(baseDate.getDate()).padStart(2, '0')}`;
  const note = String(text || '')
    .replace(/(\d[\d,]*(?:\.\d{1,2})?)\s*(?:บาท|฿)?/g, '')
    .replace(/เมื่อวานซืน|เมื่อวาน|วันนี้/g, '')
    .trim() || String(text || '').trim();

  return { amount, date, note };
};

const callOpenRouterText = async (text, systemPrompt, openRouterKey, model) => {
  const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${openRouterKey}`,
      'HTTP-Referer': 'https://jodjang.vercel.app',
      'X-Title': 'Jodjang'
    },
    body: JSON.stringify({
      model: model || 'google/gemini-2.5-flash-lite',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: text }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error?.message || `OpenRouter HTTP ${resp.status}`);
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty response from OpenRouter');
  return JSON.parse(content);
};

const callOpenRouterAudio = async (audioBase64, audioMimeType, systemPrompt, openRouterKey, model) => {
  const fmt = audioMimeType.includes('mp4') ? 'mp4'
    : audioMimeType.includes('ogg') ? 'ogg'
    : audioMimeType.includes('wav') ? 'wav'
    : audioMimeType.includes('mp3') || audioMimeType.includes('mpeg') ? 'mp3'
    : 'webm';

  const audioInstruction = `${systemPrompt}

## คำสั่งเพิ่มเติมสำหรับไฟล์เสียง
- ฟังเสียงพูดภาษาไทยจากไฟล์เสียงแนบ ถอดข้อความที่พูดใส่ในฟิลด์ "transcript" แล้ววิเคราะห์เป็นรายรับหรือรายจ่ายตามกฎด้านบน
- หากไฟล์เสียงเงียบ ไม่มีเสียงพูด หรือฟังไม่รู้เรื่อง ให้ใส่ "transcript": "" และ "amount": 0
- ตอบ JSON เท่านั้น โดยมีฟิลด์: "transcript", "amount", "type", "categoryName", "date", "note"`;

  const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${openRouterKey}`,
      'HTTP-Referer': 'https://jodjang.vercel.app',
      'X-Title': 'Jodjang'
    },
    body: JSON.stringify({
      model: model || 'google/gemini-2.5-flash-lite',
      messages: [
        { role: 'system', content: audioInstruction },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'ฟังเสียงภาษาไทยนี้ ถอดคำพูดเป็นข้อความ และวิเคราะห์เป็น JSON รายรับรายจ่าย' },
            { type: 'input_audio', input_audio: { data: audioBase64, format: fmt } }
          ]
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error?.message || `OpenRouter Audio HTTP ${resp.status}`);
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error('Empty response from OpenRouter Audio');
  return JSON.parse(content);
};

const runGeminiOrGroq = async (text, systemPrompt, geminiApiKey, groqApiKey, openRouterKey = null, orRoutingMode = 'fallback', orModelText = 'google/gemini-2.5-flash-lite') => {
  let lastErrorMsg = null;

  if (orRoutingMode === 'openrouter_first' && openRouterKey) {
    try {
      const data = await callOpenRouterText(text, systemPrompt, openRouterKey, orModelText);
      return { data, engine: `openrouter:${orModelText}` };
    } catch (error) {
      lastErrorMsg = error.message;
      console.warn('OpenRouter text failed, falling back:', error.message);
    }
  }

  if (geminiApiKey) {
    try {
      const data = await callGemini(text, systemPrompt, geminiApiKey);
      return { data, engine: 'gemini' };
    } catch (error) {
      lastErrorMsg = error.message;
      console.warn('Gemini failed, trying fallback:', error.message);
    }
  }

  if (orRoutingMode !== 'openrouter_first' && openRouterKey) {
    try {
      const data = await callOpenRouterText(text, systemPrompt, openRouterKey, orModelText);
      return { data, engine: `openrouter:${orModelText}` };
    } catch (error) {
      lastErrorMsg = error.message;
      console.warn('OpenRouter fallback failed, trying Groq:', error.message);
    }
  }

  if (groqApiKey) {
    try {
      const data = await callGroq(text, systemPrompt, groqApiKey);
      return { data, engine: 'groq' };
    } catch (error) {
      const detail = lastErrorMsg ? ` (${lastErrorMsg})` : '';
      throw Object.assign(new Error(`Groq Error: ${error.message}${detail}`), { status: 502 });
    }
  }

  if (lastErrorMsg === 'QUOTA_EXCEEDED') {
    throw Object.assign(new Error('Gemini API quota หมด กรุณารอสักครู่แล้วลองใหม่'), { status: 429 });
  }
  throw Object.assign(new Error(lastErrorMsg || 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY, OPENROUTER_API_KEY หรือ GROQ_API_KEY บนเซิร์ฟเวอร์'), { status: 502 });
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;

  const { text, audioBase64, audioMimeType, categories = [], todayDate, overrideProvider, skipLog = false } = req.body || {};
  const isAudioMode = typeof audioBase64 === 'string' && audioBase64.length > 0;
  if (!isAudioMode && (!text || typeof text !== 'string' || !text.trim())) {
    return res.status(400).json({ success: false, error: 'ข้อมูลไม่ครบถ้วน' });
  }
  const safeText = isAudioMode ? '' : text.trim().slice(0, 500);
  const systemPrompt = buildServerSystemPrompt(categories, todayDate);

  const supabaseAdmin = getSupabaseAdmin();
  const access = await verifyAiAccess(req, supabaseAdmin, 'voice');
  if (!access.ok) {
    return res.status(access.status).json({ success: false, error: access.error });
  }

  const callerUserId = access.userId;
  const aiConfig = await getAiConfig(supabaseAdmin);
  // Only Admin can override provider or skip logging (for live benchmark)
  const provider = (access.isAdmin && overrideProvider) ? overrideProvider : aiConfig.provider;
  const confidenceThreshold = aiConfig.confidenceThreshold;
  const shouldSkipLog = Boolean(access.isAdmin && skipLog);
  const startedAt = Date.now();

  if (isAudioMode) {
    if (!geminiApiKey && !openRouterKey) {
      return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY หรือ OPENROUTER_API_KEY สำหรับวิเคราะห์เสียง' });
    }
    const cleanBase64 = audioBase64.replace(/^data:[^,]+,/i, '').trim();
    if (!cleanBase64 || cleanBase64.length > 3_500_000) {
      return res.status(400).json({ success: false, error: 'ไฟล์เสียงไม่ถูกต้องหรือมีขนาดใหญ่เกินไป' });
    }
    const safeMime = (typeof audioMimeType === 'string' && audioMimeType.startsWith('audio/'))
      ? audioMimeType.split(';')[0].trim()
      : 'audio/webm';

    try {
      let audioData = null;
      let audioEngine = 'gemini_audio';
      let lastAudioErr = null;

      const tryGeminiAud = async () => {
        if (!geminiApiKey) return;
        try {
          audioData = await callGeminiAudio(cleanBase64, safeMime, systemPrompt, geminiApiKey);
          audioEngine = 'gemini_audio';
        } catch (err) {
          lastAudioErr = err;
        }
      };
      const tryOrAud = async () => {
        if (!openRouterKey) return;
        try {
          audioData = await callOpenRouterAudio(cleanBase64, safeMime, systemPrompt, openRouterKey, aiConfig.orModelAudio);
          audioEngine = `openrouter_audio:${aiConfig.orModelAudio}`;
        } catch (err) {
          lastAudioErr = err;
        }
      };

      if (aiConfig.orRoutingMode === 'openrouter_first' && openRouterKey) {
        await tryOrAud();
        if (!audioData) await tryGeminiAud();
      } else {
        await tryGeminiAud();
        if (!audioData) await tryOrAud();
      }

      if (!audioData) throw lastAudioErr || new Error('ไม่สามารถวิเคราะห์เสียงได้');

      const latencyMs = Date.now() - startedAt;
      const transcript = String(audioData?.transcript || '').trim();

      if (!transcript && !(Number(audioData?.amount) > 0)) {
        return res.status(200).json({
          success: false,
          error: 'ไม่ได้ยินเสียงพูด กรุณาลองพูดใหม่อีกครั้ง',
          meta: { provider: audioEngine, latencyMs }
        });
      }

      if (!shouldSkipLog) {
        await logAiRun(supabaseAdmin, {
          user_id: callerUserId,
          provider: audioEngine,
          input_text: (transcript || '[voice audio]').slice(0, 200),
          result: audioData,
          latency_ms: latencyMs,
          confidence: null,
          input_tokens: null,
          cost_usd: 0,
          success: true
        });
      }

      return res.status(200).json({
        success: true,
        data: audioData,
        meta: { provider: audioEngine, latencyMs }
      });
    } catch (error) {
      const latencyMs = Date.now() - startedAt;
      if (!shouldSkipLog) {
        await logAiRun(supabaseAdmin, {
          user_id: callerUserId,
          provider: 'gemini_audio',
          input_text: '[voice audio]',
          result: null,
          latency_ms: latencyMs,
          confidence: null,
          input_tokens: null,
          cost_usd: 0,
          success: false,
          error_message: error.message
        });
      }
      const status = error.message === 'QUOTA_EXCEEDED' ? 429 : 502;
      const errMsg = error.message === 'QUOTA_EXCEEDED'
        ? 'Gemini API quota หมด กรุณารอสักครู่แล้วลองใหม่'
        : `วิเคราะห์เสียงไม่สำเร็จ: ${error.message}`;
      return res.status(status).json({ success: false, error: errMsg, meta: { provider: 'gemini_audio', latencyMs } });
    }
  }

  try {
    let finalData = null;
    let usedEngine = provider;
    let confidence = null;
    let inputTokens = null;
    let costUsd = 0;

    if (provider === 'jev_only') {
      if (!openRouterKey) {
        throw Object.assign(new Error('ยังไม่ได้ตั้งค่า OPENROUTER_API_KEY บนเซิร์ฟเวอร์'), { status: 500 });
      }
      const extracted = extractAmountAndDate(safeText, todayDate);
      const jevRes = await callJevClassify(safeText, categories, openRouterKey);
      finalData = {
        amount: extracted.amount,
        date: extracted.date,
        note: extracted.note,
        type: jevRes.type,
        categoryName: jevRes.categoryName
      };
      usedEngine = 'jev_only';
      confidence = jevRes.confidence;
      inputTokens = jevRes.inputTokens;
      costUsd = jevRes.costUsd;
    } else if (provider === 'hybrid_jev') {
      if (!openRouterKey) {
        throw Object.assign(new Error('ยังไม่ได้ตั้งค่า OPENROUTER_API_KEY บนเซิร์ฟเวอร์'), { status: 500 });
      }
      const [llmRes, jevRes] = await Promise.all([
        runGeminiOrGroq(safeText, systemPrompt, geminiApiKey, groqApiKey, openRouterKey, aiConfig.orRoutingMode, aiConfig.orModelText),
        callJevClassify(safeText, categories, openRouterKey)
      ]);
      finalData = {
        ...llmRes.data,
        type: jevRes.type,
        categoryName: jevRes.categoryName
      };
      usedEngine = 'hybrid_jev';
      confidence = jevRes.confidence;
      inputTokens = jevRes.inputTokens;
      costUsd = jevRes.costUsd;
    } else {
      const llmRes = await runGeminiOrGroq(safeText, systemPrompt, geminiApiKey, groqApiKey, openRouterKey, aiConfig.orRoutingMode, aiConfig.orModelText);
      finalData = llmRes.data;
      usedEngine = llmRes.engine;
    }

    const latencyMs = Date.now() - startedAt;
    let lowConfidence = false;
    if (typeof confidence === 'number' && Math.round(confidence * 100) < confidenceThreshold) {
      lowConfidence = true;
      if (finalData) finalData.categoryName = 'อื่นๆ';
    }

    if (!shouldSkipLog) {
      await logAiRun(supabaseAdmin, {
        user_id: callerUserId,
        provider: usedEngine,
        input_text: safeText.slice(0, 200),
        result: finalData,
        latency_ms: latencyMs,
        confidence,
        input_tokens: inputTokens,
        cost_usd: costUsd,
        success: true
      });
    }

    return res.status(200).json({
      success: true,
      data: finalData,
      meta: { provider: usedEngine, latencyMs, confidence, confidenceThreshold, lowConfidence, inputTokens, costUsd }
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    if (!shouldSkipLog) {
      await logAiRun(supabaseAdmin, {
        user_id: callerUserId,
        provider,
        input_text: safeText.slice(0, 200),
        result: null,
        latency_ms: latencyMs,
        confidence: null,
        input_tokens: null,
        cost_usd: 0,
        success: false,
        error_message: error.message
      });
    }
    return res.status(error.status || 502).json({
      success: false,
      error: error.message,
      meta: { provider, latencyMs }
    });
  }
}
