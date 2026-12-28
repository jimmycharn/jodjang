import { useState, useMemo, useEffect } from 'react';
import { useData } from '../../context/DataContext';
import { useTheme } from '../../context/ThemeContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import ThaiDateInput from '../ui/ThaiDateInput';
import {
  formatCurrency,
  formatThaiDate,
  toLocalDateString,
  generateId,
  getPrimaryWalletId,
  isWalletLocked,
  filterCategoriesForWallet
} from '../../lib/utils';
import { useBackHandler } from '../../hooks/useBackHandler';

const DebtManager = ({ onClose, showNotification, requestConfirm }) => {
  const {
    debts,
    wallets,
    categories,
    saveDebt,
    deleteDebt,
    saveTransaction,
    setTransactions
  } = useData();
  const { theme } = useTheme();
  const { features: pkgFeatures } = usePackage();
  const isLight = theme === 'light';

  const [filterTab, setFilterTab] = useState('all'); // 'all' | 'lent' | 'borrowed' | 'settled'
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [direction, setDirection] = useState('lent');
  const [personName, setPersonName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const expectedTxType = direction === 'lent' ? 'income' : 'expense';
  const availableCategories = useMemo(
    () => filterCategoriesForWallet(categories, walletId, expectedTxType),
    [categories, walletId, expectedTxType]
  );

  useEffect(() => {
    if (!isModalOpen) return;
    if (!availableCategories.some(c => c.id === categoryId)) {
      const def = availableCategories.find(c => c.name === 'อื่นๆ') || availableCategories[0];
      setCategoryId(def?.id || '');
    }
  }, [isModalOpen, availableCategories, categoryId]);

  // Payment / Settle modal
  const [payingDebt, setPayingDebt] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [recordTx, setRecordTx] = useState(true);
  const [paySaving, setPaySaving] = useState(false);

  useBackHandler(isModalOpen, () => setIsModalOpen(false));
  useBackHandler(Boolean(payingDebt), () => setPayingDebt(null));

  const summary = useMemo(() => {
    let lentRemaining = 0;
    let borrowedRemaining = 0;
    for (const d of debts) {
      if (d.status === 'settled') continue;
      const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
      if (d.direction === 'lent') lentRemaining += rem;
      else borrowedRemaining += rem;
    }
    return { lentRemaining, borrowedRemaining };
  }, [debts]);

  const filteredDebts = useMemo(() => {
    return debts.filter(d => {
      if (filterTab === 'settled') return d.status === 'settled';
      if (filterTab === 'lent') return d.direction === 'lent' && d.status !== 'settled';
      if (filterTab === 'borrowed') return d.direction === 'borrowed' && d.status !== 'settled';
      return d.status !== 'settled';
    });
  }, [debts, filterTab]);

  const openEditor = (item) => {
    const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
    setEditing(item);
    if (item) {
      const dir = item.direction || 'lent';
      const wal = item.walletId || primaryWal;
      const scoped = filterCategoriesForWallet(categories, wal, dir === 'lent' ? 'income' : 'expense');
      const fallback = scoped.find(c => c.name === 'อื่นๆ') || scoped[0];
      setDirection(dir);
      setPersonName(item.personName || '');
      setTotalAmount(String(item.totalAmount || ''));
      setDueDate(item.dueDate || '');
      setWalletId(wal);
      setCategoryId(item.categoryId && scoped.some(c => c.id === item.categoryId) ? item.categoryId : (fallback?.id || ''));
      setNote(item.note || '');
    } else {
      const scoped = filterCategoriesForWallet(categories, primaryWal, 'income');
      const fallback = scoped.find(c => c.name === 'อื่นๆ') || scoped[0];
      setDirection('lent');
      setPersonName('');
      setTotalAmount('');
      setDueDate('');
      setWalletId(primaryWal);
      setCategoryId(fallback?.id || '');
      setNote('');
    }
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    const amt = parseFloat(totalAmount);
    if (!personName.trim()) {
      showNotification?.(direction === 'lent' ? 'กรุณาระบุชื่อลูกหนี้' : 'กรุณาระบุชื่อเจ้าหนี้', 'error');
      return;
    }
    if (!amt || amt <= 0) {
      showNotification?.('กรุณาระบุจำนวนเงินที่ถูกต้อง', 'error');
      return;
    }

    setSaving(true);
    const paid = editing ? Number(editing.paidAmount || 0) : 0;
    const item = {
      id: editing ? editing.id : 'debt_' + generateId(),
      direction,
      personName: personName.trim(),
      totalAmount: amt,
      paidAmount: Math.min(paid, amt),
      dueDate: dueDate || '',
      walletId: walletId || getPrimaryWalletId(wallets) || wallets[0]?.id || '',
      categoryId: categoryId || '',
      note: note.trim(),
      status: paid >= amt ? 'settled' : 'open',
      createdAt: editing?.createdAt || new Date().toISOString()
    };

    const res = await saveDebt(item, Boolean(editing));
    setSaving(false);
    if (!res?.success) {
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }
    showNotification?.(editing ? 'อัปเดตรายการยืม-คืนแล้ว' : 'เพิ่มรายการยืม-คืนเรียบร้อย', 'success');
    setIsModalOpen(false);
  };

  const openPayModal = (debt) => {
    const remaining = Math.max(0, Number(debt.totalAmount || 0) - Number(debt.paidAmount || 0));
    setPayingDebt(debt);
    setPayAmount(String(remaining));
    setRecordTx(true);
  };

  const handleConfirmPayment = async () => {
    if (!payingDebt) return;
    const amt = parseFloat(payAmount);
    const remaining = Math.max(0, Number(payingDebt.totalAmount || 0) - Number(payingDebt.paidAmount || 0));
    if (!amt || amt <= 0) {
      showNotification?.('กรุณาระบุจำนวนเงินที่คืน', 'error');
      return;
    }

    setPaySaving(true);
    const applied = Math.min(amt, remaining);
    const nextPaid = Number(payingDebt.paidAmount || 0) + applied;
    const isSettled = nextPaid >= Number(payingDebt.totalAmount || 0) - 0.001;

    const updated = {
      ...payingDebt,
      paidAmount: isSettled ? Number(payingDebt.totalAmount) : nextPaid,
      status: isSettled ? 'settled' : 'open'
    };

    const res = await saveDebt(updated, true);
    if (!res?.success) {
      setPaySaving(false);
      showNotification?.('อัปเดตไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }

    // Optionally record a real income/expense transaction automatically
    if (recordTx) {
      const txType = payingDebt.direction === 'lent' ? 'income' : 'expense';
      const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
      const rawWal = payingDebt.walletId || primaryWal;
      const targetWal = isWalletLocked(rawWal, wallets, pkgFeatures) ? primaryWal : rawWal;
      const scopedCats = filterCategoriesForWallet(categories, targetWal, txType);
      const chosenCat = scopedCats.find(c => c.id === payingDebt.categoryId)
        || scopedCats.find(c => c.name === 'อื่นๆ')
        || scopedCats[0];

      const newTx = {
        id: generateId(),
        date: toLocalDateString(new Date()),
        type: txType,
        amount: applied,
        categoryId: chosenCat?.id || '',
        walletId: targetWal,
        note: payingDebt.direction === 'lent'
          ? `รับคืนเงินจาก ${payingDebt.personName}${payingDebt.note ? ` (${payingDebt.note})` : ''}`
          : `คืนเงินให้ ${payingDebt.personName}${payingDebt.note ? ` (${payingDebt.note})` : ''}`
      };

      const txRes = await saveTransaction(newTx, false);
      if (txRes?.success) {
        setTransactions(prev => [newTx, ...prev]);
      }
    }

    setPaySaving(false);
    setPayingDebt(null);
    showNotification?.(
      isSettled
        ? `ปิดยอด "${payingDebt.personName}" ครบเรียบร้อยแล้ว`
        : `บันทึกยอดคืน ${formatCurrency(applied)} เรียบร้อยแล้ว`,
      'success'
    );
  };

  const handleDelete = (item) => {
    requestConfirm?.('ลบรายการยืม-คืน?', `ยืนยันลบรายการของ "${item.personName}"?`, async () => {
      await deleteDebt(item.id);
      showNotification?.('ลบรายการเรียบร้อย', 'success');
    });
  };

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-4 px-3 sm:px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">ยืม-คืน / ลูกหนี้</h2>
        <button onClick={() => openEditor(null)} className="text-gold-primary hover:opacity-80 transition-opacity">
          <Icons.PlusCircle size={24} />
        </button>
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32 space-y-3.5">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-green-50 border-green-200' : 'bg-green-500/10 border-green-500/25'}`}>
            <div className={`text-xs font-bold ${isLight ? 'text-green-700' : 'text-green-400'}`}>ลูกหนี้ค้างเรา</div>
            <div className={`text-lg font-black mt-1 ${isLight ? 'text-green-700' : 'text-green-400'}`}>
              {formatCurrency(summary.lentRemaining)}
            </div>
          </div>
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-red-50 border-red-200' : 'bg-red-500/10 border-red-500/25'}`}>
            <div className={`text-xs font-bold ${isLight ? 'text-red-700' : 'text-red-400'}`}>เราค้างคนอื่น</div>
            <div className={`text-lg font-black mt-1 ${isLight ? 'text-red-700' : 'text-red-400'}`}>
              {formatCurrency(summary.borrowedRemaining)}
            </div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-4 gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
          {[
            { id: 'all', label: 'ค้างอยู่' },
            { id: 'lent', label: 'ให้ยืม' },
            { id: 'borrowed', label: 'ยืมเขา' },
            { id: 'settled', label: 'คืนครบ' }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`py-2 rounded-lg text-xs font-black transition-all ${
                filterTab === t.id ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* List */}
        {filteredDebts.length === 0 ? (
          <div className="glass-dark border border-white/10 rounded-2xl p-8 text-center space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-gold-primary/10 text-gold-primary flex items-center justify-center">
              <Icons.Users size={24} />
            </div>
            <div className="text-sm font-black text-white">
              {filterTab === 'settled' ? 'ยังไม่มีรายการที่คืนครบแล้ว' : 'ยังไม่มีรายการค้างอยู่'}
            </div>
            <div className="text-xs text-gray-500 font-bold">
              จดรายการยืม-คืน หรือหารค่าใช้จ่ายไว้กันลืมได้เลย
            </div>
            {filterTab !== 'settled' && (
              <button
                onClick={() => openEditor(null)}
                className="mt-2 px-5 py-2.5 gold-bg text-black font-black text-xs rounded-xl active:scale-95 transition-all"
              >
                + เพิ่มรายการยืม-คืน
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredDebts.map(item => {
              const remaining = Math.max(0, Number(item.totalAmount || 0) - Number(item.paidAmount || 0));
              const pct = item.totalAmount > 0 ? Math.min(100, Math.round((item.paidAmount / item.totalAmount) * 100)) : 0;
              const isLent = item.direction === 'lent';
              return (
                <div key={item.id} className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openEditor(item)}>
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${
                          isLent
                            ? (isLight ? 'bg-green-100 text-green-700' : 'bg-green-500/20 text-green-400')
                            : (isLight ? 'bg-red-100 text-red-700' : 'bg-red-500/20 text-red-400')
                        }`}>
                          {isLent ? 'ให้ยืม' : 'ยืมเขา'}
                        </span>
                        {item.dueDate && (
                          <span className="text-[0.6875rem] font-bold text-gray-500">
                            นัดคืน {formatThaiDate(item.dueDate)}
                          </span>
                        )}
                      </div>
                      <div className="text-base font-black text-white leading-snug">{item.personName}</div>
                      {item.note && (
                        <div className="text-xs text-gray-500 font-bold mt-0.5 leading-snug">{item.note}</div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-base font-black ${item.status === 'settled' ? 'text-gray-400 line-through' : isLent ? 'text-green-500' : 'text-red-500'}`}>
                        {formatCurrency(item.status === 'settled' ? item.totalAmount : remaining)}
                      </div>
                      {item.paidAmount > 0 && item.status !== 'settled' && (
                        <div className="text-[0.6875rem] text-gray-500 font-bold">
                          คืนแล้ว {formatCurrency(item.paidAmount)} / {formatCurrency(item.totalAmount)}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Progress bar if partial or settled */}
                  {(item.paidAmount > 0 || item.status === 'settled') && (
                    <div className={`h-2 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
                      <div
                        className={`h-full rounded-full transition-all ${isLent ? 'bg-green-500' : 'bg-gold-primary'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/5">
                    {item.status !== 'settled' ? (
                      <button
                        type="button"
                        onClick={() => openPayModal(item)}
                        className="flex-1 py-2 gold-bg text-black rounded-xl text-xs font-black active:scale-[0.98] transition-all"
                      >
                        {isLent ? 'บันทึกการรับคืนเงิน' : 'บันทึกการจ่ายคืน'}
                      </button>
                    ) : (
                      <span className="text-xs font-black text-green-500 flex items-center gap-1">
                        <Icons.Check size={14} /> คืนครบเรียบร้อยแล้ว
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(item)}
                      className="p-2 text-gray-500 hover:text-red-500 transition-colors shrink-0"
                    >
                      <Icons.Trash2 size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Debt Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="glass-dark w-full max-w-md rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in my-auto space-y-3.5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-black text-white">
                {editing ? 'แก้ไขรายการยืม-คืน' : 'เพิ่มรายการยืม-คืน'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-500 hover:text-white">
                <Icons.X size={20} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 bg-white/5 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setDirection('lent')}
                className={`py-2.5 rounded-lg text-xs font-black transition-all ${direction === 'lent' ? 'bg-green-500 text-black' : 'text-gray-400'}`}
              >
                ให้ยืม (ลูกหนี้)
              </button>
              <button
                type="button"
                onClick={() => setDirection('borrowed')}
                className={`py-2.5 rounded-lg text-xs font-black transition-all ${direction === 'borrowed' ? 'bg-red-500 text-white' : 'text-gray-400'}`}
              >
                ยืมเขา (เจ้าหนี้)
              </button>
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">
                {direction === 'lent' ? 'ชื่อลูกหนี้' : 'ชื่อเจ้าหนี้'}
              </label>
              <input
                type="text"
                value={personName}
                onChange={e => setPersonName(e.target.value)}
                placeholder="เช่น คุณบอย, น้องเมย์"
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">จำนวนเงิน (฿)</label>
                <input
                  type="number"
                  value={totalAmount}
                  onChange={e => setTotalAmount(e.target.value)}
                  placeholder="0"
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">วันนัดคืน (ไม่บังคับ)</label>
                <ThaiDateInput
                  value={dueDate}
                  onChange={setDueDate}
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">กระเป๋าเงินที่เกี่ยวข้อง</label>
              <select
                value={walletId}
                onChange={e => setWalletId(e.target.value)}
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
              >
                {wallets.map(w => (
                  <option key={w.id} value={w.id} className="bg-[#1a1a1a]">{w.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">
                หมวดหมู่ ({direction === 'lent' ? 'รับคืน' : 'จ่ายคืน'})
              </label>
              <select
                value={categoryId}
                onChange={e => setCategoryId(e.target.value)}
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
              >
                {availableCategories.map(c => (
                  <option key={c.id} value={c.id} className="bg-[#1a1a1a]">{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">หมายเหตุ</label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="เช่น ค่าหารหมูกระทะ, ยืมสำรองจ่าย"
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
              />
            </div>

            <button
              disabled={saving}
              onClick={handleSave}
              className="w-full py-3.5 gold-bg text-black font-black rounded-xl text-sm active:scale-95 transition-all disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึก...' : 'บันทึก'}
            </button>
          </div>
        </div>
      )}

      {/* Repayment Modal */}
      {payingDebt && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setPayingDebt(null)}
        >
          <div
            className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3.5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black text-white">
                {payingDebt.direction === 'lent' ? 'บันทึกการรับคืนเงิน' : 'บันทึกการจ่ายคืน'}
              </h3>
              <button onClick={() => setPayingDebt(null)} className="text-gray-500 hover:text-white">
                <Icons.X size={18} />
              </button>
            </div>

            <div className="text-xs text-gray-400 font-bold">
              คู่กรณี: <span className="text-white font-black">{payingDebt.personName}</span> (คงค้าง {formatCurrency(Math.max(0, payingDebt.totalAmount - payingDebt.paidAmount))})
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">จำนวนเงินที่คืนครั้งนี้ (฿)</label>
              <input
                type="number"
                value={payAmount}
                onChange={e => setPayAmount(e.target.value)}
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-lg text-center outline-none focus:border-gold-primary/40"
              />
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={recordTx}
                onChange={e => setRecordTx(e.target.checked)}
                className="w-4 h-4 accent-[#DFBE6F]"
              />
              <span className="text-xs font-bold text-white leading-snug">
                บันทึกลงรายการ{payingDebt.direction === 'lent' ? 'รายรับ' : 'รายจ่าย'}อัตโนมัติด้วย
              </span>
            </label>

            <button
              disabled={paySaving}
              onClick={handleConfirmPayment}
              className="w-full py-3.5 gold-bg text-black font-black rounded-xl text-sm active:scale-95 transition-all disabled:opacity-50"
            >
              {paySaving ? 'กำลังบันทึก...' : 'ยืนยันยอดคืน'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DebtManager;
