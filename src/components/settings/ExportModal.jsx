import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { toLocalDateString } from '../../lib/utils';
import { openPdfFinancialReport } from '../../lib/pdfReport';
import { Icons } from '../ui/Icons';
import ThaiDateInput from '../ui/ThaiDateInput';

const ExportModal = ({ isOpen, onClose }) => {
  const { transactions, categories, wallets } = useData();
  const { user } = useAuth();
  const [startDate, setStartDate] = useState(toLocalDateString(new Date(new Date().getFullYear(), 0, 1)));
  const [endDate, setEndDate] = useState(toLocalDateString(new Date()));

  if (!isOpen) return null;

  const escapeCSV = (str) => {
    if (!str) return '';
    const stringValue = String(str);
    if (stringValue.includes(',') || stringValue.includes('"') || stringValue.includes('\n')) {
      return `"${stringValue.replace(/"/g, '""')}"`;
    }
    return stringValue;
  };

  const handleExport = () => {
    const filtered = transactions.filter(t => t.date >= startDate && t.date <= endDate);
    const header = ["วันที่", "ประเภท", "หมวดหมู่", "จำนวนเงิน", "กระเป๋า", "บันทึก"].join(",") + "\n";

    let body = "";
    filtered.forEach(t => {
      const cat = categories.find(c => c.id === t.categoryId) || { name: 'ไม่ระบุ' };
      const wallet = wallets.find(w => w.id === t.walletId) || { name: 'ไม่ระบุ' };
      const type = t.type === 'income' ? 'รายรับ' : 'รายจ่าย';

      const row = [
        t.date,
        type,
        cat.name,
        t.amount,
        wallet.name,
        t.note || ''
      ].map(escapeCSV).join(',');

      body += row + '\n';
    });

    const csvContent = header + body;
    // UTF-8 BOM for proper Thai character support in Excel
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `money_tracker_${startDate}_${endDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-5 px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">ส่งออกข้อมูล (CSV / PDF)</h2>
        <div className="w-6" />
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32">
        <p className="text-xs text-gray-500 font-bold mb-3.5 px-0.5">
          เลือกช่วงวันที่ที่ต้องการส่งออกเป็นไฟล์ CSV (สำหรับ Excel) หรือรายงานสรุปพร้อมกราฟ (PDF)
        </p>

        <div className="glass-dark rounded-2xl p-3.5 sm:p-4 border border-white/10 space-y-3.5">
          <div>
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">ตั้งแต่วันที่</label>
            <ThaiDateInput
              value={startDate}
              onChange={setStartDate}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl text-sm font-bold text-white focus-within:border-gold-primary/30 transition-all"
            />
          </div>
          <div>
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block ml-1">ถึงวันที่</label>
            <ThaiDateInput
              value={endDate}
              onChange={setEndDate}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl text-sm font-bold text-white focus-within:border-gold-primary/30 transition-all"
            />
          </div>
          <div className="pt-2 space-y-2.5">
            <button
              onClick={handleExport}
              className="w-full py-4 gold-bg text-black rounded-xl font-black text-base shadow-xl shadow-gold-900/20 active:scale-[0.98] transition-all"
            >
              <div className="flex items-center justify-center gap-2">
                <Icons.Download size={18} />
                <span>ดาวน์โหลด CSV (Excel)</span>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                openPdfFinancialReport({
                  transactions,
                  categories,
                  wallets,
                  startDate,
                  endDate,
                  userName: user?.name || user?.email || ''
                });
              }}
              className="w-full py-3.5 bg-white/5 border border-gold-primary/40 gold-text rounded-xl font-black text-sm hover:border-gold-primary active:scale-[0.98] transition-all"
            >
              <div className="flex items-center justify-center gap-2">
                <Icons.BarChart3 size={18} />
                <span>สร้างรายงานสรุปพร้อมกราฟ (PDF)</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ExportModal;
