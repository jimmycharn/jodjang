import { useState } from 'react';
import { useTheme } from '../../context/ThemeContext';
import { usePackage } from '../../context/PackageContext';
import { useData } from '../../context/DataContext';
import { Icons } from '../ui/Icons';
import CategoryManager from './CategoryManager';
import WalletManager from './WalletManager';
import TransferModal from './TransferModal';
import ExportModal from './ExportModal';
import RecurringManager from './RecurringManager';
import DebtManager from './DebtManager';
import InstallmentManager from './InstallmentManager';
import NetWorthModal from './NetWorthModal';
import TaxPlannerModal from './TaxPlannerModal';
import { useBackHandler } from '../../hooks/useBackHandler';

const ScreenSettings = ({ showNotification, requestConfirm }) => {
  const { theme, toggleTheme, fontScale, setFontScale } = useTheme();
  const { features: pkgFeatures } = usePackage();
  const { debts, installments } = useData();
  const [showCategoryManager, setShowCategoryManager] = useState(false);
  const [showWalletManager, setShowWalletManager] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showRecurringManager, setShowRecurringManager] = useState(false);
  const [showDebtManager, setShowDebtManager] = useState(false);
  const [showInstallmentManager, setShowInstallmentManager] = useState(false);
  const [showNetWorth, setShowNetWorth] = useState(false);
  const [showTaxPlanner, setShowTaxPlanner] = useState(false);

  const openDebtCount = (debts || []).filter(d => d.status !== 'settled').length;
  const activeInstCount = (installments || []).filter(it => it.status !== 'completed' && it.paidMonths < it.totalMonths).length;

  useBackHandler(showCategoryManager, () => setShowCategoryManager(false));
  useBackHandler(showWalletManager, () => setShowWalletManager(false));
  useBackHandler(showTransferModal, () => setShowTransferModal(false));
  useBackHandler(showExportModal, () => setShowExportModal(false));
  useBackHandler(showRecurringManager, () => setShowRecurringManager(false));
  useBackHandler(showDebtManager, () => setShowDebtManager(false));
  useBackHandler(showInstallmentManager, () => setShowInstallmentManager(false));
  useBackHandler(showNetWorth, () => setShowNetWorth(false));
  useBackHandler(showTaxPlanner, () => setShowTaxPlanner(false));

  return (
    <div className="px-2.5 sm:px-4 pt-5 pb-40 bg-[#0a0a0a] min-h-screen max-w-md mx-auto w-full">
      <h2 className="text-2xl font-black mb-5 tracking-tight text-white px-0.5">ตั้งค่า</h2>

      <div className="space-y-2.5">
        {/* Theme Toggle */}
        <div
          onClick={toggleTheme}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform ${theme === 'dark' ? 'bg-gold-primary/10 text-gold-primary' : 'bg-blue-500/10 text-blue-500'}`}>
              {theme === 'dark' ? <Icons.Sparkles size={22} /> : <Icons.Settings size={22} />}
            </div>
            <div className="min-w-0">
              <div className="font-black text-sm text-white">โหมดสี (Theme)</div>
              <div className="text-xs text-gray-500 font-bold">{theme === 'dark' ? 'Dark Mode (สีเข้ม)' : 'Light Mode (สีสว่าง)'}</div>
            </div>
          </div>
          <div className={`w-12 h-6 shrink-0 rounded-full p-1 transition-colors ${theme === 'dark' ? 'bg-gray-700' : 'bg-blue-500'}`}>
            <div className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${theme === 'dark' ? 'translate-x-0' : 'translate-x-6'}`}></div>
          </div>
        </div>

        {/* Font Size Selector */}
        <div className="p-3.5 sm:p-4 glass-dark rounded-2xl border border-white/5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 text-gold-primary flex items-center justify-center font-black text-lg">
                ก
              </div>
              <div className="min-w-0">
                <div className="font-black text-sm text-white">ขนาดตัวอักษร</div>
                <div className="text-xs text-gray-500 font-bold">ปรับขนาดให้เหมาะกับหน้าจอ</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2 bg-white/5 p-1.5 rounded-xl border border-white/10">
            {[
              { id: 'sm', label: 'เล็ก' },
              { id: 'md', label: 'ปกติ' },
              { id: 'lg', label: 'ใหญ่' },
              { id: 'xl', label: 'ใหญ่มาก' }
            ].map(opt => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFontScale(opt.id)}
                className={`py-2.5 rounded-lg font-black text-xs transition-all ${fontScale === opt.id
                  ? 'gold-bg text-black shadow-md'
                  : 'text-gray-400 hover:text-white'
                  }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between">
            <span className="text-xs text-gray-400 font-bold">ตัวอย่าง: ค่าอาหารกลางวัน</span>
            <span className="text-sm font-black gold-text">฿1,250</span>
          </div>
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

        {/* Debt & IOU Tracker */}
        <div
          onClick={() => setShowDebtManager(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.Users size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-black text-sm text-white">ยืม-คืน / ลูกหนี้-เจ้าหนี้</span>
                {openDebtCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full gold-bg text-black text-[0.6875rem] font-black">
                    {openDebtCount}
                  </span>
                )}
              </div>
              <div className="text-xs text-gray-500 font-bold">จดคนยืมเงิน หารค่าใช้จ่าย บันทึกคืนอัตโนมัติ</div>
            </div>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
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

        {/* Net Worth Tracker */}
        <div
          onClick={() => setShowNetWorth(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.TrendingUp size={22} />
            </div>
            <div className="min-w-0">
              <div className="font-black text-sm text-white">ความมั่งคั่งสุทธิ (Net Worth)</div>
              <div className="text-xs text-gray-500 font-bold">รวมสินทรัพย์ กระเป๋า ทอง/หุ้น หักลบหนี้สิน</div>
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

        {/* Category Manager */}
        <div
          onClick={() => setShowCategoryManager(true)}
          className="flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border border-white/5 hover:border-gold-primary/30 transition-all group"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 rounded-2xl bg-gold-primary/10 flex items-center justify-center text-gold-primary group-hover:scale-105 transition-transform">
              <Icons.List size={22} />
            </div>
            <span className="font-black text-sm text-white">จัดการหมวดหมู่</span>
          </div>
          <Icons.ChevronRight className="text-gray-600 shrink-0" />
        </div>

        {/* Wallet Manager */}
        <div
          onClick={() => {
            if (!pkgFeatures.wallet_edit) {
              showNotification('ฟีเจอร์นี้ต้องอัพเกรดแพ็คเกจ', 'error');
              return;
            }
            setShowWalletManager(true);
          }}
          className={`flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border transition-all group ${!pkgFeatures.wallet_edit ? 'border-white/5 opacity-50' : 'border-white/5 hover:border-gold-primary/30'}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform ${!pkgFeatures.wallet_edit ? 'bg-gray-500/10 text-gray-500' : 'bg-gold-primary/10 text-gold-primary'}`}>
              <Icons.Wallet size={22} />
            </div>
            <div className="min-w-0">
              <span className="font-black text-sm text-white">จัดการกระเป๋าเงิน</span>
              {!pkgFeatures.wallet_edit && <div className="text-[0.6875rem] text-red-400 font-bold flex items-center gap-1"><Icons.Lock size={10} /> ต้องอัพเกรดแพ็คเกจ</div>}
            </div>
          </div>
          {!pkgFeatures.wallet_edit ? <Icons.Lock size={16} className="text-gray-600 shrink-0" /> : <Icons.ChevronRight className="text-gray-600 shrink-0" />}
        </div>

        {/* Transfer */}
        <div
          onClick={() => {
            if (!pkgFeatures.transfer) {
              showNotification('ฟีเจอร์นี้ต้องอัพเกรดแพ็คเกจ', 'error');
              return;
            }
            setShowTransferModal(true);
          }}
          className={`flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border transition-all group ${!pkgFeatures.transfer ? 'border-white/5 opacity-50' : 'border-white/5 hover:border-gold-primary/30'}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform ${!pkgFeatures.transfer ? 'bg-gray-500/10 text-gray-500' : 'bg-gold-primary/10 text-gold-primary'}`}>
              <Icons.TrendingUp size={22} />
            </div>
            <div className="min-w-0">
              <span className="font-black text-sm text-white">โอนเงินระหว่างกระเป๋า</span>
              {!pkgFeatures.transfer && <div className="text-[0.6875rem] text-red-400 font-bold flex items-center gap-1"><Icons.Lock size={10} /> ต้องอัพเกรดแพ็คเกจ</div>}
            </div>
          </div>
          {!pkgFeatures.transfer ? <Icons.Lock size={16} className="text-gray-600 shrink-0" /> : <Icons.ChevronRight className="text-gray-600 shrink-0" />}
        </div>

        {/* Export */}
        <div
          onClick={() => {
            if (!pkgFeatures.csv_export) {
              showNotification('ฟีเจอร์นี้ต้องอัพเกรดแพ็คเกจ', 'error');
              return;
            }
            setShowExportModal(true);
          }}
          className={`flex items-center justify-between p-3.5 sm:p-4 glass-dark rounded-2xl cursor-pointer border transition-all group ${!pkgFeatures.csv_export ? 'border-white/5 opacity-50' : 'border-white/5 hover:border-gold-primary/30'}`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center group-hover:scale-105 transition-transform ${!pkgFeatures.csv_export ? 'bg-gray-500/10 text-gray-500' : 'bg-gold-primary/10 text-gold-primary'}`}>
              <Icons.Download size={22} />
            </div>
            <div className="min-w-0">
              <span className="font-black text-sm text-white">ส่งออกข้อมูล (CSV / PDF)</span>
              {!pkgFeatures.csv_export && <div className="text-[0.6875rem] text-red-400 font-bold flex items-center gap-1"><Icons.Lock size={10} /> ต้องอัพเกรดแพ็คเกจ</div>}
            </div>
          </div>
          {!pkgFeatures.csv_export ? <Icons.Lock size={16} className="text-gray-600 shrink-0" /> : <Icons.ChevronRight className="text-gray-600 shrink-0" />}
        </div>
      </div>

      {showCategoryManager && <CategoryManager onClose={() => setShowCategoryManager(false)} requestConfirm={requestConfirm} showNotification={showNotification} />}
      {showWalletManager && <WalletManager onClose={() => setShowWalletManager(false)} requestConfirm={requestConfirm} />}
      {showTransferModal && <TransferModal onClose={() => setShowTransferModal(false)} showNotification={showNotification} />}
      {showExportModal && <ExportModal isOpen={showExportModal} onClose={() => setShowExportModal(false)} />}
      {showRecurringManager && <RecurringManager onClose={() => setShowRecurringManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />}
      {showDebtManager && <DebtManager onClose={() => setShowDebtManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />}
      {showInstallmentManager && <InstallmentManager onClose={() => setShowInstallmentManager(false)} showNotification={showNotification} requestConfirm={requestConfirm} />}
      {showNetWorth && <NetWorthModal onClose={() => setShowNetWorth(false)} showNotification={showNotification} />}
      {showTaxPlanner && <TaxPlannerModal onClose={() => setShowTaxPlanner(false)} showNotification={showNotification} />}
    </div>
  );
};

export default ScreenSettings;
