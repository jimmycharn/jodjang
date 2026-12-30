import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const config = {
  api: {
    bodyParser: false
  }
};

const THAI_MONTHS = {
  'ม.ค.': 1, 'มกราคม': 1, 'มค': 1,
  'ก.พ.': 2, 'กุมภาพันธ์': 2, 'กพ': 2,
  'มี.ค.': 3, 'มีนาคม': 3, 'มีค': 3,
  'เม.ย.': 4, 'เมษายน': 4, 'เมย': 4,
  'พ.ค.': 5, 'พฤษภาคม': 5, 'พค': 5,
  'มิ.ย.': 6, 'มิถุนายน': 6, 'มิย': 6,
  'ก.ค.': 7, 'กรกฎาคม': 7, 'กค': 7,
  'ส.ค.': 8, 'สิงหาคม': 8, 'สค': 8,
  'ก.ย.': 9, 'กันยายน': 9, 'กย': 9,
  'ต.ค.': 10, 'ตุลาคม': 10, 'ตค': 10,
  'พ.ย.': 11, 'พฤศจิกายน': 11, 'พย': 11,
  'ธ.ค.': 12, 'ธันวาคม': 12, 'ธค': 12
};

const getSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
};

const getThaiTodayDate = () => {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const formatBaht = (n) => {
  const num = Number(n || 0);
  return '฿' + num.toLocaleString('th-TH', { maximumFractionDigits: 2 });
};

const formatThaiDateShort = (isoDate) => {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${d} ${months[m - 1] || ''} ${y + 543}`;
};

const parseThaiRawDate = (raw, fallback) => {
  if (!raw) return fallback;
  const str = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number);
    const ceYear = y > 2400 ? y - 543 : y;
    return `${ceYear}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const slashMatch = str.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (slashMatch) {
    let [, d, m, y] = slashMatch.map(Number);
    if (y < 100) y = y > 40 ? 2500 + y - 543 : 2000 + y;
    else if (y > 2400) y -= 543;
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  for (const [k, monthNum] of Object.entries(THAI_MONTHS)) {
    if (str.includes(k)) {
      const m = str.match(/(\d{1,2})\s*[^\d]+\s*(\d{2,4})/);
      if (m) {
        const d = Number(m[1]);
        let y = Number(m[2]);
        if (y < 100) y = 2500 + y - 543;
        else if (y > 2400) y -= 543;
        if (d >= 1 && d <= 31) {
          return `${y}-${String(monthNum).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
      }
    }
  }
  return fallback;
};

const readRawBody = (req) => new Promise((resolve, reject) => {
  if (typeof req.body === 'string') return resolve(Buffer.from(req.body, 'utf8'));
  if (Buffer.isBuffer(req.body)) return resolve(req.body);
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

const verifyLineSignature = (rawBody, signature, secret) => {
  if (!signature || !secret) return false;
  const hash = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  const a = Buffer.from(hash);
  const b = Buffer.from(String(signature));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};

const APP_URL = 'https://jodjang.vercel.app';

const replyLine = async (replyToken, payload, accessToken) => {
  if (!replyToken || !accessToken) return;
  const messages = typeof payload === 'string'
    ? [{ type: 'text', text: payload.slice(0, 4900) }]
    : Array.isArray(payload)
    ? payload
    : [payload];
  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`
    },
    body: JSON.stringify({ replyToken, messages })
  }).catch(() => {});
};

const flexRow = (label, value, valueColor = '#1F2937') => ({
  type: 'box',
  layout: 'baseline',
  spacing: 'sm',
  contents: [
    { type: 'text', text: label, color: '#6B7280', size: 'xs', flex: 2 },
    { type: 'text', text: String(value || '-'), color: valueColor, size: 'xs', weight: 'bold', flex: 4, align: 'end', wrap: true }
  ]
});

const buildTxFlex = ({ type, amount, note, categoryName, walletName, date, isSlip = false }) => {
  const isIncome = type === 'income';
  const accentColor = isIncome ? '#10B981' : '#EF4444';
  const sign = isIncome ? '+' : '-';
  const title = isSlip
    ? `อ่านสลิป • บันทึก${isIncome ? 'รายรับ' : 'รายจ่าย'}แล้ว`
    : `บันทึก${isIncome ? 'รายรับ' : 'รายจ่าย'}แล้ว`;

  return {
    type: 'flex',
    altText: `${title} ${sign}${formatBaht(amount)} (${note})`,
    contents: {
      type: 'bubble',
      size: 'giga',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#141414',
        paddingAll: '14px',
        contents: [
          {
            type: 'box',
            layout: 'horizontal',
            alignItems: 'center',
            contents: [
              { type: 'text', text: 'JODJANG', color: '#D4AF37', weight: 'bold', size: 'xs', flex: 1 },
              { type: 'text', text: isSlip ? 'สลิป AI' : 'จดผ่าน LINE', color: '#9CA3AF', size: 'xxs', align: 'end' }
            ]
          },
          { type: 'text', text: title, color: '#FFFFFF', weight: 'bold', size: 'sm', margin: 'sm' },
          { type: 'text', text: `${sign}${formatBaht(amount)}`, color: accentColor, weight: 'bold', size: 'xxl', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '14px',
        contents: [
          flexRow('รายการ', note),
          flexRow('หมวดหมู่', categoryName || 'อื่นๆ'),
          flexRow('กระเป๋า', walletName || 'หลัก'),
          flexRow('วันที่', formatThaiDateShort(date))
        ]
      },
      footer: {
        type: 'box',
        layout: 'horizontal',
        spacing: 'sm',
        paddingAll: '12px',
        contents: [
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: { type: 'message', label: 'ลบรายการนี้', text: 'ลบ' }
          },
          {
            type: 'button',
            style: 'primary',
            color: '#D4AF37',
            height: 'sm',
            action: { type: 'uri', label: 'ดูในหน้าประวัติ', uri: `${APP_URL}/?tab=history` }
          }
        ]
      }
    }
  };
};

const buildSummaryFlex = ({ todayDate, todayIn, todayOut, monthIn, monthOut }) => {
  const monthNet = monthIn - monthOut;
  const netColor = monthNet >= 0 ? '#10B981' : '#EF4444';
  const netText = `${monthNet >= 0 ? '+' : '-'}${formatBaht(Math.abs(monthNet))}`;

  return {
    type: 'flex',
    altText: `สรุปยอด ${formatThaiDateShort(todayDate)} สุทธิเดือนนี้ ${netText}`,
    contents: {
      type: 'bubble',
      size: 'giga',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#141414',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'JODJANG SUMMARY', color: '#D4AF37', weight: 'bold', size: 'xs' },
          { type: 'text', text: `สรุปยอด (${formatThaiDateShort(todayDate)})`, color: '#FFFFFF', weight: 'bold', size: 'md', margin: 'xs' }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'วันนี้', color: '#6B7280', size: 'xs', weight: 'bold' },
          flexRow('รายรับวันนี้', `+${formatBaht(todayIn)}`, '#10B981'),
          flexRow('รายจ่ายวันนี้', `-${formatBaht(todayOut)}`, '#EF4444'),
          { type: 'separator', margin: 'md' },
          { type: 'text', text: 'สะสมเดือนนี้', color: '#6B7280', size: 'xs', weight: 'bold', margin: 'md' },
          flexRow('รายรับเดือนนี้', `+${formatBaht(monthIn)}`, '#10B981'),
          flexRow('รายจ่ายเดือนนี้', `-${formatBaht(monthOut)}`, '#EF4444'),
          flexRow('คงเหลือสุทธิ', netText, netColor)
        ]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '12px',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: '#D4AF37',
            height: 'sm',
            action: { type: 'uri', label: 'ดูกราฟและรายละเอียดในแอป', uri: `${APP_URL}/?tab=dashboard` }
          }
        ]
      }
    }
  };
};

