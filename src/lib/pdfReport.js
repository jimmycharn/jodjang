import { formatCurrency, formatThaiDate, isTransferTx } from './utils';

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Opens a crisp, print-ready A4 Thai Financial Report window and invokes the browser's
 * native Print / Save as PDF dialog (perfect Thai Sarabun rendering with zero vowel glitches).
 */
export function openPdfFinancialReport({
  transactions = [],
  categories = [],
  wallets = [],
  startDate,
  endDate,
  userName = ''
}) {
  const filtered = transactions
    .filter(t => t.date >= startDate && t.date <= endDate)
    .sort((a, b) => b.date.localeCompare(a.date));

  const nonTransfer = filtered.filter(t => !isTransferTx(t));
  const totalIncome = nonTransfer.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalExpense = nonTransfer.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const netBalance = totalIncome - totalExpense;
  const savingsRate = totalIncome > 0 ? Math.round((netBalance / totalIncome) * 100) : 0;

  const catMap = new Map(categories.map(c => [c.id, c]));
  const walMap = new Map(wallets.map(w => [w.id, w]));

  // Expense breakdown by category
  const expByCat = {};
  for (const t of nonTransfer) {
    if (t.type !== 'expense') continue;
    const c = catMap.get(t.categoryId) || { name: 'อื่นๆ', color: '#94A3B8' };
    if (!expByCat[c.name]) expByCat[c.name] = { name: c.name, color: c.color || '#D4AF37', amount: 0 };
    expByCat[c.name].amount += Number(t.amount || 0);
  }
  const topCats = Object.values(expByCat).sort((a, b) => b.amount - a.amount);

  const catBarsHtml = topCats.length === 0
    ? '<p style="color:#64748B;font-size:13px;">ไม่มีรายการรายจ่ายในช่วงเวลานี้</p>'
    : topCats.map(c => {
        const pct = totalExpense > 0 ? Math.round((c.amount / totalExpense) * 100) : 0;
        return `
          <div style="margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:700;margin-bottom:4px;">
              <span>${escapeHtml(c.name)} (${pct}%)</span>
              <span>${escapeHtml(formatCurrency(c.amount))}</span>
            </div>
            <div style="height:8px;background:#E2E8F0;border-radius:999px;overflow:hidden;">
              <div style="height:100%;width:${Math.max(pct, 2)}%;background:${escapeHtml(c.color)};border-radius:999px;"></div>
            </div>
          </div>`;
      }).join('');

  const rowsHtml = filtered.slice(0, 500).map(t => {
    const cat = catMap.get(t.categoryId)?.name || 'ไม่ระบุ';
    const wal = walMap.get(t.walletId)?.name || 'ไม่ระบุ';
    const isInc = t.type === 'income';
    return `
      <tr>
        <td style="white-space:nowrap;">${escapeHtml(formatThaiDate(t.date))}</td>
        <td style="white-space:nowrap;text-align:center;"><span class="pill ${isInc ? 'pill-in' : 'pill-out'}">${isInc ? 'รายรับ' : 'รายจ่าย'}</span></td>
        <td style="white-space:nowrap;">${escapeHtml(cat)}</td>
        <td style="white-space:nowrap;">${escapeHtml(wal)}</td>
        <td style="word-break:break-word;">${escapeHtml(t.note || '-')}</td>
        <td style="text-align:right;font-weight:800;color:${isInc ? '#15803D' : '#DC2626'};white-space:nowrap;">
          ${isInc ? '+' : '-'}${escapeHtml(Number(t.amount).toLocaleString())} ฿
        </td>
      </tr>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8" />
<title>รายงานสรุปการเงิน Jodjang (${startDate} ถึง ${endDate})</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700;800&display=swap" rel="stylesheet" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: 'Sarabun', sans-serif; color: #0F172A; background: #FFFFFF; padding: 28px; max-width: 900px; margin: 0 auto; }
  .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #C2993D; padding-bottom: 16px; margin-bottom: 20px; }
  .brand { font-size: 26px; font-weight: 800; color: #B88F35; }
  .meta { text-align: right; font-size: 13px; color: #475569; font-weight: 600; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 22px; }
  .kpi { border: 1px solid #E2E8F0; border-radius: 12px; padding: 14px; background: #F8FAFC; }
  .kpi-label { font-size: 12px; color: #64748B; font-weight: 700; }
  .kpi-val { font-size: 20px; font-weight: 800; margin-top: 4px; }
  .section { margin-bottom: 22px; }
  .section-title { font-size: 15px; font-weight: 800; color: #0F172A; margin-bottom: 10px; border-left: 4px solid #C2993D; padding-left: 10px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #F1F5F9; text-align: left; padding: 8px; font-weight: 800; border-bottom: 2px solid #CBD5E1; }
  td { padding: 7px 8px; border-bottom: 1px solid #E2E8F0; vertical-align: top; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; white-space: nowrap; line-height: 1.4; }
  .pill-in { background: #DCFCE7; color: #15803D; }
  .pill-out { background: #FEE2E2; color: #DC2626; }
  .print-btn { position: fixed; bottom: 20px; right: 20px; background: linear-gradient(135deg, #C2993D, #DFBE6F); color: #000; border: none; padding: 12px 22px; border-radius: 12px; font-family: inherit; font-size: 14px; font-weight: 800; cursor: pointer; box-shadow: 0 8px 20px rgba(0,0,0,0.2); }
  @media print { .print-btn { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">🖨️ พิมพ์ / บันทึกเป็น PDF</button>
  <div class="header">
    <div>
      <div class="brand">Jodjang — รายงานสรุปการเงิน</div>
      <div style="font-size:13px;color:#475569;font-weight:700;">ช่วงวันที่ ${escapeHtml(formatThaiDate(startDate))} ถึง ${escapeHtml(formatThaiDate(endDate))}</div>
    </div>
    <div class="meta">
      ${userName ? `<div>ผู้ใช้: ${escapeHtml(userName)}</div>` : ''}
      <div>จำนวนทั้งหมด ${filtered.length.toLocaleString()} รายการ</div>
    </div>
  </div>

  <div class="kpi-grid">
    <div class="kpi">
      <div class="kpi-label">รายรับรวม</div>
      <div class="kpi-val" style="color:#15803D;">${escapeHtml(formatCurrency(totalIncome))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">รายจ่ายรวม</div>
      <div class="kpi-val" style="color:#DC2626;">${escapeHtml(formatCurrency(totalExpense))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">เงินเหลือเก็บสุทธิ</div>
      <div class="kpi-val" style="color:${netBalance >= 0 ? '#B88F35' : '#DC2626'};">${escapeHtml(formatCurrency(netBalance))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">อัตราการออม</div>
      <div class="kpi-val" style="color:#0F172A;">${savingsRate}%</div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">สัดส่วนรายจ่ายแยกตามหมวดหมู่</div>
    ${catBarsHtml}
  </div>

  <div class="section">
    <div class="section-title">รายละเอียดรายการรับ-จ่าย${filtered.length > 500 ? ' (แสดง 500 รายการล่าสุด)' : ''}</div>
    <table>
      <thead>
        <tr>
          <th style="white-space:nowrap;">วันที่</th>
          <th style="white-space:nowrap;text-align:center;min-width:68px;">ประเภท</th>
          <th style="white-space:nowrap;">หมวดหมู่</th>
          <th style="white-space:nowrap;">กระเป๋า</th>
          <th>รายละเอียด</th>
          <th style="text-align:right;white-space:nowrap;">จำนวนเงิน</th>
        </tr>
      </thead>
      <tbody>${rowsHtml || '<tr><td colspan="6" style="text-align:center;color:#64748B;padding:18px;">ไม่มีรายการในช่วงเวลานี้</td></tr>'}</tbody>
    </table>
  </div>

  <script>
    window.addEventListener('load', () => {
      setTimeout(() => window.print(), 450);
    });
  </script>
</body>
</html>`;

  const reportWin = window.open('', '_blank');
  if (!reportWin) return false;
  reportWin.document.open();
  reportWin.document.write(html);
  reportWin.document.close();
  return true;
}
