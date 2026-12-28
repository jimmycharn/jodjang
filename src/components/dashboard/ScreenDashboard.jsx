import { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { usePackage } from '../../context/PackageContext';
import { useTheme } from '../../context/ThemeContext';
import { formatCurrency, toLocalDateString, isTransferTx, calculateWalletBalances } from '../../lib/utils';
import { computeFinancialInsights } from '../../lib/financialInsights';
import DonutChart from '../ui/DonutChart';
import TrendChart from '../ui/TrendChart';
import MonthlyComparisonChart from '../ui/MonthlyComparisonChart';
import { Icons } from '../ui/Icons';
import AskJodjangModal from '../ai/AskJodjangModal';
import NetWorthModal from '../settings/NetWorthModal';
import { useHorizontalArrowNav } from '../../hooks/useHorizontalArrowNav';
import { useBackHandler } from '../../hooks/useBackHandler';

const ScreenDashboard = ({ activeWalletId, setActiveWalletId, onSelectCategory, showNotification }) => {
  const { transactions, categories, wallets, savingsGoals, recurringTransactions, debts, installments, settings } = useData();
  const { features: pkgFeatures } = usePackage();
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const [dashboardTab, setDashboardTab] = useState('expense');
  const [showAskAi, setShowAskAi] = useState(false);
  const [showNetWorth, setShowNetWorth] = useState(false);
  useBackHandler(showNetWorth, () => setShowNetWorth(false));
  const today = new Date();

  const monthOptions = useMemo(() => {
    const options = [];
    for (let i = 0; i < 12; i++) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      options.push({
        label: d.toLocaleString('th-TH', { month: 'long', year: 'numeric' }),
        startDate: toLocalDateString(d),
        endDate: toLocalDateString(new Date(d.getFullYear(), d.getMonth() + 1, 0)),
        value: i
      });
    }
    return options;
  }, []);

  const [selMonth, setSelMonth] = useState(monthOptions[0]);
  const [showCumulative, setShowCumulative] = useState(false); // Toggle for monthly vs cumulative savings

  const animKey = `${activeWalletId}_${selMonth.value}_${dashboardTab}`;

  const walletBalances = useMemo(
    () => calculateWalletBalances(wallets, transactions),
    [wallets, transactions]
  );

  // Exclude internal wallet-to-wallet transfers when viewing "ทั้งหมด" so income/expense totals aren't inflated
  const matchesWalletScope = (t) =>
    activeWalletId === 'all' ? !isTransferTx(t) : t.walletId === activeWalletId;

  const filtered = transactions.filter(t =>
    t.date >= selMonth.startDate &&
    t.date <= selMonth.endDate &&
    t.type === dashboardTab &&
    matchesWalletScope(t)
  );

  const totalDisplay = filtered.reduce((s, t) => s + Number(t.amount), 0);

  const totalExpAll = transactions.filter(t =>
    t.date >= selMonth.startDate &&
    t.date <= selMonth.endDate &&
    t.type === 'expense' &&
    matchesWalletScope(t)
  ).reduce((s, t) => s + Number(t.amount), 0);

  const totalIncAll = transactions.filter(t =>
    t.date >= selMonth.startDate &&
    t.date <= selMonth.endDate &&
    t.type === 'income' &&
    matchesWalletScope(t)
  ).reduce((s, t) => s + Number(t.amount), 0);

  const daysInMonth = new Date(selMonth.endDate).getDate();
  const avgExp = totalExpAll / daysInMonth;
  const avgInc = totalIncAll / daysInMonth;

  // Cumulative savings (all-time)
  const cumulativeExpense = transactions.filter(t =>
    t.type === 'expense' &&
    matchesWalletScope(t)
  ).reduce((s, t) => s + Number(t.amount), 0);

  const cumulativeIncome = transactions.filter(t =>
    t.type === 'income' &&
    matchesWalletScope(t)
  ).reduce((s, t) => s + Number(t.amount), 0);

  const cumulativeSavings = cumulativeIncome - cumulativeExpense;
  const monthlySavings = totalIncAll - totalExpAll;

  const trendData = useMemo(() => {
    const data = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = toLocalDateString(d);
      const val = transactions.filter(t =>
        t.date === dateStr &&
        t.type === 'expense' &&
        (activeWalletId === 'all' ? !isTransferTx(t) : t.walletId === activeWalletId)
      ).reduce((s, t) => s + Number(t.amount), 0);
      data.push({ date: dateStr, value: val });
    }
    return data;
  }, [transactions, activeWalletId]);

  const categoryAgg = filtered.reduce((acc, curr) => {
    acc[curr.categoryId] = (acc[curr.categoryId] || 0) + Number(curr.amount);
    return acc;
  }, {});

  const chartData = Object.keys(categoryAgg).map(id => {
    const c = categories.find(cat => cat.id === id) || { name: 'อื่นๆ', color: '#ccc' };
    return { id, name: c.name, color: c.color, value: categoryAgg[id] };
  }).sort((a, b) => b.value - a.value);

  const insights = useMemo(
    () =>
      computeFinancialInsights({
        transactions,
        categories,
        recurringTransactions,
        debts,
        activeWalletId,
        selMonth
      }),
    [transactions, categories, recurringTransactions, debts, activeWalletId, selMonth]
  );

  const hasAiChat = Boolean(pkgFeatures?.ai_chat);

  const netWorthSummary = useMemo(() => {
    const walletTotal = Number(walletBalances.total || 0);
    const savingsTotal = (savingsGoals || []).reduce((s, g) => s + Math.max(0, Number(g.currentamount ?? g.current ?? 0)), 0);
    const openDebts = (debts || []).filter(d => d.status !== 'settled');
    const lentRem = openDebts
      .filter(d => d.direction === 'lent')
      .reduce((s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0)), 0);
    const borrowedRem = openDebts
      .filter(d => d.direction === 'borrowed')
      .reduce((s, d) => s + Math.max(0, Number(d.totalAmount || 0) - Number(d.paidAmount || 0)), 0);
    const instRem = (installments || [])
      .filter(i => i.status !== 'completed')
      .reduce((s, i) => s + Math.max(0, Number(i.totalMonths || 0) - Number(i.paidMonths || 0)) * Number(i.monthlyAmount || 0), 0);

    let customItems = [];
    try {
      const parsed = JSON.parse(settings?.custom_assets_json || '[]');
      if (Array.isArray(parsed)) customItems = parsed;
    } catch { /* ignore */ }
    const customAssets = customItems.filter(i => i.kind === 'asset').reduce((s, i) => s + Number(i.amount || 0), 0);
    const customLiab = customItems.filter(i => i.kind === 'liability').reduce((s, i) => s + Number(i.amount || 0), 0);

    const totalAssets = Math.max(0, walletTotal) + savingsTotal + lentRem + customAssets;
    const totalLiabilities = (walletTotal < 0 ? Math.abs(walletTotal) : 0) + borrowedRem + instRem + customLiab;
    const netWorth = totalAssets - totalLiabilities;
    const assetBarPct = totalAssets + totalLiabilities > 0
      ? Math.round((totalAssets / (totalAssets + totalLiabilities)) * 100)
      : 100;
    return { totalAssets, totalLiabilities, netWorth, assetBarPct };
  }, [walletBalances.total, savingsGoals, debts, installments, settings?.custom_assets_json]);
  const walletIds = useMemo(() => ['all', ...wallets.map(w => w.id)], [wallets]);
  const { handleKeyDown: handleWalletKeyDown, setItemRef: setWalletRef, selectAt: selectWalletAt } =
    useHorizontalArrowNav(walletIds, activeWalletId, setActiveWalletId);

  return (
    <div className="pb-40 pt-5 px-2.5 sm:px-4 min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      {/* Wallet Filter */}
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

      {/* Header */}
      <div className="flex justify-between items-center mb-4 px-0.5">
        <h2 className="text-2xl font-black text-white tracking-tight">สรุปข้อมูล</h2>
        <div className="relative">
          <select
            value={selMonth.value}
            onChange={e => setSelMonth(monthOptions[e.target.value])}
            className="bg-white/5 border border-white/10 rounded-2xl px-3.5 py-2 text-xs font-bold text-gray-300 outline-none appearance-none pr-7"
          >
            {monthOptions.map(opt => (
              <option key={opt.value} value={opt.value} className="bg-[#1a1a1a]">{opt.label}</option>
            ))}
          </select>
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-500 text-xs">▼</div>
        </div>
      </div>

      {/* Net Balance Card */}
      <div className="glass-dark p-4 sm:p-5 rounded-2xl shadow-2xl mb-4 text-center border border-white/10 relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-1 gold-bg opacity-50"></div>
        
        {/* Toggle for monthly vs cumulative */}
        <div className="flex justify-center mb-2.5">
          <div className="flex gap-1 bg-white/5 p-1 rounded-full border border-white/10">
            <button
              onClick={() => setShowCumulative(false)}
              className={`px-3.5 py-1.5 rounded-full font-black text-[0.6875rem] transition-all ${!showCumulative ? 'gold-bg text-black shadow-lg' : 'text-gray-500'}`}
            >
              เหลือเก็บ
            </button>
            <button
              onClick={() => setShowCumulative(true)}
              className={`px-3.5 py-1.5 rounded-full font-black text-[0.6875rem] transition-all ${showCumulative ? 'gold-bg text-black shadow-lg' : 'text-gray-500'}`}
            >
              เหลือเก็บสะสม
            </button>
          </div>
        </div>

        <div className="text-4xl sm:text-5xl font-black text-white tracking-tighter mb-3">
          {formatCurrency(showCumulative ? cumulativeSavings : monthlySavings).replace('฿', '')}
          <span className="text-lg gold-text ml-1">฿</span>
        </div>
        <TrendChart data={trendData} color="#D4AF37" />
      </div>

      {/* Smart Financial Insights & Cashflow Forecast Card */}
      {insights && (
        <div className="glass-dark rounded-2xl p-3.5 sm:p-4 mb-4 border border-white/10 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-black text-white leading-snug">วิเคราะห์การเงินอัจฉริยะ</div>
              <div className="text-xs text-gray-500 font-bold leading-snug mt-0.5">
                {insights.isCurrentMonth ? `คาดการณ์สิ้นเดือน (เหลือ ${insights.remainingDays} วัน)` : `สรุปเดือน${selMonth.label}`}
              </div>
            </div>
            {hasAiChat && (
              <button
                type="button"
                onClick={() => setShowAskAi(true)}
                className="px-3 py-1.5 gold-bg text-black rounded-xl text-xs font-black flex items-center gap-1.5 shrink-0 active:scale-95 transition-all whitespace-nowrap"
              >
                <Icons.Sparkles size={13} />
                <span>ถาม AI</span>
              </button>
            )}
          </div>

          {/* 3 Metric Tiles - full text, never truncated */}
          <div className="grid grid-cols-3 gap-2">
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/5 flex flex-col justify-between text-center">
              <div className="text-[0.6875rem] text-gray-400 font-bold leading-tight">
                {insights.isCurrentMonth ? 'คาดว่าเหลือเก็บ' : 'เหลือเก็บสุทธิ'}
              </div>
              <div className={`text-sm font-black mt-1.5 break-all leading-tight ${(insights.isCurrentMonth ? insights.projectedNet : insights.curNet) >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                {formatCurrency(insights.isCurrentMonth ? insights.projectedNet : insights.curNet)}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/5 flex flex-col justify-between text-center">
              <div className="text-[0.6875rem] text-gray-400 font-bold leading-tight">เทียบเดือนก่อน</div>
              <div className={`text-sm font-black mt-1.5 leading-tight ${insights.expenseChangePct === null ? 'text-gray-400' : insights.expenseChangePct > 0 ? 'text-red-500' : 'text-green-500'}`}>
                {insights.expenseChangePct === null ? '-' : `${insights.expenseChangePct > 0 ? '+' : ''}${insights.expenseChangePct}%`}
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-white/5 border border-white/5 flex flex-col justify-between text-center">
              <div className="text-[0.6875rem] text-gray-400 font-bold leading-tight">อัตราการออม</div>
              <div className={`text-sm font-black mt-1.5 leading-tight ${insights.savingsRate === null ? 'text-gray-400' : insights.savingsRate >= 20 ? 'text-green-500' : insights.savingsRate >= 0 ? 'text-gold-primary' : 'text-red-500'}`}>
                {insights.savingsRate === null ? '-' : `${insights.savingsRate}%`}
              </div>
            </div>
          </div>

          {/* Budget Alerts, Top Spike, Upcoming Bills & Due Debts - full readable text */}
          {(insights.budgetAlerts.length > 0 || insights.topSpike || (insights.upcomingBills && insights.upcomingBills.length > 0) || (insights.dueDebts && insights.dueDebts.length > 0)) && (
            <div className="space-y-2 pt-1.5 border-t border-white/5">
              {insights.budgetAlerts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-gray-400 px-1">
                    ⚠️ หมวดที่เกินงบ/ใกล้เกินงบ
                  </div>
                  {insights.budgetAlerts.map(alert => (
                    <div
                      key={alert.id}
                      onClick={() => onSelectCategory?.({
                        type: 'expense',
                        categoryId: alert.id,
                        startDate: selMonth.startDate,
                        endDate: selMonth.endDate
                      })}
                      className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-2 rounded-xl text-xs font-bold leading-snug cursor-pointer active:scale-[0.99] transition-all ${
                        alert.over
                          ? (isLight ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-red-500/15 text-red-400 border border-red-500/30')
                          : (isLight ? 'bg-amber-50 text-amber-800 border border-amber-300/80' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30')
                      }`}
                    >
                      <span>{alert.name} ({alert.pct}%)</span>
                      <span className="font-black whitespace-nowrap">
                        {formatCurrency(alert.spent)} / {formatCurrency(alert.budget)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {insights.topSpike && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-gray-400 px-1">
                    📈 หมวดที่เพิ่มขึ้นจากเดือนก่อน
                  </div>
                  <div
                    onClick={() => onSelectCategory?.({
                      type: 'expense',
                      categoryId: insights.topSpike.id,
                      startDate: selMonth.startDate,
                      endDate: selMonth.endDate
                    })}
                    className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-2 rounded-xl text-xs font-bold leading-snug cursor-pointer active:scale-[0.99] transition-all ${
                      isLight
                        ? 'bg-amber-50 text-amber-800 border border-amber-300/80'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    <span>{insights.topSpike.name} (+{insights.topSpike.pct}%)</span>
                    <span className="font-black whitespace-nowrap">
                      {formatCurrency(insights.topSpike.prevSpent)} → {formatCurrency(insights.topSpike.spent)}
                    </span>
                  </div>
                </div>
              )}
              {insights.upcomingBills && insights.upcomingBills.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-gray-400 px-1">
                    🔔 รายการประจำใกล้ครบกำหนด
                  </div>
                  {insights.upcomingBills.map(bill => (
                    <div
                      key={bill.id}
                      className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-2 rounded-xl text-xs font-bold leading-snug ${
                        isLight
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                      }`}
                    >
                      <span>
                        {bill.name} ({bill.daysUntil === 0 ? 'วันนี้' : `อีก ${bill.daysUntil} วัน`})
                      </span>
                      <span className="font-black whitespace-nowrap">
                        {bill.type === 'income' ? '+' : '-'}{formatCurrency(bill.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {insights.dueDebts && insights.dueDebts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-gray-400 px-1">
                    🤝 ลูกหนี้/หนี้สินครบกำหนดชำระ
                  </div>
                  {insights.dueDebts.map(d => (
                    <div
                      key={d.id}
                      className={`flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-3 py-2 rounded-xl text-xs font-bold leading-snug ${
                        d.daysUntil < 0
                          ? (isLight ? 'bg-red-50 text-red-600 border border-red-200' : 'bg-red-500/15 text-red-400 border border-red-500/30')
                          : (isLight ? 'bg-amber-50 text-amber-800 border border-amber-300/80' : 'bg-amber-500/15 text-amber-300 border border-amber-500/30')
                      }`}
                    >
                      <span>
                        {d.direction === 'lent' ? 'ลูกหนี้' : 'เจ้าหนี้'}: {d.personName} (
                        {d.daysUntil < 0
                          ? `เลยกำหนด ${Math.abs(d.daysUntil)} วัน`
                          : d.daysUntil === 0
                            ? 'วันนี้'
                            : `อีก ${d.daysUntil} วัน`}
                        )
                      </span>
                      <span className="font-black whitespace-nowrap">
                        {formatCurrency(d.remaining)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Income/Expense Toggle */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 mb-4">
        <div
          onClick={() => setDashboardTab('expense')}
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer ${dashboardTab === 'expense' ? 'bg-white/5 border-gold-primary/30 scale-[1.01] dark:bg-white/5 bg-red-500/10 dark:border-gold-primary/30 border-red-500/30' : 'bg-white/5 border-transparent opacity-40 dark:bg-white/5 bg-red-500/5'}`}
        >
          <div className="text-xs text-gray-500 font-black uppercase tracking-wider mb-1.5">รายจ่าย</div>
          <div className="text-xl sm:text-2xl font-black text-white dark:text-white text-red-600 truncate">{formatCurrency(totalExpAll).replace('฿', '')}</div>
          <div className="text-xs text-gold-primary dark:text-gold-primary text-red-500 font-bold mt-1 opacity-80 truncate">เฉลี่ย {formatCurrency(avgExp)}/วัน</div>
        </div>
        <div
          onClick={() => setDashboardTab('income')}
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer ${dashboardTab === 'income' ? 'bg-white/5 border-gold-primary/30 scale-[1.01] dark:bg-white/5 bg-green-500/10 dark:border-gold-primary/30 border-green-500/30' : 'bg-white/5 border-transparent opacity-40 dark:bg-white/5 bg-green-500/5'}`}
        >
          <div className="text-xs text-gray-500 font-black uppercase tracking-wider mb-1.5">รายรับ</div>
          <div className="text-xl sm:text-2xl font-black text-white dark:text-white text-green-600 truncate">{formatCurrency(totalIncAll).replace('฿', '')}</div>
          <div className="text-xs text-gold-primary dark:text-gold-primary text-green-500 font-bold mt-1 opacity-80 truncate">เฉลี่ย {formatCurrency(avgInc)}/วัน</div>
        </div>
      </div>

      {/* Chart & Categories */}
      <div className="glass-dark rounded-2xl p-4 sm:p-5 shadow-2xl flex-1 flex flex-col items-center border border-white/10">
        <div className="mb-6">
          <DonutChart key={animKey} data={chartData} total={totalDisplay} />
        </div>
        <div key={animKey} className="space-y-4 w-full">
          {chartData.map((cat, idx) => {
            const category = categories.find(c => c.id === cat.id);
            const budget = category?.budget || 0;
            const budgetPercent = budget > 0 ? (cat.value / budget) * 100 : 0;
            const isOverBudget = budget > 0 && cat.value > budget;
            const delayMs = `${Math.min(idx * 55, 420)}ms`;
            const targetWidth = budget > 0 ? `${Math.min(budgetPercent, 100)}%` : `${(cat.value / totalDisplay) * 100}%`;
            const overBudgetBaseWidth = `${Math.max(Math.min((budget / cat.value) * 100, 96), 8)}%`;
            return (
              <div
                key={cat.id}
                onClick={() => onSelectCategory?.({
                  type: dashboardTab,
                  categoryId: cat.id,
                  startDate: selMonth.startDate,
                  endDate: selMonth.endDate
                })}
                className="group cursor-pointer active:scale-[0.99] transition-transform"
              >
                <div className="flex justify-between text-xs mb-1.5 font-bold px-0.5">
                  <span className="text-gray-400 group-hover:text-white transition-colors flex items-center gap-1">
                    {cat.name}
                    <span className="text-[0.6875rem] opacity-40 group-hover:opacity-100 transition-opacity">›</span>
                  </span>
                  <div className="text-right">
                    <span className="text-white">{formatCurrency(cat.value)}</span>
                    {budget > 0 && (
                      <span className={`ml-1 ${isOverBudget ? 'text-red-400' : 'text-gray-500'}`}>
                        / {formatCurrency(budget)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden relative">
                  {isOverBudget ? (
                    <>
                      <div
                        className="h-full w-full bg-red-500 rounded-full animate-bar-grow"
                        style={{ animationDelay: delayMs }}
                      ></div>
                      <div
                        className="h-full rounded-l-full absolute top-0 left-0 animate-bar-grow"
                        style={{
                          width: overBudgetBaseWidth,
                          backgroundColor: cat.color,
                          animationDelay: delayMs
                        }}
                      ></div>
                    </>
                  ) : (
                    <div
                      className="h-full rounded-full animate-bar-grow"
                      style={{
                        width: targetWidth,
                        backgroundColor: cat.color,
                        animationDelay: delayMs
                      }}
                    ></div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 6 / 12-Month Income vs Expense Comparison Chart */}
      <MonthlyComparisonChart transactions={transactions} activeWalletId={activeWalletId} />

      {/* Compact Net Worth Summary Card */}
      <div
        onClick={() => setShowNetWorth(true)}
        className="glass-dark rounded-2xl p-3.5 sm:p-4 mt-4 border border-white/10 hover:border-gold-primary/30 cursor-pointer active:scale-[0.99] transition-all space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-black text-white leading-snug">ความมั่งคั่งสุทธิ (Net Worth)</div>
            <div className="text-xs text-gray-500 font-bold">ภาพรวมสินทรัพย์ลบหนี้สินทั้งหมด</div>
          </div>
          <div className="flex items-center gap-1 text-xs font-black gold-text shrink-0">
            <span>รายละเอียด</span>
            <Icons.ChevronRight size={15} />
          </div>
        </div>

        <div className={`text-2xl sm:text-3xl font-black tracking-tight ${netWorthSummary.netWorth >= 0 ? 'gold-text' : 'text-red-500'}`}>
          {netWorthSummary.netWorth >= 0 ? '' : '-'}{formatCurrency(Math.abs(netWorthSummary.netWorth))}
        </div>

        <div className="space-y-1.5">
          <div className="h-2 w-full rounded-full bg-red-500/35 overflow-hidden flex">
            <div
              className="h-full bg-green-500 transition-all duration-500"
              style={{ width: `${netWorthSummary.assetBarPct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-green-500">สินทรัพย์ {formatCurrency(netWorthSummary.totalAssets)}</span>
            <span className="text-red-500">หนี้สิน {formatCurrency(netWorthSummary.totalLiabilities)}</span>
          </div>
        </div>
      </div>

      {showNetWorth && (
        <NetWorthModal onClose={() => setShowNetWorth(false)} showNotification={showNotification} />
      )}

      <AskJodjangModal
        isOpen={showAskAi}
        onClose={() => setShowAskAi(false)}
        transactions={transactions}
        categories={categories}
        wallets={wallets}
        savingsGoals={savingsGoals}
        recurringTransactions={recurringTransactions}
        activeWalletId={activeWalletId}
        insights={insights}
        showNotification={showNotification}
      />
    </div>
  );
};

export default ScreenDashboard;
