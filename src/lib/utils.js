export const toLocalDateString = (date) => {
  if (!date) return '';
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const formatThaiDate = (dateStr) => {
  if (!dateStr) return '';
  const d = typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)))
    : new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear() + 543;
  return `${dd}/${mm}/${yyyy}`;
};

export const formatThaiDateLong = (dateStr) => {
  if (!dateStr) return '';
  const d = typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(Number(dateStr.slice(0, 4)), Number(dateStr.slice(5, 7)) - 1, Number(dateStr.slice(8, 10)))
    : new Date(dateStr);
  if (isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
};

export const formatCurrency = (amount) => {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 0
  }).format(amount);
};

export const generateId = () => Math.random().toString(36).substr(2, 9);

export const isTransferTx = (tx) =>
  Boolean(
    tx?.id?.startsWith('trf_out_') ||
    tx?.id?.startsWith('trf_in_') ||
    tx?.note?.startsWith('[โอนออก]') ||
    tx?.note?.startsWith('[โอนเข้า]')
  );

export const calculateWalletBalances = (wallets = [], transactions = []) => {
  const byId = {};
  wallets.forEach(w => {
    byId[w.id] = Number(w.initialbalance ?? w.initial_balance ?? 0);
  });

  transactions.forEach(t => {
    const wId = t.walletId ?? t.wallet_id;
    if (wId && byId[wId] !== undefined) {
      const amt = Number(t.amount) || 0;
      byId[wId] += t.type === 'income' ? amt : -amt;
    }
  });

  const total = Object.values(byId).reduce((sum, val) => sum + val, 0);
  return { byId, total };
};

export const filterCategoriesForWallet = (categories = [], walletId, type) => {
  return categories.filter(c => {
    if (type && c.type !== type) return false;
    if (!walletId || walletId === 'all') return true;
    const catWalletId = c.walletId ?? c.wallet_id ?? null;
    return !catWalletId || catWalletId === walletId;
  });
};

export const getPrimaryWalletId = (wallets = []) => {
  if (!wallets || wallets.length === 0) return null;
  const cashWallet = wallets.find(w => w.type === 'cash');
  if (cashWallet) return cashWallet.id;
  return wallets[0].id;
};

export const isWalletLocked = (walletId, wallets = [], pkgFeatures = null) => {
  if (!walletId || !pkgFeatures) return false;
  const canMultiWallet = Boolean(pkgFeatures.wallet_edit) && (Number(pkgFeatures.max_wallets) || 1) > 1;
  if (canMultiWallet) return false;
  const primaryId = getPrimaryWalletId(wallets);
  return Boolean(primaryId && walletId !== primaryId);
};

export const hashPassword = async (password) => {
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
};

/**
 * Computes subscription expiry ISO string from a base Date and package definition.
 * Supports calendar-accurate 'monthly' (same day next month), 'yearly' (same day next year),
 * or custom 'days' (duration_days > 0; 0 = never expires).
 */
export const computePackageExpiryIso = (baseDate, pkg, overrideDays = null) => {
  const base = baseDate instanceof Date ? baseDate : new Date(baseDate || Date.now());
  if (overrideDays !== null && overrideDays !== undefined) {
    const d = Number(overrideDays) || 0;
    return d > 0 ? new Date(base.getTime() + d * 24 * 60 * 60 * 1000).toISOString() : null;
  }

  const cycle = pkg?.features?.billing_cycle || 'days';
  if (cycle === 'monthly') {
    const targetMonth = base.getMonth() + 1;
    const maxDay = new Date(base.getFullYear(), targetMonth + 1, 0).getDate();
    const exp = new Date(
      base.getFullYear(),
      targetMonth,
      Math.min(base.getDate(), maxDay),
      base.getHours(),
      base.getMinutes(),
      base.getSeconds(),
      base.getMilliseconds()
    );
    return exp.toISOString();
  }
  if (cycle === 'yearly') {
    const targetYear = base.getFullYear() + 1;
    const maxDay = new Date(targetYear, base.getMonth() + 1, 0).getDate();
    const exp = new Date(
      targetYear,
      base.getMonth(),
      Math.min(base.getDate(), maxDay),
      base.getHours(),
      base.getMinutes(),
      base.getSeconds(),
      base.getMilliseconds()
    );
    return exp.toISOString();
  }

  const days = Number(pkg?.duration_days) || 0;
  return days > 0 ? new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString() : null;
};
