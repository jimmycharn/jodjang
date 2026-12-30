import { isTransferTx, toLocalDateString } from './utils';

/**
 * Computes zero-cost, real-time financial insights & end-of-month cashflow forecast
 * from the user's transactions, categories, and recurring transactions.
 */
export function computeFinancialInsights({
  transactions = [],
  categories = [],
  recurringTransactions = [],
  debts = [],
  activeWalletId = 'all',
  selMonth
}) {
  if (!selMonth?.startDate || !selMonth?.endDate) return null;

  const matchesWallet = (t) =>
    activeWalletId === 'all' ? !isTransferTx(t) : t.walletId === activeWalletId;

  const scopedTx = transactions.filter(matchesWallet);

  const curTx = scopedTx.filter(t => t.date >= selMonth.startDate && t.date <= selMonth.endDate);
  const curExpense = curTx.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const curIncome = curTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
  const curNet = curIncome - curExpense;

  // Previous month range
  const [yStr, mStr] = selMonth.startDate.split('-');
  const selYear = parseInt(yStr, 10);
  const selMonthIdx = parseInt(mStr, 10) - 1;
  const prevStart = toLocalDateString(new Date(selYear, selMonthIdx - 1, 1));
  const prevEnd = toLocalDateString(new Date(selYear, selMonthIdx, 0));

  const prevTx = scopedTx.filter(t => t.date >= prevStart && t.date <= prevEnd);
  const prevExpense = prevTx.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
  const prevIncome = prevTx.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);

  // Month-over-month expense change %
  const expenseChangePct = prevExpense > 0
    ? Math.round(((curExpense - prevExpense) / prevExpense) * 100)
    : null;

  // Savings rate %
  const savingsRate = curIncome > 0
    ? Math.round(((curIncome - curExpense) / curIncome) * 100)
    : null;

  // Cashflow forecast (meaningful when viewing current month)
  const today = new Date();
  const isCurrentMonth = today.getFullYear() === selYear && today.getMonth() === selMonthIdx;
  const daysInMonth = new Date(selYear, selMonthIdx + 1, 0).getDate();
  const elapsedDays = isCurrentMonth ? Math.max(1, today.getDate()) : daysInMonth;
  const remainingDays = Math.max(0, daysInMonth - elapsedDays);
  const currentMonthKey = `${selYear}-${String(selMonthIdx + 1).padStart(2, '0')}`;

  let upcomingRecurringExpense = 0;
  let upcomingRecurringIncome = 0;
  const upcomingBills = [];
  if (isCurrentMonth && remainingDays >= 0) {
    for (const r of recurringTransactions) {
      if (!r.isActive) continue;
      if (activeWalletId !== 'all' && r.walletId !== activeWalletId) continue;
      if (r.lastGeneratedMonth === currentMonthKey) continue;
      const effDay = Math.min(Number(r.dayOfMonth) || 1, daysInMonth);
      const scheduledDate = `${currentMonthKey}-${String(effDay).padStart(2, '0')}`;
      if (r.startDate && scheduledDate < r.startDate) continue;
      if (r.endDate && scheduledDate > r.endDate) continue;
      const daysUntil = effDay - today.getDate();
      if (daysUntil > 0) {
        if (r.type === 'income') upcomingRecurringIncome += Number(r.amount || 0);
        else upcomingRecurringExpense += Number(r.amount || 0);
      }
      if (daysUntil >= 0 && daysUntil <= 3) {
        upcomingBills.push({
          id: r.id,
          name: r.name,
          type: r.type,
          amount: Number(r.amount || 0),
          dueDay: effDay,
          daysUntil
        });
      }
    }
    upcomingBills.sort((a, b) => a.daysUntil - b.daysUntil);
  }

  const dailyBurn = curExpense / elapsedDays;
  const projectedExpense = isCurrentMonth
    ? Math.round(curExpense + dailyBurn * remainingDays + upcomingRecurringExpense)
    : curExpense;
  const projectedIncome = isCurrentMonth
    ? Math.round(curIncome + upcomingRecurringIncome)
    : curIncome;
  const projectedNet = projectedIncome - projectedExpense;

  // Category aggregation & budget alerts
  const curCatMap = {};
  for (const t of curTx) {
    if (t.type !== 'expense') continue;
    curCatMap[t.categoryId] = (curCatMap[t.categoryId] || 0) + Number(t.amount || 0);
  }
  const prevCatMap = {};
  for (const t of prevTx) {
    if (t.type !== 'expense') continue;
    prevCatMap[t.categoryId] = (prevCatMap[t.categoryId] || 0) + Number(t.amount || 0);
  }

  const budgetAlerts = [];
  for (const cat of categories) {
    if (cat.type !== 'expense') continue;
    if (activeWalletId !== 'all' && cat.walletId && cat.walletId !== activeWalletId) continue;
    const budget = Number(cat.budget || 0);
    if (budget <= 0) continue;
    const spent = curCatMap[cat.id] || 0;
    const pct = Math.round((spent / budget) * 100);
    if (pct >= 80) {
      budgetAlerts.push({
        id: cat.id,
        name: cat.name,
        color: cat.color || '#D4AF37',
        spent,
        budget,
        pct,
        over: pct >= 100
      });
    }
  }
  budgetAlerts.sort((a, b) => b.pct - a.pct);

  // Biggest spiking category vs previous month
  let topSpike = null;
  for (const [catId, spent] of Object.entries(curCatMap)) {
    const prevSpent = prevCatMap[catId] || 0;
    if (prevSpent >= 200 && spent > prevSpent) {
      const diff = spent - prevSpent;
      const pct = Math.round((diff / prevSpent) * 100);
      if (pct >= 20 && (!topSpike || diff > topSpike.diff)) {
        const catObj = categories.find(c => c.id === catId);
        topSpike = {
          id: catId,
          name: catObj?.name || 'อื่นๆ',
          spent,
          prevSpent,
          diff,
          pct
        };
      }
    }
  }

  // Due / overdue debts (open debts with dueDate <= today + 3 days)
  const dueDebts = [];
  if (isCurrentMonth && Array.isArray(debts)) {
    const nowDate = new Date();
    const todayMidnight = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    for (const d of debts) {
      if (d.status === 'settled' || !d.dueDate) continue;
      if (activeWalletId !== 'all' && d.walletId && d.walletId !== activeWalletId) continue;
      const parts = String(d.dueDate).split('-').map(Number);
      if (parts.length !== 3 || parts.some(isNaN)) continue;
      // Next installment due date = loan date + (paid cycles + 1) months
      const paidCycles = Array.isArray(d.payments) ? d.payments.length : 0;
      const targetMonth = parts[1] - 1 + paidCycles + 1;
      const maxDay = new Date(parts[0], targetMonth + 1, 0).getDate();
      const due = new Date(parts[0], targetMonth, Math.min(parts[2], maxDay));
      const daysUntil = Math.round((due - todayMidnight) / (1000 * 60 * 60 * 24));
      if (daysUntil <= 3) {
        const remaining = Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0));
        if (remaining > 0) {
          dueDebts.push({
            id: d.id,
            personName: d.personName,
            direction: d.direction,
            remaining,
            daysUntil
          });
        }
      }
    }
    dueDebts.sort((a, b) => a.daysUntil - b.daysUntil);
  }

  return {
    isCurrentMonth,
    elapsedDays,
    remainingDays,
    daysInMonth,
    curExpense,
    curIncome,
    curNet,
    prevExpense,
    prevIncome,
    expenseChangePct,
    savingsRate,
    dailyBurn,
    projectedExpense,
    projectedIncome,
    projectedNet,
    upcomingRecurringExpense,
    upcomingRecurringIncome,
    budgetAlerts: budgetAlerts.slice(0, 3),
    topSpike,
    upcomingBills: upcomingBills.slice(0, 3),
    dueDebts: dueDebts.slice(0, 3)
  };
}
