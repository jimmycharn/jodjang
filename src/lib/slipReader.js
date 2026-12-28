import { toLocalDateString } from './utils';
import { supabase } from './supabase';

// Resize slip image on client before upload (max 900px wide, 0.78 JPEG quality) to cut Gemini Vision token cost 2-4x
export const compressSlipImage = (base64Image, maxWidth = 900, quality = 0.78) =>
  new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      resolve(base64Image);
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed && compressed.length < base64Image.length ? compressed : base64Image);
      } catch {
        resolve(base64Image);
      }
    };
    img.onerror = () => resolve(base64Image);
    img.src = base64Image;
  });

/**
 * Look up a user's past transactions to reuse the exact category previously assigned to the same counterparty.
 */
export const findLearnedCategoryForCounterparty = (transactions = [], scopedCategories = [], counterparty = '', type = 'expense') => {
  const cleanCp = String(counterparty || '').trim().toLowerCase();
  if (cleanCp.length < 3) return null;
  const validCatIds = new Set(scopedCategories.map(c => c.id));
  const match = transactions.find(t =>
    t.type === type &&
    t.categoryId &&
    validCatIds.has(t.categoryId) &&
    t.note &&
    t.note.toLowerCase().includes(cleanCp)
  );
  if (!match) return null;
  return scopedCategories.find(c => c.id === match.categoryId) || null;
};

export const readSlipWithAI = async (base64Image, options = {}) => {
  const { categories = [], userAccountNames = '' } = options;
  try {
    const optimizedImage = await compressSlipImage(base64Image);
    const { data: { session } } = await supabase.auth.getSession();
    const headers = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }

    const response = await fetch('/api/read-slip', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        base64Image: optimizedImage,
        categories: (categories || []).map(c => ({ name: c.name, type: c.type })),
        userAccountNames
      })
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || `HTTP ${response.status}`);
    }

    const geminiResult = result.data;
    // Post-process: convert raw Thai date to YYYY-MM-DD
    geminiResult.date = parseThaiDate(geminiResult.date_raw || geminiResult.date);
    return { ...geminiResult, source: 'gemini' };
  } catch (err) {
    console.error("Read slip failed:", err.message);
    throw new Error("ไม่สามารถอ่านสลิปได้: " + err.message);
  }
};

// Thai month abbreviations to month number
const THAI_MONTHS = {
  'ม.ค.': '01', 'มกราคม': '01', 'มค': '01',
  'ก.พ.': '02', 'กุมภาพันธ์': '02', 'กพ': '02',
  'มี.ค.': '03', 'มีนาคม': '03', 'มีค': '03',
  'เม.ย.': '04', 'เมษายน': '04', 'เมย': '04',
  'พ.ค.': '05', 'พฤษภาคม': '05', 'พค': '05',
  'มิ.ย.': '06', 'มิถุนายน': '06', 'มิย': '06',
  'ก.ค.': '07', 'กรกฎาคม': '07', 'กค': '07',
  'ส.ค.': '08', 'สิงหาคม': '08', 'สค': '08',
  'ก.ย.': '09', 'กันยายน': '09', 'กย': '09',
  'ต.ค.': '10', 'ตุลาคม': '10', 'ตค': '10',
  'พ.ย.': '11', 'พฤศจิกายน': '11', 'พย': '11',
  'ธ.ค.': '12', 'ธันวาคม': '12', 'ธค': '12',
};

const normalizeSlipYear = (rawYear) => {
  const num = parseInt(rawYear, 10);
  if (isNaN(num)) return String(new Date().getFullYear());
  if (num > 2400) return String(num - 543); // 4-digit Thai Buddhist Era (e.g. 2569 -> 2026)
  if (String(rawYear).length === 2) {
    // 2-digit year >= 50 on Thai slips is Buddhist Era (e.g. 69 -> 2569 -> 2026); < 50 is CE (e.g. 26 -> 2026)
    return num >= 50 ? String(2500 + num - 543) : String(2000 + num);
  }
  return String(num);
};

const parseThaiDate = (rawDate) => {
  if (!rawDate) return toLocalDateString(new Date());
  // Strip any time portion like "08:19" or "08:19:30" so minutes are never mistaken for a year
  const cleanedDate = String(rawDate).replace(/\d{1,2}:\d{2}(:\d{2})?/g, '').trim();

  // Already in YYYY-MM-DD format
  if (/^\d{4}-\d{2}-\d{2}$/.test(cleanedDate)) {
    const [y, m, d] = cleanedDate.split('-');
    return `${normalizeSlipYear(y)}-${m}-${d}`;
  }

  // Try Thai month text: "20 ธ.ค. 69" or "20 ธ.ค. 2569"
  for (const [thaiMonth, monthNum] of Object.entries(THAI_MONTHS)) {
    if (cleanedDate.includes(thaiMonth)) {
      const numbers = cleanedDate.match(/\d+/g);
      if (numbers && numbers.length >= 2) {
        const day = numbers[0].padStart(2, '0');
        const year = normalizeSlipYear(numbers[1]);
        return `${year}-${monthNum}-${day}`;
      }
    }
  }

  // Try DD/MM/YYYY or DD/MM/YY format
  const slashMatch = cleanedDate.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, '0');
    const month = slashMatch[2].padStart(2, '0');
    const year = normalizeSlipYear(slashMatch[3]);
    return `${year}-${month}-${day}`;
  }

  // Fallback: return today (local time)
  console.warn("Could not parse date, using today:", rawDate);
  return toLocalDateString(new Date());
};
