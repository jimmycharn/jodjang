import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyAiAccess } from './_authPackage.js';

const SLIP_PROMPT = `วิเคราะห์รูปสลิปธนาคารไทยนี้และดึงข้อมูลออกมาเป็น JSON:
{
  "amount": <number, จำนวนเงินที่โอน>,
  "date_raw": "<string, วันที่ตามที่เห็นในสลิป คัดลอกมาตรงๆ เช่น '18 ก.พ. 2569' หรือ '18/02/69'>",
  "sender_name": "<string, ชื่อผู้โอนเงิน ตามที่ปรากฏในสลิป ถ้าไม่เห็นใส่ string ว่าง>",
  "receiver_name": "<string, ชื่อผู้รับเงินหรือร้านค้าปลายทาง ตามที่ปรากฏในสลิป ถ้าไม่เห็นใส่ string ว่าง>",
  "memo": "<string, บันทึกช่วยจำ/หมายเหตุในสลิป ถ้าไม่มีใส่ string ว่าง>",
  "type": "<string, 'expense' ถ้าเป็นการโอนออก/จ่ายเงิน, 'income' ถ้าเป็นการรับเงิน>",
  "note": "<string, คำอธิบายสั้นๆ>",
  "ref": "<string, เลขอ้างอิงธุรกรรม ถ้าไม่มีให้ใส่ string ว่าง>"
}
ตอบเป็น JSON เท่านั้น ห้ามใส่ markdown หรือข้อความอื่น`;

const getSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