const buildWelcomeFlex = (isFollow = true) => ({
  type: 'flex',
  altText: isFollow
    ? 'ยินดีต้อนรับสู่ Jodjang (จดจัง) — สมัครหรือเชื่อมต่อบัญชีเพื่อเริ่มจดผ่าน LINE'
    : 'ยังไม่ได้เชื่อมต่อบัญชี Jodjang — กดเพื่อสมัครหรือรับรหัสเชื่อม LINE',
  contents: {
    type: 'bubble',
    size: 'giga',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#141414',
      paddingAll: '16px',
      contents: [
        { type: 'text', text: 'JODJANG • จดจัง', color: '#D4AF37', weight: 'bold', size: 'xs' },
        {
          type: 'text',
          text: isFollow ? 'ยินดีต้อนรับสู่ จดจัง LINE Bot!' : 'เชื่อมต่อบัญชีเพื่อเริ่มใช้งาน',
          color: '#FFFFFF',
          weight: 'bold',
          size: 'lg',
          margin: 'xs',
          wrap: true
        },
        {
          type: 'text',
          text: 'พิมพ์จดรายรับ-รายจ่าย • โยนสลิป AI • ดูสรุปยอดได้ทันทีในแชทนี้',
          color: '#9CA3AF',
          size: 'xs',
          margin: 'xs',
          wrap: true
        }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '16px',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '1. ยังไม่มีบัญชีจดจัง?', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: 'กดปุ่ม "เปิดแอป / สมัครฟรี" ด้านล่างเพื่อสร้างบัญชีใช้งานฟรี', size: 'xs', color: '#4B5563', wrap: true }
          ]
        },
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '2. มีบัญชีอยู่แล้ว?', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: 'กดปุ่ม "เชื่อมต่อบัญชี LINE" แล้วกดสร้างรหัส 6 หลัก (เช่น LINE-123456)', size: 'xs', color: '#4B5563', wrap: true }
          ]
        },
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '3. ส่งรหัสมาที่แชทนี้', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: 'วางรหัส LINE-XXXXXX ส่งให้บอท ระบบจะเชื่อมบัญชีให้อัตโนมัติทันที', size: 'xs', color: '#4B5563', wrap: true }
          ]
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '12px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#D4AF37',
          height: 'sm',
          action: { type: 'uri', label: 'เปิดแอป / สมัครฟรี', uri: APP_URL }
        },
        {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: { type: 'uri', label: 'เชื่อมต่อบัญชี LINE', uri: `${APP_URL}/?tab=me&open=line` }
        }
      ]
    }
  }
});

const buildHelpFlex = (bannerText = '') => ({
  type: 'flex',
  altText: bannerText || 'วิธีใช้งาน Jodjang LINE Bot',
  contents: {
    type: 'bubble',
    size: 'giga',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#141414',
      paddingAll: '14px',
      contents: [
        { type: 'text', text: 'JODJANG LINE BOT', color: '#D4AF37', weight: 'bold', size: 'xs' },
        { type: 'text', text: bannerText || 'วิธีใช้งานจดผ่านแชท LINE', color: '#FFFFFF', weight: 'bold', size: 'md', margin: 'xs', wrap: true }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '14px',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '1. พิมพ์จดรายรับ-รายจ่าย', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: 'เช่น "กาแฟ 65", "ข้าวเที่ยง 85", "รับเงินเดือน 35000"', size: 'xs', color: '#4B5563', wrap: true }
          ]
        },
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '2. ส่งรูปสลิป / ใบเสร็จ', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: 'โยนรูปเข้าแชท บอทจะอ่านยอดและบันทึกให้อัตโนมัติ', size: 'xs', color: '#4B5563', wrap: true }
          ]
        },
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'xs',
          contents: [
            { type: 'text', text: '3. คำสั่งด่วน', weight: 'bold', size: 'xs', color: '#111827' },
            { type: 'text', text: '• พิมพ์ "กระเป๋า" — ดูและสลับกระเป๋าเงินหลัก\n• พิมพ์ "สรุป" — ดูยอดรับ-จ่ายวันนี้และเดือนนี้\n• พิมพ์ "ลบ" — ยกเลิกรายการล่าสุดที่จดผ่าน LINE', size: 'xs', color: '#4B5563', wrap: true }
          ]
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      paddingAll: '12px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          spacing: 'sm',
          contents: [
            {
              type: 'button',
              style: 'secondary',
              height: 'sm',
              action: { type: 'message', label: 'กระเป๋าเงิน', text: 'กระเป๋า' }
            },
            {
              type: 'button',
              style: 'secondary',
              height: 'sm',
              action: { type: 'message', label: 'ดูสรุปยอด', text: 'สรุป' }
            }
          ]
        },
        {
          type: 'button',
          style: 'primary',
          color: '#D4AF37',
          height: 'sm',
          action: { type: 'uri', label: 'เปิดแอป Jodjang', uri: APP_URL }
        }
      ]
    }
  }
});

