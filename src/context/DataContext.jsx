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
  const [debts, setDebts] = useState([]);
  const [installments, setInstallments] = useState([]);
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
      setDebts([]);
      setInstallments([]);
      setSettings({ cutoffDay: 1 });
    }
  }, [userId]);

  const fetchAllData = async ({ showLoader = false } = {}) => {
    if (!userId) return;
    if (showLoader) setLoading(true);
    try {
      const [txRes, catRes, walRes, savRes, setRes, recRes, debtRes, instRes] = await Promise.all([
        fetchAllRows(() =>
          supabase
            .from('transactions')
            .select('*')
            .eq('user_id', user.id)
            .order('date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
        ),
        supabase.from('categories').select('*').eq('user_id', user.id),
        supabase.from('wallets').select('*').eq('user_id', user.id),
        supabase.from('savings_goals').select('*').eq('user_id', user.id),
        supabase.from('settings').select('*').eq('user_id', user.id),
        supabase.from('recurring_transactions').select('*').eq('user_id', user.id).order('day_of_month', { ascending: true }),
        supabase.from('debts').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('installments').select('*').eq('user_id', user.id).order('created_at', { ascending: false })
      ]);

      // Load debts (with localStorage fallback if table/columns haven't been migrated yet)
      const debtKey = `jodjang_debts_${user.id}`;
      const debtMetaKey = `jodjang_debt_meta_${user.id}`;
      let localDebtMeta = {};
      try { localDebtMeta = JSON.parse(localStorage.getItem(debtMetaKey) || '{}') || {}; } catch { localDebtMeta = {}; }
      if (debtRes && !debtRes.error && Array.isArray(debtRes.data)) {
        const mappedDebts = debtRes.data.map(d => {
          const meta = localDebtMeta[d.id] || {};
          return {
            id: d.id,
            direction: d.direction,
            personName: d.person_name,
            totalAmount: Number(d.total_amount || 0),
            paidAmount: Number(d.paid_amount || 0),
            dueDate: d.due_date || '',
            walletId: d.wallet_id || '',
            categoryId: d.category_id ?? meta.categoryId ?? '',
            interestMode: d.interest_mode ?? meta.interestMode ?? 'none',
            interestRate: Number(d.interest_rate ?? meta.interestRate ?? 0),
            totalMonths: d.total_months ?? meta.totalMonths ?? null,
            interestPaid: Number(d.interest_paid ?? meta.interestPaid ?? 0),
            initialTxId: d.initial_tx_id ?? meta.initialTxId ?? null,
            payments: Array.isArray(d.payments) ? d.payments : (Array.isArray(meta.payments) ? meta.payments : []),
            note: d.note || '',
            status: d.status || 'open',
            createdAt: d.created_at
          };
        });
        setDebts(mappedDebts);
        try { localStorage.setItem(debtKey, JSON.stringify(mappedDebts)); } catch { /* ignore */ }
      } else {
        try {
          const cached = JSON.parse(localStorage.getItem(debtKey) || '[]');
          if (Array.isArray(cached)) setDebts(cached);
        } catch { setDebts([]); }
      }

      // Load installments (with localStorage fallback if table hasn't been created yet)
      const instKey = `jodjang_installments_${user.id}`;
      const instTxKey = `jodjang_inst_tx_${user.id}`;
      let localInstTx = {};
      try { localInstTx = JSON.parse(localStorage.getItem(instTxKey) || '{}') || {}; } catch { localInstTx = {}; }
      if (instRes && !instRes.error && Array.isArray(instRes.data)) {
        const mappedInst = instRes.data.map(it => ({
          id: it.id,
          name: it.name,
          cardName: it.card_name || '',
          totalAmount: Number(it.total_amount || 0),
          totalMonths: Number(it.total_months || 1),
          paidMonths: Number(it.paid_months || 0),
          monthlyAmount: Number(it.monthly_amount || 0),
          dueDay: Number(it.due_day || 1),
          walletId: it.wallet_id || '',
          categoryId: it.category_id || '',
          note: it.note || '',
          paymentTxIds: Array.isArray(localInstTx[it.id]) ? localInstTx[it.id] : [],
          status: it.status || 'active',
          createdAt: it.created_at
        }));
        setInstallments(mappedInst);
        try { localStorage.setItem(instKey, JSON.stringify(mappedInst)); } catch { /* ignore */ }
      } else {
        try {
          const cached = JSON.parse(localStorage.getItem(instKey) || '[]');
          if (Array.isArray(cached)) setInstallments(cached);
        } catch { setInstallments([]); }
      }

      let loadedTx = (txRes.data || []).map(t => ({
        ...t,
        categoryId: t.category_id,
        walletId: t.wallet_id
      }));

      // Auto-generate any due recurring transactions for the current month
      if (recRes.data && !recRes.error) {
        let localRecNotes = {};
        let localRecDates = {};
        try { localRecNotes = JSON.parse(localStorage.getItem('recurring_notes') || '{}'); } catch { localRecNotes = {}; }
        try { localRecDates = JSON.parse(localStorage.getItem('recurring_dates') || '{}'); } catch { localRecDates = {}; }
        const mappedRec = recRes.data.map(r => ({
          ...r,
          categoryId: r.category_id,
          walletId: r.wallet_id,
          dayOfMonth: r.day_of_month,
          note: r.note ?? localRecNotes[r.id] ?? '',
          startDate: r.start_date ?? localRecDates[r.id]?.startDate ?? '',
          endDate: r.end_date ?? localRecDates[r.id]?.endDate ?? '',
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
          if (todayDay < effectiveDay) return false;
          const txDate = `${currentMonthStr}-${String(effectiveDay).padStart(2, '0')}`;
          if (item.startDate && txDate < item.startDate) return false;
          if (item.endDate && txDate > item.endDate) return false;
          return true;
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

  const reverseLinkedDebtPayments = async (deletedTxIds = []) => {
    const idSet = new Set(deletedTxIds.filter(Boolean));
    if (idSet.size === 0 || !Array.isArray(debts) || debts.length === 0) return;

    for (const d of debts) {
      const payments = Array.isArray(d.payments) ? d.payments : [];
      const removed = payments.filter(p => p.txId && idSet.has(p.txId));
      if (removed.length === 0) continue;

      const principalSub = removed.reduce((s, p) => s + Number(p.principal || 0), 0);
      const interestSub = removed.reduce((s, p) => s + Number(p.interest || 0), 0);
      const nextPaid = Math.max(0, Number(d.paidAmount || 0) - principalSub);
      const nextInterest = Math.max(0, Number(d.interestPaid || 0) - interestSub);
      const nextPayments = payments.filter(p => !(p.txId && idSet.has(p.txId)));
      const updated = {
        ...d,
        paidAmount: nextPaid,
        interestPaid: nextInterest,
        payments: nextPayments,
        status: nextPaid >= Number(d.totalAmount || 0) ? 'settled' : 'open'
      };
      await saveDebt(updated, true);
    }
  };

  const reverseLinkedInstallmentPayments = async (deletedTxIds = []) => {
    const idSet = new Set(deletedTxIds.filter(Boolean));
    if (idSet.size === 0 || !Array.isArray(installments) || installments.length === 0) return;

    const deletedTxObjs = (transactions || []).filter(t => idSet.has(t.id));

    for (const it of installments) {
      const txIds = Array.isArray(it.paymentTxIds) ? it.paymentTxIds : [];
      const matchedById = txIds.filter(tid => idSet.has(tid));

      // Also match older pre-update installment transactions by exact note prefix + amount
      const matchedByNote = matchedById.length === 0
        ? deletedTxObjs.filter(t =>
            t.type === 'expense' &&
            Number(t.amount) === Number(it.monthlyAmount) &&
            String(t.note || '').startsWith(`ผ่อน ${it.name}`) &&
            String(t.note || '').includes('งวดที่ ')
          )
        : [];

      const decrement = matchedById.length + matchedByNote.length;
      if (decrement <= 0) continue;

      const nextPaid = Math.max(0, Number(it.paidMonths || 0) - decrement);
      const updated = {
        ...it,
        paidMonths: nextPaid,
        paymentTxIds: txIds.filter(tid => !idSet.has(tid)),
        status: nextPaid >= Number(it.totalMonths || 1) ? 'completed' : 'active'
      };
      await saveInstallment(updated, true);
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
      await Promise.all([
        reverseLinkedDebtPayments([id]),
        reverseLinkedInstallmentPayments([id])
      ]);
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
      await Promise.all([
        reverseLinkedDebtPayments(ids),
        reverseLinkedInstallmentPayments(ids)
      ]);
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
      const cleanStart = item.startDate || null;
      const cleanEnd = item.endDate || null;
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
        start_date: cleanStart,
        end_date: cleanEnd,
        is_active: item.isActive !== false,
        last_generated_month: item.lastGeneratedMonth || null
      };

      // Cache note & dates locally as fallback if DB columns haven't been migrated yet
      try {
        const cached = JSON.parse(localStorage.getItem('recurring_notes') || '{}');
        cached[item.id] = cleanNote;
        localStorage.setItem('recurring_notes', JSON.stringify(cached));
        const cachedDates = JSON.parse(localStorage.getItem('recurring_dates') || '{}');
        cachedDates[item.id] = { startDate: cleanStart || '', endDate: cleanEnd || '' };
        localStorage.setItem('recurring_dates', JSON.stringify(cachedDates));
      } catch {
        // ignore storage errors
      }

      let { error } = isEdit
        ? await supabase.from('recurring_transactions').update(row).eq('id', item.id).eq('user_id', user.id)
        : await supabase.from('recurring_transactions').insert(row);

      if (error && /column.*(note|start_date|end_date)/i.test(error.message || '')) {
        const { note: _n, start_date: _s, end_date: _e, ...rowMinimal } = row;
        const retry = isEdit
          ? await supabase.from('recurring_transactions').update(rowMinimal).eq('id', item.id).eq('user_id', user.id)
          : await supabase.from('recurring_transactions').insert(rowMinimal);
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

  const saveDebt = async (item, isEdit = false) => {
    if (!user) return { success: false };
    const debtKey = `jodjang_debts_${user.id}`;
    const debtMetaKey = `jodjang_debt_meta_${user.id}`;
    try {
      const baseRow = {
        id: item.id,
        user_id: user.id,
        direction: item.direction,
        person_name: item.personName,
        total_amount: Number(item.totalAmount || 0),
        paid_amount: Number(item.paidAmount || 0),
        due_date: item.dueDate || null,
        wallet_id: item.walletId || null,
        note: item.note || '',
        status: item.status || 'open'
      };
      const extendedRow = {
        ...baseRow,
        category_id: item.categoryId || null,
        interest_mode: item.interestMode || 'none',
        interest_rate: Number(item.interestRate || 0),
        total_months: item.totalMonths ? Number(item.totalMonths) : null,
        interest_paid: Number(item.interestPaid || 0),
        initial_tx_id: item.initialTxId || null,
        payments: Array.isArray(item.payments) ? item.payments : []
      };

      let { error } = isEdit
        ? await supabase.from('debts').update(extendedRow).eq('id', item.id).eq('user_id', user.id)
        : await supabase.from('debts').insert(extendedRow);

      // Graceful fallback if extended loan columns haven't been added to public.debts yet
      if (error && /column|schema cache/i.test(error.message || '')) {
        const retry = isEdit
          ? await supabase.from('debts').update(baseRow).eq('id', item.id).eq('user_id', user.id)
          : await supabase.from('debts').insert(baseRow);
        error = retry.error;
      }

      try {
        const prevMeta = JSON.parse(localStorage.getItem(debtMetaKey) || '{}') || {};
        prevMeta[item.id] = {
          categoryId: item.categoryId || '',
          interestMode: item.interestMode || 'none',
          interestRate: Number(item.interestRate || 0),
          totalMonths: item.totalMonths ? Number(item.totalMonths) : null,
          interestPaid: Number(item.interestPaid || 0),
          initialTxId: item.initialTxId || null,
          payments: Array.isArray(item.payments) ? item.payments : []
        };
        localStorage.setItem(debtMetaKey, JSON.stringify(prevMeta));
      } catch { /* ignore */ }

      setDebts(prev => {
        const next = isEdit ? prev.map(d => (d.id === item.id ? item : d)) : [item, ...prev];
        try { localStorage.setItem(debtKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });

      if (error && !/relation|does not exist|schema cache/i.test(error.message || '')) {
        return { success: false, error: error.message };
      }
      return { success: true, localOnly: Boolean(error) };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteDebt = async (id) => {
    if (!user) return { success: false };
    const debtKey = `jodjang_debts_${user.id}`;
    try {
      const { error } = await supabase.from('debts').delete().eq('id', id).eq('user_id', user.id);
      setDebts(prev => {
        const next = prev.filter(d => d.id !== id);
        try { localStorage.setItem(debtKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
      if (error && !/relation|does not exist|schema cache/i.test(error.message || '')) {
        return { success: false, error: error.message };
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const saveInstallment = async (item, isEdit = false) => {
    if (!user) return { success: false };
    const instKey = `jodjang_installments_${user.id}`;
    const instTxKey = `jodjang_inst_tx_${user.id}`;
    try {
      const row = {
        id: item.id,
        user_id: user.id,
        name: item.name,
        card_name: item.cardName || '',
        total_amount: Number(item.totalAmount || 0),
        total_months: Number(item.totalMonths || 1),
        paid_months: Number(item.paidMonths || 0),
        monthly_amount: Number(item.monthlyAmount || 0),
        due_day: Number(item.dueDay || 1),
        wallet_id: item.walletId || null,
        category_id: item.categoryId || null,
        note: item.note || '',
        status: item.status || 'active'
      };
      const { error } = isEdit
        ? await supabase.from('installments').update(row).eq('id', item.id).eq('user_id', user.id)
        : await supabase.from('installments').insert(row);

      try {
        const prevTxMap = JSON.parse(localStorage.getItem(instTxKey) || '{}') || {};
        prevTxMap[item.id] = Array.isArray(item.paymentTxIds) ? item.paymentTxIds : [];
        localStorage.setItem(instTxKey, JSON.stringify(prevTxMap));
      } catch { /* ignore */ }

      setInstallments(prev => {
        const next = isEdit ? prev.map(it => (it.id === item.id ? item : it)) : [item, ...prev];
        try { localStorage.setItem(instKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });

      if (error && !/relation|does not exist|schema cache/i.test(error.message || '')) {
        return { success: false, error: error.message };
      }
      return { success: true, localOnly: Boolean(error) };
    } catch (error) {
      return { success: false, error: error.message };
    }
  };

  const deleteInstallment = async (id) => {
    if (!user) return { success: false };
    const instKey = `jodjang_installments_${user.id}`;
    try {
      const { error } = await supabase.from('installments').delete().eq('id', id).eq('user_id', user.id);
      setInstallments(prev => {
        const next = prev.filter(it => it.id !== id);
        try { localStorage.setItem(instKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
      if (error && !/relation|does not exist|schema cache/i.test(error.message || '')) {
        return { success: false, error: error.message };
      }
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
      debts, setDebts,
      installments, setInstallments,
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
      saveDebt,
      deleteDebt,
      saveInstallment,
      deleteInstallment,
      transferBetweenWallets,
      saveUserSetting
    }}>
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => useContext(DataContext);

export default DataContext;
