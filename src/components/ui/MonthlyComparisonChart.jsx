import { useState, useMemo, useRef, useEffect } from 'react';
import { formatCurrency, isTransferTx } from '../../lib/utils';
import { useTheme } from '../../context/ThemeContext';

const THAI_SHORT_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

const MonthlyComparisonChart = ({ transactions = [], activeWalletId = 'all' }) => {
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const [rangeMonths, setRangeMonths] = useState(6); // 6 or 12
  const [selectedIdx, setSelectedIdx] = useState(null);
  const chartScrollRef = useRef(null);
  const barRefs = useRef([]);

  useEffect(() => {
    if (rangeMonths === 12 && chartScrollRef.current) {
      chartScrollRef.current.scrollLeft = chartScrollRef.current.scrollWidth;
    }
  }, [rangeMonths]);

  const series = useMemo(() => {
    const today = new Date();
    const matchesWallet = (t) =>
      activeWalletId === 'all' ? !isTransferTx(t) : t.walletId === activeWalletId;
    const scoped = transactions.filter(matchesWallet);

    const byMonth = {};
    for (const t of scoped) {
      const ym = String(t.date || '').slice(0, 7);
      if (!ym) continue;
      if (!byMonth[ym]) byMonth[ym] = { income: 0, expense: 0 };
      if (t.type === 'income') byMonth[ym].income += Number(t.amount || 0);
      else byMonth[ym].expense += Number(t.amount || 0);
    }

    const result = [];
    for (let i = rangeMonths - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const mData = byMonth[ym] || { income: 0, expense: 0 };
      const net = mData.income - mData.expense;
      result.push({
        ym,
        shortLabel: THAI_SHORT_MONTHS[d.getMonth()],
        fullLabel: d.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' }),
        income: mData.income,
        expense: mData.expense,
        net
      });
    }
    return result;
  }, [transactions, activeWalletId, rangeMonths]);

  const maxVal = useMemo(() => {
    const m = Math.max(...series.map(s => Math.max(s.income, s.expense)), 100);
    return m;
  }, [series]);

  const activeIdx = selectedIdx !== null && series[selectedIdx]
    ? selectedIdx
    : series.length - 1;
  const activeItem = series[activeIdx];

  const selectMonth = (idx) => {
    const clamped = Math.max(0, Math.min(series.length - 1, idx));
    setSelectedIdx(clamped);
    const barEl = barRefs.current[clamped];
    if (barEl && typeof barEl.scrollIntoView === 'function') {
      barEl.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      selectMonth(activeIdx - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      selectMonth(activeIdx + 1);
    }
  };

  const totalPeriodNet = series.reduce((s, x) => s + x.net, 0);

  return (
    <div
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="glass-dark rounded-2xl p-3.5 sm:p-4 mt-4 border border-white/10 space-y-3 outline-none"
    >
      {/* Header & Range Toggle */}
      <div className="space-y-2">
        <div className="space-y-0.5">
          <div className="text-sm font-black text-white leading-snug">เปรียบเทียบรายรับ-รายจ่าย</div>
          <div className="text-xs text-gray-500 font-bold">
            สะสม {rangeMonths} เดือน:{' '}
            <span className={totalPeriodNet >= 0 ? 'text-green-500 font-black' : 'text-red-500 font-black'}>
              {totalPeriodNet >= 0 ? '+' : ''}{formatCurrency(totalPeriodNet)}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 bg-white/5 p-1 rounded-xl border border-white/10">
          {[6, 12].map(m => (
            <button
              key={m}
              type="button"
              onClick={() => { setRangeMonths(m); setSelectedIdx(null); }}
              className={`py-1.5 rounded-lg text-xs font-black transition-all ${
                rangeMonths === m ? 'gold-bg text-black shadow-sm' : 'text-gray-400 hover:text-white'
              }`}
            >
              {m} เดือน
            </button>
          ))}
        </div>
      </div>

      {/* Selected Month Detail Banner */}
      {activeItem && (
        <div className={`p-3 rounded-xl border space-y-2 ${
          isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/[0.03] border-white/10'
        }`}>
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-black text-white">{activeItem.fullLabel}</div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => selectMonth(activeIdx - 1)}
                disabled={activeIdx <= 0}
                aria-label="เดือนก่อนหน้า"
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black border transition-all ${
                  activeIdx <= 0
                    ? 'opacity-30 cursor-not-allowed border-transparent text-gray-500'
                    : isLight
                      ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 active:scale-90'
                      : 'bg-white/5 border-white/10 text-gray-300 hover:text-white active:scale-90'
                }`}
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => selectMonth(activeIdx + 1)}
                disabled={activeIdx >= series.length - 1}
                aria-label="เดือนถัดไป"
                className={`w-6 h-6 rounded-lg flex items-center justify-center text-xs font-black border transition-all ${
                  activeIdx >= series.length - 1
                    ? 'opacity-30 cursor-not-allowed border-transparent text-gray-500'
                    : isLight
                      ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100 active:scale-90'
                      : 'bg-white/5 border-white/10 text-gray-300 hover:text-white active:scale-90'
                }`}
              >
                ›
              </button>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center pt-1.5 border-t border-white/5">
            <div className="min-w-0">
              <div className="text-[0.6875rem] font-bold text-gray-500">รับ</div>
              <div className="text-xs font-black text-green-500 mt-0.5 break-all">
                {formatCurrency(activeItem.income)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[0.6875rem] font-bold text-gray-500">จ่าย</div>
              <div className="text-xs font-black text-red-500 mt-0.5 break-all">
                {formatCurrency(activeItem.expense)}
              </div>
            </div>
            <div className="min-w-0">
              <div className="text-[0.6875rem] font-bold text-gray-500">สุทธิ</div>
              <div className={`text-xs font-black mt-0.5 break-all ${activeItem.net >= 0 ? 'gold-text' : 'text-red-500'}`}>
                {activeItem.net >= 0 ? '+' : ''}{formatCurrency(activeItem.net)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bar Chart */}
      <div className="pt-2">
        <div ref={chartScrollRef} className="w-full overflow-x-auto hide-scroll">
          <div className={`flex items-end justify-between gap-1.5 h-36 px-0.5 ${rangeMonths === 12 ? 'min-w-[520px]' : 'w-full'}`}>
            {series.map((item, idx) => {
              const incH = item.income > 0 ? Math.max(6, Math.round((item.income / maxVal) * 100)) : 2;
              const expH = item.expense > 0 ? Math.max(6, Math.round((item.expense / maxVal) * 100)) : 2;
              const isSel = activeItem?.ym === item.ym;
              return (
                <button
                  key={item.ym}
                  ref={(el) => { barRefs.current[idx] = el; }}
                  type="button"
                  onClick={() => selectMonth(idx)}
                  className={`flex-1 min-w-0 h-full flex flex-col justify-end items-center gap-1 rounded-lg p-0.5 transition-all outline-none ${
                    isSel ? (isLight ? 'bg-amber-50/80 ring-1 ring-amber-300' : 'bg-white/5 ring-1 ring-gold-primary/40') : ''
                  }`}
                >
                  <div className="w-full flex-1 flex items-end justify-center gap-0.5 min-h-0">
                    <div
                      className="flex-1 max-w-[12px] rounded-t-md bg-green-500/85 transition-all duration-500"
                      style={{ height: `${incH}%` }}
                    />
                    <div
                      className="flex-1 max-w-[12px] rounded-t-md bg-red-500/85 transition-all duration-500"
                      style={{ height: `${expH}%` }}
                    />
                  </div>
                  <span className={`text-[0.625rem] font-bold leading-none whitespace-nowrap ${isSel ? 'gold-text font-black' : 'text-gray-500'}`}>
                    {item.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 mt-2.5 text-[0.6875rem] font-bold text-gray-500">
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-green-500/85 inline-block" /> รายรับ
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-500/85 inline-block" /> รายจ่าย
          </span>
          <span className="text-gray-500 opacity-75">
            {rangeMonths === 12 ? '(เลื่อนซ้าย-ขวา / แตะแท่งเพื่อดูยอด)' : '(แตะแท่งเพื่อดูยอดเดือนนั้น)'}
          </span>
        </div>
      </div>
    </div>
  );
};

export default MonthlyComparisonChart;
