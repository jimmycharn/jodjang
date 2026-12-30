import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { verifyAiAccess } from './_authPackage.js';

const SLIP_PROMPT = `วิเคราะห์รูปสลิปโอนเงินธนาคารไทย หรือใบเสร็จร้านค้า/บิลค่าใช้จ่ายนี้ แล้วดึงข้อมูลออกมาเป็น JSON:
{
  "document_type": "<string, 'bank_slip' ถ้าเป็นสลิปโอนเงินธนาคาร, 'receipt' ถ้าเป็นใบเสร็จร้านค้า/ซูเปอร์มาร์เก็ต/ร้านอาหาร, 'bill' ถ้าเป็นบิลค่าน้ำ/ค่าไฟ/ค่าเน็ต/ค่าบริการ>",
  "amount": <number, ยอดเงินสุทธิที่จ่าย/โอนจริงหลังหักส่วนลดและรวม VAT แล้ว>,
  "date_raw": "<string, วันที่ตามที่เห็นในสลิปหรือใบเสร็จ คัดลอกมาตรงๆ เช่น '18 ก.พ. 2569' หรือ '18/02/69'>",
  "merchant_name": "<string, ชื่อร้านค้า/ผู้ให้บริการกรณีเป็นใบเสร็จหรือบิล เช่น '7-Eleven', 'Lotus\\'s', 'การไฟฟ้านครหลวง' ถ้าเป็นสลิปโอนบุคคลใส่ string ว่าง>",
  "items_summary": "<string, กรณีเป็นใบเสร็จร้านค้า ให้สรุปรายการสินค้าหลัก 2-3 อย่างสั้นๆ เช่น 'กาแฟ, ขนมปัง, น้ำดื่ม' ถ้าไม่มีใส่ string ว่าง>",
  "sender_name": "<string, ชื่อผู้โอนเงินกรณีเป็นสลิปธนาคาร ถ้าไม่เห็นใส่ string ว่าง>",
  "receiver_name": "<string, ชื่อผู้รับเงินหรือร้านค้าปลายทางกรณีเป็นสลิปธนาคาร ถ้าไม่เห็นใส่ string ว่าง>",
  "memo": "<string, บันทึกช่วยจำ/หมายเหตุในสลิป ถ้าไม่มีใส่ string ว่าง>",
  "type": "<string, 'expense' ถ้าเป็นการจ่ายเงิน/ใบเสร็จ/บิล/โอนออก, 'income' ถ้าเป็นการรับเงิน>",
  "note": "<string, คำอธิบายสั้นๆ>",
  "ref": "<string, เลขอ้างอิงธุรกรรมหรือเลขที่ใบเสร็จ ถ้าไม่มีให้ใส่ string ว่าง>"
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
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (!geminiApiKey && !openRouterKey) {
    console.error('Read slip environment is not configured. Missing GEMINI_API_KEY and OPENROUTER_API_KEY');
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY หรือ OPENROUTER_API_KEY บนเซิร์ฟเวอร์' });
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
    // 1. Fetch app AI settings first so we know routing mode & chosen OpenRouter vision model
    const appSettingsRes = supabaseAdmin
      ? await supabaseAdmin
          .from('app_settings')
          .select('key, value')
          .in('key', ['ai_provider', 'jev_confidence_threshold', 'or_routing_mode', 'or_model_vision'])
      : { data: [] };

    const appRows = appSettingsRes?.data || [];
    const orRoutingMode = appRows.find(r => r.key === 'or_routing_mode')?.value || 'fallback';
    const orModelVision = appRows.find(r => r.key === 'or_model_vision')?.value || 'google/gemini-2.5-flash-lite';

    let text = null;
    let visionEngine = 'slip_gemini';
    let lastVisionErr = null;

    const tryGeminiVision = async () => {
      if (!geminiApiKey) return;
      try {
        const visionResp = await fetch(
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
        );
        if (!visionResp.ok) {
          const errorData = await visionResp.json().catch(() => ({}));
          lastVisionErr = `Gemini Error: ${visionResp.status} - ${errorData.error?.message || 'failed'}`;
          return;
        }
        const visionData = await visionResp.json().catch(() => ({}));
        text = visionData.candidates?.[0]?.content?.parts?.[0]?.text || null;
        if (text) visionEngine = 'slip_gemini';
      } catch (err) {
        lastVisionErr = `Gemini Network Error: ${err.message}`;
      }
    };

    const tryOpenRouterVision = async () => {
      if (!openRouterKey) return;
      try {
        const dataUrl = `data:${mimeType};base64,${base64Data}`;
        const orResp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${openRouterKey}`,
            'HTTP-Referer': 'https://jodjang.vercel.app',
            'X-Title': 'Jodjang'
          },
          body: JSON.stringify({
            model: orModelVision,
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: SLIP_PROMPT },
                  { type: 'image_url', image_url: { url: dataUrl } }
                ]
              }
            ],
            temperature: 0.1,
            response_format: { type: 'json_object' }
          })
        });
        const orData = await orResp.json().catch(() => ({}));
        if (!orResp.ok) {
          lastVisionErr = `OpenRouter Vision Error: ${orData.error?.message || orResp.status}`;
          return;
        }
        text = orData.choices?.[0]?.message?.content || null;
        if (text) visionEngine = `slip_openrouter:${orModelVision}`;
      } catch (err) {
        lastVisionErr = `OpenRouter Vision Network Error: ${err.message}`;
      }
    };

    if (orRoutingMode === 'openrouter_first' && openRouterKey) {
      await tryOpenRouterVision();
      if (!text) await tryGeminiVision();
    } else {
      await tryGeminiVision();
      if (!text) await tryOpenRouterVision();
    }

    if (!text) {
      return res.status(502).json({
        success: false,
        error: lastVisionErr || 'ไม่ได้รับผลลัพธ์จาก AI อ่านสลิป'
      });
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

    // 2. Resolve document type (bank_slip vs receipt/bill) and income / expense / self-transfer
    const docType = ['bank_slip', 'receipt', 'bill'].includes(parsed.document_type)
      ? parsed.document_type
      : (parsed.merchant_name && !parsed.sender_name ? 'receipt' : 'bank_slip');
    const merchantName = String(parsed.merchant_name || '').trim();
    const itemsSummary = String(parsed.items_summary || '').trim();

    const ownNamesList = String(userAccountNames || '')
      .split(/[,;\n]+/)
      .map(s => s.trim())
      .filter(Boolean);

    const senderName = String(parsed.sender_name || '').trim();
    const receiverName = String(parsed.receiver_name || '').trim();
    const memo = String(parsed.memo || '').trim();

    let resolvedType = (docType === 'receipt' || docType === 'bill')
      ? 'expense'
      : (parsed.type === 'income' ? 'income' : 'expense');
    let directionDetected = null;
    let isSelfTransfer = false;
    let counterparty = '';
    let finalNote = String(parsed.note || '').trim();

    if (docType === 'receipt' || docType === 'bill') {
      directionDetected = 'expense';
      counterparty = merchantName || receiverName;
      if (merchantName && itemsSummary) {
        finalNote = `${merchantName}: ${itemsSummary}`;
      } else if (merchantName) {
        finalNote = finalNote && finalNote.includes(merchantName) ? finalNote : `${merchantName}${finalNote ? ` - ${finalNote}` : ''}`;
      } else if (itemsSummary) {
        finalNote = itemsSummary;
      }
    } else if (ownNamesList.length > 0) {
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
      counterparty = resolvedType === 'income' ? senderName : (receiverName || merchantName);
      if (!finalNote && counterparty) {
        finalNote = resolvedType === 'income' ? `รับโอนจาก ${counterparty}` : `โอนให้ ${counterparty}`;
      }
    }

    if (memo && !finalNote.includes(memo)) {
      finalNote = finalNote ? `${finalNote} (${memo})` : memo;
    }

    // 3. Classify category with TypeSafe Jev AI (when Admin enabled Jev / Hybrid)
    const aiProvider = appRows.find(r => r.key === 'ai_provider')?.value || 'gemini_groq';
    const thresholdPct = parseInt(appRows.find(r => r.key === 'jev_confidence_threshold')?.value || '75', 10) || 75;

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
      documentType: docType,
      merchantName,
      itemsSummary,
      type: resolvedType,
      note: finalNote || (docType === 'receipt' ? 'ใบเสร็จร้านค้า' : docType === 'bill' ? 'บิลค่าใช้จ่าย' : 'สลิปโอนเงิน'),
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
        provider: jevInputTokens ? 'slip_jev' : visionEngine,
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