const buildUpgradeFlex = ({ title, reason }) => ({
  type: 'flex',
  altText: reason || 'อัปเกรดแพ็คเกจเพื่ออ่านสลิปและใบเสร็จผ่าน LINE อัตโนมัติ',
  contents: {
    type: 'bubble',
    size: 'giga',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#141414',
      paddingAll: '18px',
      contents: [
        { type: 'text', text: 'JODJANG PRO', color: '#D4AF37', weight: 'bold', size: 'sm' },
        {
          type: 'text',
          text: title || 'อ่านสลิป/ใบเสร็จเฉพาะแพ็คเกจโปร',
          color: '#FFFFFF',
          weight: 'bold',
          size: 'lg',
          margin: 'sm',
          wrap: true
        }
      ]
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '18px',
      contents: [
        {
          type: 'text',
          text: reason || 'แพ็คเกจฟรีสามารถพิมพ์จดรายรับ-รายจ่ายในแชทได้ตามปกติครับ แต่การส่งรูปสลิปหรือใบเสร็จให้ AI อ่านอัตโนมัติ ต้องเปลี่ยนเป็นแพ็คเกจที่รองรับก่อน',
          size: 'md',
          color: '#1F2937',
          wrap: true
        },
        {
          type: 'box',
          layout: 'vertical',
          spacing: 'sm',
          backgroundColor: '#FEF9E7',
          cornerRadius: '12px',
          paddingAll: '14px',
          contents: [
            { type: 'text', text: 'สิทธิพิเศษเมื่อเปลี่ยนแพ็คเกจ:', weight: 'bold', size: 'sm', color: '#92400E' },
            { type: 'text', text: '• โยนรูปสลิป / ใบเสร็จ ให้ AI อ่านและบันทึกทันที', size: 'sm', color: '#374151', wrap: true },
            { type: 'text', text: '• แยกหมวดหมู่และตรวจสอบสลิปซ้ำให้อัตโนมัติ', size: 'sm', color: '#374151', wrap: true },
            { type: 'text', text: '• เพิ่มและสลับใช้งานหลายกระเป๋าเงินได้ไม่จำกัด', size: 'sm', color: '#374151', wrap: true }
          ]
        }
      ]
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      paddingAll: '14px',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#D4AF37',
          height: 'md',
          action: {
            type: 'uri',
            label: 'ดูแพ็คเกจเพื่ออัปเกรด',
            uri: `${APP_URL}/?tab=me&open=packages`
          }
        }
      ]
    }
  }
});

const buildWalletsFlex = ({ wallets, activeWalletId, balancesById, canEditWallets = true }) => {
  const walletRows = wallets.slice(0, 12).map((w) => {
    const isCurrent = w.id === activeWalletId;
    const bal = Number(balancesById[w.id] || 0);
    const balText = `${bal < 0 ? '-' : ''}${formatBaht(Math.abs(bal))}`;
    const balColor = bal < 0 ? '#EF4444' : '#10B981';

    return {
      type: 'box',
      layout: 'horizontal',
      alignItems: 'center',
      spacing: 'sm',
      paddingAll: '10px',
      backgroundColor: isCurrent ? '#FEF9E7' : '#F9FAFB',
      cornerRadius: '10px',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          flex: 4,
          contents: [
            {
              type: 'text',
              text: String(w.name || 'กระเป๋า'),
              weight: 'bold',
              size: 'sm',
              color: '#111827',
              wrap: true
            },
            {
              type: 'text',
              text: `คงเหลือ ${balText}`,
              size: 'xs',
              weight: 'bold',
              color: balColor,
              margin: 'xs'
            }
          ]
        },
        isCurrent
          ? {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#10B981',
              cornerRadius: '8px',
              paddingTop: '6px',
              paddingBottom: '6px',
              paddingStart: '10px',
              paddingEnd: '10px',
              flex: 0,
              contents: [
                {
                  type: 'text',
                  text: 'กระเป๋าหลัก',
                  color: '#FFFFFF',
                  size: 'xxs',
                  weight: 'bold',
                  align: 'center'
                }
              ]
            }
          : {
              type: 'button',
              style: 'primary',
              color: '#D4AF37',
              height: 'sm',
              flex: 0,
              action: {
                type: 'postback',
                label: 'เลือก',
                data: `set_wallet:${w.id}`,
                displayText: `สลับกระเป๋าเป็น ${w.name}`
              }
            }
      ]
    };
  });

  return {
    type: 'flex',
    altText: 'รายการกระเป๋าเงินของคุณ (เลือกกระเป๋าหลักสำหรับ LINE Bot)',
    contents: {
      type: 'bubble',
      size: 'giga',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#141414',
        paddingAll: '14px',
        contents: [
          { type: 'text', text: 'JODJANG WALLETS', color: '#D4AF37', weight: 'bold', size: 'xs' },
          { type: 'text', text: 'เลือกกระเป๋าหลักสำหรับ LINE', color: '#FFFFFF', weight: 'bold', size: 'md', margin: 'xs' },
          { type: 'text', text: 'รายการและสลิปใหม่จะบันทึกลงกระเป๋าที่เลือก', color: '#9CA3AF', size: 'xxs', margin: 'xs', wrap: true }
        ]
      },
      body: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '12px',
        contents: walletRows.length > 0
          ? walletRows
          : [{ type: 'text', text: 'ยังไม่มีกระเป๋าเงินในระบบ', size: 'xs', color: '#6B7280', align: 'center' }]
      },
      footer: {
        type: 'box',
        layout: 'vertical',
        spacing: 'sm',
        paddingAll: '12px',
        contents: canEditWallets
          ? [
              {
                type: 'button',
                style: 'secondary',
                height: 'sm',
                action: { type: 'uri', label: 'จัดการกระเป๋าในแอป', uri: `${APP_URL}/?tab=settings&open=wallets` }
              }
            ]
          : [
              {
                type: 'text',
                text: 'แพ็คเกจปัจจุบันใช้ได้ 1 กระเป๋า อัปเกรดแพ็คเกจเพื่อเพิ่มและสลับใช้งานหลายกระเป๋าได้ครับ',
                size: 'xxs',
                color: '#6B7280',
                wrap: true,
                align: 'center'
              },
              {
                type: 'button',
                style: 'primary',
                color: '#D4AF37',
                height: 'sm',
                action: { type: 'uri', label: 'ดูแพ็คเกจเพื่ออัปเกรด', uri: `${APP_URL}/?tab=me&open=packages` }
              }
            ]
      }
    }
  };
};

