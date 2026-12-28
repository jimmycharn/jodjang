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

const INTEREST_MODES = [
  { id: 'interest_only', label: 'ดอกลอย (รายเดือน)' },
  { id: 'flat', label: 'ผ่อนคงที่ (ต้น+ดอก)' },
  { id: 'reducing', label: 'ลดต้นลดดอก' }
];

const getDaysDiffFromToday = (dueDateStr) => {
  if (!dueDateStr) return null;
  const parts = String(dueDateStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  const due = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((due - today) / (1000 * 60 * 60 * 24));
};

const addMonthsStr = (dateStr, monthsToAdd = 1) => {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetMonth = m - 1 + monthsToAdd;
  const maxDay = new Date(y, targetMonth + 1, 0).getDate();
  const next = new Date(y, targetMonth, Math.min(d, maxDay));
  return toLocalDateString(next);
};

const getNextDueDateStr = (debt) => {
  if (!debt?.dueDate) return '';
  const paidCycles = Array.isArray(debt.payments) ? debt.payments.length : 0;
  return addMonthsStr(debt.dueDate, paidCycles + 1);
};

const computeMonthlyInterest = (debt) => {
  if (!debt || !debt.interestMode || debt.interestMode === 'none') return 0;
  const rate = Number(debt.interestRate || 0);
  if (rate <= 0) return 0;
  const principal = debt.interestMode === 'flat'
    ? Number(debt.totalAmount || 0)
    : Math.max(0, Number(debt.totalAmount || 0) - Number(debt.paidAmount || 0));
  return Math.round((principal * rate) / 100);
};

const computeMonthlyInstallment = (principal, ratePct, months, mode) => {
  const p = Number(principal) || 0;
  const r = (Number(ratePct) || 0) / 100;
  const n = Math.max(1, Number(months) || 1);
  if (p <= 0) return 0;
  if (mode === 'interest_only') return Math.round(p * r);
  if (mode === 'flat') return Math.round((p + p * r * n) / n);
  // reducing balance PMT
  if (r <= 0) return Math.round(p / n);
  const factor = Math.pow(1 + r, n);
  return Math.round((p * r * factor) / (factor - 1));
};

const computeContractTotalInterest = (debt) => {
  if (!debt || !debt.interestMode || debt.interestMode === 'none' || debt.interestMode === 'interest_only') return 0;
  const p = Number(debt.totalAmount || 0);
  const rate = Number(debt.interestRate || 0);
  const months = Number(debt.totalMonths || 0);
  if (p <= 0 || rate <= 0 || months <= 0) return 0;
  if (debt.interestMode === 'flat') {
    return Math.round((p * rate * months) / 100);
  }
  const monthly = computeMonthlyInstallment(p, rate, months, 'reducing');
  return Math.max(0, monthly * months - p);
};

const computeRefinanceInfo = (debt) => {
  if (!debt || debt.status === 'settled') return { eligible: false };
  if (debt.interestMode !== 'flat' && debt.interestMode !== 'reducing') return { eligible: false };
  const totalPrincipal = Number(debt.totalAmount || 0);
  const contractInterest = computeContractTotalInterest(debt);
  if (contractInterest <= 0) return { eligible: false };
  const totalPaidAll = Number(debt.paidAmount || 0) + Number(debt.interestPaid || 0);
  const remainingPayoff = Math.max(0, totalPrincipal + contractInterest - totalPaidAll);
  const cashBackSamePrincipal = Math.max(0, totalPrincipal - remainingPayoff);
  return {
    eligible: totalPaidAll > contractInterest && remainingPayoff > 0,
    totalPrincipal,
    contractInterest,
    totalPaidAll,
    remainingPayoff,
    cashBackSamePrincipal
  };
};

const DebtManager = ({ onClose, showNotification, requestConfirm }) => {
  const {
    debts,
    wallets,
    categories,
    transactions,
    fetchAllData,
    saveDebt,
    deleteDebt,
    saveTransaction,
    deleteTransaction,
    deleteTransactions,
    setTransactions
  } = useData();
  const { theme } = useTheme();
  const { features: pkgFeatures } = usePackage();
  const isLight = theme === 'light';

  const [refreshing, setRefreshing] = useState(false);
  const [filterTab, setFilterTab] = useState('all'); // 'all' | 'overdue' | 'lent' | 'borrowed' | 'settled'
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [direction, setDirection] = useState('lent');
  const [personName, setPersonName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [walletId, setWalletId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [useInterest, setUseInterest] = useState(false);
  const [interestMode, setInterestMode] = useState('interest_only');
  const [interestRate, setInterestRate] = useState('1.25');
  const [totalMonths, setTotalMonths] = useState('');
  const [recordInitialTx, setRecordInitialTx] = useState(true);
  const [saving, setSaving] = useState(false);

  // Payment / Settle modal
  const [payingDebt, setPayingDebt] = useState(null);
  const [payPrincipal, setPayPrincipal] = useState('');
  const [payInterest, setPayInterest] = useState('');
  const [recordTx, setRecordTx] = useState(true);
  const [paySaving, setPaySaving] = useState(false);

  // Payment History modal
  const [historyDebt, setHistoryDebt] = useState(null);

  // Delete Debt modal (with optional delete linked transactions checkbox)
  const [deletingDebt, setDeletingDebt] = useState(null);
  const [alsoDeleteTx, setAlsoDeleteTx] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Refinance ("ทอน") modal
  const [refinancingDebt, setRefinancingDebt] = useState(null);
  const [refinanceNewPrincipal, setRefinanceNewPrincipal] = useState('');
  const [refinanceRecordTx, setRefinanceRecordTx] = useState(true);
  const [refinanceSaving, setRefinanceSaving] = useState(false);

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

  useBackHandler(isModalOpen, () => setIsModalOpen(false));
  useBackHandler(Boolean(payingDebt), () => setPayingDebt(null));
  useBackHandler(Boolean(historyDebt), () => setHistoryDebt(null));
  useBackHandler(Boolean(deletingDebt), () => setDeletingDebt(null));
  useBackHandler(Boolean(refinancingDebt), () => setRefinancingDebt(null));

  const summary = useMemo(() => {
    let lentRemaining = 0;
    let borrowedRemaining = 0;
    let totalInterestEarned = 0;
    let overdueCount = 0;

    for (const d of debts) {
      if (d.direction === 'lent') {
        totalInterestEarned += Number(d.interestPaid || 0);
      }
      if (d.status === 'settled') continue;
      const rem = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
      if (d.direction === 'lent') lentRemaining += rem;
      else borrowedRemaining += rem;

      const diff = getDaysDiffFromToday(getNextDueDateStr(d));
      if (diff !== null && diff < 0) overdueCount++;
    }
    return { lentRemaining, borrowedRemaining, totalInterestEarned, overdueCount };
  }, [debts]);

  const filteredDebts = useMemo(() => {
    return debts.filter(d => {
      if (filterTab === 'settled') return d.status === 'settled';
      if (filterTab === 'overdue') {
        if (d.status === 'settled') return false;
        const diff = getDaysDiffFromToday(getNextDueDateStr(d));
        return diff !== null && diff < 0;
      }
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
      const hasInt = item.interestMode && item.interestMode !== 'none';
      setDirection(dir);
      setPersonName(item.personName || '');
      setTotalAmount(String(item.totalAmount || ''));
      setDueDate(item.dueDate || toLocalDateString(new Date()));
      setWalletId(wal);
      setCategoryId(item.categoryId && scoped.some(c => c.id === item.categoryId) ? item.categoryId : (fallback?.id || ''));
      setNote(item.note || '');
      setUseInterest(Boolean(hasInt));
      setInterestMode(hasInt ? item.interestMode : 'interest_only');
      setInterestRate(hasInt ? String(item.interestRate ?? 1.25) : '1.25');
      setTotalMonths(item.totalMonths ? String(item.totalMonths) : '');
    } else {
      const scoped = filterCategoriesForWallet(categories, primaryWal, 'income');
      const fallback = scoped.find(c => c.name === 'อื่นๆ') || scoped[0];
      setDirection('lent');
      setPersonName('');
      setTotalAmount('');
      setDueDate(toLocalDateString(new Date()));
      setWalletId(primaryWal);
      setCategoryId(fallback?.id || '');
      setNote('');
      setUseInterest(false);
      setInterestMode('interest_only');
      setInterestRate('1.25');
      setTotalMonths('');
      setRecordInitialTx(true);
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
    const parsedMonths = parseInt(totalMonths, 10);
    const savedMonths = Number.isFinite(parsedMonths) && parsedMonths >= 1
      ? parsedMonths
      : (useInterest && interestMode !== 'interest_only' ? 12 : null);

    const initialTxId = !editing && recordInitialTx ? generateId() : (editing?.initialTxId || null);

    const item = {
      id: editing ? editing.id : 'debt_' + generateId(),
      direction,
      personName: personName.trim(),
      totalAmount: amt,
      paidAmount: Math.min(paid, amt),
      dueDate: dueDate || '',
      walletId: walletId || getPrimaryWalletId(wallets) || wallets[0]?.id || '',
      categoryId: categoryId || '',
      interestMode: useInterest ? interestMode : 'none',
      interestRate: useInterest ? Math.max(0, parseFloat(interestRate) || 0) : 0,
      totalMonths: savedMonths,
      interestPaid: editing ? Number(editing.interestPaid || 0) : 0,
      initialTxId,
      payments: editing && Array.isArray(editing.payments) ? editing.payments : [],
      note: note.trim(),
      status: paid >= amt ? 'settled' : 'open',
      createdAt: editing?.createdAt || new Date().toISOString()
    };

    const res = await saveDebt(item, Boolean(editing));
    if (!res?.success) {
      setSaving(false);
      showNotification?.('บันทึกไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }

    // Optionally record initial cash-out (expense when lending) or cash-in (income when borrowing)
    if (!editing && recordInitialTx) {
      const initTxType = direction === 'lent' ? 'expense' : 'income';
      const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
      const targetWal = isWalletLocked(item.walletId, wallets, pkgFeatures) ? primaryWal : item.walletId;
      const scopedCats = filterCategoriesForWallet(categories, targetWal, initTxType);
      const initCat = scopedCats.find(c => /ยืม|กู้/i.test(c.name))
        || scopedCats.find(c => c.name === 'อื่นๆ')
        || scopedCats[0];

      const initTx = {
        id: initialTxId || generateId(),
        date: item.dueDate || toLocalDateString(new Date()),
        type: initTxType,
        amount: amt,
        categoryId: initCat?.id || '',
        walletId: targetWal,
        note: direction === 'lent'
          ? `ให้ยืมเงิน ${item.personName}${item.note ? ` (${item.note})` : ''}`
          : `ยืมเงินจาก ${item.personName}${item.note ? ` (${item.note})` : ''}`
      };

      const txRes = await saveTransaction(initTx, false);
      if (txRes?.success) {
        setTransactions(prev => [initTx, ...prev]);
      }
    }

    setSaving(false);
    showNotification?.(editing ? 'อัปเดตรายการเรียบร้อย' : 'เพิ่มรายการยืม-คืนเรียบร้อย', 'success');
    setIsModalOpen(false);
  };

  const openPayModal = (debt) => {
    const remaining = Math.max(0, Number(debt.totalAmount || 0) - Number(debt.paidAmount || 0));
    const hasInt = debt.interestMode && debt.interestMode !== 'none';
    const months = Number(debt.totalMonths || 0);
    const suggestedInterest = hasInt ? computeMonthlyInterest(debt) : 0;
    const suggestedPrincipal = hasInt && debt.interestMode === 'interest_only'
      ? 0
      : months >= 1
        ? Math.min(remaining, Math.round(Number(debt.totalAmount || 0) / months))
        : remaining;

    setPayingDebt(debt);
    setPayPrincipal(String(suggestedPrincipal));
    setPayInterest(hasInt ? String(suggestedInterest) : '0');
    setRecordTx(true);
  };

  const handleConfirmPayment = async () => {
    if (!payingDebt) return;
    const pAmt = Math.max(0, parseFloat(payPrincipal) || 0);
    const iAmt = Math.max(0, parseFloat(payInterest) || 0);
    const totalReceived = pAmt + iAmt;
    if (totalReceived <= 0) {
      showNotification?.('กรุณาระบุยอดเงินต้นหรือดอกเบี้ยที่ชำระ', 'error');
      return;
    }

    const remaining = Math.max(0, Number(payingDebt.totalAmount || 0) - Number(payingDebt.paidAmount || 0));
    const appliedPrincipal = Math.min(pAmt, remaining);
    const nextPaid = Number(payingDebt.paidAmount || 0) + appliedPrincipal;
    const nextInterestPaid = Number(payingDebt.interestPaid || 0) + iAmt;
    const isSettled = nextPaid >= Number(payingDebt.totalAmount || 0) - 0.001;
    const remainingAfter = Math.max(0, Number(payingDebt.totalAmount || 0) - (isSettled ? Number(payingDebt.totalAmount) : nextPaid));

    const createdTxId = recordTx && totalReceived > 0 ? generateId() : null;

    const paymentEntry = {
      id: 'pay_' + generateId(),
      txId: createdTxId,
      date: toLocalDateString(new Date()),
      principal: appliedPrincipal,
      interest: iAmt,
      remainingPrincipal: remainingAfter
    };

    const updated = {
      ...payingDebt,
      paidAmount: isSettled ? Number(payingDebt.totalAmount) : nextPaid,
      interestPaid: nextInterestPaid,
      payments: [paymentEntry, ...(Array.isArray(payingDebt.payments) ? payingDebt.payments : [])],
      status: isSettled ? 'settled' : 'open'
    };

    setPaySaving(true);
    const res = await saveDebt(updated, true);
    if (!res?.success) {
      setPaySaving(false);
      showNotification?.('อัปเดตไม่สำเร็จ: ' + (res?.error || 'เกิดข้อผิดพลาด'), 'error');
      return;
    }

    // Optionally record real income/expense transaction automatically
    if (recordTx && totalReceived > 0) {
      const txType = payingDebt.direction === 'lent' ? 'income' : 'expense';
      const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
      const rawWal = payingDebt.walletId || primaryWal;
      const targetWal = isWalletLocked(rawWal, wallets, pkgFeatures) ? primaryWal : rawWal;
      const scopedCats = filterCategoriesForWallet(categories, targetWal, txType);
      const chosenCat = scopedCats.find(c => c.id === payingDebt.categoryId)
        || scopedCats.find(c => c.name === 'อื่นๆ')
        || scopedCats[0];

      const breakdownText = iAmt > 0
        ? (appliedPrincipal > 0 ? ` [ต้น ${formatCurrency(appliedPrincipal)} + ดอก ${formatCurrency(iAmt)}]` : ` [ดอกเบี้ย ${formatCurrency(iAmt)}]`)
        : '';

      const newTx = {
        id: createdTxId || generateId(),
        date: toLocalDateString(new Date()),
        type: txType,
        amount: appliedPrincipal + iAmt,
        categoryId: chosenCat?.id || '',
        walletId: targetWal,
        note: payingDebt.direction === 'lent'
          ? `รับชำระจาก ${payingDebt.personName}${breakdownText}${payingDebt.note ? ` (${payingDebt.note})` : ''}`
          : `ชำระคืนให้ ${payingDebt.personName}${breakdownText}${payingDebt.note ? ` (${payingDebt.note})` : ''}`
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
        : `บันทึกยอดชำระ ${formatCurrency(appliedPrincipal + iAmt)} เรียบร้อยแล้ว`,
      'success'
    );
  };

  const handleCopyStatement = async (debt) => {
    const remaining = Math.max(0, Number(debt.totalAmount || 0) - Number(debt.paidAmount || 0));
    const hasInt = debt.interestMode && debt.interestMode !== 'none';
    const monthlyInt = hasInt ? computeMonthlyInterest(debt) : 0;

    const lines = [
      `📋 สรุปยอดคงเหลือ — คุณ${debt.personName}`,
      `เงินต้นเดิม: ${formatCurrency(debt.totalAmount)}`,
      `คืนต้นแล้ว: ${formatCurrency(debt.paidAmount || 0)}`,
      `คงเหลือเงินต้น: ${formatCurrency(remaining)}`
    ];
    if (hasInt) {
      lines.push(`ดอกเบี้ยงวดนี้ (${debt.interestRate}%/เดือน): ${formatCurrency(monthlyInt)}`);
      if (Number(debt.interestPaid || 0) > 0) {
        lines.push(`ดอกเบี้ยที่ชำระแล้วสะสม: ${formatCurrency(debt.interestPaid)}`);
      }
    }
    if (debt.dueDate) {
      lines.push(`วันที่กู้ยืม: ${formatThaiDate(debt.dueDate)}`);
      const nextDue = getNextDueDateStr(debt);
      if (nextDue && debt.status !== 'settled') {
        lines.push(`ครบกำหนดงวดถัดไป: ${formatThaiDate(nextDue)}`);
      }
    }
    if (debt.note) {
      lines.push(`หมายเหตุ: ${debt.note}`);
    }

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      showNotification?.(`คัดลอกสรุปยอดของ "${debt.personName}" พร้อมส่ง LINE แล้ว!`, 'success');
    } catch {
      showNotification?.('ไม่สามารถคัดลอกได้ กรุณาลองใหม่', 'error');
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await fetchAllData?.({ showLoader: false });
      // Also reconcile any payment entries whose linked transaction was deleted
      const txIdSet = new Set((transactions || []).map(t => t.id));
      let reconciled = 0;
      for (const d of debts || []) {
        const payments = Array.isArray(d.payments) ? d.payments : [];
        const orphaned = payments.filter(p => p.txId && !txIdSet.has(p.txId));
        if (orphaned.length === 0) continue;
        const pSub = orphaned.reduce((s, p) => s + Number(p.principal || 0), 0);
        const iSub = orphaned.reduce((s, p) => s + Number(p.interest || 0), 0);
        const nextPaid = Math.max(0, Number(d.paidAmount || 0) - pSub);
        const nextInt = Math.max(0, Number(d.interestPaid || 0) - iSub);
        const updated = {
          ...d,
          paidAmount: nextPaid,
          interestPaid: nextInt,
          payments: payments.filter(p => !(p.txId && !txIdSet.has(p.txId))),
          status: nextPaid >= Number(d.totalAmount || 0) ? 'settled' : 'open'
        };
        await saveDebt(updated, true);
        reconciled++;
      }
      showNotification?.(
        reconciled > 0 ? `รีเฟรชและปรับยอดลูกหนี้ ${reconciled} รายการแล้ว` : 'รีเฟรชข้อมูลลูกหนี้แล้ว',
        'success'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleDeletePaymentEntry = (debt, entry) => {
    requestConfirm?.(
      'ยกเลิกรายการชำระนี้?',
      `คืนยอดต้น ${formatCurrency(entry.principal || 0)}${Number(entry.interest || 0) > 0 ? ` และดอกเบี้ย ${formatCurrency(entry.interest)}` : ''} กลับเข้ายอดค้างชำระ?`,
      async () => {
        const nextPayments = (debt.payments || []).filter(p => p.id !== entry.id);
        const nextPaid = Math.max(0, Number(debt.paidAmount || 0) - Number(entry.principal || 0));
        const nextInterest = Math.max(0, Number(debt.interestPaid || 0) - Number(entry.interest || 0));
        const updated = {
          ...debt,
          paidAmount: nextPaid,
          interestPaid: nextInterest,
          payments: nextPayments,
          status: nextPaid >= Number(debt.totalAmount || 0) ? 'settled' : 'open'
        };
        const res = await saveDebt(updated, true);
        if (res?.success) {
          if (entry.txId) {
            const delRes = await deleteTransaction?.(entry.txId);
            if (delRes?.success) {
              setTransactions(prev => prev.filter(t => t.id !== entry.txId));
            }
          }
          setHistoryDebt(updated);
          showNotification?.('ยกเลิกรายการชำระและคืนยอดเรียบร้อย', 'success');
        }
      }
    );
  };

  const getLinkedTxIds = (item) => {
    if (!item) return [];
    const existingSet = new Set((transactions || []).map(t => t.id));
    const ids = [];
    if (item.initialTxId && existingSet.has(item.initialTxId)) {
      ids.push(item.initialTxId);
    }
    for (const p of (item.payments || [])) {
      if (p.txId && existingSet.has(p.txId) && !ids.includes(p.txId)) {
        ids.push(p.txId);
      }
    }
    return ids;
  };

  const handleDelete = (item) => {
    setDeletingDebt(item);
    setAlsoDeleteTx(false);
  };

  const openRefinanceModal = (debt) => {
    setRefinancingDebt(debt);
    setRefinanceNewPrincipal(String(debt.totalAmount || ''));
    setRefinanceRecordTx(true);
  };

  const handleConfirmRefinance = async () => {
    if (!refinancingDebt || refinanceSaving) return;
    const info = computeRefinanceInfo(refinancingDebt);
    const newPrincipal = parseFloat(refinanceNewPrincipal) || 0;
    if (newPrincipal <= 0) {
      showNotification?.('กรุณาระบุวงเงินต้นสัญญาใหม่ให้ถูกต้อง', 'error');
      return;
    }
    const cashOut = newPrincipal - info.remainingPayoff;
    if (cashOut <= 0) {
      showNotification?.('วงเงินสัญญาใหม่ต้องมากกว่ายอดปิดสัญญาเก่า', 'error');
      return;
    }

    setRefinanceSaving(true);
    try {
      const todayStr = toLocalDateString(new Date());
      const oldRemainingPrincipal = Math.max(0, Number(refinancingDebt.totalAmount || 0) - Number(refinancingDebt.paidAmount || 0));
      const oldRemainingInterest = Math.max(0, info.contractInterest - Number(refinancingDebt.interestPaid || 0));

      // 1. Settle old contract
      const settleEntry = {
        id: 'pay_' + generateId(),
        txId: null,
        date: todayStr,
        principal: oldRemainingPrincipal,
        interest: oldRemainingInterest,
        remainingPrincipal: 0,
        note: 'ปิดยอด (ทอนสัญญาใหม่)'
      };
      const settledOld = {
        ...refinancingDebt,
        paidAmount: Number(refinancingDebt.totalAmount || 0),
        interestPaid: Math.max(Number(refinancingDebt.interestPaid || 0), info.contractInterest),
        payments: [settleEntry, ...(Array.isArray(refinancingDebt.payments) ? refinancingDebt.payments : [])],
        status: 'settled'
      };
      const oldRes = await saveDebt(settledOld, true);
      if (!oldRes?.success) {
        showNotification?.('ปิดสัญญาเก่าไม่สำเร็จ: ' + (oldRes?.error || ''), 'error');
        return;
      }

      // 2. Open new contract starting fresh today
      const newTxId = refinanceRecordTx ? generateId() : null;
      const cleanOldNote = String(refinancingDebt.note || '').replace(/\s*\(ทอนสัญญา\)\s*$/g, '').trim();
      const newDebt = {
        id: 'debt_' + generateId(),
        direction: refinancingDebt.direction,
        personName: refinancingDebt.personName,
        totalAmount: newPrincipal,
        paidAmount: 0,
        dueDate: todayStr,
        walletId: refinancingDebt.walletId || getPrimaryWalletId(wallets) || wallets[0]?.id || '',
        categoryId: refinancingDebt.categoryId || '',
        interestMode: refinancingDebt.interestMode,
        interestRate: Number(refinancingDebt.interestRate || 0),
        totalMonths: refinancingDebt.totalMonths ? Number(refinancingDebt.totalMonths) : null,
        interestPaid: 0,
        initialTxId: newTxId,
        payments: [],
        note: cleanOldNote ? `${cleanOldNote} (ทอนสัญญา)` : 'ทอนสัญญา',
        status: 'open',
        createdAt: new Date().toISOString()
      };
      const newRes = await saveDebt(newDebt, false);
      if (!newRes?.success) {
        showNotification?.('สร้างสัญญาใหม่ไม่สำเร็จ: ' + (newRes?.error || ''), 'error');
        return;
      }

      // 3. Record actual net cash-out / cash-in ("เงินทอน") into wallet
      if (refinanceRecordTx) {
        const txType = refinancingDebt.direction === 'lent' ? 'expense' : 'income';
        const primaryWal = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
        const targetWal = isWalletLocked(newDebt.walletId, wallets, pkgFeatures) ? primaryWal : newDebt.walletId;
        const scopedCats = filterCategoriesForWallet(categories, targetWal, txType);
        const txCat = scopedCats.find(c => /ยืม|กู้/i.test(c.name))
          || scopedCats.find(c => c.name === 'อื่นๆ')
          || scopedCats[0];

        const topUpTx = {
          id: newTxId || generateId(),
          date: todayStr,
          type: txType,
          amount: cashOut,
          categoryId: txCat?.id || '',
          walletId: targetWal,
          note: refinancingDebt.direction === 'lent'
            ? `ทอนเงินกู้ ${refinancingDebt.personName} (เปิดสัญญาใหม่ ${formatCurrency(newPrincipal)})`
            : `รับเงินทอนกู้จาก ${refinancingDebt.personName} (สัญญาใหม่ ${formatCurrency(newPrincipal)})`
        };

        const txRes = await saveTransaction(topUpTx, false);
        if (txRes?.success) {
          setTransactions(prev => [topUpTx, ...prev]);
        }
      }

      setRefinancingDebt(null);
      showNotification?.(
        `ทอนสัญญา "${refinancingDebt.personName}" สำเร็จ! เงินทอนสุทธิ ${formatCurrency(cashOut)}`,
        'success'
      );
    } finally {
      setRefinanceSaving(false);
    }
  };

  const handleConfirmDeleteDebt = async () => {
    if (!deletingDebt || deleteBusy) return;
    setDeleteBusy(true);
    try {
      const linkedIds = alsoDeleteTx ? getLinkedTxIds(deletingDebt) : [];
      await deleteDebt(deletingDebt.id);
      if (linkedIds.length > 0) {
        const txRes = await deleteTransactions?.(linkedIds);
        if (txRes?.success) {
          const idSet = new Set(linkedIds);
          setTransactions(prev => prev.filter(t => !idSet.has(t.id)));
        }
      }
      showNotification?.(
        linkedIds.length > 0
          ? `ลบการ์ดและรายการในกระเป๋า ${linkedIds.length} รายการเรียบร้อย`
          : 'ลบการ์ดเรียบร้อย (เก็บประวัติในกระเป๋าไว้)',
        'success'
      );
      setDeletingDebt(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  const parsedPreviewMonths = parseInt(totalMonths, 10);
  const previewMonthly = useInterest
    ? computeMonthlyInstallment(totalAmount, interestRate, parsedPreviewMonths || 12, interestMode)
    : (Number(totalAmount) > 0 && parsedPreviewMonths >= 1
        ? Math.round(Number(totalAmount) / parsedPreviewMonths)
        : 0);

  return (
    <div className="fixed inset-0 z-[100] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between px-3 sm:px-4 py-4 border-b border-white/10">
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-white">
          <Icons.X size={22} />
        </button>
        <h3 className="text-lg font-black text-white">กู้-ยืม / บริหารหนี้</h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={refreshing}
            onClick={handleRefresh}
            className="p-2 text-gray-400 hover:text-gold-primary hover:bg-gold-primary/10 rounded-xl transition-colors disabled:opacity-50"
            aria-label="รีเฟรชข้อมูล"
            title="รีเฟรชข้อมูล"
          >
            <Icons.RefreshCw size={20} className={refreshing ? 'animate-spin text-gold-primary' : ''} />
          </button>
          <button
            onClick={() => openEditor(null)}
            className="p-2 text-gold-primary hover:bg-gold-primary/10 rounded-xl transition-colors"
            aria-label="เพิ่มรายการยืม-คืน"
          >
            <Icons.PlusCircle size={24} />
          </button>
        </div>
      </div>

      {/* Summary Banner */}
      <div className="px-2.5 sm:px-4 pt-3 space-y-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-green-500/10 border-green-500/20'}`}>
            <div className={`text-xs font-bold ${isLight ? 'text-emerald-800' : 'text-green-400'}`}>ลูกหนี้ค้างเรา (ต้น)</div>
            <div className={`text-lg font-black mt-0.5 ${isLight ? 'text-emerald-700' : 'text-green-400'}`}>
              {formatCurrency(summary.lentRemaining)}
            </div>
          </div>
          <div className={`p-3.5 rounded-2xl border ${isLight ? 'bg-red-50 border-red-200' : 'bg-red-500/10 border-red-500/20'}`}>
            <div className={`text-xs font-bold ${isLight ? 'text-red-800' : 'text-red-400'}`}>เราค้างคนอื่น</div>
            <div className={`text-lg font-black mt-0.5 ${isLight ? 'text-red-700' : 'text-red-400'}`}>
              {formatCurrency(summary.borrowedRemaining)}
            </div>
          </div>
        </div>

        {(summary.totalInterestEarned > 0 || summary.overdueCount > 0) && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs">
            <span className="font-bold text-gray-400">
              ดอกเบี้ยรับสะสม:{' '}
              <span className="font-black gold-text">{formatCurrency(summary.totalInterestEarned)}</span>
            </span>
            {summary.overdueCount > 0 && (
              <button
                type="button"
                onClick={() => setFilterTab('overdue')}
                className="px-2.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30 text-[0.6875rem] font-black"
              >
                เลยกำหนด {summary.overdueCount} ราย
              </button>
            )}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex gap-1 bg-white/5 p-1 rounded-2xl border border-white/10 overflow-x-auto hide-scroll">
          {[
            { id: 'all', label: 'ค้างอยู่' },
            ...(summary.overdueCount > 0 ? [{ id: 'overdue', label: `เลยกำหนด (${summary.overdueCount})` }] : []),
            { id: 'lent', label: 'ให้ยืม' },
            { id: 'borrowed', label: 'ยืมเขา' },
            { id: 'settled', label: 'คืนครบ' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterTab(tab.id)}
              className={`flex-1 py-2 px-2 rounded-xl text-xs font-black whitespace-nowrap transition-all ${
                filterTab === tab.id ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3 space-y-3 pb-10">
        {filteredDebts.length === 0 ? (
          <div className="glass-dark p-8 rounded-2xl border border-white/10 text-center space-y-3 mt-2">
            <div className="w-12 h-12 rounded-2xl bg-gold-primary/15 text-gold-primary flex items-center justify-center mx-auto">
              <Icons.Users size={24} />
            </div>
            <div className="text-sm font-black text-white">ไม่มีรายการในหมวดนี้</div>
            <p className="text-xs text-gray-500 font-bold leading-relaxed">
              บันทึกรายการให้ยืม ยืมเงิน หรือบริหารลูกหนี้พร้อมคิดดอกเบี้ยและประวัติการรับชำระ
            </p>
            <button
              type="button"
              onClick={() => openEditor(null)}
              className="px-5 py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all"
            >
              + เพิ่มรายการกู้-ยืม
            </button>
          </div>
        ) : (
          filteredDebts.map(item => {
            const total = Number(item.totalAmount || 0);
            const paid = Number(item.paidAmount || 0);
            const remaining = Math.max(0, total - paid);
            const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
            const isLent = item.direction === 'lent';
            const isSettled = item.status === 'settled' || remaining <= 0;
            const hasInt = item.interestMode && item.interestMode !== 'none';
            const monthlyInt = hasInt ? computeMonthlyInterest(item) : 0;
            const nextDueStr = !isSettled ? getNextDueDateStr(item) : '';
            const diffDays = !isSettled ? getDaysDiffFromToday(nextDueStr) : null;
            const paymentCount = Array.isArray(item.payments) ? item.payments.length : 0;

            return (
              <div
                key={item.id}
                className={`glass-dark p-3.5 sm:p-4 rounded-2xl border space-y-2.5 ${
                  diffDays !== null && diffDays < 0
                    ? 'border-red-500/40'
                    : 'border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => openEditor(item)}>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${
                          isLent
                            ? (isLight ? 'bg-emerald-100 text-emerald-800' : 'bg-green-500/15 text-green-400')
                            : (isLight ? 'bg-red-100 text-red-700' : 'bg-red-500/15 text-red-400')
                        }`}
                      >
                        {isLent ? 'ให้ยืม' : 'ยืมเขา'}
                      </span>
                      {hasInt && (
                        <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${
                          isLight ? 'bg-amber-100 text-amber-800' : 'bg-gold-primary/15 text-gold-primary'
                        }`}>
                          ดอก {item.interestRate}%/ด.
                        </span>
                      )}
                      {diffDays !== null && diffDays < 0 && (
                        <span className="px-2 py-0.5 rounded-lg text-[0.6875rem] font-black bg-red-500 text-white">
                          เลยกำหนด {Math.abs(diffDays)} วัน
                        </span>
                      )}
                      {diffDays === 0 && (
                        <span className="px-2 py-0.5 rounded-lg text-[0.6875rem] font-black bg-amber-500 text-black">
                          ครบกำหนดวันนี้
                        </span>
                      )}
                      {diffDays !== null && diffDays > 0 && diffDays <= 3 && (
                        <span className={`px-2 py-0.5 rounded-lg text-[0.6875rem] font-black ${
                          isLight ? 'bg-amber-100 text-amber-800' : 'bg-amber-500/20 text-amber-300'
                        }`}>
                          อีก {diffDays} วัน
                        </span>
                      )}
                    </div>
                    <div className="text-base font-black text-white mt-1 leading-snug">{item.personName}</div>
                    <div className="text-xs text-gray-500 font-bold mt-0.5 space-y-0.5">
                      {item.dueDate && <div>วันที่กู้ยืม: {formatThaiDate(item.dueDate)}</div>}
                      {!isSettled && Number(item.totalMonths) > 1 && (!hasInt || item.interestMode !== 'interest_only') && (
                        <div className="gold-text">
                          แบ่ง {item.totalMonths} งวด (~{formatCurrency(
                            hasInt
                              ? computeMonthlyInstallment(total, item.interestRate, item.totalMonths, item.interestMode)
                              : Math.round(total / Number(item.totalMonths))
                          )}/งวด)
                        </div>
                      )}
                      {hasInt && !isSettled && item.interestMode === 'interest_only' && (
                        <div className="gold-text">ดอกเบี้ยงวดนี้ ~{formatCurrency(monthlyInt)}</div>
                      )}
                      {item.note && <div className="break-words">{item.note}</div>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className={`text-base font-black ${isLent ? 'text-green-500' : 'text-red-500'}`}>
                      {isSettled ? 'คืนครบแล้ว' : formatCurrency(remaining)}
                    </div>
                    {paid > 0 && !isSettled && (
                      <div className="text-[0.6875rem] text-gray-500 font-bold">
                        คืนต้น {formatCurrency(paid)} / {formatCurrency(total)}
                      </div>
                    )}
                    {Number(item.interestPaid || 0) > 0 && (
                      <div className="text-[0.6875rem] gold-text font-bold">
                        ดอกสะสม {formatCurrency(item.interestPaid)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Progress Bar */}
                {paid > 0 && (
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${isLent ? 'bg-green-500' : 'bg-gold-primary'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center gap-1.5 pt-1">
                  {!isSettled && (
                    <button
                      type="button"
                      onClick={() => openPayModal(item)}
                      className="flex-1 py-2.5 gold-bg text-black rounded-xl text-xs font-black active:scale-95 transition-all"
                    >
                      {isLent ? 'บันทึกรับชำระ' : 'บันทึกจ่ายคืน'}
                    </button>
                  )}
                  {!isSettled && computeRefinanceInfo(item).eligible && (
                    <button
                      type="button"
                      onClick={() => openRefinanceModal(item)}
                      title="ปิดยอดเก่าและเปิดสัญญาใหม่ (รับเงินทอน)"
                      className={`px-3 py-2.5 rounded-xl text-xs font-black border active:scale-95 transition-all shrink-0 ${
                        isLight
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                          : 'bg-green-500/15 text-green-400 border-green-500/35 hover:bg-green-500/25'
                      }`}
                    >
                      ทอน
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setHistoryDebt(item)}
                    title="ประวัติการชำระ"
                    className="px-2.5 py-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-300 hover:text-white text-xs font-black flex items-center gap-1 shrink-0"
                  >
                    <Icons.Clock size={14} />
                    {paymentCount > 0 && <span>{paymentCount}</span>}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyStatement(item)}
                    title="คัดลอกสรุปยอดส่ง LINE"
                    className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-gold-primary hover:bg-gold-primary/10 shrink-0"
                  >
                    <Icons.Copy size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(item)}
                    className="p-2.5 rounded-xl bg-white/5 border border-white/10 text-gray-400 hover:text-red-400 transition-colors shrink-0"
                    aria-label="ลบรายการ"
                  >
                    <Icons.Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setIsModalOpen(false)}
        >
          <div
            className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3.5 max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-black text-white">
                {editing ? 'แก้ไขรายการกู้-ยืม' : 'เพิ่มรายการกู้-ยืม'}
              </h4>
              <button onClick={() => setIsModalOpen(false)} className="text-gray-400 hover:text-white">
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
                <label className="text-xs font-black text-gray-500 ml-1">เงินต้น (฿)</label>
                <input
                  type="number"
                  value={totalAmount}
                  onChange={e => setTotalAmount(e.target.value)}
                  placeholder="0"
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">วันที่กู้ยืม</label>
                <ThaiDateInput
                  value={dueDate}
                  onChange={setDueDate}
                  className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">จำนวนงวด (ไม่บังคับ)</label>
                <input
                  type="number"
                  min="1"
                  value={totalMonths}
                  onChange={e => setTotalMonths(e.target.value)}
                  placeholder="เช่น 10 งวด"
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-sm outline-none focus:border-gold-primary/40"
                />
              </div>
              <div className="flex flex-col justify-end">
                {previewMonthly > 0 && !useInterest ? (
                  <div className="p-3 rounded-xl bg-gold-primary/10 border border-gold-primary/25 text-center">
                    <div className="text-[0.625rem] text-gray-400 font-bold">จ่ายต่องวด</div>
                    <div className="text-xs font-black gold-text mt-0.5">{formatCurrency(previewMonthly)}</div>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/5 text-center text-[0.6875rem] text-gray-500 font-bold">
                    {useInterest ? 'คำนวณพร้อมดอกเบี้ยด้านล่าง' : 'ไม่ระบุ = คืนเต็มยอด'}
                  </div>
                )}
              </div>
            </div>

            {/* Optional Interest Mode Toggle */}
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-xs font-black text-white">คิดดอกเบี้ย</span>
                <input
                  type="checkbox"
                  checked={useInterest}
                  onChange={e => setUseInterest(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37]"
                />
              </label>

              {useInterest && (
                <div className="space-y-2.5 pt-2 border-t border-white/10">
                  <div className="grid grid-cols-3 gap-1">
                    {INTEREST_MODES.map(m => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setInterestMode(m.id)}
                        className={`py-1.5 px-1 rounded-lg text-[0.6875rem] font-black border transition-all ${
                          interestMode === m.id
                            ? 'gold-bg text-black border-gold-primary'
                            : 'bg-black/20 text-gray-400 border-white/10'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="text-[0.6875rem] font-bold text-gray-400">ดอกเบี้ย (% ต่อเดือน)</label>
                    <input
                      type="number"
                      step="0.05"
                      min="0"
                      value={interestRate}
                      onChange={e => setInterestRate(e.target.value)}
                      className="w-full mt-1 p-2.5 bg-black/25 border border-white/10 rounded-xl text-white font-black text-xs outline-none"
                    />
                  </div>

                  {previewMonthly > 0 && (
                    <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-gold-primary/10 border border-gold-primary/25 text-xs">
                      <span className="text-gray-300 font-bold">
                        {interestMode === 'interest_only' ? 'ดอกเบี้ยต่อเดือน' : 'ยอดชำระต่องวดโดยประมาณ'}
                      </span>
                      <span className="font-black gold-text">{formatCurrency(previewMonthly)}</span>
                    </div>
                  )}

                  <p className="text-[0.625rem] text-gray-500 font-bold leading-snug">
                    * เครื่องมือช่วยจดบันทึกส่วนบุคคล (อัตราดอกเบี้ยตามกฎหมายไม่เกิน 15% ต่อปี หรือ 1.25%/เดือน)
                  </p>
                </div>
              )}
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
                placeholder="เช่น ค่าหารหมูกระทะ, สัญญาเลขที่..."
                className="w-full mt-1 p-3.5 bg-white/5 border border-white/10 rounded-xl text-white font-bold text-sm outline-none focus:border-gold-primary/40"
              />
            </div>

            {!editing && (
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recordInitialTx}
                  onChange={e => setRecordInitialTx(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#D4AF37] shrink-0"
                />
                <span className="text-xs font-bold text-gray-300 leading-snug">
                  {direction === 'lent'
                    ? `บันทึกรายจ่าย ${totalAmount ? formatCurrency(Number(totalAmount)) : ''} ออกจากกระเป๋าเงินนี้ด้วย`
                    : `บันทึกรายรับ ${totalAmount ? formatCurrency(Number(totalAmount)) : ''} เข้ากระเป๋าเงินนี้ด้วย`}
                  <span className="block text-[0.6875rem] text-gray-500 font-bold mt-0.5">
                    (เอาติ๊กออกได้หากเป็นการจดหนี้เก่าที่หักเงินไปแล้ว)
                  </span>
                </span>
              </label>
            )}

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

      {/* Repayment Modal (Principal + Interest split) */}
      {payingDebt && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setPayingDebt(null)}
        >
          <div
            className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3.5"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-black text-white">
                {payingDebt.direction === 'lent' ? 'บันทึกรับชำระ' : 'บันทึกจ่ายคืน'}
              </h4>
              <button onClick={() => setPayingDebt(null)} className="text-gray-400 hover:text-white">
                <Icons.X size={20} />
              </button>
            </div>

            <div className="text-xs text-gray-400 font-bold">
              {payingDebt.personName} • เงินต้นคงเหลือ{' '}
              <span className="text-white font-black">
                {formatCurrency(Math.max(0, Number(payingDebt.totalAmount) - Number(payingDebt.paidAmount || 0)))}
              </span>
            </div>

            <div className={`grid gap-2.5 ${payingDebt.interestMode && payingDebt.interestMode !== 'none' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div>
                <label className="text-xs font-black text-gray-500 ml-1">ตัดเงินต้น (฿)</label>
                <input
                  type="number"
                  min="0"
                  value={payPrincipal}
                  onChange={e => setPayPrincipal(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-base outline-none focus:border-gold-primary/40"
                />
              </div>
              {payingDebt.interestMode && payingDebt.interestMode !== 'none' && (
                <div>
                  <label className="text-xs font-black text-gray-500 ml-1">ดอกเบี้ย (฿)</label>
                  <input
                    type="number"
                    min="0"
                    value={payInterest}
                    onChange={e => setPayInterest(e.target.value)}
                    className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl gold-text font-black text-base outline-none focus:border-gold-primary/40"
                  />
                </div>
              )}
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
              <input
                type="checkbox"
                checked={recordTx}
                onChange={e => setRecordTx(e.target.checked)}
                className="w-4 h-4 accent-[#D4AF37]"
              />
              <span className="text-xs font-bold text-gray-300 leading-snug">
                บันทึกรายการ{payingDebt.direction === 'lent' ? 'รายรับ' : 'รายจ่าย'}รวม{' '}
                <span className="gold-text font-black">
                  {formatCurrency((parseFloat(payPrincipal) || 0) + (parseFloat(payInterest) || 0))}
                </span>{' '}
                ลงกระเป๋าอัตโนมัติ
              </span>
            </label>

            <button
              disabled={paySaving}
              onClick={handleConfirmPayment}
              className="w-full py-3.5 gold-bg text-black font-black rounded-xl text-sm active:scale-95 transition-all disabled:opacity-50"
            >
              {paySaving ? 'กำลังบันทึก...' : 'ยืนยันการบันทึก'}
            </button>
          </div>
        </div>
      )}

      {/* Payment Ledger History Modal */}
      {historyDebt && (
        <div
          className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
          onClick={() => setHistoryDebt(null)}
        >
          <div
            className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3 max-h-[80vh] flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-black text-white">ประวัติการชำระ — {historyDebt.personName}</h4>
                <p className="text-xs text-gray-500 font-bold">
                  ต้นคืนแล้ว {formatCurrency(historyDebt.paidAmount || 0)} • ดอกสะสม {formatCurrency(historyDebt.interestPaid || 0)}
                </p>
              </div>
              <button onClick={() => setHistoryDebt(null)} className="text-gray-400 hover:text-white">
                <Icons.X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {(!historyDebt.payments || historyDebt.payments.length === 0) ? (
                <div className="text-center py-6 text-xs text-gray-500 font-bold">
                  ยังไม่มีประวัติการชำระ
                </div>
              ) : (
                historyDebt.payments.map((p, idx) => (
                  <div key={p.id || idx} className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-black text-white">{formatThaiDate(p.date)}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-green-500">
                          +{formatCurrency((Number(p.principal) || 0) + (Number(p.interest) || 0))}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeletePaymentEntry(historyDebt, p)}
                          className="p-1 text-gray-500 hover:text-red-400"
                          title="ยกเลิกรายการชำระนี้"
                        >
                          <Icons.Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[0.6875rem] text-gray-400 font-bold">
                      <span>
                        ต้น {formatCurrency(p.principal || 0)}
                        {Number(p.interest || 0) > 0 ? ` • ดอก ${formatCurrency(p.interest)}` : ''}
                      </span>
                      <span>คงเหลือ {formatCurrency(p.remainingPrincipal || 0)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Refinance ("ทอน") Modal */}
      {refinancingDebt && (() => {
        const info = computeRefinanceInfo(refinancingDebt);
        const newP = parseFloat(refinanceNewPrincipal) || 0;
        const cashOut = Math.max(0, newP - info.remainingPayoff);
        const newMonthly = computeMonthlyInstallment(
          newP,
          refinancingDebt.interestRate,
          refinancingDebt.totalMonths || 12,
          refinancingDebt.interestMode
        );
        return (
          <div
            className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
            onClick={() => !refinanceSaving && setRefinancingDebt(null)}
          >
            <div
              className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-3.5 max-h-[90vh] overflow-y-auto"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-base font-black text-white">ทอนสัญญา — {refinancingDebt.personName}</h4>
                  <p className="text-xs text-gray-500 font-bold">ปิดสัญญาเก่า + เปิดสัญญาใหม่ทันที</p>
                </div>
                <button onClick={() => setRefinancingDebt(null)} className="text-gray-400 hover:text-white">
                  <Icons.X size={20} />
                </button>
              </div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-gray-400 font-bold">ยอดรวมสัญญาเก่า (ต้น + ดอก)</span>
                  <span className="font-black text-white">{formatCurrency(info.totalPrincipal + info.contractInterest)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-400 font-bold">ชำระมาแล้วทั้งหมด</span>
                  <span className="font-black text-green-500">-{formatCurrency(info.totalPaidAll)}</span>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-white/10">
                  <span className="text-gray-300 font-bold">หักกลบปิดสัญญาเก่า</span>
                  <span className="font-black text-red-400">{formatCurrency(info.remainingPayoff)}</span>
                </div>
              </div>

              <div>
                <label className="text-xs font-black text-gray-500 ml-1">วงเงินต้นสัญญาใหม่ (฿)</label>
                <input
                  type="number"
                  min="1"
                  value={refinanceNewPrincipal}
                  onChange={e => setRefinanceNewPrincipal(e.target.value)}
                  className="w-full mt-1 p-3 bg-white/5 border border-white/10 rounded-xl text-white font-black text-base outline-none focus:border-gold-primary/40"
                />
              </div>

              <div className={`p-3.5 rounded-2xl border text-center space-y-1 ${
                isLight ? 'bg-emerald-50 border-emerald-200' : 'bg-green-500/10 border-green-500/30'
              }`}>
                <div className={`text-xs font-bold ${isLight ? 'text-emerald-800' : 'text-green-400'}`}>
                  {refinancingDebt.direction === 'lent' ? 'เงินสดที่ต้องจ่ายทอนให้ลูกหนี้จริง' : 'เงินสดที่จะได้รับทอนเข้ามือจริง'}
                </div>
                <div className={`text-2xl font-black ${isLight ? 'text-emerald-700' : 'text-green-400'}`}>
                  {formatCurrency(cashOut)}
                </div>
                {newMonthly > 0 && (
                  <div className="text-[0.6875rem] text-gray-500 font-bold">
                    สัญญาใหม่: ผ่อน {refinancingDebt.totalMonths} งวด (~{formatCurrency(newMonthly)}/งวด)
                  </div>
                )}
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
                <input
                  type="checkbox"
                  checked={refinanceRecordTx}
                  onChange={e => setRefinanceRecordTx(e.target.checked)}
                  className="w-4 h-4 mt-0.5 accent-[#D4AF37] shrink-0"
                />
                <span className="text-xs font-bold text-gray-300 leading-snug">
                  บันทึก{refinancingDebt.direction === 'lent' ? 'รายจ่ายเงินทอน' : 'รายรับเงินทอน'}{' '}
                  <span className="gold-text font-black">{formatCurrency(cashOut)}</span> ลงกระเป๋าเงินอัตโนมัติ
                </span>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={refinanceSaving}
                  onClick={() => setRefinancingDebt(null)}
                  className="py-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-gray-300 hover:text-white"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={refinanceSaving || cashOut <= 0}
                  onClick={handleConfirmRefinance}
                  className="py-3 rounded-xl gold-bg text-black text-xs font-black active:scale-95 transition-all disabled:opacity-50"
                >
                  {refinanceSaving ? 'กำลังดำเนินการ...' : 'ยืนยันทอนสัญญา'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Debt Confirmation Modal */}
      {deletingDebt && (() => {
        const linkedIds = getLinkedTxIds(deletingDebt);
        return (
          <div
            className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
            onClick={() => !deleteBusy && setDeletingDebt(null)}
          >
            <div
              className="glass-dark w-full max-w-sm rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 animate-scale-in space-y-4"
              onClick={e => e.stopPropagation()}
            >
              <div className="space-y-1">
                <h4 className="text-base font-black text-white">ลบการ์ดลูกหนี้?</h4>
                <p className="text-xs text-gray-400 font-bold leading-relaxed">
                  ยืนยันลบรายการของ <span className="text-white font-black">"{deletingDebt.personName}"</span>
                </p>
              </div>

              {linkedIds.length > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-red-500/10 border border-red-500/25 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoDeleteTx}
                    onChange={e => setAlsoDeleteTx(e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-red-500 shrink-0"
                  />
                  <span className="text-xs font-bold text-red-400 leading-snug">
                    ลบรายการรับ-จ่ายในกระเป๋าเงินที่เกี่ยวข้องออกด้วย ({linkedIds.length} รายการ)
                    <span className="block text-[0.6875rem] text-gray-400 font-bold mt-0.5">
                      หากไม่ติ๊ก จะลบเฉพาะการ์ดนี้และเก็บประวัติรับ-จ่ายจริงไว้
                    </span>
                  </span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={() => setDeletingDebt(null)}
                  className="py-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-gray-300 hover:text-white"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={deleteBusy}
                  onClick={handleConfirmDeleteDebt}
                  className="py-3 rounded-xl bg-red-500 text-white text-xs font-black active:scale-95 transition-all disabled:opacity-50"
                >
                  {deleteBusy ? 'กำลังลบ...' : 'ยืนยันลบ'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default DebtManager;
