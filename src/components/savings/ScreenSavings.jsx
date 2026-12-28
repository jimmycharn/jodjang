import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { useTheme } from '../../context/ThemeContext';
import { usePackage } from '../../context/PackageContext';
import { formatCurrency, generateId } from '../../lib/utils';
import { Icons } from '../ui/Icons';
import RecurringManager from '../settings/RecurringManager';
import DebtManager from '../settings/DebtManager';
import InstallmentManager from '../settings/InstallmentManager';
import TaxPlannerModal from '../settings/TaxPlannerModal';
import { useBackHandler } from '../../hooks/useBackHandler';

const ScreenSavings = ({ requestConfirm, showNotification }) => {
  const { savingsGoals, setSavingsGoals, updateSavingsGoals, deleteSavingsGoal, debts, installments } = useData();
  const { theme } = useTheme();
  const { features: pkgFeatures } = usePackage();
  const isLight = theme === 'light';
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showSavingsGoals, setShowSavingsGoals] = useState(false);
  const [showRecurringManager, setShowRecurringManager] = useState(false);
  const [showDebtManager, setShowDebtManager] = useState(false);
  const [showInstallmentManager, setShowInstallmentManager] = useState(false);
  const [showTaxPlanner, setShowTaxPlanner] = useState(false);
  const [editing, setEditing] = useState(null);
  const [tempName, setTempName] = useState('');
  const [tempTarget, setTempTarget] = useState('');
  const [tempCurrent, setTempCurrent] = useState('');
  const [tempColor, setTempColor] = useState('#D4AF37');
  const [customGoalId, setCustomGoalId] = useState(null);
  const [customAmount, setCustomAmount] = useState('');

  const openDebtCount = (debts || []).filter(d => d.status !== 'settled').length;
  const activeInstCount = (installments || []).filter(it => it.status !== 'completed' && it.paidMonths < it.totalMonths).length;
  const totalSavedAmount = (savingsGoals || []).reduce((s, g) => s + Math.max(0, Number(g.currentamount ?? g.current ?? 0)), 0);

  useBackHandler(showSavingsGoals, () => setShowSavingsGoals(false));
  useBackHandler(isModalOpen, () => setIsModalOpen(false));
  useBackHandler(showRecurringManager, () => setShowRecurringManager(false));
  useBackHandler(showDebtManager, () => setShowDebtManager(false));
  useBackHandler(showInstallmentManager, () => setShowInstallmentManager(false));
  useBackHandler(showTaxPlanner, () => setShowTaxPlanner(false));

  const openEditor = (goal) => {
    setEditing(goal);
    setTempName(goal ? goal.name : '');
    setTempTarget(goal ? String(goal.targetamount) : '');
    setTempCurrent(goal ? String(goal.currentamount) : '0');
    setTempColor(goal ? goal.color : '#D4AF37');
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!tempName || !tempTarget) return;
    let newGoals = [...savingsGoals];
    const targetVal = parseFloat(tempTarget) || 0;
    const currentVal = parseFloat(tempCurrent) || 0;

    if (editing) {
      newGoals = newGoals.map(g => g.id === editing.id 
        ? { ...g, name: tempName, targetamount: targetVal, currentamount: currentVal, color: tempColor } 
        : g
      );
    } else {
      newGoals.push({ 
        id: generateId(), 
        name: tempName, 
        targetamount: targetVal, 
        currentamount: currentVal, 
        color: tempColor, 
        icon: 'Star' 
      });
    }
    setSavingsGoals(newGoals);
    await updateSavingsGoals(newGoals);
    setIsModalOpen(false);
  };

  const handleAddFunds = async (goal, amount) => {
    const newAmount = Math.max(0, (goal.currentamount || 0) + amount);
    const newGoals = savingsGoals.map(g => g.id === goal.id ? { ...g, currentamount: newAmount } : g);
    setSavingsGoals(newGoals);
    await updateSavingsGoals(newGoals);
  };

  const handleSubmitCustom = async (goal, sign = 1) => {
    const val = parseFloat(customAmount);
    if (!val || val <= 0) return;
    await handleAddFunds(goal, sign * val);
    setCustomAmount('');
    setCustomGoalId(null);
  };

  return (
    <div className="pb-40 pt-5 px-2.5 sm:px-4 min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      <div className="mb-4 px-0.5">
        <h2 className="text-2xl font-black text-white tracking-tight">การเงิน</h2>
        <p className="text-xs text-gray-500 font-bold mt-0.5">จัดการรายการประจำ ลูกหนี้ ผ่อนชำระ ภาษี และเป้าหมายออม</p>
      </div>

      {/* Finance Tools Section */}
      <div className="space-y-2.5">
        {/* Savings Goals Card */}
        <div
          onClick={() => setShowSavingsGoals(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.Star size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm text-white">เป้าหมายการออม</span>
                {savingsGoals.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full gold-bg text-black text-[0.6875rem] font-black">
                    {savingsGoals.length}
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-500 font-bold">
                {totalSavedAmount > 0 ? `สะสมแล้ว ${formatCurrency(totalSavedAmount)} • ตั้งเป้าและเติมเงินออม` : 'ตั้งเป้าหมายออมเงินและติดตามความคืบหน้า'}
              </div>
            </div>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
        </div>

        {/* Recurring Transactions */}
        <div
          onClick={() => setShowRecurringManager(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.Repeat size={22} />
            </div>
            <div className="min-w-0">
              <div className="font-black text-sm text-white">รายการประจำ (รายเดือน)</div>
              <div className="text-xs text-gray-500 font-bold">เงินเดือน ค่าเช่า ค่าเน็ต บันทึกอัตโนมัติ</div>
            </div>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
        </div>

        {/* Debt & Loan Ledger */}
        <div
          onClick={() => {
            if (!pkgFeatures.debt_manager) {
              showNotification?.('ฟีเจอร์นี้ต้องอัพเกรดแพ็คเกจ', 'error');
              return;
            }
            setShowDebtManager(true);
          }}
          className={`flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border transition-all group ${
            !pkgFeatures.debt_manager
              ? 'border-white/5 opacity-55'
              : 'border-white/5 hover:border-gold-primary/30'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform ${
              !pkgFeatures.debt_manager ? 'bg-gray-500/10 text-gray-500' : 'bg-gold-primary/10 text-gold-primary'
            }`}>
              <Icons.Users size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm text-white">ยืม-คืน / บริหารลูกหนี้</span>
                {pkgFeatures.debt_manager && openDebtCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full gold-bg text-black text-[0.6875rem] font-black">
                    {openDebtCount}
                  </span>
                )}
              </div>
              {!pkgFeatures.debt_manager ? (
                <div className="text-[0.6875rem] text-red-400 font-bold flex items-center gap-1 mt-0.5">
                  <Icons.Lock size={10} /> ต้องอัพเกรดแพ็คเกจ
                </div>
              ) : (
                <div className="text-xs text-gray-500 font-bold">จดให้ยืม ยืมเงิน คิดดอกเบี้ย แบ่งงวด และประวัติชำระ</div>
              )}
            </div>
          </div>
          {!pkgFeatures.debt_manager ? <Icons.Lock size={16} className="text-gray-600 shrink-0" /> : <Icons.ChevronRight className="text-gray-600 shrink-0" />}
        </div>

        {/* Installment & Credit Card Tracker */}
        <div
          onClick={() => setShowInstallmentManager(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.CreditCard size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm text-white">ผ่อนชำระ & บัตรเครดิต</span>
                {activeInstCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full gold-bg text-black text-[0.6875rem] font-black">
                    {activeInstCount}
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-500 font-bold">ติดตามงวดผ่อน 0% ยอดต่อเดือน และวันครบกำหนด</div>
            </div>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
        </div>

        {/* Thai Tax Planner */}
        <div
          onClick={() => setShowTaxPlanner(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.BarChart3 size={22} />
            </div>
            <div className="min-w-0">
              <div className="font-black text-sm text-white">วางแผนภาษีไทย (ภ.ง.ด.90/91)</div>
              <div className="text-xs text-gray-500 font-bold">ดึงรายได้และลดหย่อน #ประกัน #RMF คำนวณภาษี</div>
            </div>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
        </div>
      </div>

      {/* Savings Goals Full-Screen Modal */}
      {showSavingsGoals && (
        <div className="fixed inset-0 z-[100] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
          <div className="flex items-center justify-between px-3 sm:px-4 py-4 border-b border-white/10">
            <button onClick={() => setShowSavingsGoals(false)} className="p-2 text-gray-400 hover:text-white">
              <Icons.X size={22} />
            </button>
            <h3 className="text-lg font-black text-white">เป้าหมายการออม</h3>
            <button
              onClick={() => openEditor(null)}
              className="p-2 text-gold-primary hover:bg-gold-primary/10 rounded-xl transition-colors"
              aria-label="เพิ่มเป้าหมายการออม"
            >
              <Icons.PlusCircle size={24} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4 pb-10">
        {savingsGoals.map(goal => {
          const progress = Math.min((goal.currentamount / goal.targetamount) * 100, 100);
          return (
            <div key={goal.id} className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 relative overflow-hidden group">
              <div className="flex justify-between items-start gap-2 mb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center text-white shadow-lg shrink-0"
                    style={{ backgroundColor: goal.color, boxShadow: `0 6px 15px -4px ${goal.color}66` }}
                  >
                    <Icons.Star size={22} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-black text-white text-base truncate">{goal.name}</div>
                    <div className="text-xs text-gray-500 font-bold truncate">เป้าหมาย {formatCurrency(goal.targetamount)}</div>
                  </div>
                </div>
                <button onClick={() => openEditor(goal)} className="p-1.5 text-gray-600 hover:text-white transition-colors shrink-0">
                  <Icons.Settings size={18} />
                </button>
              </div>

              <div className="mb-2 flex justify-between items-end">
                <div className="text-2xl font-black text-white tracking-tight">
                  {formatCurrency(goal.currentamount).replace('฿', '')}
                  <span className="text-sm text-gold-primary ml-1">฿</span>
                </div>
                <div className="text-xs font-black text-gray-500">{Math.round(progress)}%</div>
              </div>

              <div className={`h-3 w-full rounded-full overflow-hidden mb-4 ${isLight ? 'bg-slate-200/90' : 'bg-white/10'}`}>
                <div
                  className="h-full rounded-full transition-all duration-700 relative"
                  style={{ width: `${progress}%`, backgroundColor: goal.color }}
                >
                  {progress > 0 && <div className="absolute inset-0 bg-white/20 animate-pulse"></div>}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 mb-2">
                {[100, 500, 1000].map(amt => (
                  <button
                    key={amt}
                    onClick={() => handleAddFunds(goal, amt)}
                    className={`py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all active:scale-95 border ${
                      isLight
                        ? 'bg-slate-100 hover:bg-slate-200/80 border-slate-200 text-slate-800'
                        : 'bg-white/5 hover:bg-white/10 border-white/10 text-white'
                    }`}
                  >
                    +{amt.toLocaleString()}
                  </button>
                ))}
              </div>

              <button
                onClick={() => {
                  if (customGoalId === goal.id) {
                    setCustomGoalId(null);
                    setCustomAmount('');
                  } else {
                    setCustomGoalId(goal.id);
                    setCustomAmount('');
                  }
                }}
                className={`w-full py-2.5 rounded-xl text-xs font-black transition-all active:scale-[0.98] border ${
                  customGoalId === goal.id
                    ? 'gold-bg text-black border-gold-primary'
                    : isLight
                    ? 'bg-amber-50 hover:bg-amber-100 border-amber-300/70 text-amber-800'
                    : 'bg-gold-primary/10 hover:bg-gold-primary/20 border-gold-primary/30 gold-text'
                }`}
              >
                {customGoalId === goal.id ? 'ซ่อนช่องกำหนดเอง' : 'กำหนดจำนวนเงินเอง (+/-)'}
              </button>

              {customGoalId === goal.id && (
                <div className={`mt-2.5 p-3 rounded-xl border space-y-2.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10'}`}>
                  <input
                    type="number"
                    autoFocus
                    min="0"
                    value={customAmount}
                    onChange={e => setCustomAmount(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSubmitCustom(goal, 1)}
                    placeholder="ระบุจำนวนเงิน (฿)"
                    className={`w-full px-3.5 py-2.5 rounded-xl text-base font-black text-center outline-none border ${
                      isLight
                        ? 'bg-white border-slate-200 text-slate-800 placeholder:text-slate-400'
                        : 'bg-white/5 border-white/10 text-white placeholder:text-gray-500'
                    }`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSubmitCustom(goal, 1)}
                      disabled={!parseFloat(customAmount) || parseFloat(customAmount) <= 0}
                      className="py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-40"
                    >
                      + เพิ่มเงิน
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSubmitCustom(goal, -1)}
                      disabled={!parseFloat(customAmount) || parseFloat(customAmount) <= 0}
                      className="py-2.5 bg-red-500/15 text-red-500 border border-red-500/25 rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-40"
                    >
                      - ถอนออก
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {savingsGoals.length === 0 && (
          <div className="text-center py-20 opacity-50">
            <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-600">
              <Icons.Star size={40} />
            </div>
            <p className="text-gray-500 font-bold">ยังไม่มีเป้าหมายการออม</p>
            <button onClick={() => openEditor(null)} className="mt-4 text-gold-primary text-sm font-black hover:underline">
              สร้างเป้าหมายแรก
            </button>
          </div>
        )}
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-[115] bg-black/80 backdrop-blur-sm flex items-end justify-center">
          <div className="glass-dark w-full max-w-md rounded-t-3xl p-4 sm:p-6 pb-8 animate-slide-up border-t border-white/10 shadow-2xl max-h-[88vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-xl font-black text-white tracking-tight">
                {editing ? 'แก้ไขเป้าหมาย' : 'สร้างเป้าหมายใหม่'}
              </h3>
              {editing && (
                <button
                  onClick={() => requestConfirm('ลบเป้าหมาย?', 'ยืนยันลบเป้าหมายนี้?', async () => {
                    const newGoals = savingsGoals.filter(g => g.id !== editing.id);
                    setSavingsGoals(newGoals);
                    await deleteSavingsGoal(editing.id);
                    setIsModalOpen(false);
                  })}
                  className="text-red-500 hover:text-red-400 font-bold text-sm"
                >
                  ลบ
                </button>
              )}
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">ชื่อเป้าหมาย</label>
                <input
                  type="text"
                  value={tempName}
                  onChange={e => setTempName(e.target.value)}
                  className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                  placeholder="เช่น เที่ยวญี่ปุ่น, ซื้อ iPhone..."
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">จำนวนเงินเป้าหมาย</label>
                <input
                  type="number"
                  value={tempTarget}
                  onChange={e => setTempTarget(e.target.value)}
                  className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">เก็บได้แล้ว (เริ่มต้น)</label>
                <input
                  type="number"
                  value={tempCurrent}
                  onChange={e => setTempCurrent(e.target.value)}
                  className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                  placeholder="0.00"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">สีประจำเป้าหมาย</label>
                <input
                  type="color"
                  value={tempColor}
                  onChange={e => setTempColor(e.target.value)}
                  className="w-full h-12 bg-transparent border-none cursor-pointer rounded-xl overflow-hidden"
                />
              </div>
              <div className="pt-2 space-y-2.5">
                <button
                  onClick={handleSave}
                  className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-base shadow-xl shadow-gold-900/20"
                >
                  บันทึกข้อมูล
                </button>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="w-full py-3 text-gray-500 font-black text-sm hover:text-white transition-colors"
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showRecurringManager && (
        <RecurringManager onClose={() => setShowRecurringManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />
      )}
      {showDebtManager && (
        <DebtManager onClose={() => setShowDebtManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />
      )}
      {showInstallmentManager && (
        <InstallmentManager onClose={() => setShowInstallmentManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />
      )}
      {showTaxPlanner && (
        <TaxPlannerModal onClose={() => setShowTaxPlanner(false)} showNotification={showNotification} />
      )}
    </div>
  );
};

export default ScreenSavings;