const showLoadingAnimation = async (lineUserId, accessToken) => {
  if (!lineUserId || !accessToken) return;
  await fetch('https://api.line.me/v2/bot/chat/loading/start', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${accessToken}`
    },
    body: JSON.stringify({ chatId: lineUserId, loadingSeconds: 20 })
  }).catch(() => {});
};

const fetchLineImageBase64 = async (messageId, accessToken) => {
  const resp = await fetch(`https://api-data.line.me/v2/bot/message/${messageId}/content`, {
    headers: { 'Authorization': `Bearer ${accessToken}` }
  });
  if (!resp.ok) throw new Error(`LINE content HTTP ${resp.status}`);
  const contentType = resp.headers.get('content-type') || 'image/jpeg';
  const arrBuf = await resp.arrayBuffer();
  return {
    base64: Buffer.from(arrBuf).toString('base64'),
    mimeType: contentType.split(';')[0].trim()
  };
};

const checkLineBotAccess = async (supabaseAdmin, profile) => {
  if (profile.is_blocked) {
    return { ok: false, error: 'บัญชีของคุณถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ' };
  }
  if (profile.role === 'admin') return { ok: true, canReadSlip: true, maxWallets: 999 };

  const [subRes, pkgsRes] = await Promise.all([
    supabaseAdmin
      .from('user_subscriptions')
      .select('*, packages(*)')
      .eq('user_id', profile.id)
      .eq('status', 'active')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('packages')
      .select('*')
      .eq('is_active', true)
  ]);

  const nowMs = Date.now();
  const allPkgs = pkgsRes.data || [];
  let activeSub = subRes.data || null;
  if (activeSub?.expires_at && new Date(activeSub.expires_at).getTime() < nowMs) {
    activeSub = null;
  }

  const defaultPkg = allPkgs.find(p => p.is_default) || allPkgs.find(p => p.slug === 'free') || null;
  const currentPkg = activeSub?.packages || defaultPkg;
  const raw = currentPkg?.features || {};
  const maxWallets = raw.wallet_edit ? (Number(raw.max_wallets) || 999) : 1;

  // Text recording in LINE is allowed for ALL packages (including Free);
  // Reading slip / receipt images requires line_bot or slip_reader entitlement.
  const slipEnabled = raw.line_bot !== undefined
    ? Boolean(raw.line_bot)
    : Boolean(raw.slip_reader !== undefined ? raw.slip_reader : raw.voice);

  if (!slipEnabled) {
    return {
      ok: true,
      canReadSlip: false,
      maxWallets,
      slipUpgradeTitle: 'อ่านสลิป/ใบเสร็จเฉพาะแพ็คเกจโปร',
      slipUpgradeReason: `แพ็คเกจ "${currentPkg?.name || 'ฟรี'}" สามารถพิมพ์จดรายรับ-รายจ่ายในแชท LINE ได้ฟรีครับ แต่การส่งรูปสลิปหรือใบเสร็จให้ AI อ่านอัตโนมัติ ต้องเปลี่ยนแพ็คเกจก่อน`
    };
  }

  // Check per-feature expiry if mode is 'days'
  const featureDays = raw.feature_days || {};
  const featureModes = raw.feature_expiry_mode || {};
  const limitDays = Number(featureDays.line_bot || featureDays.slip_reader) || 0;
  const mode = featureModes.line_bot || featureModes.slip_reader || (limitDays > 0 ? 'days' : 'package');
  if (mode === 'days' && limitDays > 0) {
    const startRef = activeSub?.started_at || profile.created_at;
    const startMs = startRef ? new Date(startRef).getTime() : NaN;
    if (!isNaN(startMs) && nowMs > startMs + limitDays * 24 * 60 * 60 * 1000) {
      return {
        ok: true,
        canReadSlip: false,
        maxWallets,
        slipUpgradeTitle: 'สิทธิ์อ่านสลิปผ่าน LINE หมดอายุแล้ว',
        slipUpgradeReason: 'คุณยังสามารถพิมพ์จดรายรับ-รายจ่ายในแชท LINE ได้ฟรีตามปกติ แต่หากต้องการส่งรูปสลิป/ใบเสร็จให้ AI อ่านต่อ กรุณาเปลี่ยนแพ็คเกจครับ'
      };
    }
  }

  return { ok: true, canReadSlip: true, maxWallets };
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
    if (normSlip.includes(normOwn) || normOwn.includes(normSlip)) return true;
    const ownFirst = normOwn.split(' ').find(t => t.length >= 3);
    if (ownFirst && normSlip.includes(ownFirst)) return true;
  }
  return false;
};

