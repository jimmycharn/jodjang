export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    console.error('Read slip environment is not configured. Missing GEMINI_API_KEY');
    return res.status(500).json({ success: false, error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์' });
  }

  const { base64Image, prompt } = req.body || {};
  if (!base64Image || typeof base64Image !== 'string' || !prompt || typeof prompt !== 'string') {
    return res.status(400).json({ success: false, error: 'ข้อมูลรูปภาพไม่ครบถ้วน' });
  }

  const base64Data = base64Image.split(',')[1] || base64Image;
  const mimeType = base64Image.includes('data:')
    ? base64Image.split(';')[0].split(':')[1] || 'image/jpeg'
    : 'image/jpeg';

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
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

    try {
      return res.status(200).json({ success: true, data: JSON.parse(text) });
    } catch {
      const match = text.match(/```json\n([\s\S]*?)\n```/);
      if (match) {
        return res.status(200).json({ success: true, data: JSON.parse(match[1]) });
      }
      return res.status(502).json({ success: false, error: 'Failed to parse Gemini response as JSON' });
    }
  } catch (error) {
    console.error('Read slip failed:', error.message);
    return res.status(502).json({ success: false, error: error.message });
  }
}
