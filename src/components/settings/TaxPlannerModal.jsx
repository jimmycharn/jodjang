import { useState, useMemo, useEffect } from 'react';
import { useData } from '../../context/DataContext';
import { Icons } from '../ui/Icons';
import { formatCurrency, isTransferTx } from '../../lib/utils';

// Thai Personal Income Tax Brackets (ภ.ง.ด.90 / 91)
const TAX_BRACKETS = [
  { min: 0, max: 150000, rate: 0 },
  { min: 150000, max: 300000, rate: 0.05 },
  { min: 300000, max: 500000, rate: 0.10 },
  { min: 500000, max: 750000, rate: 0.15 },
  { min: 750000, max: 1000000, rate: 0.20 },
  { min: 1000000, max: 2000000, rate: 0.25 },
  { min: 2000000, max: 5000000, rate: 0.30 },
  { min: 5000000, max: Infinity, rate: 0.35 }
];

const computeThaiTax = (netIncome) => {
  const taxable = Math.max(0, Number(netIncome) || 0);
  let totalTax = 0;
  let marginalRate = 0;
  let amountInTopBracket = 0;

  for (const b of TAX_BRACKETS) {
    if (taxable <= b.min) break;
    const chunk = Math.min(taxable, b.max) - b.min;
    if (chunk > 0) {
      totalTax += chunk * b.rate;
      marginalRate = b.rate;
      amountInTopBracket = chunk;
    }
  }
  return { totalTax: Math.round(totalTax), marginalRate, amountInTopBracket };
};

const matchNoteKeywords = (note, keywords) => {
  const lower = String(note || '').toLowerCase();
  return keywords.some(k => lower.includes(k));
};

