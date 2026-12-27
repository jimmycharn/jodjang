import { isTransferTx, calculateWalletBalances, toLocalDateString } from './utils';

/**
 * Builds a compact, exact financial summary for Ask Jodjang AI.
 * Pre-aggregates monthly totals, category totals, wallet balances, and keyword-matched sums
 * so the LLM never has to guess or mis-add numbers.
 */
export function buildChatFinancialContext({
  question = '',
  transactions = [],
  categories = [],
  wallets = [],
  savingsGoals = [],
  recurringTransactions = [],
  activeWalletId = 'all',
  insights = null
}) {
  const today = new Date();
  const curYM = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  const prevDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const prevYM = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;

  const catMap = new Map(categories.map(c => [c.id, c]));
  const walMap = new Map(wallets.map(w => [w.id, w]));
  const walletBalances = calculateWalletBalances(wallets, transactions);

  // Scope: if viewing a specific wallet, note it, but also provide overall non-transfer summary
  const scopedTx = activeWalletId === 'all'
    ? transactions.filter(t => !isTransferTx(t))
    : transactions.filter(t => t.walletId === activeWalletId);

  // 1. Last 12 months summary
  const monthlyMap = {};
  for (const t of scopedTx) {
    const ym = String(t.date || '').slice(0, 7);
    if (!ym) continue;
    if (!monthlyMap[ym]) monthlyMap[ym] = { income: 0, expense: 0, count: 0 };
    if (t.type === 'income') monthlyMap[ym].income += Number(t.amount || 0);
    else monthlyMap[ym].expense += Number(t.amount || 0);
    monthlyMap[ym].count += 1;
  }
  const monthlySummary = Object.entries(monthlyMap)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 12)
    .map(([ym, v]) => ({
      month: ym,
      income: Math.round(v.income * 100) / 100,
      expense: Math.round(v.expense * 100) / 100,
      net: Math.round((v.income - v.expense) * 100) / 100,
      txCount: v.count
    }));

  // 2. Category breakdown for current & previous month
  const aggByCat = (ym) => {
    const m = {};
    for (const t of scopedTx) {
      if (String(t.date || '').slice(0, 7) !== ym) continue;
      const cat = catMap.get(t.categoryId);
      const key = `${t.type}:${cat?.name || 'อื่นๆ'}`;
      if (!m[key]) m[key] = { type: t.type, name: cat?.name || 'อื่นๆ', amount: 0, count: 0, budget: Number(cat?.budget || 0) };
      m[key].amount += Number(t.amount || 0);
      m[key].count += 1;
    }
    return Object.values(m).sort((a, b) => b.amount - a.amount).slice(0, 15);
  };

  // 3. Keyword-matched exact totals from user's question (Thai-aware via Intl.Segmenter)
  const stopWords = new Set([
    'เดือน', 'เดือนนี้', 'เดือนที่แล้ว', 'ปีนี้', 'ปี', 'วันนี้', 'เมื่อวาน', 'ทั้งหมด', 'เท่าไร', 'เท่าไหร่', 'กี่', 'บาท',
    'จ่าย', 'รับ', 'รายจ่าย', 'รายรับ', 'ค่า', 'ไป', 'แล้ว', 'หน่อย', 'สรุป', 'เทียบ', 'รวม', 'ยอด',
    'กับ', 'ของ', 'ใน', 'ที่', 'มี', 'เป็น', 'ไหม', 'บ้าง', 'เงิน', 'หมวด', 'กระเป๋า', 'นี้', 'กิน', 'ซื้อ', 'ใช้', 'ได้', 'ให้', 'ดู'
  ]);

  let rawSegments = [];
  const cleanQ = String(question || '').toLowerCase().replace(/[?!.,()"'`฿]/g, ' ');
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    try {
      const seg = new Intl.Segmenter('th', { granularity: 'word' });
      for (const part of seg.segment(cleanQ)) {
        if (part.isWordLike) rawSegments.push(part.segment.trim());
      }
    } catch {
      rawSegments = cleanQ.split(/\s+/);
    }
  } else {
    rawSegments = cleanQ.split(/\s+/);
  }
  const tokens = Array.from(new Set(rawSegments.filter(tok => tok.length >= 2 && !stopWords.has(tok))));

  let keywordMatches = null;
  if (tokens.length > 0) {
    const matched = scopedTx.filter(t => {
      const catName = (catMap.get(t.categoryId)?.name || '').toLowerCase();
      const note = String(t.note || '').toLowerCase();
      const walName = (walMap.get(t.walletId)?.name || '').toLowerCase();
      return tokens.some(tok => catName.includes(tok) || note.includes(tok) || walName.includes(tok));
    });
    if (matched.length > 0) {
      const sumExp = matched.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
      const sumInc = matched.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
      const curMonthMatched = matched.filter(t => String(t.date || '').slice(0, 7) === curYM);
      const curExp = curMonthMatched.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
      const curInc = curMonthMatched.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
      keywordMatches = {
        keywords: tokens,
        allTimeCount: matched.length,
        allTimeExpense: Math.round(sumExp * 100) / 100,
        allTimeIncome: Math.round(sumInc * 100) / 100,
        thisMonthCount: curMonthMatched.length,
        thisMonthExpense: Math.round(curExp * 100) / 100,
        thisMonthIncome: Math.round(curInc * 100) / 100,
        recentSamples: matched.slice(0, 15).map(t => ({
          date: t.date,
          type: t.type,
          amount: Number(t.amount),
          category: catMap.get(t.categoryId)?.name || 'อื่นๆ',
          note: String(t.note || '').slice(0, 60)
        }))
      };
    }
  }

  // 4. Current month transactions (compact) + recent fallback so AI can inspect exact notes directly
  const curMonthTx = scopedTx
    .filter(t => String(t.date || '').slice(0, 7) === curYM)
    .slice(0, 80)
    .map(t => ({
      d: t.date,
      t: t.type === 'income' ? 'in' : 'out',
      a: Number(t.amount),
      c: catMap.get(t.categoryId)?.name || 'อื่นๆ',
      n: String(t.note || '').slice(0, 50)
    }));

  const thaiDateLabel = today.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
  const thaiMonthLabel = today.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });

  const payload = {
    today: toLocalDateString(today),
    todayThaiBE: thaiDateLabel,
    currentMonthThaiBE: thaiMonthLabel,
    scope: activeWalletId === 'all' ? 'ทุกกระเป๋า (ไม่รวมยอดโอนระหว่างกระเป๋า)' : `กระเป๋า: ${walMap.get(activeWalletId)?.name || activeWalletId}`,
    wallets: wallets.map(w => ({
      name: w.name,
      balance: Math.round((walletBalances.byId[w.id] ?? 0) * 100) / 100
    })),
    totalWalletBalance: Math.round((walletBalances.total ?? 0) * 100) / 100,
    currentMonth: curYM,
    monthlySummary,
    currentMonthCategories: aggByCat(curYM),
    previousMonthCategories: aggByCat(prevYM),
    forecast: insights?.isCurrentMonth ? {
      elapsedDays: insights.elapsedDays,
      remainingDays: insights.remainingDays,
      dailyAverageExpense: Math.round(insights.dailyBurn),
      projectedEndOfMonthExpense: insights.projectedExpense,
      projectedEndOfMonthIncome: insights.projectedIncome,
      projectedEndOfMonthNet: insights.projectedNet,
      savingsRatePct: insights.savingsRate
    } : null,
    savingsGoals: savingsGoals.map(g => ({
      name: g.name,
      current: Number(g.currentamount || 0),
      target: Number(g.targetamount || 0)
    })),
    activeRecurring: recurringTransactions
      .filter(r => r.isActive)
      .slice(0, 15)
      .map(r => ({
        name: r.name,
        type: r.type,
        amount: Number(r.amount || 0),
        dayOfMonth: r.dayOfMonth
      })),
    keywordMatches,
    currentMonthTransactions: curMonthTx
  };

  return JSON.stringify(payload);
}
