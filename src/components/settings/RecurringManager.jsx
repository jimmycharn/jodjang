import { useState, useRef } from 'react';
import { useData } from '../../context/DataContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import ThaiDateInput from '../ui/ThaiDateInput';
import { formatCurrency, formatThaiDate, toLocalDateString, generateId, filterCategoriesForWallet, getPrimaryWalletId, isWalletLocked } from '../../lib/utils';
import { useBackHandler } from '../../hooks/useBackHandler';

const RecurringManager = ({ onClose, showNotification, requestConfirm }) => {
  const { features: pkgFeatures } = usePackage();
  const {
    recurringTransactions,
    setRecurringTransactions,
    categories,
    wallets,
    saveRecurringTransaction,
    deleteRecurringTransaction,
    fetchAllData
  } = useData();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [type, setType] = useState('expense');
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [startDate, setStartDate] = useState('');
  const [hasEndDate, setHasEndDate] = useState(false);
  const [endDate, setEndDate] = useState('');
  const [note, setNote] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [walletId, setWalletId] = useState('');
  const [saving, setSaving] = useState(false);
  const [draggedId, setDraggedId] = useState(null);
  const didDragRef = useRef(false);

  useBackHandler(isModalOpen, () => setIsModalOpen(false));

  const reorderRecurring = (dragId, targetId) => {
    if (!dragId || !targetId || dragId === targetId) return;
    const fromIdx = recurringTransactions.findIndex(r => r.id === dragId);
    const toIdx = recurringTransactions.findIndex(r => r.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...recurringTransactions];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    localStorage.setItem('recurring_order', JSON.stringify(next.map(r => r.id)));
    setRecurringTransactions(next);
    didDragRef.current = true;
  };

  const onDragStart = (e, recId) => {
    setDraggedId(recId);
    didDragRef.current = false;
    e.dataTransfer.effectAllowed = 'move';
  };

  const onDragOver = (e, targetId) => {
    e.preventDefault();
    if (draggedId && draggedId !== targetId) {
      reorderRecurring(draggedId, targetId);
    }
  };

  const onDragEnd = () => {
    setDraggedId(null);
    setTimeout(() => { didDragRef.current = false; }, 100);
  };

  const onTouchDragStart = (e, recId) => {
    e.stopPropagation();
    setDraggedId(recId);
    didDragRef.current = true;
  };

  const onTouchDragMove = (e) => {
    if (!draggedId) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const card = el?.closest?.('[data-rec-id]');
    const targetId = card?.getAttribute?.('data-rec-id');
    if (targetId && targetId !== draggedId) {
      reorderRecurring(draggedId, targetId);
    }
  };

  const onTouchDragEnd = () => {
    setDraggedId(null);
    setTimeout(() => { didDragRef.current = false; }, 150);
  };

  const openEditor = (item) => {
    const primaryWalletId = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
    setEditing(item);
    if (item) {
      setType(item.type || 'expense');
      setName(item.name || '');
      setAmount(String(item.amount || ''));
      setDayOfMonth(String(item.dayOfMonth || 1));
      setStartDate(item.startDate || '');
      setHasEndDate(Boolean(item.endDate));
      setEndDate(item.endDate || '');
      setNote(item.note || '');
      setCategoryId(item.categoryId || '');
      const itemWalId = item.walletId || primaryWalletId;
      setWalletId(isWalletLocked(itemWalId, wallets, pkgFeatures) ? primaryWalletId : itemWalId);
    } else {
      const defaultType = 'expense';
      const defaultWalletId = primaryWalletId;
      setType(defaultType);
      setName('');
      setAmount('');
      setDayOfMonth('1');
      setStartDate(toLocalDateString(new Date()));
      setHasEndDate(false);
      setEndDate('');
      setNote('');
      const firstCat = filterCategoriesForWallet(categories, defaultWalletId, defaultType)[0];
      setCategoryId(firstCat?.id || '');
      setWalletId(defaultWalletId);
    }
    setIsModalOpen(true);
  };

  const handleTypeChange = (nextType) => {
    setType(nextType);
    const matchingCat = filterCategoriesForWallet(categories, walletId, nextType)[0];
    setCategoryId(matchingCat?.id || '');
  };

  const handleWalletChange = (nextWalletId) => {
    setWalletId(nextWalletId);
    const scoped = filterCategoriesForWallet(categories, nextWalletId, type);
    if (!scoped.some(c => c.id === categoryId)) {
      setCategoryId(scoped[0]?.id || '');
    }
  };

  const handleSave = async () => {
    const amountNum = parseFloat(amount);
    const dayNum = Math.min(Math.max(parseInt(dayOfMonth, 10) || 1, 1), 31);

    if (!name.trim()) {
      showNotification?.('กรุณาระบุชื่อรายการประจำ', 'error');
      return;
    }
    if (!amountNum || amountNum <= 0) {
      showNotification?.('กรุณาระบุจำนวนเงินที่ถูกต้อง', 'error');
      return;
    }

    const targetWalletId = walletId || getPrimaryWalletId(wallets) || wallets[0]?.id || null;
    if (isWalletLocked(targetWalletId, wallets, pkgFeatures)) {
      showNotification?.('กระเป๋านี้ถูกล็อก (อ่านอย่างเดียว) อัปเกรดแพ็คเกจเพื่อใช้งานรายการประจำในกระเป๋านี้', 'warning');
      return;
    }

    if (hasEndDate && !endDate) {
      showNotification?.('กรุณาระบุวันที่สิ้นสุด หรือเลือก "ทำไปเรื่อยๆ"', 'error');
      return;
    }
    if (hasEndDate && startDate && endDate && endDate < startDate) {
      showNotification?.('วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น', 'error');
      return;
    }

    setSaving(true);
    const item = {
      id: editing ? editing.id : 'rec_' + generateId(),
      name: name.trim(),
      type,
      amount: amountNum,
      dayOfMonth: dayNum,
      startDate: startDate || '',
      endDate: hasEndDate ? (endDate || '') : '',
      note: note.trim(),
      categoryId: categoryId || null,
      walletId: targetWalletId,
      isActive: editing ? editing.isActive : true,
      lastGeneratedMonth: editing ? editing.lastGeneratedMonth : null
    };

    const res = await saveRecurringTransaction(item, !!editing);
    setSaving(false);

    if (!res?.success) {
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || 'กรุณาตรวจสอบว่าได้รัน SQL สร้างตารางแล้ว'), 'error');
      return;
    }

    if (editing) {
      setRecurringTransactions(prev => prev.map(r => r.id === item.id ? item : r));
    } else {
      const savedOrder = JSON.parse(localStorage.getItem('recurring_order') || '[]');
      if (savedOrder.length > 0) {
        savedOrder.push(item.id);
        localStorage.setItem('recurring_order', JSON.stringify(savedOrder));
        setRecurringTransactions(prev => [...prev, item]);
      } else {
        setRecurringTransactions(prev => [...prev, item].sort((a, b) => a.dayOfMonth - b.dayOfMonth));
      }
    }

    showNotification?.('บันทึกรายการประจำเรียบร้อย', 'success');
    setIsModalOpen(false);
    fetchAllData();
  };

  const handleToggleActive = async (item) => {
    const updated = { ...item, isActive: !item.isActive };
    const res = await saveRecurringTransaction(updated, true);
    if (!res?.success) {
      showNotification?.('อัปเดตไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }
    setRecurringTransactions(prev => prev.map(r => r.id === item.id ? updated : r));
  };

  const handleDelete = (item) => {
    requestConfirm('ลบรายการประจำ?', `ยืนยันลบ "${item.name}"? (รายการที่บันทึกไปแล้วจะไม่ถูกลบ)`, async () => {
      const res = await deleteRecurringTransaction(item.id);
      if (!res?.success) {
        showNotification?.('ลบไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
        return;
      }
      setRecurringTransactions(prev => prev.filter(r => r.id !== item.id));
      showNotification?.('ลบรายการประจำเรียบร้อย', 'success');
    });
  };

  const filteredCats = filterCategoriesForWallet(categories, walletId, type);

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-5 px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">รายการประจำ</h2>
        <button
          onClick={() => openEditor(null)}
          className="text-gold-primary hover:opacity-80 transition-opacity"
        >
          <Icons.PlusCircle size={24} />
        </button>
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32">
        <p className="text-xs text-gray-500 font-bold mb-5 px-1">
          ระบบจะสร้างรายการให้อัตโนมัติเดือนละ 1 ครั้งเมื่อถึงวันที่กำหนด (เดือนที่มีวันน้อยกว่าจะใช้วันสิ้นเดือนแทน)
        </p>

        {recurringTransactions.length === 0 ? (
          <div className="glass-dark border border-white/10 rounded-2xl p-10 text-center">
            <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-gold-primary/10 text-gold-primary flex items-center justify-center">
              <Icons.Repeat size={28} />
            </div>
            <div className="text-white font-black text-sm mb-1">ยังไม่มีรายการประจำ</div>
            <div className="text-xs text-gray-500 font-bold mb-6">
              เช่น เงินเดือน ค่าเช่า ค่าเน็ต ผ่อนรถ
            </div>
            <button
              onClick={() => openEditor(null)}
              className="px-6 py-3 gold-bg text-black font-black text-xs rounded-xl active:scale-95 transition-all"
            >
              + เพิ่มรายการประจำ
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {recurringTransactions.map(item => {
              const cat = categories.find(c => c.id === item.categoryId);
              const wal = wallets.find(w => w.id === item.walletId);
              return (
                <div
                  key={item.id}
                  data-rec-id={item.id}
                  draggable
                  onDragStart={(e) => onDragStart(e, item.id)}
                  onDragOver={(e) => onDragOver(e, item.id)}
                  onDragEnd={onDragEnd}
                  className={`p-3.5 sm:p-4 glass-dark rounded-2xl border transition-all select-none ${
                    draggedId === item.id
                      ? 'opacity-50 scale-95 border-gold-primary border-dashed'
                      : item.isActive
                      ? 'border-white/10'
                      : 'border-white/5 opacity-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div
                      onTouchStart={(e) => onTouchDragStart(e, item.id)}
                      onTouchMove={onTouchDragMove}
                      onTouchEnd={onTouchDragEnd}
                      onClick={(e) => e.stopPropagation()}
                      className="p-1.5 -ml-1 mt-1 text-gray-500 hover:text-gold-primary cursor-grab active:cursor-grabbing touch-none shrink-0 flex flex-col gap-1"
                      title="ลากเพื่อสลับตำแหน่ง"
                    >
                      <span className="block w-4 h-0.5 rounded-full bg-current" />
                      <span className="block w-4 h-0.5 rounded-full bg-current" />
                      <span className="block w-4 h-0.5 rounded-full bg-current" />
                    </div>
                    <div
                      className="flex-1 min-w-0 cursor-pointer"
                      onClick={() => {
                        if (didDragRef.current) return;
                        openEditor(item);
                      }}
                    >
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${item.type === 'income' ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                          {item.type === 'income' ? 'รายรับ' : 'รายจ่าย'}
                        </span>
                        <span className="text-[0.6875rem] font-bold text-gold-primary">
                          {Number(item.dayOfMonth) >= 31 ? 'ทุกสิ้นเดือน' : `ทุกวันที่ ${item.dayOfMonth}`}
                        </span>
                        {(() => {
                          const todayIso = toLocalDateString(new Date());
                          if (item.endDate && todayIso > item.endDate) {
                            return <span className="px-1.5 py-0.5 rounded bg-gray-500/20 text-gray-400 text-[0.625rem] font-black">ครบกำหนดแล้ว</span>;
                          }
                          if (item.startDate && todayIso < item.startDate) {
                            return <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 text-[0.625rem] font-black">รอเริ่ม</span>;
                          }
                          return null;
                        })()}
                      </div>
                      <div className="font-black text-white text-sm truncate">{item.name}</div>
                      {item.note && item.note.trim() && item.note.trim() !== item.name?.trim() && (
                        <div className="text-xs text-gray-400 font-bold truncate mt-0.5">{item.note}</div>
                      )}
                      {(item.startDate || item.endDate) && (
                        <div className="text-[0.6875rem] text-gray-400 font-bold mt-1">
                          {item.startDate ? `เริ่ม ${formatThaiDate(item.startDate)}` : 'เริ่มทันที'}
                          {' • '}
                          {item.endDate ? `สิ้นสุด ${formatThaiDate(item.endDate)}` : 'ทำไปเรื่อยๆ'}
                        </div>
                      )}
                      <div className="text-xs text-gray-500 font-bold mt-1 flex items-center gap-1.5 flex-wrap">
                        <span>{cat?.name || 'ไม่ระบุหมวด'} • {wal?.name || 'ไม่ระบุกระเป๋า'}</span>
                        {isWalletLocked(item.walletId, wallets, pkgFeatures) && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[0.6875rem] font-black">
                            <Icons.Lock size={10} /> กระเป๋าถูกล็อก (หยุดชั่วคราว)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`font-black text-base ${item.type === 'income' ? 'text-green-400' : 'text-white'}`}>
                        {item.type === 'income' ? '+' : '-'}{formatCurrency(item.amount)}
                      </div>
                      <div className="flex items-center justify-end gap-2 mt-2">
                        <button
                          onClick={() => handleToggleActive(item)}
                          className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-black transition-all ${item.isActive ? 'bg-green-500/15 text-green-400' : 'bg-white/5 text-gray-500'}`}
                        >
                          {item.isActive ? 'เปิดอยู่' : 'พักไว้'}
                        </button>
                        <button
                          onClick={() => handleDelete(item)}
                          className="p-1.5 text-gray-500 hover:text-red-400 transition-colors"
                        >
                          <Icons.Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="glass-dark w-full max-w-md rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in my-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-5">
              <h3 className="text-lg font-black text-white">
                {editing ? 'แก้ไขรายการประจำ' : 'เพิ่มรายการประจำ'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-500 hover:text-white">
                <Icons.X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              {/* Type */}
              <div className="flex gap-2 bg-white/5 p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => handleTypeChange('expense')}
                  className={`flex-1 py-2.5 rounded-lg font-black text-xs transition-all ${type === 'expense' ? 'bg-red-500 text-white' : 'text-gray-400'}`}
                >
                  รายจ่าย
                </button>
                <button
                  type="button"
                  onClick={() => handleTypeChange('income')}
                  className={`flex-1 py-2.5 rounded-lg font-black text-xs transition-all ${type === 'income' ? 'bg-green-500 text-black' : 'text-gray-400'}`}
                >
                  รายรับ
                </button>
              </div>

              {/* Name */}
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">ชื่อรายการ</label>
                <input
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="เช่น เงินเดือน, ค่าเช่า, ค่าเน็ต"
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
                />
              </div>

              {/* Wallet (placed right under Name so category list follows chosen wallet) */}
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">กระเป๋าเงิน</label>
                <select
                  value={walletId}
                  onChange={e => handleWalletChange(e.target.value)}
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
                >
                  {wallets.map(w => {
                    const locked = isWalletLocked(w.id, wallets, pkgFeatures);
                    return (
                      <option key={w.id} value={w.id} disabled={locked} className="bg-[#1a1a1a]">
                        {locked ? `🔒 ${w.name} (อัปเกรดเพื่อปลดล็อก)` : w.name}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Amount + Day */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">จำนวนเงิน (฿)</label>
                  <input
                    type="number"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    placeholder="0"
                    className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">รอบวันที่</label>
                  <select
                    value={String(dayOfMonth)}
                    onChange={e => setDayOfMonth(e.target.value)}
                    className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                  >
                    <option value="31" className="bg-[#1a1a1a]">ทุกสิ้นเดือน</option>
                    {Array.from({ length: 30 }, (_, i) => i + 1).map(d => (
                      <option key={d} value={String(d)} className="bg-[#1a1a1a]">
                        ทุกวันที่ {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Category */}
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">หมวดหมู่</label>
                <select
                  value={categoryId}
                  onChange={e => setCategoryId(e.target.value)}
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none"
                >
                  {filteredCats.map(c => (
                    <option key={c.id} value={c.id} className="bg-[#1a1a1a]">{c.name}</option>
                  ))}
                </select>
              </div>

              {/* Start & End Date Controls */}
              <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                <div>
                  <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">วันที่เริ่มต้น</label>
                  <ThaiDateInput
                    value={startDate}
                    onChange={setStartDate}
                    className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1 block">วันที่สิ้นสุด</label>
                  <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
                    <button
                      type="button"
                      onClick={() => { setHasEndDate(false); setEndDate(''); }}
                      className={`py-2 rounded-lg text-xs font-black transition-all ${!hasEndDate ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'}`}
                    >
                      ทำไปเรื่อยๆ
                    </button>
                    <button
                      type="button"
                      onClick={() => setHasEndDate(true)}
                      className={`py-2 rounded-lg text-xs font-black transition-all ${hasEndDate ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'}`}
                    >
                      กำหนดวันสิ้นสุด
                    </button>
                  </div>
                  {hasEndDate && (
                    <ThaiDateInput
                      value={endDate}
                      onChange={setEndDate}
                      className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs"
                    />
                  )}
                </div>
              </div>

              {/* Note / Details (recorded into the generated transaction's note) */}
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">รายละเอียด (โน้ต)</label>
                <input
                  type="text"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  placeholder="รายละเอียดที่จะบันทึกลงโน้ต (เว้นว่างจะใช้ชื่อรายการ)"
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
                />
              </div>

              <button
                disabled={saving}
                onClick={handleSave}
                className="w-full py-4 gold-bg text-black font-black rounded-xl text-sm active:scale-95 transition-all disabled:opacity-50 mt-2"
              >
                {saving ? 'กำลังบันทึก...' : 'บันทึก'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RecurringManager;
