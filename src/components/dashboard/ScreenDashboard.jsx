import { useState, useMemo } from 'react';
import { useData } from '../../context/DataContext';
import { formatCurrency, toLocalDateString, isTransferTx, calculateWalletBalances } from '../../lib/utils';
import DonutChart from '../ui/DonutChart';
import TrendChart from '../ui/TrendChart';

const ScreenDashboard = ({ activeWalletId, setActiveWalletId, onSelectCategory }) => {
  const { transactions, categories, wallets } = useData();
  const [dashboardTab, setDashboardTab] = useState('expense');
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

  return (
    <div className="pb-40 pt-5 px-2.5 sm:px-4 min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      {/* Wallet Filter */}
      <div className="flex items-center mb-5 overflow-x-auto gap-2 hide-scroll pb-1.5">
        <button
          onClick={() => setActiveWalletId('all')}
          className={`px-4 py-2 rounded-2xl text-left whitespace-nowrap transition-all border ${activeWalletId === 'all' ? 'gold-bg text-black border-gold-primary shadow-lg shadow-gold-900/20' : 'bg-white/5 text-gray-400 border-white/5'}`}
        >
          <div className="font-black text-xs">ทั้งหมด</div>
          <div className={`text-[0.6875rem] font-bold mt-0.5 ${activeWalletId === 'all' ? 'text-black/75' : 'text-gray-500'}`}>
            {formatCurrency(walletBalances.total)}
          </div>
        </button>
        {wallets.map(w => (
          <button
            key={w.id}
            onClick={() => setActiveWalletId(w.id)}
            className={`px-4 py-2 rounded-2xl text-left whitespace-nowrap transition-all border ${activeWalletId === w.id ? 'gold-bg text-black border-gold-primary shadow-lg shadow-gold-900/20' : 'bg-white/5 text-gray-400 border-white/5'}`}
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
    </div>
  );
};

export default ScreenDashboard;