const normalizePersonName = (raw) =>
  String(raw || '')
    .toLowerCase()
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|บจก\.?|หจก\.?|บริษัท|ร้าน|mr\.?|mrs\.?|ms\.?|miss)\s*/gi, '')
    .replace(/[.,()\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const matchesOwnAccount = (slipName, ownNamesList) => {
  const normSlip = normalizePersonName(slipName);
  if (!normSlip || normSlip.length < 2) return false;

  for (const ownRaw of ownNamesList) {
    const normOwn = normalizePersonName(ownRaw);
    if (!normOwn || normOwn.length < 2) continue;

    // Direct full or partial match
    if (normSlip.includes(normOwn) || normOwn.includes(normSlip)) {
      return true;
    }

    // Match first meaningful name token (handles masked surnames like "นาย ยุทธศักดิ์ ท.")
    const ownFirst = normOwn.split(' ').find(t => t.length >= 3);
    if (ownFirst && normSlip.includes(ownFirst)) {
      return true;
    }
  }
  return false;
};

const classifySlipWithJev = async (contextText, type, categories, openRouterKey) => {
  const scopedCats = (categories || []).filter(c => c.type === type);
  const catCriteria = {};
  scopedCats.forEach(c => {
    catCriteria[c.name] = `หมวดหมู่ "${c.name}" (${type === 'income' ? 'รายรับ' : 'รายจ่าย'})`;
  });
  if (Object.keys(catCriteria).length === 0) {
    catCriteria['อื่นๆ'] = 'หมวดหมู่อื่นๆ';
  }

  const requestBody = {
    model: 'typesafe/jev-1.13',
    state: {
      text: contextText,
      type
    },
    decisions: [
      {
        name: 'category',
        description: `เลือกหมวดหมู่ที่เหมาะสมที่สุดสำหรับรายการ${type === 'income' ? 'รายรับ' : 'รายจ่าย'}จากสลิปธนาคารนี้`,
        criteria: catCriteria
      }
    ]
  };

  const resp = await fetch('https://openrouter.ai/api/alpha/decisions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${openRouterKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'https://jodjang.vercel.app',
      'X-Title': 'Jodjang'
    },
    body: JSON.stringify(requestBody)
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data.error?.message || `OpenRouter HTTP ${resp.status}`);
  }

  const dec = data.decisions?.category;
  const inputTokens = data.usage?.prompt_tokens ?? data.usage?.input_tokens ?? null;
  const costUsd = typeof data.usage?.cost === 'number'
    ? data.usage.cost
    : (inputTokens ? (inputTokens / 1_000_000) * 0.042 : 0);

  return {
    categoryName: dec?.value || 'อื่นๆ',
    confidence: typeof dec?.confidence === 'number' ? dec.confidence : null,
    inputTokens,
    costUsd
  };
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

  const { base64Image, categories = [], userAccountNames = '' } = req.body || {};
  if (!base64Image || typeof base64Image !== 'string') {
    return res.status(400).json({ success: false, error: 'ข้อมูลรูปภาพไม่ครบถ้วน' });
  }

  if (base64Image.length > 8 * 1024 * 1024) {
    return res.status(413).json({ success: false, error: 'ไฟล์รูปภาพใหญ่เกินไป (ไม่เกิน 5MB)' });
  }

  const base64Data = base64Image.split(',')[1] || base64Image;
  const mimeType = base64Image.includes('data:')
    ? base64Image.split(';')[0].split(':')[1] || 'image/jpeg'
    : 'image/jpeg';

  const startedAt = Date.now();
  try {
    // 1. Read slip text via Gemini Vision + fetch app AI settings in parallel
    const [visionResp, appSettingsRes] = await Promise.all([
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiApiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: SLIP_PROMPT },
                { inline_data: { mime_type: mimeType, data: base64Data } }
              ]
            }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json'
            }
          })
        }
      ),
      supabaseAdmin
        ? supabaseAdmin.from('app_settings').select('key, value').in('key', ['ai_provider', 'jev_confidence_threshold'])
        : Promise.resolve({ data: [] })
    ]);

    if (!visionResp.ok) {
      const errorData = await visionResp.json().catch(() => ({}));
      return res.status(502).json({
        success: false,
        error: `Gemini Error: ${visionResp.status} - ${errorData.error?.message || JSON.stringify(errorData)}`
      });
    }

    const visionData = await visionResp.json();
    const text = visionData.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return res.status(502).json({ success: false, error: 'ไม่ได้รับผลลัพธ์จาก Gemini' });
    }

    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      const match = text.match(/```json\n([\s\S]*?)\n```/);
      if (match) parsed = JSON.parse(match[1]);
    }

    if (!parsed) {
      return res.status(502).json({ success: false, error: 'Failed to parse Gemini response as JSON' });
    }

    // 2. Resolve income / expense / self-transfer from user's own bank account names
    const ownNamesList = String(userAccountNames || '')
      .split(/[,;\n]+/)
      .map(s => s.trim())
      .filter(Boolean);

    const senderName = String(parsed.sender_name || '').trim();
    const receiverName = String(parsed.receiver_name || '').trim();
    const memo = String(parsed.memo || '').trim();

    let resolvedType = parsed.type === 'income' ? 'income' : 'expense';
    let directionDetected = null;
    let isSelfTransfer = false;
    let counterparty = '';
    let finalNote = String(parsed.note || '').trim();

    if (ownNamesList.length > 0) {
      const senderIsMe = matchesOwnAccount(senderName, ownNamesList);
      const receiverIsMe = matchesOwnAccount(receiverName, ownNamesList);

      if (receiverIsMe && !senderIsMe) {
        resolvedType = 'income';
        directionDetected = 'income';
        counterparty = senderName;
        finalNote = senderName ? `รับโอนจาก ${senderName}` : 'รับโอนเงิน';
      } else if (senderIsMe && !receiverIsMe) {
        resolvedType = 'expense';
        directionDetected = 'expense';
        counterparty = receiverName;
        finalNote = receiverName ? `โอนให้ ${receiverName}` : 'โอนเงินออก';
      } else if (senderIsMe && receiverIsMe) {
        resolvedType = 'expense';
        directionDetected = 'self';
        isSelfTransfer = true;
        counterparty = receiverName;
        finalNote = 'โอนระหว่างบัญชีตัวเอง';
      }
    }

    if (!directionDetected) {
      counterparty = resolvedType === 'income' ? senderName : receiverName;
      if (!finalNote && counterparty) {
        finalNote = resolvedType === 'income' ? `รับโอนจาก ${counterparty}` : `โอนให้ ${counterparty}`;
      }
    }

    if (memo && !finalNote.includes(memo)) {
      finalNote = finalNote ? `${finalNote} (${memo})` : memo;
    }

    // 3. Classify category with TypeSafe Jev AI (when Admin enabled Jev / Hybrid)
    const appRows = appSettingsRes?.data || [];
    const aiProvider = appRows.find(r => r.key === 'ai_provider')?.value || 'gemini_groq';
    const thresholdPct = parseInt(appRows.find(r => r.key === 'jev_confidence_threshold')?.value || '75', 10) || 75;
    const openRouterKey = process.env.OPENROUTER_API_KEY;

    let categoryName = parsed.categoryName || '';
    let confidence = null;
    let lowConfidence = false;
    let jevInputTokens = null;
    let jevCostUsd = 0;

    if (
      !isSelfTransfer &&
      openRouterKey &&
      (aiProvider === 'jev_only' || aiProvider === 'hybrid_jev') &&
      Array.isArray(categories) &&
      categories.length > 0
    ) {
      try {
        const contextText = `${resolvedType === 'income' ? 'รายรับ' : 'รายจ่าย'}: ${finalNote || counterparty || 'โอนเงิน'}`;
        const jevRes = await classifySlipWithJev(contextText, resolvedType, categories, openRouterKey);
        confidence = jevRes.confidence;
        jevInputTokens = jevRes.inputTokens;
        jevCostUsd = jevRes.costUsd;

        const confPct = typeof confidence === 'number' ? Math.round(confidence * 100) : 100;
        if (confPct >= thresholdPct) {
          categoryName = jevRes.categoryName;
          lowConfidence = false;
        } else {
          categoryName = 'อื่นๆ';
          lowConfidence = true;
        }
      } catch (jevErr) {
        console.warn('Slip Jev classification failed:', jevErr.message);
      }
    }

    const finalPayload = {
      ...parsed,
      type: resolvedType,
      note: finalNote || 'สลิปโอนเงิน',
      sender_name: senderName,
      receiver_name: receiverName,
      memo,
      counterparty,
      directionDetected,
      isSelfTransfer,
      categoryName,
      confidence,
      confidenceThreshold: thresholdPct,
      lowConfidence
    };

    // 4. Log slip read (and Jev cost if used) for quota & monthly cost tracking
    try {
      await supabaseAdmin.from('ai_logs').insert({
        id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
        user_id: access.userId,
        provider: jevInputTokens ? 'slip_jev' : 'slip_gemini',
        input_text: (finalPayload.note || '[slip_image]').slice(0, 200),
        result: {
          amount: finalPayload.amount,
          type: finalPayload.type,
          categoryName: finalPayload.categoryName,
          lowConfidence: finalPayload.lowConfidence
        },
        latency_ms: Date.now() - startedAt,
        confidence,
        input_tokens: jevInputTokens,
        cost_usd: jevCostUsd,
        success: true
      });
    } catch {
      // ignore if ai_logs table is missing
    }

    return res.status(200).json({ success: true, data: finalPayload });
  } catch (error) {
    console.error('Read slip failed:', error.message);
    return res.status(502).json({ success: false, error: error.message });
  }
}
