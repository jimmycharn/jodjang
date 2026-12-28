import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { formatCurrency, toLocalDateString, formatThaiDate, filterCategoriesForWallet, calculateWalletBalances } from '../../lib/utils';
import { collectAllTags, extractTags, hasTag } from '../../lib/tags';
import { Icons } from '../ui/Icons';
import ConfirmModal from '../ui/ConfirmModal';
import ThaiDateInput from '../ui/ThaiDateInput';
import { useBackHandler } from '../../hooks/useBackHandler';
import { useHorizontalArrowNav } from '../../hooks/useHorizontalArrowNav';

const ScreenHistory = ({
  activeWalletId,
  setActiveWalletId,
  setEditTx,
  setActiveTab,
  onSelectModeChange,
  showNotification,
  presetFilter,
  onConsumePreset,
  filters,
  setFilters,
  onResetFilters,
  returnTarget,
  onBeforeEditTx,
  onConsumeReturnTarget
}) => {
  const { transactions, categories, wallets, deleteTransactions, setTransactions } = useData();
  const [highlightedTxId, setHighlightedTxId] = useState(null);
  const defaultStartDate = toLocalDateString(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const defaultEndDate = toLocalDateString(new Date());

  const filterType = filters?.filterType ?? 'all';
  const filterCatId = filters?.filterCatId ?? 'all';
  const filterTag = filters?.filterTag ?? 'all';
  const startDate = filters?.startDate ?? defaultStartDate;
  const endDate = filters?.endDate ?? defaultEndDate;
  const searchQuery = filters?.searchQuery ?? '';
  const showSearch = filters?.showSearch ?? false;
  const showFilters = filters?.showFilters ?? false;

  const updateFilter = useCallback((patch) => {
    setFilters?.(prev => ({
      ...prev,
      ...(typeof patch === 'function' ? patch(prev) : patch)
    }));
  }, [setFilters]);

  const setFilterType = (val) => updateFilter({ filterType: val });
  const setFilterCatId = (val) => updateFilter({ filterCatId: val });
  const setFilterTag = (val) => updateFilter({ filterTag: val });
  const setStartDate = (val) => updateFilter({ startDate: val });
  const setEndDate = (val) => updateFilter({ endDate: val });
  const setSearchQuery = (val) => updateFilter({ searchQuery: val });
  const setShowSearch = (val) => updateFilter(prev => ({ showSearch: typeof val === 'function' ? val(prev.showSearch) : val }));
  const setShowFilters = (val) => updateFilter(prev => ({ showFilters: typeof val === 'function' ? val(prev.showFilters) : val }));

  const walletBalances = useMemo(
    () => calculateWalletBalances(wallets, transactions),
    [wallets, transactions]
  );

  const allTags = useMemo(() => collectAllTags(transactions), [transactions]);

  const activeFilterCount =
    (filterType !== 'all' ? 1 : 0) +
    (filterCatId !== 'all' ? 1 : 0) +
    (filterTag !== 'all' ? 1 : 0) +
    (startDate !== defaultStartDate || endDate !== defaultEndDate ? 1 : 0);

  const resetFilters = () => {
    updateFilter({
      filterType: 'all',
      filterCatId: 'all',
      filterTag: 'all',
      startDate: defaultStartDate,
      endDate: defaultEndDate
    });
  };
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const searchInputRef = useRef(null);
  const longPressTimerRef = useRef(null);

  useEffect(() => {
    if (!presetFilter) return;
    updateFilter({
      ...(presetFilter.type ? { filterType: presetFilter.type } : {}),
      ...(presetFilter.categoryId ? { filterCatId: presetFilter.categoryId } : {}),
      ...(presetFilter.startDate ? { startDate: presetFilter.startDate } : {}),
      ...(presetFilter.endDate ? { endDate: presetFilter.endDate } : {}),
      showFilters: false
    });
    onConsumePreset?.();
  }, [presetFilter, onConsumePreset, updateFilter]);

  useEffect(() => {
    if (showSearch && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [showSearch]);

  // Restore scroll position & highlight the edited transaction when returning from Edit;
  // scroll to top when coming from adding a new transaction
  useEffect(() => {
    if (returnTarget) {
      const { txId, scrollY } = returnTarget;
      let timerId = null;
      const rafId = requestAnimationFrame(() => {
        const el = txId ? document.querySelector(`[data-tx-id="${txId}"]`) : null;
        if (el) {
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
          setHighlightedTxId(txId);
          timerId = setTimeout(() => setHighlightedTxId(null), 1600);
        } else if (typeof scrollY === 'number') {
          window.scrollTo({ top: scrollY, behavior: 'instant' });
        }
        onConsumeReturnTarget?.();
      });
      return () => {
        cancelAnimationFrame(rafId);
        if (timerId) clearTimeout(timerId);
      };
    } else {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  useEffect(() => {
    onSelectModeChange?.(selectMode);
  }, [selectMode, onSelectModeChange]);

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  useBackHandler(selectMode, exitSelectMode);
  useBackHandler(showFilters, () => setShowFilters(false));

  const handleLongPressStart = useCallback((txId) => {
    longPressTimerRef.current = setTimeout(() => {
      setSelectMode(true);
      setSelectedIds(new Set([txId]));
    }, 500);
  }, []);

  const handleLongPressEnd = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const toggleSelect = (txId) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(txId)) next.delete(txId);
      else next.add(txId);
      return next;
    });
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    setShowDeleteConfirm(false);
    setIsDeleting(true);
    const idsToDelete = Array.from(selectedIds);
    const result = await deleteTransactions(idsToDelete);
    if (result?.success) {
      setTransactions(prev => prev.filter(t => !selectedIds.has(t.id)));
      showNotification?.(`ลบเรียบร้อย ${idsToDelete.length} รายการ`, 'success');
    } else {
      showNotification?.('ลบไม่สำเร็จ: ' + (result?.error || 'เกิดข้อผิดพลาด'), 'error');
    }
    setIsDeleting(false);
    exitSelectMode();
  };

  const filteredCategories = filterCategoriesForWallet(
    categories,
    activeWalletId,
    filterType === 'all' ? undefined : filterType
  );

  const handleTypeChange = (newType) => {
    setFilterType(newType);
    if (filterCatId !== 'all') {
      const currentCat = categories.find(c => c.id === filterCatId);
      if (currentCat && newType !== 'all' && currentCat.type !== newType) {
        setFilterCatId('all');
      }
    }
  };

  const filtered = transactions.filter(t => {
    if (filterType !== 'all' && t.type !== filterType) return false;
    if (activeWalletId !== 'all' && t.walletId !== activeWalletId) return false;
    if (filterCatId !== 'all' && t.categoryId !== filterCatId) return false;
    if (filterTag !== 'all' && !hasTag(t.note, filterTag)) return false;
    if (t.date < startDate || t.date > endDate) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const cat = categories.find(c => c.id === t.categoryId);
      const noteMatch = t.note && t.note.toLowerCase().includes(query);
      const amountMatch = t.amount.toString().includes(query);
      const catMatch = cat && cat.name.toLowerCase().includes(query);
      if (!noteMatch && !amountMatch && !catMatch) return false;
    }
    return true;
  }).sort((a, b) => {
    const dateDiff = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateDiff !== 0) return dateDiff;
    const aTime = a.created_at ? new Date(a.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : Number.MAX_SAFE_INTEGER;
    if (aTime !== bTime) return bTime - aTime;
    return 0;
  });

  const totalFiltered = filtered.reduce((s, t) => s + (t.type === 'income' ? Number(t.amount) : -Number(t.amount)), 0);
  const grouped = filtered.reduce((acc, t) => {
    if (!acc[t.date]) acc[t.date] = [];
    acc[t.date].push(t);
    return acc;
  }, {});

  const getDailySummary = (dayTransactions) => {
    const income = dayTransactions.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const expense = dayTransactions.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
    return { income, expense };
  };

  const walletIds = useMemo(() => ['all', ...wallets.map(w => w.id)], [wallets]);
  const { handleKeyDown: handleWalletKeyDown, setItemRef: setWalletRef, selectAt: selectWalletAt } =
    useHorizontalArrowNav(walletIds, activeWalletId, setActiveWalletId);

  return (
    <div className="pb-40 pt-5 px-2.5 sm:px-4 min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      {/* Wallet Filter with Balances */}
      <div
        role="tablist"
        aria-label="เลือกกระเป๋าเงิน"
        onKeyDown={handleWalletKeyDown}
        className="flex items-center mb-5 overflow-x-auto gap-2 hide-scroll pb-1.5"
      >
        <button
          ref={setWalletRef(0)}
          type="button"
          onClick={() => selectWalletAt(0)}
          className={`px-4 py-2 rounded-2xl text-left whitespace-nowrap transition-all border outline-none ${activeWalletId === 'all' ? 'gold-bg text-black border-gold-primary shadow-lg shadow-gold-900/20' : 'bg-white/5 text-gray-400 border-white/5'}`}
        >
          <div className="font-black text-xs">ทั้งหมด</div>
          <div className={`text-[0.6875rem] font-bold mt-0.5 ${activeWalletId === 'all' ? 'text-black/75' : 'text-gray-500'}`}>
            {formatCurrency(walletBalances.total)}
          </div>
        </button>
        {wallets.map((w, idx) => (
          <button
            key={w.id}
            ref={setWalletRef(idx + 1)}
            type="button"
            onClick={() => selectWalletAt(idx + 1)}
            className={`px-4 py-2 rounded-2xl text-left whitespace-nowrap transition-all border outline-none ${activeWalletId === w.id ? 'gold-bg text-black border-gold-primary shadow-lg shadow-gold-900/20' : 'bg-white/5 text-gray-400 border-white/5'}`}
          >
            <div className="font-black text-xs">{w.name}</div>
            <div className={`text-[0.6875rem] font-bold mt-0.5 ${activeWalletId === w.id ? 'text-black/75' : 'text-gray-500'}`}>
              {formatCurrency(walletBalances.byId[w.id] ?? 0)}
            </div>
          </button>
        ))}
      </div>

      {/* Header & Collapsible Filters */}
      <div className="mb-4 space-y-3">
        <div className="flex justify-between items-end px-0.5">
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-black text-white tracking-tight">ประวัติ</h2>
            <button
              onClick={() => setShowSearch(!showSearch)}
              title="ค้นหา"
              className={`p-2 rounded-xl transition-all ${showSearch ? 'gold-bg text-black' : 'bg-white/5 text-gray-500 hover:text-white'}`}
            >
              <Icons.Search size={18} />
            </button>
            <button
              onClick={() => setShowFilters(!showFilters)}
              title="ตัวกรอง"
              className={`relative p-2 rounded-xl transition-all ${showFilters || activeFilterCount > 0 ? 'gold-bg text-black' : 'bg-white/5 text-gray-500 hover:text-white'}`}
            >
              <Icons.SlidersHorizontal size={18} />
              {activeFilterCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-500 text-white text-[0.625rem] font-black flex items-center justify-center">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>
          <div className="text-right">
            <div className="text-xs font-black text-gray-500 uppercase tracking-wider mb-0.5">ยอดรวมช่วงนี้</div>
            <div className={`text-lg font-black ${totalFiltered >= 0 ? 'gold-text' : 'text-red-500'}`}>
              {formatCurrency(totalFiltered)}
            </div>
          </div>
        </div>

        {showSearch && (
          <div className="relative animate-fade-in">
            <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">
              <Icons.Search size={18} />
            </div>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-12 pr-10 py-3 bg-white/5 border border-white/10 rounded-2xl text-sm font-bold text-white outline-none focus:border-gold-primary/30 transition-all placeholder:text-gray-600"
              placeholder="ค้นหารายการ, จำนวนเงิน, หมวดหมู่..."
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white transition-colors"
              >
                <Icons.X size={18} />
              </button>
            )}
          </div>
        )}

        {/* Active filter summary when collapsed */}
        {!showFilters && activeFilterCount > 0 && (
          <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-bold">
            <span className="text-gray-400 truncate">
              กรองอยู่: {filterType !== 'all' ? (filterType === 'expense' ? 'รายจ่าย' : 'รายรับ') : 'ทั้งหมด'}
              {filterCatId !== 'all' ? ` • ${categories.find(c => c.id === filterCatId)?.name || ''}` : ''}
              {filterTag !== 'all' ? ` • #${filterTag}` : ''}
              {(startDate !== defaultStartDate || endDate !== defaultEndDate) ? ` • ${formatThaiDate(startDate)} ถึง ${formatThaiDate(endDate)}` : ''}
            </span>
            <button onClick={resetFilters} className="gold-text font-black shrink-0">
              ล้าง
            </button>
          </div>
        )}

        {showFilters && (
          <div className="glass-dark rounded-2xl p-3.5 sm:p-4 border border-white/10 space-y-3 animate-fade-in">
            <div className="flex justify-between items-center">
              <span className="text-xs font-black text-gray-400 uppercase tracking-wider">ตัวกรองรายการ</span>
              {activeFilterCount > 0 && (
                <button onClick={resetFilters} className="text-xs font-black gold-text">
                  รีเซ็ตทั้งหมด
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <ThaiDateInput
                value={startDate}
                onChange={setStartDate}
                className="bg-white/5 border border-white/10 p-3 rounded-xl text-xs font-bold text-gray-300 focus-within:border-gold-primary/30 transition-all"
              />
              <ThaiDateInput
                value={endDate}
                onChange={setEndDate}
                className="bg-white/5 border border-white/10 p-3 rounded-xl text-xs font-bold text-gray-300 focus-within:border-gold-primary/30 transition-all"
              />
            </div>

            <div className="flex gap-2 overflow-x-auto hide-scroll">
              {['all', 'expense', 'income'].map(m => (
                <button
                  key={m}
                  onClick={() => handleTypeChange(m)}
                  className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all border ${filterType === m ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-500 border-white/5'}`}
                >
                  {m === 'all' ? 'ทั้งหมด' : (m === 'expense' ? 'จ่าย' : 'รับ')}
                </button>
              ))}
            </div>

            <div className="flex gap-2 overflow-x-auto hide-scroll">
              <button
                onClick={() => setFilterCatId('all')}
                className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all border whitespace-nowrap ${filterCatId === 'all' ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-500 border-white/5'}`}
              >
                ทุกหมวดหมู่
              </button>
              {filteredCategories.map(c => (
                <button
                  key={c.id}
                  onClick={() => setFilterCatId(c.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all border whitespace-nowrap ${filterCatId === c.id ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-500 border-white/5'}`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {allTags.length > 0 && (
              <div className="flex gap-2 overflow-x-auto hide-scroll">
                <button
                  onClick={() => setFilterTag('all')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all border whitespace-nowrap ${filterTag === 'all' ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-500 border-white/5'}`}
                >
                  ทุก #แท็ก
                </button>
                {allTags.map(({ tag }) => (
                  <button
                    key={tag}
                    onClick={() => setFilterTag(tag)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all border whitespace-nowrap ${filterTag === tag ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-500 border-white/5'}`}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Transaction List */}
      <div className="space-y-5">
        {Object.keys(grouped).map(date => {
          const dailySummary = getDailySummary(grouped[date]);
          return (
            <div key={date}>
              <div className="flex justify-between items-center mb-2.5 px-1">
                <div className="text-xs font-black text-gray-600 uppercase tracking-[0.15em]">
                  {new Date(date).toLocaleDateString('th-TH', { dateStyle: 'long' })}
                </div>
                <div className="text-xs font-bold">
                  <span className={(dailySummary.income - dailySummary.expense) >= 0 ? 'text-green-400 dark:text-green-400 text-green-600' : 'text-red-400 dark:text-red-400 text-red-600'}>
                    {(dailySummary.income - dailySummary.expense) >= 0 ? '+' : ''}
                    {(dailySummary.income - dailySummary.expense).toLocaleString()}
                  </span>
                </div>
              </div>
              <div className="glass-dark rounded-xl border border-white/10 overflow-hidden shadow-xl">
                {grouped[date].map(t => {
                  const cat = categories.find(c => c.id === t.categoryId) || { name: 'อื่นๆ', color: '#333' };
                  const isSelected = selectedIds.has(t.id);
                  return (
                    <div
                      key={t.id}
                      data-tx-id={t.id}
                      onClick={() => {
                        if (selectMode) {
                          toggleSelect(t.id);
                        } else {
                          onBeforeEditTx?.({ txId: t.id, scrollY: window.scrollY });
                          setEditTx(t);
                          setActiveTab('add');
                        }
                      }}
                      onTouchStart={() => handleLongPressStart(t.id)}
                      onTouchEnd={handleLongPressEnd}
                      onTouchMove={handleLongPressEnd}
                      onMouseDown={() => handleLongPressStart(t.id)}
                      onMouseUp={handleLongPressEnd}
                      onMouseLeave={handleLongPressEnd}
                      className={`p-3.5 sm:p-4 flex justify-between items-center gap-2.5 border-b border-white/5 last:border-0 transition-all duration-300 cursor-pointer group select-none ${
                        isSelected
                          ? 'bg-gold-primary/10'
                          : highlightedTxId === t.id
                          ? 'bg-gold-primary/15 ring-1 ring-inset ring-gold-primary/50'
                          : 'active:bg-white/5'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {selectMode && (
                          <div className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center flex-shrink-0 transition-all ${isSelected ? 'gold-bg border-gold-primary' : 'border-gray-400 bg-gray-100 dark:border-white/30 dark:bg-white/10'}`}>
                            {isSelected && <Icons.Check size={14} className="text-black" />}
                          </div>
                        )}
                        <div
                          className="w-11 h-11 shrink-0 rounded-2xl text-white flex items-center justify-center font-black text-base shadow-lg group-hover:scale-105 transition-transform"
                          style={{ backgroundColor: cat.color, boxShadow: `0 6px 15px -4px ${cat.color}66` }}
                        >
                          {cat.name[0]}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-black text-white text-sm mb-0.5 truncate">{cat.name}</div>
                          <div className="text-xs text-gray-500 font-bold break-words [overflow-wrap:anywhere]">{t.note || 'ไม่มีบันทึก'}</div>
                          {extractTags(t.note).length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {extractTags(t.note).map(tag => (
                                <span
                                  key={tag}
                                  className="px-1.5 py-0.5 rounded-md bg-gold-primary/15 gold-text text-[0.625rem] font-black"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className={`text-base font-black tracking-tight shrink-0 whitespace-nowrap text-right ${t.type === 'income' ? 'text-green-400 dark:text-green-400 text-green-600' : 'text-red-400 dark:text-red-400 text-red-600'}`}>
                        {t.type === 'income' ? '+' : '-'}{Number(t.amount).toLocaleString()}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {Object.keys(grouped).length === 0 && (
          <div className="text-center py-20 opacity-50">
            <div className="w-20 h-20 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4 text-gray-600">
              <Icons.List size={40} />
            </div>
            <p className="text-gray-500 font-bold">ไม่พบรายการในช่วงเวลานี้</p>
          </div>
        )}
      </div>

      {/* Select Mode Toolbar */}
      {selectMode && (
        <div className="fixed bottom-6 left-0 right-0 mx-auto max-w-md px-4 z-[100] animate-slide-up">
          <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-white/10 rounded-xl px-6 py-4 flex items-center justify-between shadow-2xl">
            <button
              onClick={exitSelectMode}
              className="flex items-center gap-2 text-gray-600 dark:text-gray-400 font-black text-sm active:scale-95 transition-all"
            >
              <Icons.X size={18} />
              ยกเลิก
            </button>
            <div className="text-xs font-black text-gray-500">
              เลือก {selectedIds.size} รายการ
            </div>
            <button
              onClick={handleDeleteSelected}
              disabled={selectedIds.size === 0 || isDeleting}
              className={`flex items-center gap-2 font-black text-sm px-4 py-2 rounded-xl transition-all active:scale-95 ${
                selectedIds.size > 0
                  ? 'bg-red-500/20 text-red-500 border border-red-500/30'
                  : 'text-gray-400 opacity-40'
              }`}
            >
              {isDeleting ? (
                <div className="w-4 h-4 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
              ) : (
                <Icons.Trash2 size={18} />
              )}
              ลบ
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteConfirm}
        title="ลบรายการ?"
        message={`ยืนยันลบรายการนี้?`}
        onConfirm={confirmDelete}
        onCancel={() => setShowDeleteConfirm(false)}
        type="danger"
      />
    </div>
  );
};

export default ScreenHistory;
