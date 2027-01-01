import { useState, useRef, useEffect, lazy, Suspense } from 'react';
import { useAuth } from './context/AuthContext';
import { useData } from './context/DataContext';
import { usePackage } from './context/PackageContext';
import { Icons } from './components/ui/Icons';
import ConfirmModal from './components/ui/ConfirmModal';
import InstallPromptBanner from './components/ui/InstallPromptBanner';
import SlipProgressOverlay from './components/ui/SlipProgressOverlay';
import OnboardingModal from './components/ui/OnboardingModal';
import ScreenAuth from './components/auth/ScreenAuth';
import ScreenDashboard from './components/dashboard/ScreenDashboard';
import ScreenAdd from './components/transactions/ScreenAdd';
import ScreenHistory from './components/transactions/ScreenHistory';
import ScreenSavings from './components/savings/ScreenSavings';
import ScreenSettings from './components/settings/ScreenSettings';
import ScreenMe from './components/profile/ScreenMe';
const ScreenAdmin = lazy(() => import('./components/admin/ScreenAdmin'));
import { processWithGemini, processAudioWithGemini } from './services/geminiService';
import { readSlipWithAI, findLearnedCategoryForCounterparty } from './lib/slipReader';
import { captureVoiceSmart } from './lib/voiceInput';
import { generateId, toLocalDateString, formatThaiDateLong, filterCategoriesForWallet, getPrimaryWalletId, isWalletLocked } from './lib/utils';
import { useBackHandler } from './hooks/useBackHandler';

