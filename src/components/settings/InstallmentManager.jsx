import { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { useTheme } from '../../context/ThemeContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import {
  formatCurrency,
  toLocalDateString,
  generateId,
  getPrimaryWalletId,
  isWalletLocked,
  filterCategoriesForWallet
} from '../../lib/utils';
import { useBackHandler } from '../../hooks/useBackHandler';

const InstallmentManager = ({ onClose, showNotification, requestConfirm }) => {
  const {
    installments,
    wallets,
    categories,
    saveInstallment,
    deleteInstallment,
    saveTransaction,
    setTransactions
  } = useData();
  const { theme } = useTheme();
  const { features: pkgFeatures } = usePackage();
  const isLight = theme === 'light';

  const [filterTab, setFilterTab] = useState('active'); // 'active' | 'completed'
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [cardName, setCardName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [totalMonths, setTotalMonths] = useState('10');
  const [paidMonths, setPaidMonths] = useState('0');
  const [dueDay, setDueDay] = useState('25');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [payingItem, setPayingItem] = useState(null);
  const [recordTx, setRecordTx] = useState(true);
  const [paySaving, setPaySaving] = useState(false);

  useBackHandler(isModalOpen, () => setIsModalOpen(false));
  useBackHandler(Boolean(payingItem), () => setPayingItem(null));

  const summary = useMemo(() => {
    let monthlyTotal = 0;
    let remainingTotal = 0;
    for (const it of installments) {
      if (it.status === 'completed' || it.paidMonths >= it.totalMonths) continue;
      monthlyTotal += Number(it.monthlyAmount || 0);
      const remMonths = Math.max(0, Number(it.totalMonths || 1) - Number(it.paidMonths || 0));
      remainingTotal += remMonths * Number(it.monthlyAmount || 0);
    }
    return { monthlyTotal, remainingTotal };
  }, [installments]);

  const filteredList = useMemo(() => {
    return installments.filter(it =>
      filterTab === 'completed'
        ? (it.status === 'completed' || it.paidMonths >= it.totalMonths)
        : (it.status !== 'completed' && it.paidMonths < it.totalMonths)
    );
  }, [installments, filterTab]);

  const openEditor = (item) => {
    const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
    setEditing(item);
    if (item) {
      setName(item.name || '');
      setCardName(item.cardName || '');
      setTotalAmount(String(item.totalAmount || ''));
      setTotalMonths(String(item.totalMonths || 10));
      setPaidMonths(String(item.paidMonths || 0));
      setDueDay(String(item.dueDay || 25));
      const wal = item.walletId || primaryWal;
      setWalletId(wal);
      setCategoryId(item.categoryId || '');
      setNote(item.note || '');
    } else {
      setName('');
      setCardName('');
      setTotalAmount('');
      setTotalMonths('10');
      setPaidMonths('0');
      setDueDay('25');
      setWalletId(primaryWal);
      const firstCat = filterCategoriesForWallet(categories, primaryWal, 'expense')[0];
      setCategoryId(firstCat?.id || '');
      setNote('');
    }
    setIsModalOpen(true);
  };

  const handleWalletChange = (nextWal) => {
    setWalletId(nextWal);
    const scoped = filterCategoriesForWallet(categories, nextWal, 'expense');
    if (!scoped.some(c => c.id === categoryId)) {
      setCategoryId(scoped[0]?.id || '');
    }
  };

  const previewMonthly = useMemo(() => {
    const tAmt = parseFloat(totalAmount) || 0;
    const tMon = Math.max(1, parseInt(totalMonths, 10) || 1);
    return tAmt > 0 ? Math.round((tAmt / tMon) * 100) / 100 : 0;
  }, [totalAmount, totalMonths]);

  const handleSave = async () => {
    const tAmt = parseFloat(totalAmount);
    const tMon = Math.max(1, parseInt(totalMonths, 10) || 1);
    const pMon = Math.min(tMon, Math.max(0, parseInt(paidMonths, 10) || 0));
    const dDay = Math.min(31, Math.max(1, parseInt(dueDay, 10) || 1));

    if (!name.trim()) {
      showNotification?.('กรุณาระบุชื่อรายการผ่อน', 'error');
      return;
    }
    if (!tAmt || tAmt <= 0) {
      showNotification?.('กรุณาระบุยอดเงินรวมที่ถูกต้อง', 'error');
      return;
    }

    setSaving(true);
    const monthly = Math.round((tAmt / tMon) * 100) / 100;
    const item = {
      id: editing ? editing.id : 'inst_' + generateId(),
      name: name.trim(),
      cardName: cardName.trim(),
      totalAmount: tAmt,
      totalMonths: tMon,
      paidMonths: pMon,
      monthlyAmount: monthly,
      dueDay: dDay,
      walletId: walletId || getPrimaryWalletId(wallets) || wallets[0]?.id || '',
      categoryId: categoryId || '',
      note: note.trim(),
      paymentTxIds: editing && Array.isArray(editing.paymentTxIds) ? editing.paymentTxIds : [],
      status: pMon >= tMon ? 'completed' : 'active',
      createdAt: editing?.createdAt || new Date().toISOString()
    };

    const res = await saveInstallment(item, Boolean(editing));
    setSaving(false);
    if (!res?.success) {
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }
    showNotification?.(editing ? 'อัปเดตรายการผ่อนแล้ว' : 'เพิ่มรายการผ่อนชำระเรียบร้อย', 'success');
    setIsModalOpen(false);
  };

  const handlePayInstallment = async () => {
    if (!payingItem) return;
    setPaySaving(true);
    const nextPaid = Math.min(payingItem.totalMonths, Number(payingItem.paidMonths || 0) + 1);
    const isCompleted = nextPaid >= payingItem.totalMonths;
    const createdTxId = recordTx ? generateId() : null;

    const updated = {
      ...payingItem,
      paidMonths: nextPaid,
      paymentTxIds: createdTxId
        ? [createdTxId, ...(Array.isArray(payingItem.paymentTxIds) ? payingItem.paymentTxIds : [])]
        : (Array.isArray(payingItem.paymentTxIds) ? payingItem.paymentTxIds : []),
      status: isCompleted ? 'completed' : 'active'
    };

    const res = await saveInstallment(updated, true);
    if (!res?.success) {
      setPaySaving(false);
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }

    if (recordTx) {
      const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
      const rawWal = payingItem.walletId || primaryWal;
      const targetWal = isWalletLocked(rawWal, wallets, pkgFeatures) ? primaryWal : rawWal;
      const scopedCats = filterCategoriesForWallet(categories, targetWal, 'expense');
      const catId = scopedCats.some(c => c.id === payingItem.categoryId)
        ? payingItem.categoryId
        : (scopedCats.find(c => c.name === 'อื่นๆ')?.id || scopedCats[0]?.id || '');

      const newTx = {
        id: createdTxId || generateId(),
        date: toLocalDateString(new Date()),
        type: 'expense',
        amount: Number(payingItem.monthlyAmount || 0),
        categoryId: catId,
        walletId: targetWal,
        note: `ผ่อน ${payingItem.name}${payingItem.cardName ? ` (${payingItem.cardName})` : ''} งวดที่ ${nextPaid}/${payingItem.totalMonths}`
      };

      const txRes = await saveTransaction(newTx, false);
      if (txRes?.success) {
        setTransactions(prev => [newTx, ...prev]);
      }
    }

    setPaySaving(false);
    setPayingItem(null);
    showNotification?.(
      isCompleted
        ? `🎉 ผ่อน "${payingItem.name}" ครบทุกงวดแล้ว!`
        : `บันทึกค่างวดที่ ${nextPaid}/${payingItem.totalMonths} เรียบร้อยแล้ว`,
      'success'
    );
  };

  const handleDelete = (item) => {
    requestConfirm?.('ลบรายการผ่อนชำระ?', `ยืนยันลบ "${item.name}"?`, async () => {
      await deleteInstallment(item.id);
      showNotification?.('ลบรายการผ่อนชำระเรียบร้อย', 'success');
    });
  };

  const expenseCats = filterCategoriesForWallet(categories, walletId, 'expense');

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-4 px-3 sm:px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">ผ่อนชำระ & บัตรเครดิต</h2>
        <button onClick={() => openEditor(null)} className="text-gold-primary hover:opacity-80 transition-opacity">
          <Icons.PlusCircle size={24} />
        </button>
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32 space-y-3.5">
        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="glass-dark p-3.5 rounded-2xl border border-white/10">
            <div className="text-xs font-bold text-gray-500">ยอดผ่อนต่อเดือนรวม</div>
            <div className="text-lg font-black gold-text mt-1">{formatCurrency(summary.monthlyTotal)}</div>
          </div>
          <div className="glass-dark p-3.5 rounded-2xl border border-white/10">
            <div className="text-xs font-bold text-gray-500">ยอดคงเหลือทั้งหมด</div>
            <div className="text-lg font-black text-white mt-1">{formatCurrency(summary.remainingTotal)}</div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
          {[
            { id: 'active', label: 'กำลังผ่อนอยู่' },
            { id: 'completed', label: 'ผ่อนครบแล้ว' }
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
        {filteredList.length === 0 ? (
          <div className="glass-dark border border-white/10 rounded-2xl p-8 text-center space-y-2.5">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-gold-primary/10 text-gold-primary flex items-center justify-center">
              <Icons.CreditCard size={24} />
            </div>
            <div className="text-sm font-black text-white">
              {filterTab === 'completed' ? 'ยังไม่มีรายการที่ผ่อนครบแล้ว' : 'ยังไม่มีรายการผ่อนชำระ'}
            </div>
            <div className="text-xs text-gray-500 font-bold">
              เช่น ผ่อนมือถือ 0% 10 เดือน, ผ่อนประกัน, ผ่อนเครื่องใช้ไฟฟ้า
            </div>
            {filterTab === 'active' && (
              <button
                onClick={() => openEditor(null)}
                className="mt-2 px-5 py-2.5 gold-bg text-black font-black text-xs rounded-xl active:scale-95 transition-all"
              >
                + เพิ่มรายการผ่อนชำระ
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredList.map(item => {
              const pct = Math.min(100, Math.round((item.paidMonths / Math.max(1, item.totalMonths)) * 100));
              const remMonths = Math.max(0, item.totalMonths - item.paidMonths);
              const remAmount = remMonths * Number(item.monthlyAmount || 0);
              const isDone = item.status === 'completed' || item.paidMonths >= item.totalMonths;
              return (
                <div key={item.id} className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openEditor(item)}>
                      <div className="flex items-center gap-1.5 flex-wrap mb-1">
                        {item.cardName && (
                          <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${
                            isLight ? 'bg-blue-100 text-blue-700' : 'bg-blue-500/20 text-blue-300'
                          }`}>
                            {item.cardName}
                          </span>
                        )}
                        <span className="text-[0.6875rem] font-bold text-gold-primary">
                          {Number(item.dueDay) >= 31 ? 'ครบกำหนดทุกสิ้นเดือน' : `ครบกำหนดทุกวันที่ ${item.dueDay}`}
                        </span>
                      </div>
                      <div className="text-base font-black text-white leading-snug">{item.name}</div>
                      <div className="text-xs text-gray-500 font-bold mt-0.5">
                        งวดละ {formatCurrency(item.monthlyAmount)} • จ่ายแล้ว {item.paidMonths}/{item.totalMonths} งวด
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs text-gray-500 font-bold">{isDone ? 'ยอดรวม' : 'คงเหลือ'}</div>
                      <div className={`text-base font-black ${isDone ? 'text-green-500' : 'text-white'}`}>
                        {formatCurrency(isDone ? item.totalAmount : remAmount)}
                      </div>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className={`h-2.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
                    <div
                      className={`h-full rounded-full transition-all ${isDone ? 'bg-green-500' : 'gold-bg'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/5">
                    {!isDone ? (
                      <button
                        type="button"
                        onClick={() => { setPayingItem(item); setRecordTx(true); }}
                        className="flex-1 py-2 gold-bg text-black rounded-xl text-xs font-black active:scale-[0.98] transition-all"
                      >
                        จ่ายงวดที่ {item.paidMonths + 1}/{item.totalMonths} ({formatCurrency(item.monthlyAmount)})
                      </button>
                    ) : (
                      <span className="text-xs font-black text-green-500 flex items-center gap-1">
                        <Icons.Check size={14} /> ผ่อนครบทุกงวดแล้ว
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

      {/* Add / Edit Installment Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="glass-dark w-full max-w-md rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in my-auto space-y-3"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-black text-white">
                {editing ? 'แก้ไขรายการผ่อนชำระ' : 'เพิ่มรายการผ่อนชำระ'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-500 hover:text-white">
                <Icons.X size={20} />
              </button>
            </div>

            <div>
              <label className="text-xs font-black text-gray-500 ml-1">ชื่อสินค้า / รายการผ่อน</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="เช่น iPhone 16 Pro, ประกันรถยนต์"
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">บัตร / ผู้ให้ผ่อน</label>
                <input
                  type="text"
                  value={cardName}
                  onChange={e => setCardName(e.target.value)}
                  placeholder="เช่น KTC, SCB, Shopee"
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">วันครบกำหนด</label>
                <select
                  value={String(dueDay)}
                  onChange={e => setDueDay(e.target.value)}
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
                >
                  <option value="31" className="bg-[#1a1a1a]">ทุกสิ้นเดือน</option>
                  {Array.from({ length: 30 }, (_, i) => i + 1).map(d => (
                    <option key={d} value={String(d)} className="bg-[#1a1a1a]">วันที่ {d}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">ยอดรวม (฿)</label>
                <input
                  type="number"
                  value={totalAmount}
                  onChange={e => setTotalAmount(e.target.value)}
                  placeholder="30000"
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">จำนวนงวด</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={totalMonths}
                  onChange={e => setTotalMonths(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">จ่ายแล้ว (งวด)</label>
                <input
                  type="number"
                  min={0}
                  value={paidMonths}
                  onChange={e => setPaidMonths(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
            </div>

            {previewMonthly > 0 && (
              <div className="px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10 flex justify-between items-center text-xs font-bold">
                <span className="text-gray-400">ยอดผ่อนต่อเดือนโดยประมาณ</span>
                <span className="gold-text font-black text-sm">{formatCurrency(previewMonthly)} / เดือน</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">กระเป๋าเงิน</label>
                <select
                  value={walletId}
                  onChange={e => handleWalletChange(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs outline-none"
                >
                  {wallets.map(w => (
                    <option key={w.id} value={w.id} className="bg-[#1a1a1a]">{w.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">หมวดหมู่</label>
                <select
                  value={categoryId}
                  onChange={e => setCategoryId(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs outline-none"
                >
                  {expenseCats.map(c => (
                    <option key={c.id} value={c.id} className="bg-[#1a1a1a]">{c.name}</option>
                  ))}
                </select>
              </div>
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

      {/* Confirm Pay Next Installment Modal */}
      {payingItem && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setPayingItem(null)}
        >
          <div
            className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3.5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center">
              <h3 className="text-base font-black text-white">ยืนยันจ่ายค่างวด</h3>
              <button onClick={() => setPayingItem(null)} className="text-gray-500 hover:text-white">
                <Icons.X size={18} />
              </button>
            </div>
            <div className="text-xs text-gray-400 font-bold leading-relaxed">
              <div className="text-sm text-white font-black">{payingItem.name}</div>
              <div>งวดที่ {payingItem.paidMonths + 1} / {payingItem.totalMonths} • ยอด {formatCurrency(payingItem.monthlyAmount)}</div>
            </div>
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={recordTx}
                onChange={e => setRecordTx(e.target.checked)}
                className="w-4 h-4 accent-[#DFBE6F]"
              />
              <span className="text-xs font-bold text-white leading-snug">
                บันทึกลงรายการรายจ่ายอัตโนมัติด้วย
              </span>
            </label>
            <button
              disabled={paySaving}
              onClick={handlePayInstallment}
              className="w-full py-3.5 gold-bg text-black font-black rounded-xl text-sm active:scale-95 transition-all disabled:opacity-50"
            >
              {paySaving ? 'กำลังบันทึก...' : `ยืนยันจ่าย ${formatCurrency(payingItem.monthlyAmount)}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default InstallmentManager;