const parseTextWithAI = async (text, categories, todayDate) => {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const catsStr = categories.slice(0, 50).map(c => `${c.name} (${c.type})`).join(', ') || 'อื่นๆ (expense)';
  const prompt = `วิเคราะห์ข้อความจดรายรับรายจ่ายภาษาไทยเป็น JSON เท่านั้น ห้ามใส่ markdown:
วันที่ปัจจุบัน: ${todayDate}
หมวดหมู่ที่มี: ${catsStr}
กฎ:
- เลือก categoryName จากหมวดหมู่ที่มีเท่านั้น ถ้าไม่แน่ใจใช้ "อื่นๆ"
- ถ้าไม่มีวันที่ให้ใช้วันที่ปัจจุบัน (เมื่อวาน = -1 วัน)
- ถ้าไม่พบจำนวนเงินให้ใส่ amount: 0
รูปแบบ JSON:
{"amount": number, "type": "expense"|"income", "categoryName": string, "date": "YYYY-MM-DD", "note": string}

ข้อความ: ${text}`;

  if (geminiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { response_mime_type: 'application/json' }
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) return { parsed: JSON.parse(raw), model: 'gemini-2.5-flash-lite', provider: 'gemini' };
      }
    } catch { /* fallback to OpenRouter */ }
  }

  if (openRouterKey) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://jodjang.vercel.app',
          'X-Title': 'Jodjang'
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash-lite',
          messages: [{ role: 'user', content: prompt }],
          response_format: { type: 'json_object' }
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const clean = raw.replace(/```json\s*|\s*```/g, '').trim();
          return { parsed: JSON.parse(clean), model: 'google/gemini-2.5-flash-lite', provider: 'openrouter' };
        }
      }
    } catch { /* fallback to regex */ }
  }

  // Fallback lightweight regex if no AI available
  const numMatch = text.match(/(\d+(?:,\d{3})*(?:\.\d+)?)/);
  if (!numMatch) return { parsed: { amount: 0 }, model: 'regex', provider: 'local' };
  const amount = Number(numMatch[1].replace(/,/g, ''));
  const isIncome = /^(รับ|ได้|เงินเดือน|โอนเข้า|ขาย|โบนัส|ดอกเบี้ย)/i.test(text.trim());
  const note = text.replace(numMatch[0], '').replace(/บาท/g, '').trim() || (isIncome ? 'รายรับ' : 'รายจ่าย');
  return {
    parsed: { amount, type: isIncome ? 'income' : 'expense', categoryName: 'อื่นๆ', date: todayDate, note },
    model: 'regex',
    provider: 'local'
  };
};

const parseSlipImageWithAI = async (base64, mimeType, categories) => {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;
  const catsStr = categories.slice(0, 50).map(c => `${c.name} (${c.type})`).join(', ') || 'อื่นๆ (expense)';
  const prompt = `วิเคราะห์รูปสลิปโอนเงินธนาคารไทย หรือใบเสร็จร้านค้า/บิลนี้ เป็น JSON เท่านั้น ห้ามใส่ markdown:
หมวดหมู่ที่มี: ${catsStr}
รูปแบบ JSON:
{
  "amount": number,
  "date_raw": "วันที่ตามที่เห็นในสลิป เช่น 29 ธ.ค. 2569",
  "merchant_name": "ชื่อร้านค้าถ้าเป็นใบเสร็จ ถ้าสลิปโอนบุคคลใส่ว่าง",
  "sender_name": "ชื่อผู้โอนกรณีสลิปธนาคาร",
  "receiver_name": "ชื่อผู้รับกรณีสลิปธนาคาร",
  "memo": "บันทึกช่วยจำในสลิป",
  "type": "expense" | "income",
  "categoryName": "เลือกจากหมวดหมู่ที่มีเท่านั้น",
  "note": "คำอธิบายสั้นๆ",
  "ref": "เลขอ้างอิงธุรกรรม"
}`;

  if (geminiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { inlineData: { mimeType, data: base64 } },
                { text: prompt }
              ]
            }],
            generationConfig: { response_mime_type: 'application/json' }
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (raw) return { parsed: JSON.parse(raw), model: 'gemini-2.5-flash-lite', provider: 'gemini' };
      }
    } catch { /* fallback to OpenRouter */ }
  }

  if (openRouterKey) {
    try {
      const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openRouterKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://jodjang.vercel.app',
          'X-Title': 'Jodjang'
        },
        body: JSON.stringify({
          model: 'google/gemini-2.5-flash-lite',
          messages: [{
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } }
            ]
          }]
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        const raw = data.choices?.[0]?.message?.content;
        if (raw) {
          const clean = raw.replace(/```json\s*|\s*```/g, '').trim();
          return { parsed: JSON.parse(clean), model: 'google/gemini-2.5-flash-lite', provider: 'openrouter' };
        }
      }
    } catch { /* fall through */ }
  }

  throw new Error('ไม่สามารถอ่านรูปสลิปได้ในขณะนี้');
};

const resolveCategory = (categories, type, aiCatName) => {
  const scoped = categories.filter(c => c.type === type);
  if (scoped.length === 0) return null;
  const cleanTarget = String(aiCatName || '').trim().toLowerCase();
  const exact = scoped.find(c => String(c.name || '').trim().toLowerCase() === cleanTarget);
  if (exact) return exact;
  const partial = scoped.find(c => cleanTarget && String(c.name || '').toLowerCase().includes(cleanTarget));
  if (partial) return partial;
  const other = scoped.find(c => String(c.name || '').includes('อื่นๆ'));
  return other || scoped[0];
};

const resolveDefaultWallet = (wallets, preferredWalletId) => {
  if (!wallets || wallets.length === 0) return null;
  if (preferredWalletId) {
    const found = wallets.find(w => w.id === preferredWalletId);
    if (found) return found;
  }
  return wallets[0];
};