const TaxPlannerModal = ({ onClose, showNotification }) => {
  const { transactions, settings, saveUserSetting } = useData();
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);

  // Auto-detect annual income and tagged deductions from transactions
  const detected = useMemo(() => {
    const prefix = `${selectedYear}-`;
    const yearTx = (transactions || []).filter(t => String(t.date || '').startsWith(prefix) && !isTransferTx(t));

    const annualIncome = yearTx
      .filter(t => t.type === 'income')
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    const expenses = yearTx.filter(t => t.type === 'expense');
    const sumByKeys = (keys) =>
      expenses.filter(t => matchNoteKeywords(t.note, keys)).reduce((s, t) => s + Number(t.amount || 0), 0);

    return {
      annualIncome,
      insurance: sumByKeys(['#ประกัน', 'ประกันชีวิต', 'ประกันสุขภาพ']),
      funds: sumByKeys(['#rmf', '#thaiesg', '#ssf', '#กองทุน']),
      homeLoan: sumByKeys(['#ดอกเบี้ยบ้าน', 'ดอกเบี้ยบ้าน']),
      easyReceipt: sumByKeys(['#easyereceipt', '#ช้อปดีมีคืน', '#ลดหย่อน']),
      donation: sumByKeys(['#บริจาค', 'ทำบุญ'])
    };
  }, [transactions, selectedYear]);

  const savedConfig = useMemo(() => {
    try {
      const parsed = JSON.parse(settings?.tax_planner_json || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }, [settings?.tax_planner_json]);

  const [income, setIncome] = useState('');
  const [socialSec, setSocialSec] = useState('9000');
  const [pvd, setPvd] = useState('0');
  const [familyDeduction, setFamilyDeduction] = useState('0');
  const [insurance, setInsurance] = useState('');
  const [funds, setFunds] = useState('');
  const [homeLoan, setHomeLoan] = useState('');
  const [easyReceipt, setEasyReceipt] = useState('');
  const [donation, setDonation] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const yrCfg = savedConfig[String(selectedYear)] || {};
    setIncome(yrCfg.income !== undefined ? String(yrCfg.income) : String(Math.round(detected.annualIncome)));
    setSocialSec(yrCfg.socialSec !== undefined ? String(yrCfg.socialSec) : '9000');
    setPvd(yrCfg.pvd !== undefined ? String(yrCfg.pvd) : '0');
    setFamilyDeduction(yrCfg.familyDeduction !== undefined ? String(yrCfg.familyDeduction) : '0');
    setInsurance(yrCfg.insurance !== undefined ? String(yrCfg.insurance) : String(Math.round(detected.insurance)));
    setFunds(yrCfg.funds !== undefined ? String(yrCfg.funds) : String(Math.round(detected.funds)));
    setHomeLoan(yrCfg.homeLoan !== undefined ? String(yrCfg.homeLoan) : String(Math.round(detected.homeLoan)));
    setEasyReceipt(yrCfg.easyReceipt !== undefined ? String(yrCfg.easyReceipt) : String(Math.round(detected.easyReceipt)));
    setDonation(yrCfg.donation !== undefined ? String(yrCfg.donation) : String(Math.round(detected.donation)));
  }, [selectedYear, detected, savedConfig]);

  const calc = useMemo(() => {
    const gross = Math.max(0, Number(income) || 0);
    const stdExpense = Math.min(100000, Math.round(gross * 0.5));
    const personal = 60000;
    const ssoVal = Math.min(9000, Math.max(0, Number(socialSec) || 0));
    const pvdVal = Math.min(500000, Math.max(0, Number(pvd) || 0));
    const famVal = Math.max(0, Number(familyDeduction) || 0);
    const insVal = Math.min(100000, Math.max(0, Number(insurance) || 0));
    const fundVal = Math.min(500000, Math.max(0, Number(funds) || 0));
    const homeVal = Math.min(100000, Math.max(0, Number(homeLoan) || 0));
    const easyVal = Math.min(50000, Math.max(0, Number(easyReceipt) || 0));

    const preDonationNet = Math.max(0, gross - stdExpense - personal - ssoVal - pvdVal - famVal - insVal - fundVal - homeVal - easyVal);
    const donVal = Math.min(Math.round(preDonationNet * 0.1), Math.max(0, Number(donation) || 0));

    const totalDeductions = stdExpense + personal + ssoVal + pvdVal + famVal + insVal + fundVal + homeVal + easyVal + donVal;
    const netTaxable = Math.max(0, gross - totalDeductions);
    const { totalTax, marginalRate, amountInTopBracket } = computeThaiTax(netTaxable);

    return {
      gross,
      stdExpense,
      totalDeductions,
      netTaxable,
      totalTax,
      marginalRatePct: Math.round(marginalRate * 100),
      amountInTopBracket,
      potentialSavingAtTop: Math.round(amountInTopBracket * marginalRate)
    };
  }, [income, socialSec, pvd, familyDeduction, insurance, funds, homeLoan, easyReceipt, donation]);

  const handleSave = async () => {
    setSaving(true);
    const nextCfg = {
      ...savedConfig,
      [String(selectedYear)]: {
        income: Number(income) || 0,
        socialSec: Number(socialSec) || 0,
        pvd: Number(pvd) || 0,
        familyDeduction: Number(familyDeduction) || 0,
        insurance: Number(insurance) || 0,
        funds: Number(funds) || 0,
        homeLoan: Number(homeLoan) || 0,
        easyReceipt: Number(easyReceipt) || 0,
        donation: Number(donation) || 0
      }
    };
    const res = await saveUserSetting('tax_planner_json', JSON.stringify(nextCfg));
    setSaving(false);
    if (res?.success) {
      showNotification?.(`บันทึกแผนภาษีปี ${selectedYear + 543} แล้ว`, 'success');
    } else {
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || ''), 'error');
    }
  };

  const handleResetToAuto = () => {
    setIncome(String(Math.round(detected.annualIncome)));
    setInsurance(String(Math.round(detected.insurance)));
    setFunds(String(Math.round(detected.funds)));
    setHomeLoan(String(Math.round(detected.homeLoan)));
    setEasyReceipt(String(Math.round(detected.easyReceipt)));
    setDonation(String(Math.round(detected.donation)));
    showNotification?.('ดึงยอดจากรายการในแอปเรียบร้อย', 'success');
  };

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center justify-between gap-2 p-4 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-white shrink-0">
            <Icons.ArrowLeft size={22} />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-black text-white leading-snug">วางแผนภาษีไทย (ภ.ง.ด.90/91)</h2>
            <p className="text-xs text-gray-500 font-bold">คำนวณภาษี & ลดหย่อนจากรายการในแอป</p>
          </div>
        </div>
        <select
          value={selectedYear}
          onChange={(e) => setSelectedYear(Number(e.target.value))}
          className="bg-white/5 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs font-black text-white outline-none shrink-0"
        >
          {[currentYear, currentYear - 1].map(y => (
            <option key={y} value={y} className="bg-[#1a1a1a]">ปี {y + 543}</option>
          ))}
        </select>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4">
        {/* Tax Result Summary Card */}
        <div className="glass-dark p-4 sm:p-5 rounded-2xl border border-gold-primary/30 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-gray-400">ภาษีที่คาดว่าต้องจ่าย (ปี {selectedYear + 543})</div>
              <div className={`text-3xl font-black mt-0.5 ${calc.totalTax > 0 ? 'text-red-500' : 'text-green-500'}`}>
                {calc.totalTax === 0 ? '฿0 (ยกเว้นภาษี)' : formatCurrency(calc.totalTax)}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-xl gold-bg text-black text-xs font-black shrink-0">
              ฐาน {calc.marginalRatePct}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center">
            <div>
              <div className="text-[0.6875rem] text-gray-500 font-bold">รายได้ทั้งปี</div>
              <div className="text-xs font-black text-white mt-0.5">{formatCurrency(calc.gross)}</div>
            </div>
            <div>
              <div className="text-[0.6875rem] text-gray-500 font-bold">หักลดหย่อนรวม</div>
              <div className="text-xs font-black text-green-500 mt-0.5">{formatCurrency(calc.totalDeductions)}</div>
            </div>
            <div>
              <div className="text-[0.6875rem] text-gray-500 font-bold">เงินได้สุทธิ</div>
              <div className="text-xs font-black gold-text mt-0.5">{formatCurrency(calc.netTaxable)}</div>
            </div>
          </div>

          {calc.totalTax > 0 && calc.marginalRatePct > 0 && (
            <div className="p-2.5 rounded-xl bg-gold-primary/10 border border-gold-primary/25 text-xs font-bold text-gold-primary leading-relaxed">
              💡 ลดหย่อนเพิ่มอีก {formatCurrency(calc.amountInTopBracket)} จะลงมาฐานภาษีถัดไป และประหยัดภาษีได้ {formatCurrency(calc.potentialSavingAtTop)}!
            </div>
          )}
        </div>

        {/* Inputs */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-black text-gray-400">รายได้และค่าลดหย่อน (แก้ไขจำลองได้)</span>
            <button
              type="button"
              onClick={handleResetToAuto}
              className="text-[0.6875rem] font-black gold-text hover:underline"
            >
              ดึงยอดจากแอปใหม่
            </button>
          </div>

          <div className="space-y-2.5">
            {[
              { label: 'รายได้รวมทั้งปี (บาท)', val: income, set: setIncome, hint: `จากรายรับในแอป: ${formatCurrency(detected.annualIncome)}` },
              { label: 'ประกันสังคม (สูงสุด 9,000)', val: socialSec, set: setSocialSec },
              { label: 'กองทุนสำรองเลี้ยงชีพ PVD', val: pvd, set: setPvd },
              { label: 'ลดหย่อนครอบครัว (คู่สมรส/บุตร/พ่อแม่)', val: familyDeduction, set: setFamilyDeduction },
              { label: 'ประกันชีวิต/สุขภาพ (#ประกัน, สูงสุด 100,000)', val: insurance, set: setInsurance },
              { label: 'กองทุน RMF / ThaiESG (#RMF #ThaiESG)', val: funds, set: setFunds },
              { label: 'ดอกเบี้ยบ้าน (#ดอกเบี้ยบ้าน, สูงสุด 100,000)', val: homeLoan, set: setHomeLoan },
              { label: 'Easy E-Receipt (#EasyEReceipt, สูงสุด 50,000)', val: easyReceipt, set: setEasyReceipt },
              { label: 'เงินบริจาค (#บริจาค)', val: donation, set: setDonation }
            ].map((field, idx) => (
              <div key={idx} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-gray-300">{field.label}</label>
                  {field.hint && <span className="text-[0.625rem] text-gray-500 font-bold">{field.hint}</span>}
                </div>
                <input
                  type="number"
                  min="0"
                  value={field.val}
                  onChange={(e) => field.set(e.target.value)}
                  className="w-full p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-black text-white outline-none focus:border-gold-primary/50"
                />
              </div>
            ))}
          </div>

          <p className="text-[0.6875rem] text-gray-500 font-bold leading-relaxed">
            * ระบบหักค่าใช้จ่าย 50% (ไม่เกิน 100,000) และลดหย่อนส่วนตัว 60,000 ให้อัตโนมัติ (ใช้เพื่อการวางแผนเบื้องต้น)
          </p>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm active:scale-95 transition-all disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึกแผนภาษีนี้'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default TaxPlannerModal;
