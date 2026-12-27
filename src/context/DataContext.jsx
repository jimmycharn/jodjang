import { createContext, useContext, useState, useEffect } from 'react';
import { supabase, fetchAllRows } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { usePackage } from './PackageContext';
import { isWalletLocked } from '../lib/utils';

const DataContext = createContext();

export const DataProvider = ({ children }) => {
  const { user } = useAuth();
  const { features: pkgFeatures, loading: pkgLoading } = usePackage();
  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [wallets, setWallets] = useState([]);
  const [savingsGoals, setSavingsGoals] = useState([]);
  const [recurringTransactions, setRecurringTransactions] = useState([]);
  const [settings, setSettings] = useState({ cutoffDay: 1 });
  const [loading, setLoading] = useState(false);

  const userId = user?.id || null;

  useEffect(() => {
    if (userId) {
      fetchAllData({ showLoader: true });
    } else {
      setTransactions([]);
      setCategories([]);
      setWallets([]);
      setSavingsGoals([]);
      setRecurringTransactions([]);
      setSettings({ cutoffDay: 1 });
    }
  }, [userId]);

  const fetchAllData = async ({ showLoader = false } = {}) => {
    if (!userId) return;
    if (showLoader) setLoading(true);
    try {
      const [txRes, catRes, walRes, savRes, setRes, recRes] = await Promise.all([
        fetchAllRows(() =>
          supabase
            .from('transactions')
            .select('*')
            .eq('user_id', user.id)
            .order('date', { ascending: false })
            .order('id', { ascending: false })
        ),
        supabase.from('categories').select('*').eq('user_id', user.id),
        supabase.from('wallets').select('*').eq('user_id', user.id),
        supabase.from('savings_goals').select('*').eq('user_id', user.id),
        supabase.from('settings').select('*').eq('user_id', user.id),
        supabase.from('recurring_transactions').select('*').eq('user_id', user.id).order('day_of_month', { ascending: true })
      ]);

      let loadedTx = (txRes.data || []).map(t => ({
        ...t,
        categoryId: t.category_id,
        walletId: t.wallet_id
      }));

      // Auto-generate any due recurring transactions for the current month
      if (recRes.data && !recRes.error) {
        let localRecNotes = {};
        try { localRecNotes = JSON.parse(localStorage.getItem('recurring_notes') || '{}'); } catch { localRecNotes = {}; }
        const mappedRec = recRes.data.map(r => ({
          ...r,
          categoryId: r.category_id,
          walletId: r.wallet_id,
          dayOfMonth: r.day_of_month,
          note: r.note ?? localRecNotes[r.id] ?? '',
          isActive: r.is_active !== false,
          lastGeneratedMonth: r.last_generated_month
        }));

        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth() + 1;
        const currentMonthStr = `${year}-${String(month).padStart(2, '0')}`;
        const daysInCurrentMonth = new Date(year, month, 0).getDate();
        const todayDay = now.getDate();

        const rawWallets = walRes.data || [];
        const dueItems = mappedRec.filter(item => {
          if (!item.isActive) return false;
          if (item.lastGeneratedMonth === currentMonthStr) return false;
          // Pause auto-generation for secondary wallets that are locked under the user's current package
          if (!pkgLoading && isWalletLocked(item.walletId, rawWallets, pkgFeatures)) return false;
          const effectiveDay = Math.min(item.dayOfMonth, daysInCurrentMonth);
          return todayDay >= effectiveDay;
        });

        if (dueItems.length > 0) {
          const newTxRows = dueItems.map(item => {
            const effectiveDay = Math.min(item.dayOfMonth, daysInCurrentMonth);
            const txDate = `${currentMonthStr}-${String(effectiveDay).padStart(2, '0')}`;
            return {
              id: `rec_${item.id}_${currentMonthStr}`,
              date: txDate,
              type: item.type,
              category_id: item.categoryId || null,
              amount: Number(item.amount),
              note: (item.note || '').trim() || item.name,
              wallet_id: item.walletId || null,
              user_id: user.id
            };
          });

          const { error: genErr } = await supabase
            .from('transactions')
            .upsert(newTxRows, { onConflict: 'id', ignoreDuplicates: true });

          if (!genErr) {
            await supabase
              .from('recurring_transactions')
              .update({ last_generated_month: currentMonthStr })
              .in('id', dueItems.map(d => d.id))
              .eq('user_id', user.id);

            const existingIds = new Set(loadedTx.map(t => t.id));
            const addedMapped = newTxRows
              .filter(r => !existingIds.has(r.id))
              .map(r => ({ ...r, categoryId: r.category_id, walletId: r.wallet_id }));

            if (addedMapped.length > 0) {
              loadedTx = [...addedMapped, ...loadedTx].sort((a, b) => b.date.localeCompare(a.date));
            }

            const applyRecurringOrder = (list) => {
              const savedRecOrder = JSON.parse(localStorage.getItem('recurring_order') || '[]');
              if (savedRecOrder.length === 0) return list;
              const recMap = new Map(list.map(r => [r.id, r]));
              const sorted = [];
              savedRecOrder.forEach(id => {
                if (recMap.has(id)) {
                  sorted.push(recMap.get(id));
                  recMap.delete(id);
                }
              });
              recMap.forEach(r => sorted.push(r));
              return sorted;
            };

            const dueIdSet = new Set(dueItems.map(d => d.id));
            setRecurringTransactions(applyRecurringOrder(mappedRec.map(r =>
              dueIdSet.has(r.id) ? { ...r, lastGeneratedMonth: currentMonthStr, last_generated_month: currentMonthStr } : r
            )));
          } else {
            const savedRecOrder = JSON.parse(localStorage.getItem('recurring_order') || '[]');
            if (savedRecOrder.length > 0) {
              const recMap = new Map(mappedRec.map(r => [r.id, r]));
              const sorted = [];
              savedRecOrder.forEach(id => { if (recMap.has(id)) { sorted.push(recMap.get(id)); recMap.delete(id); } });
              recMap.forEach(r => sorted.push(r));
              setRecurringTransactions(sorted);
            } else {
              setRecurringTransactions(mappedRec);
            }
          }
        } else {
          const savedRecOrder = JSON.parse(localStorage.getItem('recurring_order') || '[]');
          if (savedRecOrder.length > 0) {
            const recMap = new Map(mappedRec.map(r => [r.id, r]));
            const sorted = [];
            savedRecOrder.forEach(id => { if (recMap.has(id)) { sorted.push(recMap.get(id)); recMap.delete(id); } });
            recMap.forEach(r => sorted.push(r));
            setRecurringTransactions(sorted);
          } else {
            setRecurringTransactions(mappedRec);
          }
        }
      }

      if (txRes.data) setTransactions(loadedTx);
      if (catRes.data) {
        const mappedCats = catRes.data.map(c => ({
          ...c,
          walletId: c.wallet_id || null
        }));
        const savedCatOrder = JSON.parse(localStorage.getItem('category_order') || '[]');
        if (savedCatOrder.length > 0) {
          const catMap = new Map(mappedCats.map(c => [c.id, c]));
          const sortedCats = [];
          savedCatOrder.forEach(id => {
            if (catMap.has(id)) {
              sortedCats.push(catMap.get(id));
              catMap.delete(id);
            }
          });
          catMap.forEach(c => sortedCats.push(c));
          setCategories(sortedCats);
        } else {
          setCategories(mappedCats);
        }
      }
      if (walRes.data) {
        const savedOrder = JSON.parse(localStorage.getItem('wallet_order') || '[]');
        if (savedOrder.length > 0) {
          const walletMap = new Map(walRes.data.map(w => [w.id, w]));
          const sorted = [];
          savedOrder.forEach(id => {
            if (walletMap.has(id)) {
              sorted.push(walletMap.get(id));
              walletMap.delete(id);
            }
          });
          walletMap.forEach(w => sorted.push(w));
          setWallets(sorted.map(w => ({ ...w, initialbalance: w.initial_balance })));
        } else {
          setWallets(walRes.data.map(w => ({ ...w, initialbalance: w.initial_balance })));
        }
      }
      if (savRes.data) setSavingsGoals(savRes.data.map(s => ({
        ...s,
        targetamount: s.target_amount,
        currentamount: s.current_amount
      })));
      if (setRes.data) {
        const settingsObj = { cutoffDay: 1 };
        setRes.data.forEach(s => { settingsObj[s.key] = s.value; });
        setSettings(settingsObj);
      }
    } catch (error) {
      console.error('Fetch data error:', error);
    } finally {
      setLoading(false);
    }
  };

  const saveTransaction = async (tx, isEdit = false) => {
    if (!user) return { success: false };
    try {
      const txData = {
        id: tx.id,
        date: tx.date,
        type: tx.type,
        category_id: tx.categoryId,
        amount: tx.amount,
        note: tx.note,
        wallet_id: tx.walletId,
        user_id: user.id
      };

      if (isEdit) {
        const { error } = await supabase
          .from('transactions')
          .update(txData)
          .eq('id', tx.id)
          .eq('user_id', user.id);
        if (error) return { success: false, error: error.message };
      } else {
        const { error } = await supabase
          .from('transactions')
          .insert(txData);
        if (error) return { success: false, error: error.message };
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteTransaction = async (id) => {
    if (!user) return { success: false };
    try {
      const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteTransactions = async (ids) => {
    if (!user || !ids || ids.length === 0) return { success: false, error: 'ไม่มีรายการที่จะลบ' };
    try {
      const { error } = await supabase
        .from('transactions')
        .delete()
        .in('id', ids)
        .eq('user_id', user.id);
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const updateCategories = async (cats) => {
    if (!user) return { success: false };
    try {
      const catsData = cats.map(c => ({
        id: c.id,
        name: c.name,
        type: c.type,
        budget: c.budget || 0,
        color: c.color,
        wallet_id: c.walletId || null,
        user_id: user.id
      }));
      if (catsData.length === 0) return { success: true };
      const { error } = await supabase
        .from('categories')
        .upsert(catsData, { onConflict: 'id' });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteCategory = async (id) => {
    if (!user) return { success: false };
    try {
      await supabase.from('categories').delete().eq('id', id).eq('user_id', user.id);
      await supabase.from('transactions').update({ category_id: null }).eq('category_id', id).eq('user_id', user.id);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const updateWallets = async (walletsData) => {
    if (!user) return { success: false };
    try {
      const data = walletsData.map(w => ({
        id: w.id,
        name: w.name,
        type: w.type || 'other',
        initial_balance: w.initialbalance || 0,
        color: w.color,
        user_id: user.id
      }));
      if (data.length === 0) return { success: true };
      const { error } = await supabase
        .from('wallets')
        .upsert(data, { onConflict: 'id' });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteWallet = async (id) => {
    if (!user) return { success: false };
    try {
      await supabase.from('wallets').delete().eq('id', id).eq('user_id', user.id);
      await supabase.from('transactions').update({ wallet_id: null }).eq('wallet_id', id).eq('user_id', user.id);
      await supabase.from('categories').update({ wallet_id: null }).eq('wallet_id', id).eq('user_id', user.id);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const updateSavingsGoals = async (goals) => {
    if (!user) return { success: false };
    try {
      const data = goals.map(g => ({
        id: g.id,
        name: g.name,
        target_amount: g.targetamount || 0,
        current_amount: g.currentamount || 0,
        color: g.color,
        icon: g.icon || 'Star',
        user_id: user.id
      }));
      if (data.length === 0) return { success: true };
      const { error } = await supabase
        .from('savings_goals')
        .upsert(data, { onConflict: 'id' });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteSavingsGoal = async (id) => {
    if (!user) return { success: false };
    try {
      await supabase.from('savings_goals').delete().eq('id', id).eq('user_id', user.id);
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const transferBetweenWallets = async (fromId, toId, amount, date, note) => {
    if (!user) return { success: false };
    try {
      const { generateId } = await import('../lib/utils');
      const outTx = {
        id: 'trf_out_' + generateId(),
        date,
        type: 'expense',
        category_id: null,
        amount,
        note: `[โอนออก] ${note}`,
        wallet_id: fromId,
        user_id: user.id
      };
      const inTx = {
        id: 'trf_in_' + generateId(),
        date,
        type: 'income',
        category_id: null,
        amount,
        note: `[โอนเข้า] ${note}`,
        wallet_id: toId,
        user_id: user.id
      };
      const { error } = await supabase.from('transactions').insert([outTx, inTx]);
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const saveRecurringTransaction = async (item, isEdit = false) => {
    if (!user) return { success: false };
    try {
      const cleanNote = (item.note || '').trim();
      const row = {
        id: item.id,
        user_id: user.id,
        name: item.name,
        type: item.type,
        amount: Number(item.amount),
        category_id: item.categoryId || null,
        wallet_id: item.walletId || null,
        day_of_month: Number(item.dayOfMonth),
        note: cleanNote,
        is_active: item.isActive !== false,
        last_generated_month: item.lastGeneratedMonth || null
      };

      // Cache note locally as fallback if DB column hasn't been migrated yet
      try {
        const cached = JSON.parse(localStorage.getItem('recurring_notes') || '{}');
        cached[item.id] = cleanNote;
        localStorage.setItem('recurring_notes', JSON.stringify(cached));
      } catch {
        // ignore storage errors
      }

      let { error } = isEdit
        ? await supabase.from('recurring_transactions').update(row).eq('id', item.id).eq('user_id', user.id)
        : await supabase.from('recurring_transactions').insert(row);

      if (error && /column.*note/i.test(error.message || '')) {
        const { note: _ignored, ...rowWithoutNote } = row;
        const retry = isEdit
          ? await supabase.from('recurring_transactions').update(rowWithoutNote).eq('id', item.id).eq('user_id', user.id)
          : await supabase.from('recurring_transactions').insert(rowWithoutNote);
        error = retry.error;
      }

      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteRecurringTransaction = async (id) => {
    if (!user) return { success: false };
    try {
      const { error } = await supabase
        .from('recurring_transactions')
        .delete()
        .eq('id', id)
        .eq('user_id', user.id);
      if (error) return { success: false, error: error.message };
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const saveUserSetting = async (key, value) => {
    if (!user) return { success: false, error: 'กรุณาเข้าสู่ระบบ' };
    try {
      const { data: existing } = await supabase
        .from('settings')
        .select('key')
        .eq('user_id', user.id)
        .eq('key', key)
        .maybeSingle();

      const res = existing
        ? await supabase
            .from('settings')
            .update({ value: String(value ?? '') })
            .eq('user_id', user.id)
            .eq('key', key)
        : await supabase
            .from('settings')
            .insert({ user_id: user.id, key, value: String(value ?? '') });

      if (res.error) return { success: false, error: res.error.message };
      setSettings(prev => ({ ...prev, [key]: String(value ?? '') }));
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  return (
    <DataContext.Provider value={{
      transactions, setTransactions,
      categories, setCategories,
      wallets, setWallets,
      savingsGoals, setSavingsGoals,
      recurringTransactions, setRecurringTransactions,
      settings, setSettings,
      loading,
      fetchAllData,
      saveTransaction,
      deleteTransaction,
      deleteTransactions,
      updateCategories,
      deleteCategory,
      updateWallets,
      deleteWallet,
      updateSavingsGoals,
      deleteSavingsGoal,
      saveRecurringTransaction,
      deleteRecurringTransaction,
      transferBetweenWallets,
      saveUserSetting
    }}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => useContext(DataContext);

export default DataContext;