const HELP_TEXT = `วิธีใช้งาน Jodjang LINE Bot

1) พิมพ์จดรายรับ-รายจ่ายได้เลย เช่น:
• กาแฟ 65
• ข้าวเที่ยง 85
• รับเงินเดือน 35000
• เมื่อวานเติมน้ำมัน 500

2) ส่งรูปสลิปโอนเงิน / ใบเสร็จ
• โยนรูปสลิปเข้าแชทนี้ บอทจะอ่านยอดและบันทึกให้อัตโนมัติ

3) คำสั่งด่วน:
• พิมพ์ "สรุป" — ดูยอดรับ-จ่ายวันนี้และเดือนนี้
• พิมพ์ "ลบ" — ยกเลิกรายการล่าสุดที่จดผ่าน LINE
• พิมพ์ "วิธีใช้" — ดูคู่มือนี้`;

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({ ok: true, service: 'jodjang-line-webhook' });
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!channelSecret || !accessToken) {
    return res.status(500).json({ error: 'LINE credentials not configured' });
  }

  const rawBody = await readRawBody(req);
  const signature = req.headers['x-line-signature'];
  if (!verifyLineSignature(rawBody, signature, channelSecret)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  let body;
  try {
    body = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  const events = Array.isArray(body?.events) ? body.events : [];
  if (events.length === 0) {
    // LINE Webhook Verify sends events: []
    return res.status(200).json({ ok: true });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(500).json({ error: 'Supabase not configured' });
  }

  for (const event of events) {
    const replyToken = event.replyToken;
    const lineUserId = event.source?.userId;
    if (!lineUserId) continue;

    try {
      // 1. Follow event (user adds @jodjang as friend)
      if (event.type === 'follow') {
        await replyLine(replyToken, buildWelcomeFlex(true), accessToken);
        continue;
      }

      // 1.5 Postback event (e.g. selecting default wallet from Flex card)
      if (event.type === 'postback') {
        const pbData = String(event.postback?.data || '');
        if (pbData.startsWith('set_wallet:')) {
          const targetWalletId = pbData.slice('set_wallet:'.length).trim();
          const { data: profile } = await supabaseAdmin
            .from('users')
            .select('id, name, role, created_at, is_blocked, line_default_wallet_id')
            .eq('line_user_id', lineUserId)
            .maybeSingle();

          if (!profile) {
            await replyLine(replyToken, 'ยังไม่ได้เชื่อมต่อบัญชี Jodjang ครับ', accessToken);
            continue;
          }

          const access = await checkLineBotAccess(supabaseAdmin, profile);
          if (!access.ok) {
            await replyLine(
              replyToken,
              access.needsUpgrade ? buildUpgradeFlex({ title: access.title, reason: access.error }) : access.error,
              accessToken
            );
            continue;
          }

          const { data: userWallets } = await supabaseAdmin
            .from('wallets')
            .select('id, name')
            .eq('user_id', profile.id);
          const unlockedWallets = (userWallets || []).slice(0, access.maxWallets || 1);
          const chosen = unlockedWallets.find(w => w.id === targetWalletId);

          if (!chosen) {
            await replyLine(replyToken, 'ไม่พบกระเป๋าเงินนี้ หรือแพ็คเกจปัจจุบันยังไม่รองรับกระเป๋าเงินนี้ครับ', accessToken);
            continue;
          }

          const { error: updErr } = await supabaseAdmin
            .from('users')
            .update({ line_default_wallet_id: chosen.id })
            .eq('id', profile.id);

          if (updErr) {
            await replyLine(replyToken, 'เปลี่ยนกระเป๋าไม่สำเร็จ: ' + updErr.message, accessToken);
            continue;
          }

          await replyLine(
            replyToken,
            `เปลี่ยนกระเป๋าหลักเป็น "${chosen.name}" เรียบร้อยแล้ว!\nรายการและสลิปใหม่ที่ส่งในแชทนี้จะบันทึกลงกระเป๋า "${chosen.name}" อัตโนมัติครับ`,
            accessToken
          );
        }
        continue;
      }

      if (event.type !== 'message') continue;

      const msgType = event.message?.type;
      const rawText = msgType === 'text' ? String(event.message.text || '').trim() : '';

      // 2. Check if user is sending a link code (LINE-XXXXXX)
      const linkMatch = rawText.toUpperCase().match(/^LINE-([A-Z0-9]{6})$/);
      if (linkMatch) {
        const cleanCode = `LINE-${linkMatch[1]}`;
        const { data: codeRow } = await supabaseAdmin
          .from('line_link_codes')
          .select('*')
          .eq('code', cleanCode)
          .maybeSingle();

        if (!codeRow) {
          await replyLine(replyToken, 'ไม่พบรหัสเชื่อมต่อนี้ กรุณาสร้างรหัสใหม่ในแอป Jodjang ครับ', accessToken);
          continue;
        }
        if (new Date(codeRow.expires_at).getTime() < Date.now()) {
          await supabaseAdmin.from('line_link_codes').delete().eq('code', cleanCode);
          await replyLine(replyToken, 'รหัสเชื่อมต่อหมดอายุแล้ว กรุณากดสร้างรหัสใหม่ในแอป Jodjang ครับ', accessToken);
          continue;
        }

        // Unlink any previous account using this line_user_id first
        await supabaseAdmin
          .from('users')
          .update({ line_user_id: null, line_linked_at: null })
          .eq('line_user_id', lineUserId);

        const { error: linkErr } = await supabaseAdmin
          .from('users')
          .update({ line_user_id: lineUserId, line_linked_at: new Date().toISOString() })
          .eq('id', codeRow.user_id);

        await supabaseAdmin.from('line_link_codes').delete().eq('code', cleanCode);

        if (linkErr) {
          await replyLine(replyToken, 'เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่อีกครั้งครับ', accessToken);
          continue;
        }

        await replyLine(
          replyToken,
          buildHelpFlex('เชื่อมต่อบัญชี Jodjang สำเร็จแล้ว!'),
          accessToken
        );
        continue;
      }

      // 3. Look up linked user
      const { data: profile } = await supabaseAdmin
        .from('users')
        .select('id, name, role, created_at, is_blocked, line_default_wallet_id')
        .eq('line_user_id', lineUserId)
        .maybeSingle();

      if (!profile) {
        await replyLine(replyToken, buildWelcomeFlex(false), accessToken);
        continue;
      }

      // 4. Help command (always allowed)
      if (msgType === 'text' && /^(วิธีใช้|ช่วยเหลือ|help|\?)$/i.test(rawText)) {
        await replyLine(replyToken, buildHelpFlex(), accessToken);
        continue;
      }

      // 5. Check package entitlement for line_bot
      const access = await checkLineBotAccess(supabaseAdmin, profile);
      if (!access.ok) {
        await replyLine(
          replyToken,
          access.needsUpgrade ? buildUpgradeFlex({ title: access.title, reason: access.error }) : access.error,
          accessToken
        );
        continue;
      }

      // 5.5 Wallets command — list unlocked wallets & allow switching default wallet
      if (msgType === 'text' && /^(กระเป๋า|กระเป๋าเงิน|สลับกระเป๋า|wallets?)$/i.test(rawText)) {
        const [walRes, txRes] = await Promise.all([
          supabaseAdmin.from('wallets').select('id, name').eq('user_id', profile.id),
          supabaseAdmin.from('transactions').select('wallet_id, type, amount').eq('user_id', profile.id)
        ]);
        const allWallets = walRes.data || [];
        const unlockedWallets = allWallets.slice(0, access.maxWallets || 1);
        const balancesById = {};
        for (const t of (txRes.data || [])) {
          if (!t.wallet_id) continue;
          const amt = Number(t.amount || 0);
          balancesById[t.wallet_id] = (balancesById[t.wallet_id] || 0) + (t.type === 'income' ? amt : -amt);
        }
        const activeW = resolveDefaultWallet(unlockedWallets, profile.line_default_wallet_id);
        await replyLine(
          replyToken,
          buildWalletsFlex({
            wallets: unlockedWallets,
            activeWalletId: activeW?.id || '',
            balancesById,
            canEditWallets: (access.maxWallets || 1) > 1
          }),
          accessToken
        );
        continue;
      }

      // 6. Summary command
      if (msgType === 'text' && /^(สรุป|ยอดวันนี้|ยอดเดือนนี้|summary)$/i.test(rawText)) {
        const today = getThaiTodayDate();
        const monthPrefix = today.slice(0, 7);
        const { data: txs } = await supabaseAdmin
          .from('transactions')
          .select('date, type, amount, note')
          .eq('user_id', profile.id)
          .gte('date', `${monthPrefix}-01`)
          .lte('date', `${monthPrefix}-31`);

        const rows = (txs || []).filter(t => !String(t.note || '').startsWith('[โอนเงิน]'));
        let todayIn = 0, todayOut = 0, monthIn = 0, monthOut = 0;
        for (const t of rows) {
          const amt = Number(t.amount || 0);
          if (t.type === 'income') {
            monthIn += amt;
            if (t.date === today) todayIn += amt;
          } else {
            monthOut += amt;
            if (t.date === today) todayOut += amt;
          }
        }
        await replyLine(
          replyToken,
          buildSummaryFlex({ todayDate: today, todayIn, todayOut, monthIn, monthOut }),
          accessToken
        );
        continue;
      }

      // 7. Undo last LINE transaction
      if (msgType === 'text' && /^(ลบ|ยกเลิก|undo)$/i.test(rawText)) {
        const { data: lastTx } = await supabaseAdmin
          .from('transactions')
          .select('id, type, amount, note, date')
          .eq('user_id', profile.id)
          .like('id', 'line_%')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!lastTx) {
          await replyLine(replyToken, 'ไม่พบรายการล่าสุดที่จดผ่าน LINE ครับ', accessToken);
          continue;
        }

        await supabaseAdmin.from('transactions').delete().eq('id', lastTx.id).eq('user_id', profile.id);
        await replyLine(
          replyToken,
          `ลบรายการล่าสุดเรียบร้อยแล้ว\n• ${lastTx.note || (lastTx.type === 'income' ? 'รายรับ' : 'รายจ่าย')}\n• ยอด ${lastTx.type === 'income' ? '+' : '-'}${formatBaht(lastTx.amount)} (${formatThaiDateShort(lastTx.date)})`,
          accessToken
        );
        continue;
      }

      // Load user's wallets & categories for recording
      const [walRes, catRes] = await Promise.all([
        supabaseAdmin.from('wallets').select('id, name').eq('user_id', profile.id),
        supabaseAdmin.from('categories').select('id, name, type, wallet_id').eq('user_id', profile.id)
      ]);
      const wallets = walRes.data || [];
      const categories = catRes.data || [];
      const wallet = resolveDefaultWallet(wallets, profile.line_default_wallet_id);
      const todayDate = getThaiTodayDate();

      // 8. Text transaction recording
      if (msgType === 'text' && rawText) {
        await showLoadingAnimation(lineUserId, accessToken);
        const startMs = Date.now();
        const { parsed, model, provider } = await parseTextWithAI(rawText, categories, todayDate);
        const amount = Number(parsed?.amount || 0);
        if (!amount || amount <= 0) {
          await replyLine(
            replyToken,
            `ไม่พบจำนวนเงินในข้อความครับ\nลองพิมพ์เช่น "กาแฟ 65" หรือ "รับเงินเดือน 35000"\nหรือพิมพ์ "วิธีใช้" เพื่อดูคำสั่งทั้งหมด`,
            accessToken
          );
          continue;
        }

        const type = parsed.type === 'income' ? 'income' : 'expense';
        const txDate = /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : todayDate;
        const cat = resolveCategory(categories, type, parsed.categoryName);
        const note = String(parsed.note || rawText).trim().slice(0, 200);
        const txId = 'line_' + crypto.randomBytes(6).toString('hex');

        const { error: insErr } = await supabaseAdmin.from('transactions').insert({
          id: txId,
          user_id: profile.id,
          type,
          amount,
          date: txDate,
          category_id: cat?.id || null,
          wallet_id: wallet?.id || null,
          note,
          source: 'line'
        });

        if (insErr) {
          await replyLine(replyToken, 'บันทึกรายการไม่สำเร็จ: ' + insErr.message, accessToken);
          continue;
        }

        if (provider !== 'local') {
          supabaseAdmin.from('ai_logs').insert({
            id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
            user_id: profile.id,
            task_type: 'line_text',
            provider,
            model,
            latency_ms: Date.now() - startMs,
            status: 'success'
          }).then(() => {}).catch(() => {});
        }

        await replyLine(
          replyToken,
          buildTxFlex({
            type,
            amount,
            note,
            categoryName: cat?.name || 'อื่นๆ',
            walletName: wallet?.name || 'หลัก',
            date: txDate,
            isSlip: false
          }),
          accessToken
        );
        continue;
      }

      // 9. Image slip / receipt recording (requires package slip/line_bot entitlement)
      if (msgType === 'image') {
        if (!access.canReadSlip) {
          await replyLine(
            replyToken,
            buildUpgradeFlex({
              title: access.slipUpgradeTitle,
              reason: access.slipUpgradeReason
            }),
            accessToken
          );
          continue;
        }
        await showLoadingAnimation(lineUserId, accessToken);
        const startMs = Date.now();
        const { base64, mimeType } = await fetchLineImageBase64(event.message.id, accessToken);
        const { parsed, model, provider } = await parseSlipImageWithAI(base64, mimeType, categories);

        const amount = Number(parsed?.amount || 0);
        if (!amount || amount <= 0) {
          await replyLine(replyToken, 'ไม่สามารถอ่านยอดเงินจากรูปภาพนี้ได้ กรุณาส่งรูปสลิปหรือใบเสร็จที่ชัดเจนอีกครั้งครับ', accessToken);
          continue;
        }

        // Determine income vs expense using user's own account names if configured in settings
        let type = parsed.type === 'income' ? 'income' : 'expense';
        const { data: ownNameRow } = await supabaseAdmin
          .from('settings')
          .select('value')
          .eq('user_id', profile.id)
          .eq('key', 'own_account_names')
          .maybeSingle();

        let ownNames = [];
        if (ownNameRow?.value) {
          try {
            const parsedNames = JSON.parse(ownNameRow.value);
            if (Array.isArray(parsedNames)) ownNames = parsedNames;
          } catch {
            ownNames = String(ownNameRow.value).split(',').map(s => s.trim()).filter(Boolean);
          }
        }
        if (ownNames.length > 0 && !parsed.merchant_name) {
          const senderIsMe = matchesOwnAccount(parsed.sender_name, ownNames);
          const receiverIsMe = matchesOwnAccount(parsed.receiver_name, ownNames);
          if (receiverIsMe && !senderIsMe) type = 'income';
          else if (senderIsMe && !receiverIsMe) type = 'expense';
        }

        const txDate = parseThaiRawDate(parsed.date_raw, todayDate);
        const ref = String(parsed.ref || '').trim();
        const baseNote = parsed.merchant_name
          || parsed.memo
          || (type === 'income' ? (parsed.sender_name ? `รับโอนจาก ${parsed.sender_name}` : parsed.note) : (parsed.receiver_name ? `โอนให้ ${parsed.receiver_name}` : parsed.note))
          || 'สลิปจาก LINE';
        const finalNote = ref ? `${baseNote} [Ref:${ref.slice(-8)}]` : baseNote;

        // Duplicate check (same date + amount + ref)
        if (ref) {
          const { data: dup } = await supabaseAdmin
            .from('transactions')
            .select('id')
            .eq('user_id', profile.id)
            .eq('date', txDate)
            .eq('amount', amount)
            .ilike('note', `%${ref.slice(-8)}%`)
            .limit(1)
            .maybeSingle();
          if (dup) {
            await replyLine(replyToken, `สลิปนี้ถูกบันทึกไปแล้วครับ (${formatBaht(amount)} วันที่ ${formatThaiDateShort(txDate)})`, accessToken);
            continue;
          }
        }

        const cat = resolveCategory(categories, type, parsed.categoryName);
        const txId = 'line_' + crypto.randomBytes(6).toString('hex');

        const { error: insErr } = await supabaseAdmin.from('transactions').insert({
          id: txId,
          user_id: profile.id,
          type,
          amount,
          date: txDate,
          category_id: cat?.id || null,
          wallet_id: wallet?.id || null,
          note: finalNote.slice(0, 200),
          source: 'line'
        });

        if (insErr) {
          await replyLine(replyToken, 'บันทึกสลิปไม่สำเร็จ: ' + insErr.message, accessToken);
          continue;
        }

        supabaseAdmin.from('ai_logs').insert({
          id: 'ailog_' + crypto.randomBytes(6).toString('hex'),
          user_id: profile.id,
          task_type: 'line_slip',
          provider,
          model,
          latency_ms: Date.now() - startMs,
          status: 'success'
        }).then(() => {}).catch(() => {});

        await replyLine(
          replyToken,
          buildTxFlex({
            type,
            amount,
            note: baseNote,
            categoryName: cat?.name || 'อื่นๆ',
            walletName: wallet?.name || 'หลัก',
            date: txDate,
            isSlip: true
          }),
          accessToken
        );
        continue;
      }

      await replyLine(replyToken, 'ส่งเป็นข้อความ (เช่น "กาแฟ 65") หรือรูปสลิปได้เลยครับ พิมพ์ "วิธีใช้" เพื่อดูคู่มือ', accessToken);
    } catch (err) {
      console.error('LINE webhook event error:', err);
      await replyLine(replyToken, 'เกิดข้อผิดพลาดชั่วคราว กรุณาลองใหม่อีกครั้งครับ', accessToken);
    }
  }

  return res.status(200).json({ ok: true });
}
