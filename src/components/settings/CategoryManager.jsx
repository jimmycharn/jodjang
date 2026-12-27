import { useState, useRef } from 'react';
import { useData } from '../../context/DataContext';
import { generateId } from '../../lib/utils';
import { Icons } from '../ui/Icons';
import { useBackHandler } from '../../hooks/useBackHandler';

const CategoryManager = ({ onClose, requestConfirm, showNotification }) => {
  const { categories, setCategories, wallets, updateCategories, deleteCategory } = useData();
  const [tab, setTab] = useState('expense');
  const [selectedWalletFilter, setSelectedWalletFilter] = useState('all'); // 'all' | 'shared' | wallet.id
  const [editing, setEditing] = useState(null);
  const [tempName, setTempName] = useState('');
  const [tempColor, setTempColor] = useState('#D4AF37');
  const [tempBudget, setTempBudget] = useState('');
  const [tempWalletId, setTempWalletId] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [draggedId, setDraggedId] = useState(null);
  const didDragRef = useRef(false);

  useBackHandler(isModalOpen, () => setIsModalOpen(false));

  const openEditor = (cat) => {
    setEditing(cat);
    setTempName(cat ? cat.name : '');
    setTempColor(cat ? cat.color : '#D4AF37');
    setTempBudget(cat?.budget ? String(cat.budget) : '');
    if (cat) {
      setTempWalletId(cat.walletId || '');
    } else {
      // Default to currently selected wallet filter (unless 'all' or 'shared')
      setTempWalletId(
        selectedWalletFilter !== 'all' && selectedWalletFilter !== 'shared'
          ? selectedWalletFilter
          : ''
      );
    }
    setIsModalOpen(true);
  };

  const handleSave = async () => {
    if (!tempName.trim()) return;
    let newCats = [...categories];
    const budgetValue = parseFloat(tempBudget) || 0;
    const normalizedWalletId = tempWalletId || null;

    if (editing) {
      newCats = newCats.map(c => c.id === editing.id
        ? { ...c, name: tempName.trim(), color: tempColor, budget: budgetValue, walletId: normalizedWalletId }
        : c
      );
    } else {
      const newCat = {
        id: generateId(),
        name: tempName.trim(),
        type: tab,
        color: tempColor,
        budget: budgetValue,
        walletId: normalizedWalletId
      };
      newCats.push(newCat);
      const savedOrder = JSON.parse(localStorage.getItem('category_order') || '[]');
      if (savedOrder.length > 0) {
        savedOrder.push(newCat.id);
        localStorage.setItem('category_order', JSON.stringify(savedOrder));
      }
    }
    const res = await updateCategories(newCats);
    if (!res?.success) {
      showNotification?.('บันทึกหมวดหมู่ไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }
    setCategories(newCats);
    showNotification?.('บันทึกหมวดหมู่เรียบร้อย', 'success');
    setIsModalOpen(false);
  };

  const reorderCategories = (dragId, targetId) => {
    if (!dragId || !targetId || dragId === targetId) return;
    const fromIdx = categories.findIndex(c => c.id === dragId);
    const toIdx = categories.findIndex(c => c.id === targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...categories];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    localStorage.setItem('category_order', JSON.stringify(next.map(c => c.id)));
    setCategories(next);
    didDragRef.current = true;
  };

  const onDragStart = (e, catId) => {
    setDraggedId(catId);
    didDragRef.current = false;
    e.dataTransfer.effectAllowed = 'move';
  };

  const onDragOver = (e, targetId) => {
    e.preventDefault();
    if (draggedId && draggedId !== targetId) {
      reorderCategories(draggedId, targetId);
    }
  };

  const onDragEnd = () => {
    setDraggedId(null);
    setTimeout(() => { didDragRef.current = false; }, 100);
  };

  const onTouchDragStart = (e, catId) => {
    e.stopPropagation();
    setDraggedId(catId);
    didDragRef.current = true;
  };

  const onTouchDragMove = (e) => {
    if (!draggedId) return;
    const touch = e.touches?.[0];
    if (!touch) return;
    const el = document.elementFromPoint(touch.clientX, touch.clientY);
    const card = el?.closest?.('[data-cat-id]');
    const targetId = card?.getAttribute?.('data-cat-id');
    if (targetId && targetId !== draggedId) {
      reorderCategories(draggedId, targetId);
    }
  };

  const onTouchDragEnd = () => {
    setDraggedId(null);
    setTimeout(() => { didDragRef.current = false; }, 150);
  };

  const getWalletName = (wId) => {
    if (!wId) return 'ใช้ร่วมกัน';
    return wallets.find(w => w.id === wId)?.name || 'ใช้ร่วมกัน';
  };

  const visibleCategories = categories.filter(c => {
    if (c.type !== tab) return false;
    if (selectedWalletFilter === 'all') return true;
    if (selectedWalletFilter === 'shared') return !c.walletId;
    return c.walletId === selectedWalletFilter;
  });

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-5 px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">จัดการหมวดหมู่</h2>
        <div className="w-6" />
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32">
        {/* Wallet Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto hide-scroll pb-2 mb-4">
          <button
            onClick={() => setSelectedWalletFilter('all')}
            className={`px-4 py-2 rounded-xl font-black text-xs whitespace-nowrap transition-all border ${selectedWalletFilter === 'all' ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/5'}`}
          >
            ทั้งหมด
          </button>
          <button
            onClick={() => setSelectedWalletFilter('shared')}
            className={`px-4 py-2 rounded-xl font-black text-xs whitespace-nowrap transition-all border ${selectedWalletFilter === 'shared' ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/5'}`}
          >
            ใช้ร่วมกัน
          </button>
          {wallets.map(w => (
            <button
              key={w.id}
              onClick={() => setSelectedWalletFilter(w.id)}
              className={`px-4 py-2 rounded-xl font-black text-xs whitespace-nowrap transition-all border ${selectedWalletFilter === w.id ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/5'}`}
            >
              {w.name}
            </button>
          ))}
        </div>

        {/* Expense / Income Tab */}
        <div className="flex gap-2 mb-6 bg-white/5 p-1.5 rounded-2xl border border-white/10">
          <button
            onClick={() => setTab('expense')}
            className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${tab === 'expense' ? 'gold-bg text-black shadow-lg shadow-gold-900/20' : 'text-gray-500'}`}
          >
            รายจ่าย
          </button>
          <button
            onClick={() => setTab('income')}
            className={`flex-1 py-3 rounded-xl font-black text-xs transition-all ${tab === 'income' ? 'gold-bg text-black shadow-lg shadow-gold-900/20' : 'text-gray-500'}`}
          >
            รายรับ
          </button>
        </div>

        {/* Add Button at Top */}
        <button
          onClick={() => openEditor(null)}
          className="w-full mb-6 py-4 rounded-xl font-black text-black gold-bg shadow-xl shadow-gold-900/30 active:scale-[0.98] transition-all"
        >
          + เพิ่มหมวดหมู่ใหม่
          {selectedWalletFilter !== 'all' && selectedWalletFilter !== 'shared' && (
            <span className="ml-1 opacity-75">({getWalletName(selectedWalletFilter)})</span>
          )}
        </button>

        <div className="space-y-3">
          {visibleCategories.length === 0 ? (
            <div className="text-center py-10 text-gray-500 text-xs font-bold glass-dark rounded-xl border border-white/5">
              ยังไม่มีหมวดหมู่ในกระเป๋านี้ กด "+ เพิ่มหมวดหมู่ใหม่" หรือแตะหมวดหมู่เดิมเพื่อย้ายมากระเป๋านี้
            </div>
          ) : (
            visibleCategories.map(c => (
              <div
                key={c.id}
                data-cat-id={c.id}
                draggable
                onDragStart={(e) => onDragStart(e, c.id)}
                onDragOver={(e) => onDragOver(e, c.id)}
                onDragEnd={onDragEnd}
                onClick={() => {
                  if (didDragRef.current) return;
                  openEditor(c);
                }}
                className={`glass-dark p-3.5 sm:p-4 rounded-2xl flex items-center justify-between border border-white/10 hover:border-gold-primary/30 transition-all cursor-pointer group select-none ${draggedId === c.id ? 'opacity-50 scale-95 border-gold-primary border-dashed' : ''}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    onTouchStart={(e) => onTouchDragStart(e, c.id)}
                    onTouchMove={onTouchDragMove}
                    onTouchEnd={onTouchDragEnd}
                    onClick={(e) => e.stopPropagation()}
                    className="p-1.5 -ml-1 text-gray-500 hover:text-gold-primary cursor-grab active:cursor-grabbing touch-none shrink-0 flex flex-col gap-1"
                    title="ลากเพื่อสลับตำแหน่ง"
                  >
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                    <span className="block w-4 h-0.5 rounded-full bg-current" />
                  </div>
                  <div
                    className="w-10 h-10 rounded-xl shadow-lg group-hover:scale-110 transition-transform shrink-0 pointer-events-none"
                    style={{ backgroundColor: c.color, boxShadow: `0 4px 12px -3px ${c.color}66` }}
                  ></div>
                  <div className="min-w-0 pointer-events-none">
                    <div className="font-black text-white text-sm truncate">{c.name}</div>
                    <div className="text-[0.6875rem] font-bold text-gray-400 mt-0.5 flex items-center gap-1.5">
                      <span className={`px-2 py-0.5 rounded-md ${c.walletId ? 'bg-gold-primary/15 text-gold-primary' : 'bg-white/5 text-gray-400'}`}>
                        {getWalletName(c.walletId)}
                      </span>
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    requestConfirm('ลบหมวดหมู่?', `ยืนยันลบหมวดหมู่ "${c.name}"?`, async () => {
                      const next = categories.filter(x => x.id !== c.id);
                      setCategories(next);
                      await deleteCategory(c.id);
                    });
                  }}
                  className="p-2 text-gray-600 hover:text-red-500 transition-colors shrink-0"
                >
                  <Icons.Trash2 size={18} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {isModalOpen && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-end justify-center">
          <div className="glass-dark w-full max-w-md rounded-t-3xl p-4 sm:p-6 pb-36 animate-slide-up border-t border-white/10 shadow-2xl max-h-[90vh] overflow-y-auto">
            <h3 className="text-xl font-black text-white mb-5 tracking-tight">ข้อมูลหมวดหมู่</h3>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">ชื่อหมวดหมู่</label>
                <input
                  type="text"
                  value={tempName}
                  onChange={e => setTempName(e.target.value)}
                  className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                  placeholder="เช่น อาหาร, ค่าแชร์..."
                />
              </div>

              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">ผูกกับกระเป๋าเงิน</label>
                <select
                  value={tempWalletId}
                  onChange={e => setTempWalletId(e.target.value)}
                  className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                >
                  <option value="" className="bg-[#1a1a1a]">ใช้ร่วมกัน (ทุกกระเป๋า)</option>
                  {wallets.map(w => (
                    <option key={w.id} value={w.id} className="bg-[#1a1a1a]">{w.name}</option>
                  ))}
                </select>
              </div>

              {tab === 'expense' && (
                <div>
                  <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">งบประจำเดือน (ไม่บังคับ)</label>
                  <input
                    type="number"
                    value={tempBudget}
                    onChange={e => setTempBudget(e.target.value)}
                    className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-sm text-white focus:border-gold-primary/30 transition-all"
                    placeholder="0"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider mb-1.5 block">สีประจำหมวด</label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={tempColor}
                    onChange={e => setTempColor(e.target.value)}
                    className="w-16 h-16 bg-transparent border-none cursor-pointer rounded-xl overflow-hidden"
                  />
                  <div className="flex-1 text-xs font-bold text-gray-400">เลือกสีที่ช่วยให้คุณจดจำหมวดหมู่ได้ง่ายขึ้น</div>
                </div>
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
    </div>
  );
};

export default CategoryManager;