function App() {
  const { user, loading: authLoading, isAdmin, logout, isPasswordRecovery, clearPasswordRecovery, changePassword } = useAuth();
  const [recoveryPw, setRecoveryPw] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoverySaving, setRecoverySaving] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const { categories, wallets, transactions, setTransactions, saveTransaction, loading: dataLoading, settings } = useData();
  const { features: pkgFeatures, isPremium } = usePackage();
  
  const VALID_TABS = ['dashboard', 'history', 'add', 'savings', 'settings', 'me', 'admin'];
  const inferTabFromOpen = (openVal) => {
    if (openVal === 'wallets') return 'settings';
    if (openVal === 'packages' || openVal === 'line') return 'me';
    return '';
  };

  const readInitialDeepLink = () => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlOpen = (params.get('open') || '').trim();
      const urlTab = (params.get('tab') || '').trim() || inferTabFromOpen(urlOpen);
      if (urlTab || urlOpen) {
        localStorage.setItem('jodjang_pending_nav', JSON.stringify({
          tab: urlTab,
          open: urlOpen,
          ts: Date.now()
        }));
        return { tab: urlTab, open: urlOpen };
      }
      const raw = localStorage.getItem('jodjang_pending_nav');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && (!parsed.ts || Date.now() - parsed.ts < 15 * 60 * 1000)) {
          return {
            tab: parsed.tab || inferTabFromOpen(parsed.open),
            open: parsed.open || ''
          };
        }
        localStorage.removeItem('jodjang_pending_nav');
      }
    } catch { /* ignore */ }
    return { tab: '', open: '' };
  };

  const [activeTab, setActiveTab] = useState(() => {
    const { tab } = readInitialDeepLink();
    return tab && VALID_TABS.includes(tab) ? tab : 'dashboard';
  });
  const [showAdmin, setShowAdmin] = useState(false);
  const [activeWalletId, setActiveWalletId] = useState('all');
  const [editTx, setEditTx] = useState(null);
  const [prefillTx, setPrefillTx] = useState(null);
  const [historyPresetFilter, setHistoryPresetFilter] = useState(null);
  const [historyReturnTarget, setHistoryReturnTarget] = useState(null);
  const getDefaultHistoryFilters = () => ({
    filterType: 'all',
    filterCatId: 'all',
    startDate: toLocalDateString(new Date(new Date().getFullYear(), new Date().getMonth(), 1)),
    endDate: toLocalDateString(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)),
    searchQuery: '',
    showSearch: false,
    showFilters: false
  });
  const [historyFilters, setHistoryFilters] = useState(getDefaultHistoryFilters);

  // Preserve History filters while adding/editing transactions; reset when navigating to other tabs
  useEffect(() => {
    if (activeTab !== 'history' && activeTab !== 'add') {
      setHistoryFilters(getDefaultHistoryFilters());
      setHistoryReturnTarget(null);
    }
  }, [activeTab]);

  // Apply pending deep link (?tab=...&open=...) or start on Dashboard whenever logging in / switching accounts
  const prevUserIdRef = useRef(user?.id || null);
  useEffect(() => {
    const currentId = user?.id || null;
    if (currentId !== prevUserIdRef.current) {
      const wasLoggedOut = prevUserIdRef.current === null;
      prevUserIdRef.current = currentId;
      if (currentId) {
        const { tab: targetTab, open: targetOpen } = readInitialDeepLink();
        if (targetTab && VALID_TABS.includes(targetTab)) {
          setActiveTab(targetTab);
        } else if (!wasLoggedOut) {
          // Switching accounts: reset to dashboard
          setActiveTab('dashboard');
        }
        if (targetOpen) {
          setPendingSettingsModal(targetOpen);
        } else if (targetTab) {
          // Tab-only deep link (e.g. ?tab=history) — consume immediately
          try {
            localStorage.removeItem('jodjang_pending_nav');
            const url = new URL(window.location.href);
            url.searchParams.delete('tab');
            window.history.replaceState({}, '', url.pathname + url.search);
          } catch { /* ignore */ }
        }
        setShowAdmin(false);
        setActiveWalletId('all');
        setEditTx(null);
        setPrefillTx(null);
        setHistoryPresetFilter(null);
        setHistoryFilters(getDefaultHistoryFilters());
      }
    }
  }, [user?.id]);
  const [notification, setNotification] = useState(null);
  const [confirmDialog, setConfirmDialog] = useState({ isOpen: false, title: '', message: '', onConfirm: null });
  const [isGlobalListening, setIsGlobalListening] = useState(false);
  const [globalSlipLoading, setGlobalSlipLoading] = useState(false);
  const [globalSlipProgress, setGlobalSlipProgress] = useState(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [historySelectMode, setHistorySelectMode] = useState(false);
  const [pendingSettingsModal, setPendingSettingsModal] = useState(() => readInitialDeepLink().open);

  const consumeDeepLink = () => {
    setPendingSettingsModal('');
    try {
      localStorage.removeItem('jodjang_pending_nav');
      const url = new URL(window.location.href);
      url.searchParams.delete('open');
      url.searchParams.delete('tab');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch { /* ignore */ }
  };

  // Capture ?ref=CODE from URL so it persists through login/signup into Onboarding
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const ref = (params.get('ref') || '').trim().toUpperCase();
      if (ref && ref.length >= 4) {
        localStorage.setItem('jodjang_pending_ref', ref);
      }
    } catch {
      // ignore
    }
  }, []);

  // Auto-open 3-step onboarding once for brand-new users (0 transactions & not completed yet)
  useEffect(() => {
    if (!user?.id || dataLoading) return;
    const localDone = (() => {
      try { return localStorage.getItem(`jodjang_onboarding_done_${user.id}`) === '1'; } catch { return false; }
    })();
    if (localDone || settings?.onboarding_completed === '1' || transactions.length > 0) return;
    setShowOnboarding(true);
  }, [user?.id, dataLoading, settings?.onboarding_completed, transactions.length]);
  const globalRecogRef = useRef(null);
  const globalSlipInputRef = useRef(null);
  const notifTimerRef = useRef(null);

  const showNotification = (msg, type = 'success') => {
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current);
    setNotification({ msg, type });
    notifTimerRef.current = setTimeout(() => {
      setNotification(null);
      notifTimerRef.current = null;
    }, 3000);
  };

  const requestConfirm = (title, message, onConfirm) => {
    setConfirmDialog({ isOpen: true, title, message, onConfirm });
  };

  // Android/Browser Back button layer handlers (LIFO order)
  useBackHandler(activeTab !== 'dashboard', () => {
    if (activeTab === 'add') {
      setEditTx(null);
      setPrefillTx(null);
      setActiveTab('history');
    } else {
      setActiveTab('dashboard');
    }
  });

  useBackHandler(showAdmin, () => setShowAdmin(false));

  useBackHandler(confirmDialog.isOpen, () => {
    setConfirmDialog(prev => ({ ...prev, isOpen: false }));
  });

  const handleGlobalVoiceAdd = async () => {
    const voiceResult = await captureVoiceSmart({
      controllerRef: globalRecogRef,
      onListeningChange: setIsGlobalListening,
      showNotification
    });
    if (!voiceResult) return;

    const rawTargetWalletId = activeWalletId === 'all' ? (getPrimaryWalletId(wallets) || wallets[0]?.id || '') : activeWalletId;
    const targetWalletId = isWalletLocked(rawTargetWalletId, wallets, pkgFeatures)
      ? (getPrimaryWalletId(wallets) || wallets[0]?.id || '')
      : rawTargetWalletId;
    const walletCategories = filterCategoriesForWallet(categories, targetWalletId);

    let res;
    if (voiceResult.mode === 'audio') {
      showNotification('กำลังวิเคราะห์เสียงด้วย AI...');
      res = await processAudioWithGemini(voiceResult.audioBase64, voiceResult.audioMimeType, walletCategories);
    } else {
      showNotification(`กำลังวิเคราะห์: "${voiceResult.transcript}"...`);
      res = await processWithGemini(voiceResult.transcript, walletCategories);
    }
    
    if (res.success) {
      const d = res.data;
      const scopedCats = filterCategoriesForWallet(categories, targetWalletId, d.type);
      const cat = scopedCats.find(c => 
        c.name.toLowerCase() === d.categoryName.toLowerCase() || d.categoryName.includes(c.name)
      ) || scopedCats.find(c => c.name === 'อื่นๆ') || scopedCats[0];
      
      const parsedAmount = Number(d.amount);
      const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

      const newTx = {
        id: generateId(),
        amount: hasValidAmount ? parsedAmount : '',
        type: d.type,
        date: d.date,
        note: d.note,
        categoryId: cat?.id || '',
        walletId: targetWalletId
      };

      if (!hasValidAmount) {
        showNotification('ไม่พบจำนวนเงิน กรุณาระบุราคาแล้วกดบันทึก', 'warning');
        setEditTx(null);
        setPrefillTx(newTx);
        setActiveTab('add');
        return;
      }

      if (newTx.categoryId && newTx.walletId) {
        const saveRes = await saveTransaction(newTx, false);
        if (saveRes?.success) {
          setTransactions(prev => [newTx, ...prev]);
          showNotification(`บันทึกแล้ว: ${d.note} ${parsedAmount}฿`, 'success');
          setActiveTab('history');
        } else {
          showNotification('บันทึกไม่สำเร็จ: ' + (saveRes?.error || 'เกิดข้อผิดพลาด'), 'error');
        }
      } else {
        showNotification('ข้อมูลไม่ครบถ้วน กรุณาตรวจสอบแล้วกดบันทึก', 'warning');
        setEditTx(null);
        setPrefillTx(newTx);
        setActiveTab('add');
      }
    } else {
      showNotification(res.error, 'error');
    }
  };

  const handleGlobalSlipUpload = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setGlobalSlipLoading(true);
    const totalFiles = files.length;
    setGlobalSlipProgress({ current: 1, completed: 0, total: totalFiles, success: 0, skip: 0, error: 0 });

    const rawTargetWalletId = activeWalletId === 'all' ? (getPrimaryWalletId(wallets) || wallets[0]?.id || '') : activeWalletId;
    const targetWalletId = isWalletLocked(rawTargetWalletId, wallets, pkgFeatures)
      ? (getPrimaryWalletId(wallets) || wallets[0]?.id || '')
      : rawTargetWalletId;
    let successCount = 0;
    let skipCount = 0;
    let errorCount = 0;
    let lastResult = null;
    let duplicateSingleDate = null;
    const duplicateDates = new Set();
    const savedBatch = [];

    try {
    for (let i = 0; i < files.length; i++) {
      setGlobalSlipProgress({
        current: i + 1,
        completed: i,
        total: totalFiles,
        success: successCount,
        skip: skipCount,
        error: errorCount
      });
      const file = files[i];
      if (file.size > 5 * 1024 * 1024) {
        errorCount++;
        setGlobalSlipProgress({
          current: i + 1,
          completed: i + 1,
          total: totalFiles,
          success: successCount,
          skip: skipCount,
          error: errorCount
        });
        continue;
      }

      try {
        const base64Image = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        const walletCatsForSlip = filterCategoriesForWallet(categories, targetWalletId);
        const res = await readSlipWithAI(base64Image, {
          categories: walletCatsForSlip,
          userAccountNames: settings?.bank_account_names || ''
        });
        if (res) {
          if (res.ref) {
            const existingTx =
              transactions.find(t => t.note?.includes(res.ref)) ||
              savedBatch.find(t => t.note?.includes(res.ref));
            if (existingTx) {
              skipCount++;
              const dupDateStr = formatThaiDateLong(existingTx.date || existingTx.created_at);
              if (dupDateStr) duplicateDates.add(dupDateStr);
              if (totalFiles === 1) duplicateSingleDate = dupDateStr || '';
              continue;
            }
          }

          if (totalFiles === 1) {
            lastResult = res;
          } else {
            let finalNote = res.note || 'สลิปโอนเงิน';
            if (res.ref) finalNote += ` (Ref: ${res.ref})`;

            const txType = res.type || 'expense';
            const scopedCats = filterCategoriesForWallet(categories, targetWalletId, txType);
            const learnedCat = findLearnedCategoryForCounterparty(transactions, scopedCats, res.counterparty, txType);
            const cat = learnedCat
              || scopedCats.find(c =>
                c.name.toLowerCase() === (res.categoryName || '').toLowerCase() || (res.categoryName || '').includes(c.name)
              )
              || scopedCats.find(c => c.name === 'อื่นๆ')
              || scopedCats[0];

            const newTx = {
              id: generateId(),
              amount: Number(res.amount),
              type: txType,
              date: res.date || toLocalDateString(new Date()),
              categoryId: cat?.id || '',
              walletId: targetWalletId,
              note: finalNote
            };

            if (newTx.amount && newTx.walletId) {
              const saveRes = await saveTransaction(newTx, false);
              if (saveRes?.success) {
                savedBatch.push(newTx);
                successCount++;
              } else {
                errorCount++;
              }
            } else {
              errorCount++;
            }
          }
        } else {
          errorCount++;
        }
      } catch (err) {
        console.error('Global slip reading error:', err);
        errorCount++;
      } finally {
        setGlobalSlipProgress({
          current: i + 1,
          completed: i + 1,
          total: totalFiles,
          success: successCount,
          skip: skipCount,
          error: errorCount
        });
      }
    }

    if (savedBatch.length > 0) {
      setTransactions(prev => [...savedBatch, ...prev]);
    }

    if (totalFiles === 1 && lastResult) {
      let finalNote = lastResult.note || 'สลิปโอนเงิน';
      if (lastResult.ref) finalNote += ` (Ref: ${lastResult.ref})`;

      const txType = lastResult.type || 'expense';
      const scopedCats = filterCategoriesForWallet(categories, targetWalletId, txType);
      const learnedCat = findLearnedCategoryForCounterparty(transactions, scopedCats, lastResult.counterparty, txType);
      const matchedCat = learnedCat || (lastResult.categoryName
        ? (scopedCats.find(c =>
            c.name.toLowerCase() === lastResult.categoryName.toLowerCase() || lastResult.categoryName.includes(c.name)
          ) || scopedCats.find(c => c.name === 'อื่นๆ'))
        : null);

      setEditTx(null);
      setPrefillTx({
        amount: lastResult.amount || '',
        type: txType,
        date: lastResult.date || toLocalDateString(new Date()),
        note: finalNote,
        categoryId: matchedCat?.id || '',
        walletId: targetWalletId
      });
      setActiveTab('add');
      if (lastResult.isSelfTransfer) {
        showNotification('ตรวจพบสลิปโอนเข้าบัญชีตัวเอง กรุณาตรวจสอบก่อนบันทึก', 'warning');
      } else if (lastResult.lowConfidence && !learnedCat) {
        const pct = typeof lastResult.confidence === 'number' ? Math.round(lastResult.confidence * 100) : 0;
        showNotification(`อ่านสลิปแล้ว (AI มั่นใจ ${pct}% — กรุณาตรวจสอบหมวดหมู่)`, 'warning');
      } else {
        showNotification('อ่านสลิปสำเร็จ กรุณาตรวจสอบและกดบันทึก', 'success');
      }
    } else if (totalFiles > 1) {
      let msg = `บันทึกสำเร็จ ${successCount} รายการ`;
      if (skipCount > 0) {
        const dateHint = duplicateDates.size > 0 ? `: ${Array.from(duplicateDates).slice(0, 2).join(', ')}` : '';
        msg += `, ข้าม ${skipCount} (ซ้ำ${dateHint})`;
      }
      if (errorCount > 0) msg += `, ผิดพลาด ${errorCount}`;
      showNotification(msg, successCount > 0 ? 'success' : 'warning');
      if (successCount > 0) setActiveTab('history');
    } else if (duplicateSingleDate !== null) {
      showNotification(
        duplicateSingleDate
          ? `สลิปนี้บันทึกไว้แล้วเมื่อวันที่ ${duplicateSingleDate}`
          : 'สลิปนี้บันทึกข้อมูลแล้ว',
        'warning'
      );
    } else {
      showNotification('ไม่สามารถอ่านข้อมูลสลิปได้', 'error');
    }
    } finally {
      setGlobalSlipLoading(false);
      setGlobalSlipProgress(null);
      if (globalSlipInputRef.current) globalSlipInputRef.current.value = '';
    }
  };

  if (authLoading || dataLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
        <div className="w-12 h-12 border-4 border-gold-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <InstallPromptBanner showNotification={showNotification} />
        <ScreenAuth />
      </>
    );
  }

  if (isPasswordRecovery) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center px-3 py-6">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setRecoveryError('');
            if (recoveryPw.length < 6) {
              setRecoveryError('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
              return;
            }
            if (recoveryPw !== recoveryConfirm) {
              setRecoveryError('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน');
              return;
            }
            setRecoverySaving(true);
            const res = await changePassword('', recoveryPw, { skipCurrentCheck: true });
            setRecoverySaving(false);
            if (!res.success) {
              setRecoveryError(res.message || 'ตั้งรหัสผ่านใหม่ไม่สำเร็จ');
              return;
            }
            setRecoveryPw('');
            setRecoveryConfirm('');
            clearPasswordRecovery();
            showNotification('ตั้งรหัสผ่านใหม่เรียบร้อยแล้ว', 'success');
          }}
          className="max-w-sm w-full glass-dark border border-white/10 rounded-2xl p-5 shadow-2xl space-y-4"
        >
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gold-primary/15 text-gold-primary flex items-center justify-center">
              <Icons.Lock size={28} />
            </div>
            <h1 className="text-xl font-black text-white">ตั้งรหัสผ่านใหม่</h1>
            <p className="text-xs text-gray-500 font-bold break-all">{user?.email}</p>
          </div>

          {recoveryError && (
            <div className="p-3 bg-red-500/10 border border-red-500/25 rounded-xl text-xs text-red-400 font-bold text-center">
              {recoveryError}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">รหัสผ่านใหม่</label>
            <input
              type="password"
              value={recoveryPw}
              onChange={e => setRecoveryPw(e.target.value)}
              placeholder="อย่างน้อย 6 ตัวอักษร"
              minLength={6}
              required
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">ยืนยันรหัสผ่านใหม่</label>
            <input
              type="password"
              value={recoveryConfirm}
              onChange={e => setRecoveryConfirm(e.target.value)}
              placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
              minLength={6}
              required
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40"
            />
          </div>

          <button
            type="submit"
            disabled={recoverySaving}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all disabled:opacity-50"
          >
            {recoverySaving ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่'}
          </button>

          <button
            type="button"
            onClick={clearPasswordRecovery}
            className="w-full py-2 text-xs font-bold text-gray-500 hover:text-white transition-colors"
          >
            ข้ามไปหน้าหลัก
          </button>
        </form>
      </div>
    );
  }

  if (user.is_blocked) {
    return (
      <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-6">
        <div className="max-w-sm w-full glass-dark border border-red-500/30 rounded-2xl p-8 text-center shadow-2xl">
          <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-500">
            <Icons.Ban size={32} />
          </div>
          <h1 className="text-xl font-black mb-2">บัญชีถูกระงับการใช้งาน</h1>
          <p className="text-xs text-gray-400 font-bold mb-6 leading-relaxed">
            บัญชีของคุณถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบเพื่อสอบถามรายละเอียดเพิ่มเติม
          </p>
          <button
            onClick={logout}
            className="w-full py-3.5 rounded-xl bg-red-500/20 border border-red-500/30 text-red-400 font-black text-sm active:scale-95 transition-all"
          >
            ออกจากระบบ
          </button>
        </div>
      </div>
    );
  }

  if (showAdmin && isAdmin) {
    return (
      <div className="bg-[#0a0a0a] min-h-screen text-white font-sans selection:bg-gold-primary/30">
        <div className="max-w-md mx-auto relative min-h-screen">
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
                <div className="w-10 h-10 border-4 border-gold-primary border-t-transparent rounded-full animate-spin" />
              </div>
            }
          >
            <ScreenAdmin onBack={() => setShowAdmin(false)} showNotification={showNotification} />
          </Suspense>
        </div>
        {notification && (
          <div className="fixed top-10 inset-x-0 z-[250] flex justify-center px-4 pointer-events-none">
            <div
              className={`max-w-sm px-6 py-3.5 rounded-2xl shadow-2xl glass-dark border text-white font-black text-sm animate-slide-down pointer-events-auto ${
                notification.type === 'error'
                  ? 'border-red-500/50'
                  : notification.type === 'warning'
                  ? 'border-amber-400/50'
                  : 'border-gold-primary/30'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                    notification.type === 'error'
                      ? 'bg-red-500'
                      : notification.type === 'warning'
                      ? 'bg-amber-400'
                      : 'gold-bg'
                  }`}
                ></div>
                <span>{notification.msg}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-[#0a0a0a] min-h-screen text-white font-sans selection:bg-gold-primary/30">
      <InstallPromptBanner showNotification={showNotification} />
      <div className="max-w-md mx-auto relative min-h-screen">
        {activeTab === 'dashboard' && (
          <ScreenDashboard
            activeWalletId={activeWalletId}
            setActiveWalletId={setActiveWalletId}
            showNotification={showNotification}
            onSelectCategory={(preset) => {
              setHistoryPresetFilter(preset);
              setActiveTab('history');
            }}
          />
        )}
        {activeTab === 'add' && (
          <ScreenAdd
            editTx={editTx}
            setEditTx={setEditTx}
            prefillTx={prefillTx}
            setPrefillTx={setPrefillTx}
            setActiveTab={setActiveTab}
            showNotification={showNotification}
            requestConfirm={requestConfirm}
            setActiveWalletId={(id) => setActiveWalletId(prev => (prev === 'all' ? 'all' : id))}
          />
        )}
        {activeTab === 'history' && (
          <ScreenHistory
            activeWalletId={activeWalletId}
            setActiveWalletId={setActiveWalletId}
            setEditTx={setEditTx}
            setActiveTab={setActiveTab}
            onSelectModeChange={setHistorySelectMode}
            showNotification={showNotification}
            presetFilter={historyPresetFilter}
            onConsumePreset={() => setHistoryPresetFilter(null)}
            filters={historyFilters}
            setFilters={setHistoryFilters}
            onResetFilters={() => setHistoryFilters(getDefaultHistoryFilters())}
            returnTarget={historyReturnTarget}
            onBeforeEditTx={(target) => setHistoryReturnTarget(target)}
            onConsumeReturnTarget={() => setHistoryReturnTarget(null)}
          />
        )}
        {activeTab === 'savings' && (
          <ScreenSavings requestConfirm={requestConfirm} showNotification={showNotification} />
        )}
        {activeTab === 'settings' && (
          <ScreenSettings
            showNotification={showNotification}
            requestConfirm={requestConfirm}
            initialModal={pendingSettingsModal}
            onConsumeInitialModal={consumeDeepLink}
          />
        )}
        {activeTab === 'me' && (
          <ScreenMe
            onOpenAdmin={() => setShowAdmin(true)}
            onOpenOnboarding={() => setShowOnboarding(true)}
            showNotification={showNotification}
            initialModal={pendingSettingsModal}
            onConsumeInitialModal={consumeDeepLink}
          />
        )}
        {activeTab === 'admin' && isAdmin && (
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a]">
                <div className="w-10 h-10 border-4 border-gold-primary border-t-transparent rounded-full animate-spin" />
              </div>
            }
          >
            <ScreenAdmin onBack={() => setActiveTab('dashboard')} showNotification={showNotification} />
          </Suspense>
        )}

        {/* Bottom Navigation - Hide when adding/editing transaction or in select mode */}
        {activeTab !== 'add' && !historySelectMode && (
        <div className="fixed bottom-2 inset-x-0 z-50 pointer-events-none">
          <div className="max-w-md mx-auto px-2.5 sm:px-4">
            <nav className="relative pointer-events-auto w-full glass-dark border border-white/10 px-1.5 sm:px-3 py-2.5 flex items-center justify-between rounded-2xl shadow-2xl">
              <button
                onClick={() => setActiveTab('dashboard')}
                className={`w-12 flex flex-col items-center gap-0.5 py-1 transition-all ${activeTab === 'dashboard' ? 'gold-text' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.PieChart size={20} />
                <span className="text-[0.625rem] font-bold">สรุป</span>
              </button>
              <button
                onClick={() => setActiveTab('history')}
                className={`w-12 flex flex-col items-center gap-0.5 py-1 transition-all ${activeTab === 'history' ? 'gold-text' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.List size={20} />
                <span className="text-[0.625rem] font-bold">ประวัติ</span>
              </button>
              <button
                onClick={() => setActiveTab('savings')}
                className={`w-12 flex flex-col items-center gap-0.5 py-1 transition-all ${activeTab === 'savings' ? 'gold-text' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.Wallet size={20} />
                <span className="text-[0.625rem] font-bold">การเงิน</span>
              </button>
              <button
                onClick={() => setActiveTab('settings')}
                className={`w-12 flex flex-col items-center gap-0.5 py-1 transition-all ${activeTab === 'settings' ? 'gold-text' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.Settings size={20} />
                <span className="text-[0.625rem] font-bold">ตั้งค่า</span>
              </button>
              <button
                onClick={() => setActiveTab('me')}
                className={`w-12 flex flex-col items-center gap-0.5 py-1 transition-all ${activeTab === 'me' ? 'gold-text' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.User size={20} />
                <span className="text-[0.625rem] font-bold">ฉัน</span>
              </button>
              <button
                onClick={() => { setEditTx(null); setPrefillTx(null); setHistoryReturnTarget(null); setActiveTab('add'); }}
                className="absolute left-1/2 -translate-x-1/2 -top-14 w-16 h-16 gold-bg rounded-2xl flex items-center justify-center text-black border-[5px] border-[#0a0a0a] active:scale-90 transition-all nav-add-glow"
              >
                <Icons.PlusCircle size={30} />
              </button>
            </nav>
          </div>
        </div>
        )}

        {/* Notification */}
        {notification && (
          <div className="fixed top-10 inset-x-0 z-[200] flex justify-center px-4 pointer-events-none">
            <div
              className={`max-w-sm px-6 py-3.5 rounded-2xl shadow-2xl glass-dark border text-white font-black text-sm animate-slide-down pointer-events-auto ${
                notification.type === 'error'
                  ? 'border-red-500/50'
                  : notification.type === 'warning'
                  ? 'border-amber-400/50'
                  : 'border-gold-primary/30'
              }`}
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                    notification.type === 'error'
                      ? 'bg-red-500'
                      : notification.type === 'warning'
                      ? 'bg-amber-400'
                      : 'gold-bg'
                  }`}
                ></div>
                <span>{notification.msg}</span>
              </div>
            </div>
          </div>
        )}

        {/* Quick Action Floating Buttons (Slip Left + Voice Right) - Aligned with navbar */}
        {activeTab !== 'add' && !historySelectMode && (
          <div className="fixed bottom-[84px] left-0 right-0 mx-auto max-w-md px-2.5 sm:px-4 flex justify-between items-center pointer-events-none z-50">
            <div>
              {pkgFeatures.slip_reader && (
                <>
                  <button
                    onClick={() => globalSlipInputRef.current?.click()}
                    disabled={globalSlipLoading}
                    title="เพิ่มรายการจากสลิป"
                    className={`pointer-events-auto w-12 h-12 rounded-full flex items-center justify-center shadow-xl transition-all active:scale-90 ${globalSlipLoading ? 'bg-amber-400 text-black animate-pulse shadow-amber-400/40' : 'gold-bg text-black'}`}
                  >
                    <Icons.ImageIcon size={20} />
                  </button>
                  <input
                    type="file"
                    ref={globalSlipInputRef}
                    onChange={handleGlobalSlipUpload}
                    accept="image/*"
                    multiple
                    className="hidden"
                  />
                </>
              )}
            </div>
            <div>
              {!/Line/i.test(navigator.userAgent) && pkgFeatures.voice && (
                <button
                  onClick={handleGlobalVoiceAdd}
                  title="เพิ่มรายการด้วยเสียง"
                  className={`pointer-events-auto w-12 h-12 rounded-full flex items-center justify-center shadow-xl transition-all active:scale-90 ${isGlobalListening ? 'bg-red-500 text-white animate-pulse shadow-red-500/40' : 'gold-bg text-black'}`}
                >
                  <Icons.Mic size={20} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Blocking Slip Reading Progress Overlay */}
        <SlipProgressOverlay progress={globalSlipProgress} />

        {/* New User 3-Step Onboarding */}
        <OnboardingModal
          isOpen={showOnboarding}
          onClose={() => setShowOnboarding(false)}
          showNotification={showNotification}
        />

        {/* Confirm Modal */}
        <ConfirmModal
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          onConfirm={() => {
            confirmDialog.onConfirm();
            setConfirmDialog({ ...confirmDialog, isOpen: false });
          }}
          onCancel={() => setConfirmDialog({ ...confirmDialog, isOpen: false })}
        />
      </div>
    </div>
  );
}

export default App;
