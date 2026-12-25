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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const groqApiKey = process.env.GROQ_API_KEY;

  if (!geminiApiKey && !groqApiKey) {
    console.error('AI parse environment is not configured. Missing GEMINI_API_KEY and GROQ_API_KEY');
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า AI API Key บนเซิร์ฟเวอร์' });
  }

  const { text, systemPrompt } = req.body || {};
  if (!text || typeof text !== 'string' || !systemPrompt || typeof systemPrompt !== 'string') {
    return res.status(400).json({ success: false, error: 'ข้อมูลไม่ครบถ้วน' });
  }

  let geminiErrorMsg = null;

  if (geminiApiKey) {
    try {
      const data = await callGemini(text, systemPrompt, geminiApiKey);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      geminiErrorMsg = error.message;
      if (groqApiKey) {
        console.warn('Gemini failed, falling back to Groq:', error.message);
      } else {
        if (error.message === 'QUOTA_EXCEEDED') {
          return res.status(429).json({ success: false, error: 'Gemini API quota หมด กรุณารอสักครู่แล้วลองใหม่' });
        }
        return res.status(502).json({ success: false, error: `Gemini Error: ${error.message}` });
      }
    }
  }

  if (groqApiKey) {
    try {
      const data = await callGroq(text, systemPrompt, groqApiKey);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      const detail = geminiErrorMsg ? ` (Gemini: ${geminiErrorMsg})` : '';
      return res.status(502).json({ success: false, error: `Groq Error: ${error.message}${detail}` });
    }
  }

  return res.status(500).json({ success: false, error: 'AI ไม่สามารถวิเคราะห์ได้' });
}
