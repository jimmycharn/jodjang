import { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { Icons } from '../ui/Icons';
import { formatCurrency, calculateWalletBalances, generateId } from '../../lib/utils';

const ASSET_PRESETS = ['ทองคำ', 'หุ้น/กองทุน', 'เงินฝากประจำ', 'อสังหาริมทรัพย์', 'คริปโต'];
const LIABILITY_PRESETS = ['สินเชื่อบ้าน', 'สินเชื่อรถ', 'สินเชื่อส่วนบุคคล', 'หนี้บัตรเครดิต'];

const parseCustomItems = (raw) => {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const NetWorthModal = ({ onClose, showNotification }) => {
  const { wallets, transactions, savingsGoals, debts, installments, settings, saveUserSetting } = useData();
  const [addKind, setAddKind] = useState(null); // null | 'asset' | 'liability'
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);

  const customItems = useMemo(() => parseCustomItems(settings?.custom_assets_json), [settings?.custom_assets_json]);

  const summary = useMemo(() => {
    const walletBal = calculateWalletBalances(wallets, transactions);
    const walletTotal = Number(walletBal.total || 0);
    const savingsTotal = (savingsGoals || []).reduce((s, g) => s + Math.max(0, Number(g.currentamount ?? g.current ?? 0)), 0);

    const openDebts = (debts || []).filter(d => d.status !== 'settled');
    const lentRemaining = openDebts
      .filter(d => d.direction === 'lent')
      .reduce((s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0)), 0);
    const borrowedRemaining = openDebts
      .filter(d => d.direction === 'borrowed')
      .reduce((s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0)), 0);

    const instRemaining = (installments || [])
      .filter(i => i.status !== 'completed')
      .reduce((s, i) => {
        const remMonths = Math.max(0, Number(i.totalMonths || 0) - Number(i.paidMonths || 0));
        return s + remMonths * Number(i.monthlyAmount || 0);
      }, 0);

    const customAssets = customItems.filter(i => i.kind === 'asset');
    const customLiabilities = customItems.filter(i => i.kind === 'liability');
    const customAssetsTotal = customAssets.reduce((s, i) => s + Number(i.amount || 0), 0);
    const customLiabTotal = customLiabilities.reduce((s, i) => s + Number(i.amount || 0), 0);

    const positiveWalletAssets = Math.max(0, walletTotal);
    const negativeWalletLiab = walletTotal < 0 ? Math.abs(walletTotal) : 0;

    const totalAssets = positiveWalletAssets + savingsTotal + lentRemaining + customAssetsTotal;
    const totalLiabilities = negativeWalletLiab + borrowedRemaining + instRemaining + customLiabTotal;
    const netWorth = totalAssets - totalLiabilities;
    const debtRatio = totalAssets > 0 ? Math.round((totalLiabilities / totalAssets) * 100) : 0;

    return {
      walletTotal,
      savingsTotal,
      lentRemaining,
      borrowedRemaining,
      instRemaining,
      customAssets,
      customLiabilities,
      totalAssets,
      totalLiabilities,
      netWorth,
      debtRatio
    };
  }, [wallets, transactions, savingsGoals, debts, installments, customItems]);

  const persistItems = async (nextItems) => {
    setSaving(true);
    const res = await saveUserSetting('custom_assets_json', JSON.stringify(nextItems));
    setSaving(false);
    if (!res?.success) {
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || ''), 'error');
      return false;
    }
    return true;
  };

  const openAddForm = (targetKind) => {
    setAddKind(prev => (prev === targetKind ? null : targetKind));
    setName('');
    setAmount('');
  };

  const handleAddItem = async (e) => {
    e.preventDefault();
    const targetKind = addKind;
    const val = Number(amount);
    if (!targetKind || !name.trim() || !val || val <= 0) {
      showNotification?.('กรุณากรอกชื่อรายการและมูลค่าให้ถูกต้อง', 'error');
      return;
    }
    const next = [
      { id: generateId(), kind: targetKind, name: name.trim(), amount: val },
      ...customItems
    ];
    const ok = await persistItems(next);
    if (ok) {
      showNotification?.(`เพิ่ม${targetKind === 'asset' ? 'สินทรัพย์' : 'หนี้สิน'}เรียบร้อย`, 'success');
      setName('');
      setAmount('');
      setAddKind(null);
    }
  };

  const handleDeleteItem = async (id) => {
    const next = customItems.filter(i => i.id !== id);
    const ok = await persistItems(next);
    if (ok) showNotification?.('ลบรายการแล้ว', 'success');
  };

  const assetBarPct = summary.totalAssets + summary.totalLiabilities > 0
    ? Math.round((summary.totalAssets / (summary.totalAssets + summary.totalLiabilities)) * 100)
    : 100;

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center gap-3 p-4 border-b border-white/10">
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-white shrink-0">
          <Icons.ArrowLeft size={22} />
        </button>
        <div className="min-w-0">
          <h2 className="text-lg font-black text-white leading-snug">ความมั่งคั่งสุทธิ (Net Worth)</h2>
          <p className="text-xs text-gray-500 font-bold">ภาพรวมสินทรัพย์ลบหนี้สินทั้งหมด</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4">
        {/* Hero Net Worth Card */}
        <div className="glass-dark p-4 sm:p-5 rounded-2xl border border-gold-primary/30 text-center space-y-3">
          <div className="text-xs font-black text-gray-400">ความมั่งคั่งสุทธิของคุณ</div>
          <div className={`text-3xl sm:text-4xl font-black tracking-tight ${summary.netWorth >= 0 ? 'gold-text' : 'text-red-500'}`}>
            {summary.netWorth >= 0 ? '' : '-'}{formatCurrency(Math.abs(summary.netWorth))}
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="h-2.5 w-full rounded-full bg-red-500/40 overflow-hidden flex">
              <div
                className="h-full bg-green-500 transition-all duration-500"
                style={{ width: `${assetBarPct}%` }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 text-left">
              <div className="p-2.5 rounded-xl bg-green-500/10 border border-green-500/20">
                <div className="text-[0.6875rem] text-gray-400 font-bold">สินทรัพย์รวม</div>
                <div className="text-sm font-black text-green-500 mt-0.5">{formatCurrency(summary.totalAssets)}</div>
              </div>
              <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/20">
                <div className="text-[0.6875rem] text-gray-400 font-bold">หนี้สินรวม ({summary.debtRatio}%)</div>
                <div className="text-sm font-black text-red-500 mt-0.5">{formatCurrency(summary.totalLiabilities)}</div>
              </div>
            </div>
          </div>
        </div>

        {/* Assets Breakdown */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-black text-green-500 uppercase tracking-wider">สินทรัพย์ (Assets)</div>
            <button
              type="button"
              onClick={() => openAddForm('asset')}
              className={`px-2.5 py-1 rounded-xl text-xs font-black border transition-all active:scale-95 ${
                addKind === 'asset'
                  ? 'bg-white/10 text-gray-300 border-white/15'
                  : 'bg-green-500/15 text-green-500 border-green-500/30 hover:bg-green-500/25'
              }`}
            >
              {addKind === 'asset' ? 'ปิด' : '+ เพิ่ม'}
            </button>
          </div>

          {addKind === 'asset' && (
            <form onSubmit={handleAddItem} className="p-3 rounded-xl bg-white/5 border border-green-500/30 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {ASSET_PRESETS.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setName(p)}
                    className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[0.6875rem] font-bold text-gray-400 hover:text-white"
                  >
                    {p}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ชื่อสินทรัพย์ เช่น ทองคำแท่ง 2 บาท, หุ้นไทย"
                required
                className="w-full p-2.5 bg-black/25 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-green-500/50"
              />
              <input
                type="number"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="มูลค่าปัจจุบัน (บาท)"
                required
                className="w-full p-2.5 bg-black/25 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-green-500/50"
              />
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-50"
              >
                {saving ? 'กำลังบันทึก...' : 'บันทึกสินทรัพย์'}
              </button>
            </form>
          )}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
              <span className="font-bold text-gray-300">ยอดรวมทุกกระเป๋าเงิน ({wallets.length})</span>
              <span className="font-black text-white">{formatCurrency(Math.max(0, summary.walletTotal))}</span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
              <span className="font-bold text-gray-300">เงินในเป้าหมายการออม</span>
              <span className="font-black text-white">{formatCurrency(summary.savingsTotal)}</span>
            </div>
            {summary.lentRemaining > 0 && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
                <span className="font-bold text-gray-300">ลูกหนี้ (ให้คนอื่นยืมคงค้าง)</span>
                <span className="font-black text-white">{formatCurrency(summary.lentRemaining)}</span>
              </div>
            )}
            {summary.customAssets.map(item => (
              <div key={item.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5">
                <span className="font-bold text-white truncate">{item.name}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-black text-green-500">{formatCurrency(item.amount)}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(item.id)}
                    className="p-1 text-gray-500 hover:text-red-400"
                    aria-label="ลบ"
                  >
                    <Icons.Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Liabilities Breakdown */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-black text-red-500 uppercase tracking-wider">หนี้สิน (Liabilities)</div>
            <button
              type="button"
              onClick={() => openAddForm('liability')}
              className={`px-2.5 py-1 rounded-xl text-xs font-black border transition-all active:scale-95 ${
                addKind === 'liability'
                  ? 'bg-white/10 text-gray-300 border-white/15'
                  : 'bg-red-500/15 text-red-500 border-red-500/30 hover:bg-red-500/25'
              }`}
            >
              {addKind === 'liability' ? 'ปิด' : '+ เพิ่ม'}
            </button>
          </div>

          {addKind === 'liability' && (
            <form onSubmit={handleAddItem} className="p-3 rounded-xl bg-white/5 border border-red-500/30 space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {LIABILITY_PRESETS.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setName(p)}
                    className="px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[0.6875rem] font-bold text-gray-400 hover:text-white"
                  >
                    {p}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ชื่อหนี้สิน เช่น สินเชื่อบ้านคงเหลือ, สินเชื่อรถ"
                required
                className="w-full p-2.5 bg-black/25 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-red-500/50"
              />
              <input
                type="number"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="ยอดหนี้คงเหลือ (บาท)"
                required
                className="w-full p-2.5 bg-black/25 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-red-500/50"
              />
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-50"
              >
                {saving ? 'กำลังบันทึก...' : 'บันทึกหนี้สิน'}
              </button>
            </form>
          )}
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
              <span className="font-bold text-gray-300">เจ้าหนี้ (ยืมคนอื่นคงค้าง)</span>
              <span className="font-black text-white">{formatCurrency(summary.borrowedRemaining)}</span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
              <span className="font-bold text-gray-300">ยอดผ่อนชำระ/บัตรเครดิตคงเหลือ</span>
              <span className="font-black text-white">{formatCurrency(summary.instRemaining)}</span>
            </div>
            {summary.walletTotal < 0 && (
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-white/5">
                <span className="font-bold text-gray-300">ยอดติดลบในกระเป๋าเงิน</span>
                <span className="font-black text-red-400">{formatCurrency(Math.abs(summary.walletTotal))}</span>
              </div>
            )}
            {summary.customLiabilities.map(item => (
              <div key={item.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-white/5">
                <span className="font-bold text-white truncate">{item.name}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-black text-red-400">{formatCurrency(item.amount)}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteItem(item.id)}
                    className="p-1 text-gray-500 hover:text-red-400"
                    aria-label="ลบ"
                  >
                    <Icons.Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default NetWorthModal;
