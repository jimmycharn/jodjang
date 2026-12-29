import { useState, useEffect, useRef } from 'react';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import ThaiDateInput from '../ui/ThaiDateInput';
import SlipProgressOverlay from '../ui/SlipProgressOverlay';
import { toLocalDateString, formatThaiDateLong, generateId, filterCategoriesForWallet, getPrimaryWalletId, isWalletLocked } from '../../lib/utils';
import { processWithGemini, processAudioWithGemini } from '../../services/geminiService';
import { readSlipWithAI, findLearnedCategoryForCounterparty } from '../../lib/slipReader';
import { captureVoiceSmart } from '../../lib/voiceInput';
import { collectAllTags } from '../../lib/tags';

const DRAFT_KEY = 'jodjang_add_draft';
const LAST_PREFS_KEY = 'jodjang_last_tx_prefs';

const readDraft = () => {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const clearDraft = () => {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
};

const readLastPrefs = () => {
  try {
    const raw = localStorage.getItem(LAST_PREFS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const saveLastPrefs = (prefs) => {
  try {
    localStorage.setItem(LAST_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
};

const ScreenAdd = ({ editTx, setEditTx, prefillTx, setPrefillTx, setActiveTab, showNotification, requestConfirm, setActiveWalletId }) => {
  const { user } = useAuth();
  const { categories, wallets, transactions, setTransactions, saveTransaction, deleteTransaction, settings } = useData();
  const { features: pkgFeatures } = usePackage();
  const hasAnyAi = Boolean(pkgFeatures.voice || pkgFeatures.slip_reader);
  const primaryWalletId = getPrimaryWalletId(wallets) || wallets[0]?.id || '';
  const canUseWallet = (wId) => {
    if (!wId) return false;
    if (editTx && editTx.walletId === wId) return true;
    return !isWalletLocked(wId, wallets, pkgFeatures);
  };
  
  const savedDraft = !editTx && !prefillTx ? readDraft() : null;
  const lastPrefs = !editTx && !prefillTx && !savedDraft ? readLastPrefs() : null;
  const validLastWalletId = lastPrefs?.walletId && wallets.some(w => w.id === lastPrefs.walletId) && canUseWallet(lastPrefs.walletId)
    ? lastPrefs.walletId
    : null;
  const initialTx = editTx || prefillTx || savedDraft;
  const rawInitialWalletId = initialTx?.walletId || validLastWalletId || primaryWalletId;
  const initialWalletId = canUseWallet(rawInitialWalletId) ? rawInitialWalletId : primaryWalletId;
  const initialType = initialTx?.type || lastPrefs?.type || 'expense';
  const initialDate = initialTx?.date || (validLastWalletId && lastPrefs?.date ? lastPrefs.date : toLocalDateString(new Date()));
  const initialCategoryId = (() => {
    if (initialTx?.categoryId !== undefined) return initialTx.categoryId || '';
    if (validLastWalletId && lastPrefs?.categoryId) {
      const scoped = filterCategoriesForWallet(categories, initialWalletId, initialType);
      if (scoped.some(c => c.id === lastPrefs.categoryId)) return lastPrefs.categoryId;
    }
    return '';
  })();

  const [type, setType] = useState(initialType);
  const [amount, setAmount] = useState(initialTx && initialTx.amount !== undefined ? String(initialTx.amount) : '');
  const [date, setDate] = useState(initialDate);
  const [categoryId, setCategoryId] = useState(initialCategoryId);
  const [walletId, setWalletId] = useState(initialWalletId);
  const [note, setNote] = useState(initialTx?.note || '');
  const [aiText, setAiText] = useState(savedDraft?.aiText || '');
  const [aiLoading, setAiLoading] = useState(false);
  const [slipLoading, setSlipLoading] = useState(false);
  const [slipProgress, setSlipProgress] = useState(null);
  const [isListening, setIsListening] = useState(false);
  const [useAiMode, setUseAiMode] = useState(() => {
    if (editTx || prefillTx || !hasAnyAi) return false;
    if (savedDraft?.useAiMode !== undefined) return savedDraft.useAiMode;
    if (lastPrefs?.useAiMode !== undefined) return lastPrefs.useAiMode;
    return true;
  }); // Open manual review directly when editing, prefilled from slip, or package has no AI

  // Automatically fall back to manual mode if package has no AI (e.g. free or expired trial)
  useEffect(() => {
    if (!hasAnyAi && useAiMode) {
      setUseAiMode(false);
    }
  }, [hasAnyAi, useAiMode]);

  // Automatically snap back to primary wallet if current selected wallet becomes locked after package downgrade
  useEffect(() => {
    if (!editTx && walletId && primaryWalletId && isWalletLocked(walletId, wallets, pkgFeatures)) {
      setWalletId(primaryWalletId);
    }
  }, [editTx, walletId, primaryWalletId, wallets, pkgFeatures]);

  const handleModeChange = (nextUseAiMode) => {
    setUseAiMode(nextUseAiMode);
    if (!editTx) {
      const prev = readLastPrefs() || {};
      saveLastPrefs({ ...prev, useAiMode: nextUseAiMode });
    }
  };

  // Persist in-progress form draft so switching apps never loses unsaved input
  useEffect(() => {
    if (editTx) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        type, amount, date, categoryId, walletId, note, aiText, useAiMode
      }));
    } catch {
      // ignore storage quota errors
    }
  }, [editTx, type, amount, date, categoryId, walletId, note, aiText, useAiMode]);
  const aiInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const recogRef = useRef(null);
  const preserveDateRef = useRef(Boolean(editTx || prefillTx));

  const handleVoiceInput = async () => {
    const voiceResult = await captureVoiceSmart({
      controllerRef: recogRef,
      onListeningChange: setIsListening,
      showNotification
    });
    if (!voiceResult) return;

    if (voiceResult.mode === 'audio') {
      setAiLoading(true);
      showNotification('กำลังวิเคราะห์เสียงด้วย AI...');
      const walletCategories = filterCategoriesForWallet(categories, walletId);
      const res = await processAudioWithGemini(voiceResult.audioBase64, voiceResult.audioMimeType, walletCategories);
      setAiLoading(false);

      if (res.success) {
        const d = res.data;
        if (d.transcript) setAiText(d.transcript);
        const scopedCats = filterCategoriesForWallet(categories, walletId, d.type);
        const cat = scopedCats.find(c =>
          c.name.toLowerCase() === (d.categoryName || '').toLowerCase() || (d.categoryName || '').includes(c.name)
        ) || scopedCats.find(c => c.name === 'อื่นๆ') || scopedCats[0];

        const parsedAmount = Number(d.amount);
        const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

        const txData = {
          amount: hasValidAmount ? parsedAmount : 0,
          type: d.type,
          date: d.date,
          note: d.note,
          categoryId: cat?.id || '',
          walletId
        };

        setAmount(hasValidAmount ? String(parsedAmount) : '');
        setType(d.type);
        setNote(d.note);
        setDate(d.date);
        preserveDateRef.current = true;
        if (cat) setCategoryId(cat.id);

        if (!hasValidAmount) {
          setUseAiMode(false);
          showNotification('ไม่พบจำนวนเงิน กรุณาระบุราคาแล้วกดบันทึก', 'warning');
          return;
        }
        if (txData.categoryId && txData.walletId) {
          processSave(txData);
        } else {
          setUseAiMode(false);
          showNotification('AI วิเคราะห์เสร็จแล้ว กรุณาตรวจสอบหมวดหมู่', 'warning');
        }
      } else {
        showNotification(res.error, 'error');
      }
      return;
    }

    if (voiceResult.transcript) {
      const spokenText = aiText.trim() ? `${aiText.trim()} ${voiceResult.transcript}` : voiceResult.transcript;
      setAiText(spokenText);
      showNotification(`กำลังวิเคราะห์: "${spokenText}"...`);
      await handleAI(spokenText);
    }
  };

  useEffect(() => {
    if (!editTx && aiInputRef.current) {
      aiInputRef.current.focus();
    }
  }, [editTx]);

  const processSave = async (txData, { keepAdding = false } = {}) => {
    // Validate required fields
    if (!txData.amount || isNaN(txData.amount)) {
      showNotification('กรุณาระบุจำนวนเงิน', 'error');
      return false;
    }
    if (!txData.categoryId) {
      showNotification('กรุณาเลือกหมวดหมู่', 'error');
      return false;
    }
    if (!txData.walletId) {
      showNotification('กรุณาเลือกกระเป๋าเงิน', 'error');
      return false;
    }
    if ((!editTx || txData.walletId !== editTx.walletId) && isWalletLocked(txData.walletId, wallets, pkgFeatures)) {
      showNotification('กระเป๋านี้ถูกล็อก (อ่านอย่างเดียว) อัปเกรดแพ็คเกจเพื่อบันทึกรายการ', 'warning');
      return false;
    }
    
    const newTx = { ...txData, id: editTx ? editTx.id : generateId() };
    const result = await saveTransaction(newTx, !!editTx);
    if (!result?.success) {
      showNotification('บันทึกไม่สำเร็จ: ' + (result?.error || 'เกิดข้อผิดพลาด'), 'error');
      return false;
    }

    if (editTx) {
      setTransactions(prev => prev.map(t => t.id === editTx.id ? newTx : t));
    } else {
      setTransactions(prev => [newTx, ...prev]);
    }
    
    clearDraft();
    if (!editTx) {
      saveLastPrefs({
        walletId: newTx.walletId,
        type: newTx.type,
        date: newTx.date,
        categoryId: newTx.categoryId,
        useAiMode
      });
    }
    if (keepAdding && !editTx) {
      showNotification('บันทึกแล้ว — เพิ่มรายการถัดไปได้เลย', 'success');
      setAmount('');
      setNote('');
      preserveDateRef.current = false;
      setPrefillTx?.(null);
      return true;
    }

    showNotification('บันทึกรายการเรียบร้อย', 'success');
    setActiveWalletId(newTx.walletId);
    setActiveTab('history');
    setEditTx(null);
    setPrefillTx?.(null);
    return true;
  };

  const availableCategories = filterCategoriesForWallet(categories, walletId, type);

  // Reset categoryId if switching wallet/type makes the current category invalid for that wallet
  useEffect(() => {
    if (!categoryId) return;
    const stillValid = availableCategories.some(c => c.id === categoryId);
    if (!stillValid) {
      setCategoryId('');
    }
  }, [walletId, type]);

  const handleWalletSelect = (newWalletId) => {
    if (newWalletId === walletId) return;
    if (!canUseWallet(newWalletId)) {
      showNotification('กระเป๋านี้ถูกล็อก (อ่านอย่างเดียว) อัปเกรดแพ็คเกจเพื่อบันทึกรายการในกระเป๋านี้', 'warning');
      return;
    }
    setWalletId(newWalletId);
    if (!editTx && !preserveDateRef.current) {
      const prefs = readLastPrefs();
      if (prefs && prefs.walletId === newWalletId) {
        if (prefs.date) setDate(prefs.date);
        const scoped = filterCategoriesForWallet(categories, newWalletId, type);
        setCategoryId(scoped.some(c => c.id === prefs.categoryId) ? prefs.categoryId : '');
      } else {
        // Switched to a different wallet: reset date to today and let user pick category fresh
        setDate(toLocalDateString(new Date()));
        setCategoryId('');
      }
    }
  };

  const handleAI = async (overrideText) => {
    const textToAnalyze = typeof overrideText === 'string' ? overrideText : aiText;
    if (!textToAnalyze || !textToAnalyze.trim()) return;
    setAiLoading(true);

    const walletCategories = filterCategoriesForWallet(categories, walletId);
    const res = await processWithGemini(textToAnalyze, walletCategories);
    setAiLoading(false);

    if (res.success) {
      const d = res.data;
      const scopedCats = filterCategoriesForWallet(categories, walletId, d.type);
      const cat = scopedCats.find(c =>
        c.name.toLowerCase() === d.categoryName.toLowerCase() || d.categoryName.includes(c.name)
      ) || scopedCats.find(c => c.name === 'อื่นๆ') || scopedCats[0];
      
      const parsedAmount = Number(d.amount);
      const hasValidAmount = Number.isFinite(parsedAmount) && parsedAmount > 0;

      const txData = {
        amount: hasValidAmount ? parsedAmount : 0,
        type: d.type,
        date: d.date,
        note: d.note,
        categoryId: cat?.id || '',
        walletId: walletId
      };
      
      setAmount(hasValidAmount ? String(parsedAmount) : '');
      setType(d.type);
      setNote(d.note);
      setDate(d.date);
      preserveDateRef.current = true;
      if (cat) setCategoryId(cat.id);

      if (!hasValidAmount) {
        setUseAiMode(false);
        showNotification('ไม่พบจำนวนเงิน กรุณาระบุราคาแล้วกดบันทึก', 'warning');
        return;
      }
      
      if (txData.categoryId && txData.walletId) {
        processSave(txData);
      } else {
        setUseAiMode(false);
        showNotification('AI วิเคราะห์เสร็จแล้ว กรุณาตรวจสอบหมวดหมู่', 'warning');
      }
    } else {
      showNotification(res.error, 'error');
    }
  };

  const handleSlipUpload = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setSlipLoading(true);
    const totalFiles = files.length;
    setSlipProgress({ current: 1, completed: 0, total: totalFiles, success: 0, skip: 0, error: 0 });

    let successCount = 0;
    let skipCount = 0;
    let errorCount = 0;
    let lastResult = null;
    let duplicateSingleDate = null;
    const duplicateDates = new Set();
    const savedBatch = [];

    try {
    for (let i = 0; i < files.length; i++) {
      setSlipProgress({
        current: i + 1,
        completed: i,
        total: totalFiles,
        success: successCount,
        skip: skipCount,
        error: errorCount
      });
      const file = files[i];
      
      // Skip files larger than 5MB
      if (file.size > 5 * 1024 * 1024) {
        errorCount++;
        setSlipProgress({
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
        // Read file as base64
        const reader = new FileReader();
        const base64Promise = new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
        });
        reader.readAsDataURL(file);
        const base64Image = await base64Promise;

        const walletCatsForSlip = filterCategoriesForWallet(categories, walletId);
        const res = await readSlipWithAI(base64Image, {
          categories: walletCatsForSlip,
          userAccountNames: settings?.bank_account_names || ''
        });
        
        if (res) {
          // Check duplicate by ref (against existing transactions and current batch)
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

          // If single file, fill form for review
          if (totalFiles === 1) {
            lastResult = res;
          } else {
            // Multiple files: auto-save each one (same behavior as floating slip button)
            let finalNote = res.note || 'สลิปโอนเงิน';
            if (res.ref) finalNote += ` (Ref: ${res.ref})`;

            const txType = res.type || 'expense';
            const scopedCats = filterCategoriesForWallet(categories, walletId, txType);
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
              walletId: walletId,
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
      } catch (error) {
        console.error("Slip reading error:", error);
        errorCount++;
      } finally {
        setSlipProgress({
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

    // Handle results
    if (totalFiles === 1 && lastResult) {
      // Single file: fill form for review
      const txType = lastResult.type || 'expense';
      if (lastResult.amount) setAmount(String(lastResult.amount));
      setType(txType);
      if (lastResult.date) {
        setDate(lastResult.date);
        preserveDateRef.current = true;
      }
      
      let finalNote = lastResult.note || 'สลิปโอนเงิน';
      if (lastResult.ref) finalNote += ` (Ref: ${lastResult.ref})`;
      setNote(finalNote);

      const scopedCats = filterCategoriesForWallet(categories, walletId, txType);
      const learnedCat = findLearnedCategoryForCounterparty(transactions, scopedCats, lastResult.counterparty, txType);
      if (learnedCat) {
        setCategoryId(learnedCat.id);
      } else if (lastResult.categoryName) {
        const cat = scopedCats.find(c =>
          c.name.toLowerCase() === lastResult.categoryName.toLowerCase() || lastResult.categoryName.includes(c.name)
        ) || scopedCats.find(c => c.name === 'อื่นๆ') || scopedCats[0];
        if (cat) setCategoryId(cat.id);
      }

      setUseAiMode(false);
      if (lastResult.isSelfTransfer) {
        showNotification('ตรวจพบสลิปโอนเข้าบัญชีตัวเอง กรุณาตรวจสอบก่อนบันทึก', 'warning');
      } else if (lastResult.lowConfidence && !learnedCat) {
        const pct = typeof lastResult.confidence === 'number' ? Math.round(lastResult.confidence * 100) : 0;
        showNotification(`อ่านสลิปแล้ว (AI มั่นใจ ${pct}% — กรุณาตรวจสอบหมวดหมู่)`, 'warning');
      } else {
        showNotification('อ่านข้อมูลสำเร็จ กรุณาตรวจสอบและกดบันทึก', 'success');
      }
    } else if (totalFiles > 1) {
      // Multiple files: show summary & navigate to history if any saved
      let msg = `บันทึกสำเร็จ ${successCount} รายการ`;
      if (skipCount > 0) {
        const dateHint = duplicateDates.size > 0 ? `: ${Array.from(duplicateDates).slice(0, 2).join(', ')}` : '';
        msg += `, ข้าม ${skipCount} (ซ้ำ${dateHint})`;
      }
      if (errorCount > 0) msg += `, ผิดพลาด ${errorCount}`;
      showNotification(msg, successCount > 0 ? 'success' : 'warning');
      if (successCount > 0) {
        clearDraft();
        setActiveWalletId(walletId);
        setActiveTab('history');
      }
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
      setSlipLoading(false);
      setSlipProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    processSave({ amount: parseFloat(amount), type, date, categoryId, walletId, note });
  };

  const handleDelete = () => {
    requestConfirm('ลบรายการ?', 'ยืนยันลบรายการนี้?', async () => {
      const result = await deleteTransaction(editTx.id);
      if (!result?.success) {
        showNotification('ลบไม่สำเร็จ: ' + (result?.error || 'เกิดข้อผิดพลาด'), 'error');
        return;
      }
      setTransactions(p => p.filter(t => t.id !== editTx.id));
      showNotification('ลบรายการเรียบร้อย', 'success');
      setEditTx(null);
      setActiveTab('history');
    });
  };

  const todayStr = toLocalDateString(new Date());
  const yesterdayStr = toLocalDateString(new Date(Date.now() - 86400000));
  const isIncome = type === 'income';
  const quickAmounts = [50, 100, 500, 1000];

  const handleQuickAddAmount = (delta) => {
    const cur = parseFloat(amount) || 0;
    const next = Math.round((cur + delta) * 100) / 100;
    setAmount(String(next));
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex flex-col max-w-md mx-auto w-full">
      {/* Compact Header with inline AI/Manual Toggle */}
      <div className="py-3.5 px-3 sm:px-4 flex justify-between items-center gap-2">
        {editTx ? (
          <button
            type="button"
            onClick={handleDelete}
            title="ลบรายการ"
            className="p-2 rounded-xl bg-red-500/10 border border-red-500/20 text-red-500 hover:bg-red-500/20 active:scale-95 transition-all"
          >
            <Icons.Trash2 size={18} />
          </button>
        ) : (
          <div className="w-9" />
        )}

        <div className="flex flex-col items-center">
          <h2 className="text-lg font-black text-white tracking-tight leading-tight">
            {editTx ? 'แก้ไขรายการ' : 'รายการใหม่'}
          </h2>
          {!editTx && hasAnyAi && (
            <div className="mt-1.5 flex gap-1 bg-white/5 p-1 rounded-full border border-white/10">
              <button
                type="button"
                onClick={() => handleModeChange(true)}
                className={`px-3.5 py-1 rounded-full font-black text-[0.6875rem] transition-all flex items-center gap-1.5 cursor-pointer ${useAiMode ? 'gold-bg text-black shadow-sm' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.Sparkles size={12} />
                AI
              </button>
              <button
                type="button"
                onClick={() => handleModeChange(false)}
                className={`px-3.5 py-1 rounded-full font-black text-[0.6875rem] transition-all flex items-center gap-1.5 cursor-pointer ${!useAiMode ? 'gold-bg text-black shadow-sm' : 'text-gray-500 hover:text-gray-300'}`}
              >
                <Icons.Edit size={12} />
                ป้อนเอง
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => { clearDraft(); setEditTx(null); setPrefillTx?.(null); setActiveTab('history'); }}
          title="ปิด"
          className="p-2 rounded-xl bg-white/5 border border-white/10 text-gray-400 hover:text-white active:scale-95 transition-all"
        >
          <Icons.X size={18} />
        </button>
      </div>

      {/* Wallet Selector */}
      <div className="px-2.5 sm:px-4 mb-3 w-full overflow-x-auto hide-scroll">
        <div className="flex gap-1.5 w-max mx-auto py-0.5">
          {wallets.map(w => {
            const locked = !canUseWallet(w.id);
            const active = walletId === w.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => handleWalletSelect(w.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-black whitespace-nowrap shrink-0 transition-all border flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                  active
                    ? 'gold-bg text-black border-gold-primary shadow-md shadow-gold-900/20'
                    : locked
                    ? 'bg-white/[0.02] text-gray-500 border-white/5 opacity-55'
                    : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                }`}
                title={locked ? 'อัปเกรดแพ็คเกจเพื่อบันทึกรายการในกระเป๋านี้' : w.name}
              >
                {locked ? <Icons.Lock size={11} className="shrink-0" /> : <Icons.Wallet size={12} className="shrink-0 opacity-75" />}
                <span>{w.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* AI Input - Show when AI mode is on, package has AI, and not editing */}
      {!editTx && hasAnyAi && useAiMode && (
        <div className="px-2.5 sm:px-4 mb-5 space-y-3">
          <div className={`glass-dark rounded-2xl p-3.5 sm:p-4 border transition-all shadow-xl space-y-3 ${isListening ? 'border-red-500/50 shadow-red-500/20' : 'border-white/10'}`}>
            <div className="flex items-center gap-2 text-xs font-black gold-text">
              <Icons.Sparkles size={15} />
              <span>จดเร็วด้วย AI (พิมพ์ / พูด / โยนสลิป)</span>
            </div>

            <div className="relative flex items-center bg-white/5 border border-white/10 rounded-xl px-3 py-2.5 focus-within:border-gold-primary/40 transition-all">
              <input
                ref={aiInputRef}
                value={aiText}
                onChange={e => setAiText(e.target.value)}
                onKeyPress={e => e.key === 'Enter' && handleAI()}
                className="flex-1 bg-transparent outline-none text-sm font-bold text-white placeholder:text-gray-500 min-w-0"
                placeholder="เช่น 'กินข้าว 65 บาท', 'รับเงินเดือน 35000'..."
              />
              {aiText && (
                <button
                  type="button"
                  onClick={() => setAiText('')}
                  className="text-gray-500 hover:text-white ml-2"
                >
                  <Icons.X size={16} />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              {!/Line/i.test(navigator.userAgent) && pkgFeatures.voice && (
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-all active:scale-95 ${
                    isListening
                      ? 'bg-red-500 text-white border-red-400 animate-pulse'
                      : 'bg-white/5 text-white border-white/10 hover:border-gold-primary/40'
                  }`}
                >
                  <Icons.Mic size={16} />
                  {isListening ? 'กำลังฟัง...' : 'พูดด้วยเสียง'}
                </button>
              )}
              {pkgFeatures.slip_reader && (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={slipLoading}
                    className={`py-2.5 px-3 rounded-xl border text-xs font-black flex items-center justify-center gap-2 transition-all active:scale-95 ${
                      slipLoading
                        ? 'bg-amber-500/20 text-amber-400 border-amber-400/40 animate-pulse'
                        : 'bg-white/5 text-white border-white/10 hover:border-gold-primary/40'
                    }`}
                  >
                    <Icons.ImageIcon size={16} />
                    {slipLoading ? 'กำลังอ่านสลิป...' : 'อัปโหลดสลิป'}
                  </button>
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleSlipUpload}
                    accept="image/*"
                    multiple
                    className="hidden"
                  />
                </>
              )}
            </div>

            <button
              type="button"
              onClick={handleAI}
              disabled={aiLoading || slipLoading || !aiText.trim()}
              className="w-full py-3 gold-bg text-black rounded-xl font-black text-sm active:scale-[0.98] transition-all shadow-lg shadow-gold-900/20 disabled:opacity-45"
            >
              {aiLoading ? 'กำลังวิเคราะห์...' : slipLoading ? 'กำลังอ่านสลิป...' : 'วิเคราะห์และกรอกให้อัตโนมัติ'}
            </button>
          </div>
        </div>
      )}

      {/* Manual Input - Show when manual mode is on, package has no AI, OR when editing */}
      {(editTx || !hasAnyAi || !useAiMode) && (
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col px-2.5 sm:px-4 pb-10 space-y-3">
          {/* Hero Amount Stage Card */}
          <div className={`glass-dark rounded-2xl p-3.5 sm:p-4 border shadow-xl space-y-3 transition-colors ${
            isIncome ? 'border-green-500/25' : 'border-red-500/20'
          }`}>
            {/* Full-width Type Segmented Switch */}
            <div className="grid grid-cols-2 gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10">
              <button
                type="button"
                onClick={() => setType('expense')}
                className={`py-2 rounded-lg font-black text-xs transition-all cursor-pointer ${
                  !isIncome
                    ? 'bg-red-500 text-white shadow-md shadow-red-500/25'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                รายจ่าย
              </button>
              <button
                type="button"
                onClick={() => setType('income')}
                className={`py-2 rounded-lg font-black text-xs transition-all cursor-pointer ${
                  isIncome
                    ? 'bg-green-500 text-white shadow-md shadow-green-500/25'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                รายรับ
              </button>
            </div>

            {/* Big Tabular Amount Input */}
            <div className="relative flex items-center justify-center py-1">
              <span className={`text-3xl sm:text-4xl font-black mr-1.5 select-none ${
                amount ? (isIncome ? 'text-green-500' : 'text-red-500') : 'text-gray-500'
              }`}>
                {isIncome ? '+฿' : '-฿'}
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                className={`amount-input text-5xl sm:text-6xl font-black bg-transparent text-center outline-none tracking-tight tabular-nums w-48 sm:w-56 ${
                  amount ? (isIncome ? 'text-green-500' : 'text-red-500') : 'text-white'
                }`}
                placeholder="0"
              />
              {amount && (
                <button
                  type="button"
                  onClick={() => setAmount('')}
                  title="ล้างตัวเลข"
                  className="absolute right-1 p-1.5 rounded-full bg-white/5 text-gray-500 hover:text-white transition-colors"
                >
                  <Icons.X size={15} />
                </button>
              )}
            </div>

            {/* 1-Tap Quick Additive Amount Chips */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              {quickAmounts.map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => handleQuickAddAmount(v)}
                  className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[0.6875rem] font-black text-gray-400 hover:text-white hover:border-gold-primary/40 active:scale-95 transition-all tabular-nums cursor-pointer"
                >
                  +{v.toLocaleString()}
                </button>
              ))}
            </div>

            {/* Date Picker + Quick Today/Yesterday */}
            <div className="flex items-center gap-1.5 pt-2 border-t border-white/10">
              <ThaiDateInput
                value={date}
                onChange={setDate}
                className="flex-1 min-w-0 bg-white/5 border border-white/10 px-3 py-2 rounded-xl text-xs font-bold text-gray-300 focus-within:border-gold-primary/40 transition-all"
              />
              <button
                type="button"
                onClick={() => setDate(todayStr)}
                className={`px-2.5 py-2 rounded-xl text-[0.6875rem] font-black border transition-all shrink-0 cursor-pointer active:scale-95 ${
                  date === todayStr
                    ? 'gold-bg text-black border-gold-primary'
                    : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                }`}
              >
                วันนี้
              </button>
              <button
                type="button"
                onClick={() => setDate(yesterdayStr)}
                className={`px-2.5 py-2 rounded-xl text-[0.6875rem] font-black border transition-all shrink-0 cursor-pointer active:scale-95 ${
                  date === yesterdayStr
                    ? 'gold-bg text-black border-gold-primary'
                    : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                }`}
              >
                เมื่อวาน
              </button>
            </div>
          </div>

          {/* Details & Categories Card */}
          <div className="glass-dark rounded-2xl p-3.5 sm:p-4 border border-white/10 shadow-xl space-y-4">
            {/* Ultra-Compact Single-Row Scrollable Category Pills */}
            <div>
              <div className="flex items-center justify-between mb-2 ml-0.5">
                <label className="text-xs font-black text-gray-500 uppercase tracking-wider">หมวดหมู่</label>
                <span className="text-[0.6875rem] font-bold text-gray-500">{availableCategories.length} หมวด</span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto hide-scroll pb-0.5">
                {availableCategories.map(cat => {
                  const selected = categoryId === cat.id;
                  const catColor = cat.color || '#D4AF37';
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategoryId(cat.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-black shrink-0 transition-all border cursor-pointer active:scale-95 ${
                        selected
                          ? 'gold-bg text-black border-gold-primary shadow-sm'
                          : 'bg-white/5 text-gray-400 border-white/10 hover:text-white hover:border-white/25'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: catColor,
                          boxShadow: selected ? '0 0 0 1.5px rgba(0,0,0,0.25)' : 'none'
                        }}
                      />
                      <span className="whitespace-nowrap">{cat.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Note & Quick #Tags */}
            <div className="space-y-2">
              <label className="text-xs font-black text-gray-500 uppercase tracking-wider block ml-0.5">
                รายละเอียด (ใส่ #แท็ก ได้)
              </label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                className="w-full p-3 bg-white/5 border border-white/10 rounded-xl outline-none text-sm font-bold text-white focus:border-gold-primary/40 transition-all placeholder:text-gray-500"
                placeholder="บันทึกเพิ่มเติม เช่น กาแฟ #งาน #ทริปญี่ปุ่น..."
              />
              {(() => {
                const userTags = collectAllTags(transactions).slice(0, 6).map(x => x.tag);
                const quickTags = userTags.length > 0 ? userTags : ['ลดหย่อนภาษี', 'ทริปเที่ยว', 'งาน'];
                return (
                  <div className="flex items-center gap-1.5 overflow-x-auto hide-scroll pb-0.5">
                    {quickTags.map(tag => {
                      const token = `#${tag}`;
                      const active = note.toLowerCase().includes(token.toLowerCase());
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setNote(prev => prev.replace(new RegExp(`\\s?#${tag}`, 'i'), '').trim());
                            } else {
                              setNote(prev => (prev.trim() ? `${prev.trim()} ${token}` : token));
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[0.6875rem] font-black whitespace-nowrap border transition-all cursor-pointer ${
                            active ? 'gold-bg text-black border-gold-primary' : 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                          }`}
                        >
                          {token}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            {/* Action Buttons */}
            <div className={`grid gap-2 pt-1 ${!editTx ? 'grid-cols-3' : 'grid-cols-1'}`}>
              {!editTx && (
                <button
                  type="button"
                  onClick={() => processSave({ amount: parseFloat(amount), type, date, categoryId, walletId, note }, { keepAdding: true })}
                  className="col-span-1 py-3.5 bg-white/5 border border-gold-primary/40 gold-text rounded-xl font-black text-xs hover:border-gold-primary active:scale-[0.98] transition-all cursor-pointer"
                >
                  + เพิ่มต่อ
                </button>
              )}
              <button
                type="submit"
                className={`${!editTx ? 'col-span-2' : 'col-span-1'} py-3.5 gold-bg text-black rounded-xl font-black text-sm shadow-xl shadow-gold-900/25 active:scale-[0.98] transition-all cursor-pointer`}
              >
                {editTx ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}
              </button>
            </div>
          </div>
        </form>
      )}
      <SlipProgressOverlay progress={slipProgress} />
    </div>
  );
};

export default ScreenAdd;
