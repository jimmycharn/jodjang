import { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { Icons } from '../ui/Icons';
import { formatCurrency, calculateWalletBalances, generateId } from '../../lib/utils';

const ASSET_PRESETS = ['ทองคำ', 'หุ้น/กองทุน', 'เงินฝากประจำ', 'อสังหาริมทรัพย์', 'คริปโต', 'สินเชื่อบ้าน/รถ'];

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
  const [showAdd, setShowAdd] = useState(false);
  const [kind, setKind] = useState('asset'); // 'asset' | 'liability'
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

  const handleAddItem = async (e) => {
    e.preventDefault();
    const val = Number(amount);
    if (!name.trim() || !val || val <= 0) {
      showNotification?.('กรุณากรอกชื่อรายการและมูลค่าให้ถูกต้อง', 'error');
      return;
    }
    const next = [
      { id: generateId(), kind, name: name.trim(), amount: val },
      ...customItems
    ];
    const ok = await persistItems(next);
    if (ok) {
      showNotification?.(`เพิ่ม${kind === 'asset' ? 'ทรัพย์สิน' : 'หนี้สิน'}เรียบร้อย`, 'success');
      setName('');
      setAmount('');
      setShowAdd(false);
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
      <div className="flex items-center justify-between gap-2 p-4 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-white shrink-0">
            <Icons.ArrowLeft size={22} />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-black text-white leading-snug">ความมั่งคั่งสุทธิ (Net Worth)</h2>
            <p className="text-xs text-gray-500 font-bold">ภาพรวมสินทรัพย์ลบหนี้สินทั้งหมด</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(v => !v)}
          className="px-3 py-2 rounded-xl gold-bg text-black text-xs font-black shrink-0 active:scale-95 transition-all"
        >
          {showAdd ? 'ปิด' : '+ เพิ่ม'}
        </button>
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

        {/* Add Custom Asset / Liability Form */}
        {showAdd && (
          <form onSubmit={handleAddItem} className="glass-dark p-4 rounded-2xl border border-gold-primary/30 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind('asset')}
                className={`py-2.5 rounded-xl text-xs font-black border ${
                  kind === 'asset' ? 'bg-green-500/20 text-green-400 border-green-500/40' : 'bg-white/5 text-gray-400 border-white/10'
                }`}
              >
                + ทรัพย์สินอื่น
              </button>
              <button
                type="button"
                onClick={() => setKind('liability')}
                className={`py-2.5 rounded-xl text-xs font-black border ${
                  kind === 'liability' ? 'bg-red-500/20 text-red-400 border-red-500/40' : 'bg-white/5 text-gray-400 border-white/10'
                }`}
              >
                - หนี้สินอื่น
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ASSET_PRESETS.map(p => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setName(p);
                    if (p.includes('สินเชื่อ')) setKind('liability');
                  }}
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
              placeholder={kind === 'asset' ? 'เช่น ทองคำแท่ง 2 บาท, หุ้นไทย' : 'เช่น สินเชื่อบ้านคงเหลือ'}
              required
              className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-gold-primary/50"
            />
            <input
              type="number"
              min="1"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="มูลค่าปัจจุบัน (บาท)"
              required
              className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-gold-primary/50"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full py-3 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึก...' : 'บันทึกรายการ'}
            </button>
          </form>
        )}

        {/* Assets Breakdown */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
          <div className="text-xs font-black text-green-500 uppercase tracking-wider">สินทรัพย์ (Assets)</div>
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
          <div className="text-xs font-black text-red-500 uppercase tracking-wider">หนี้สิน (Liabilities)</div>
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
