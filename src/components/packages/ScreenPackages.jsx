import { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { usePackage } from '../../context/PackageContext';
import { supabase } from '../../lib/supabase';
import { Icons } from '../ui/Icons';
import ConfirmModal from '../ui/ConfirmModal';
import { formatCurrency } from '../../lib/utils';
import { generatePromptPayPayload, isPromptPayId } from '../../lib/promptpay';
import { compressSlipImage } from '../../lib/slipReader';
import { useBackHandler } from '../../hooks/useBackHandler';

const ScreenPackages = ({ onClose, showNotification }) => {
  const { userVisiblePackages, currentPackage, subscription, subscribe, fetchSubscription, fetchPackages } = usePackage();
  const [selectedPkg, setSelectedPkg] = useState(null);
  const [selectedCycle, setSelectedCycle] = useState('monthly'); // 'monthly' | 'yearly'
  const [cardCycles, setCardCycles] = useState({}); // { [pkgId]: 'monthly' | 'yearly' }
  const [confirmFreePkg, setConfirmFreePkg] = useState(null);
  const [step, setStep] = useState('list'); // 'list' | 'payment' | 'slip' | 'success' | 'pending'
  const [processing, setProcessing] = useState(false);

  // Admin bank accounts & PromptPay QR
  const [bankAccounts, setBankAccounts] = useState([]);
  const [selectedBankId, setSelectedBankId] = useState('');
  const [qrUrl, setQrUrl] = useState(null);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [promoError, setPromoError] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  // SlipOK upload state
  const [slipFile, setSlipFile] = useState(null);
  const [slipPreview, setSlipPreview] = useState(null);
  const [verifiedInfo, setVerifiedInfo] = useState(null);
  const slipInputRef = useRef(null);

  // Android/Browser Back button step-by-step navigation inside Package Checkout (cumulative layers)
  useBackHandler(step !== 'list', () => {
    if (step === 'success' || step === 'pending') {
      onClose();
    } else {
      setStep('list');
      setSelectedPkg(null);
    }
  });
  useBackHandler(step === 'slip', () => setStep('payment'));
  useBackHandler(Boolean(confirmFreePkg), () => setConfirmFreePkg(null));

  useEffect(() => {
    // Always fetch fresh packages when opening and keep synced even if Realtime publication is not yet enabled
    fetchPackages();
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchPackages();
    }, 10000);
    return () => clearInterval(interval);
  }, [fetchPackages]);

  // If Admin hides/deactivates a package while the user is confirming or paying for it, close immediately
  useEffect(() => {
    const visibleIds = new Set(userVisiblePackages.map(p => p.id));
    if (confirmFreePkg && !visibleIds.has(confirmFreePkg.id)) {
      setConfirmFreePkg(null);
      showNotification?.('แพ็คเกจนี้ถูกปิดการแสดงผลโดยผู้ดูแลระบบแล้ว', 'warning');
    }
    if (selectedPkg && (step === 'payment' || step === 'slip') && !visibleIds.has(selectedPkg.id)) {
      setSelectedPkg(null);
      setStep('list');
      showNotification?.('แพ็คเกจนี้ถูกปิดการแสดงผลโดยผู้ดูแลระบบแล้ว', 'warning');
    }
  }, [userVisiblePackages, confirmFreePkg, selectedPkg, step, showNotification]);

  useEffect(() => {
    const loadAdminBanks = async () => {
      const { data, error } = await supabase
        .from('admin_bank_accounts')
        .select('*')
        .eq('is_active', true)
        .order('sort_order')
        .order('created_at', { ascending: false });
      if (!error && data && data.length > 0) {
        setBankAccounts(data);
        setSelectedBankId(data[0].id);
      }
    };
    loadAdminBanks();
  }, []);

  const selectedBank = bankAccounts.find(b => b.id === selectedBankId) || null;
  const canGenerateQr = Boolean(
    selectedBank &&
    (selectedBank.account_type === 'promptpay' || isPromptPayId(selectedBank.account_no)) &&
    isPromptPayId(selectedBank.account_no)
  );

  const isSelectedYearlyDual = Boolean(
    selectedPkg?.features?.enable_yearly_option &&
    Number(selectedPkg?.features?.yearly_price) > 0 &&
    selectedCycle === 'yearly'
  );
  const basePrice = isSelectedYearlyDual
    ? Number(selectedPkg.features.yearly_price)
    : (Number(selectedPkg?.price) || 0);
  const discountAmount = appliedPromo
    ? appliedPromo.discount_type === 'percent'
      ? Math.round((basePrice * Math.min(100, Math.max(0, Number(appliedPromo.discount_value || 0)))) / 100)
      : Math.min(basePrice, Math.max(0, Number(appliedPromo.discount_value || 0)))
    : 0;
  const finalPrice = Math.max(0, basePrice - discountAmount);

  const handleApplyPromo = async () => {
    const clean = promoInput.trim().toUpperCase();
    if (!clean) return;
    setPromoChecking(true);
    setPromoError('');
    try {
      const { data, error } = await supabase
        .from('promo_codes')
        .select('*')
        .ilike('code', clean)
        .eq('is_active', true)
        .maybeSingle();

      if (error || !data) {
        setAppliedPromo(null);
        setPromoError('ไม่พบโค้ดส่วนลดนี้ หรือโค้ดถูกปิดใช้งานแล้ว');
      } else if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) {
        setAppliedPromo(null);
        setPromoError('โค้ดส่วนลดนี้หมดอายุแล้ว');
      } else if (data.max_uses && Number(data.used_count || 0) >= Number(data.max_uses)) {
        setAppliedPromo(null);
        setPromoError('โค้ดส่วนลดนี้ถูกใช้ครบจำนวนสิทธิ์แล้ว');
      } else {
        setAppliedPromo(data);
        setPromoError('');
        showNotification?.(`ใช้โค้ด ${data.code} สำเร็จ!`, 'success');
      }
    } catch {
      setPromoError('ตรวจสอบโค้ดไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setPromoChecking(false);
    }
  };

  // Generate real EMVCo PromptPay QR whenever selected bank or final discounted price changes
  useEffect(() => {
    if (!canGenerateQr || !selectedPkg || finalPrice <= 0) {
      setQrUrl(null);
      return;
    }
    const payload = generatePromptPayPayload(selectedBank.account_no, finalPrice);
    QRCode.toDataURL(payload, { width: 220, margin: 2 })
      .then(url => setQrUrl(url))
      .catch(() => setQrUrl(null));
  }, [canGenerateQr, selectedBank, selectedPkg, finalPrice]);

  const handleSelectPackage = (pkg, cycleOverride = null) => {
    const hasDual = Boolean(pkg.features?.enable_yearly_option && Number(pkg.features?.yearly_price) > 0 && Number(pkg.price) > 0);
    const chosenCycle = hasDual ? (cycleOverride || cardCycles[pkg.id] || 'monthly') : (pkg.features?.billing_cycle || 'days');
    const isCurrentPaidRenewable =
      currentPackage?.id === pkg.id &&
      Number(pkg.price) > 0 &&
      (Number(pkg.duration_days) > 0 || hasDual);
    if (currentPackage?.id === pkg.id && !isCurrentPaidRenewable) return;
    if (Number(pkg.price) <= 0) {
      setConfirmFreePkg(pkg);
      return;
    }
    setSelectedPkg(pkg);
    setSelectedCycle(chosenCycle);
    setSlipFile(null);
    setSlipPreview(null);
    setPromoInput('');
    setAppliedPromo(null);
    setPromoError('');
    setStep('payment');
  };

  const handleConfirmFreePackage = async (pkg) => {
    if (!pkg || processing) return;
    setProcessing(true);
    const result = await subscribe(pkg.id, 'free');
    setProcessing(false);
    setConfirmFreePkg(null);

    if (result.success) {
      setSelectedPkg(pkg);
      setStep('success');
      showNotification?.(`เปลี่ยนเป็นแพ็คเกจ ${pkg.name} แล้ว`, 'success');
    } else {
      showNotification?.(result.message || 'เกิดข้อผิดพลาด', 'error');
    }
  };

  const handleSlipFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      showNotification?.('รองรับเฉพาะไฟล์ JPG, PNG, WEBP', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showNotification?.('ไฟล์ต้องมีขนาดไม่เกิน 5MB', 'error');
      return;
    }
    setSlipFile(file);
    const reader = new FileReader();
    reader.onloadend = () => setSlipPreview(reader.result);
    reader.readAsDataURL(file);
  };

  const handleVerifySlipSubmit = async () => {
    if (!selectedPkg || !slipPreview) {
      showNotification?.('กรุณาแนบรูปสลิปการโอนเงิน', 'error');
      return;
    }

    setProcessing(true);
    try {
      const optimizedSlip = await compressSlipImage(slipPreview, 1000, 0.82);
      const { data: { session } } = await supabase.auth.getSession();
      const response = await fetch('/api/verify-slip', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token || ''}`
        },
        body: JSON.stringify({
          base64Image: optimizedSlip,
          fileName: slipFile?.name || 'slip.jpg',
          packageId: selectedPkg.id,
          billingCycle: selectedCycle,
          bankAccountId: selectedBank?.id || null,
          promoCode: appliedPromo?.code || null
        })
      });

      const result = await response.json().catch(() => ({}));
      setProcessing(false);

      if (!response.ok || !result.success) {
        showNotification?.(result.error || 'ตรวจสอบสลิปไม่สำเร็จ', 'error');
        return;
      }

      if (result.approved) {
        setVerifiedInfo(result.slipData || null);
        await fetchSubscription();
        setStep('success');
        showNotification?.(`ยืนยันสลิปสำเร็จ! เปิดใช้งาน ${selectedPkg.name} แล้ว`, 'success');
      } else if (result.pending) {
        setStep('pending');
        showNotification?.(result.message || 'ส่งสลิปเรียบร้อย รอ Admin ตรวจสอบ', 'warning');
      }
    } catch (err) {
      setProcessing(false);
      showNotification?.('เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ: ' + err.message, 'error');
    }
  };

  const handleCopyAccount = (text, id = 'detail') => {
    const cleanNumber = String(text || '').replace(/[^0-9]/g, '') || text;
    navigator.clipboard?.writeText(cleanNumber);
    setCopiedId(id);
    setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), 2000);
    showNotification?.(`คัดลอกเลขบัญชี ${cleanNumber} แล้ว`, 'success');
  };

  const getPackageIcon = (slug) => {
    switch (slug) {
      case 'free': return <Icons.Package size={28} />;
      case 'monthly': return <Icons.Zap size={28} />;
      case 'yearly': return <Icons.Crown size={28} />;
      default: return <Icons.Package size={28} />;
    }
  };

  const getPackageColor = (slug) => {
    switch (slug) {
      case 'free': return { bg: 'bg-gray-500/20', text: 'text-gray-400', border: 'border-gray-500/30' };
      case 'monthly': return { bg: 'bg-blue-500/20', text: 'text-blue-400', border: 'border-blue-500/30' };
      case 'yearly': return { bg: 'bg-gold-primary/20', text: 'text-gold-primary', border: 'border-gold-primary/30' };
      default: return { bg: 'bg-gray-500/20', text: 'text-gray-400', border: 'border-gray-500/30' };
    }
  };

  const featureList = [
    { key: 'app_record', label: 'จดผ่านแอป', icon: <Icons.Edit size={16} /> },
    { key: 'voice', label: 'สั่งงานด้วยเสียง', icon: <Icons.Mic size={16} /> },
    { key: 'slip_reader', label: 'อ่านสลิป/ใบเสร็จ AI', icon: <Icons.ImageIcon size={16} /> },
    { key: 'ai_chat', label: 'แชทถาม AI วิเคราะห์การเงิน', icon: <Icons.Sparkles size={16} /> },
    { key: 'debt_manager', label: 'กู้-ยืม / บริหารหนี้', icon: <Icons.Users size={16} /> },
    { key: 'line_bot', label: 'LINE OA Bot จดผ่านแชทไลน์', icon: <Icons.Sparkles size={16} /> },
    { key: 'max_wallets', label: 'กระเป๋าเงินไม่จำกัด', icon: <Icons.Wallet size={16} /> },
    { key: 'transfer', label: 'โอนเงินระหว่างกระเป๋า', icon: <Icons.TrendingUp size={16} /> },
    { key: 'wallet_edit', label: 'เพิ่ม/ลบ/แก้ไขกระเป๋า', icon: <Icons.Settings size={16} /> },
    { key: 'csv_export', label: 'ส่งออกข้อมูล CSV / PDF', icon: <Icons.Download size={16} /> },
  ];

  // 1. Success Screen
  if (step === 'success' && selectedPkg) {
    const expiresAt = subscription?.expires_at ? new Date(subscription.expires_at) : null;
    return (
      <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col items-center justify-center max-w-md mx-auto w-full animate-scale-in px-4 py-6">
        <div className="w-24 h-24 rounded-full bg-green-500/20 flex items-center justify-center mb-8 animate-pulse">
          <Icons.Check size={48} className="text-green-400" />
        </div>
        <h2 className="text-2xl font-black text-white mb-2">
          {Number(selectedPkg.price) <= 0 ? 'เปลี่ยนแพ็คเกจแล้ว' : 'ชำระเงินสำเร็จ!'}
        </h2>
        <p className="text-gray-400 text-sm font-bold mb-2">แพ็คเกจ: {selectedPkg.name}</p>
        {Number(selectedPkg.price) > 0 && (
          <>
            <p className="text-gold-primary text-lg font-black mb-1">
              {formatCurrency(verifiedInfo?.amount || selectedPkg.price)}
            </p>
            {verifiedInfo?.transRef && (
              <p className="text-gray-500 text-xs font-bold mb-1">Ref: {verifiedInfo.transRef}</p>
            )}
            {expiresAt && (
              <p className="text-gray-500 text-xs font-bold">
                หมดอายุ: {expiresAt.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' })}
              </p>
            )}
          </>
        )}
        <button
          onClick={onClose}
          className="mt-10 w-full py-4 gold-bg text-black rounded-2xl font-black text-lg shadow-xl shadow-gold-900/20 active:scale-95 transition-all"
        >
          เสร็จสิ้น
        </button>
      </div>
    );
  }

  // 2. Pending Manual Review Screen (when SlipOK cannot auto-verify)
  if (step === 'pending' && selectedPkg) {
    return (
      <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col items-center justify-center max-w-md mx-auto w-full animate-scale-in px-4 py-6 text-center">
        <div className="w-24 h-24 rounded-full bg-amber-500/20 flex items-center justify-center mb-8">
          <Icons.Clock size={48} className="text-amber-400" />
        </div>
        <h2 className="text-2xl font-black text-white mb-2">ส่งสลิปเรียบร้อยแล้ว</h2>
        <p className="text-gray-400 text-sm font-bold mb-2">แพ็คเกจ: {selectedPkg.name} ({formatCurrency(selectedPkg.price)})</p>
        <p className="text-gray-500 text-xs font-bold leading-relaxed max-w-xs">
          ระบบส่งคำขอชำระเงินให้ Admin ตรวจสอบแล้ว แพ็คเกจของคุณจะเปิดใช้งานทันทีเมื่ออนุมัติ
        </p>
        <button
          onClick={onClose}
          className="mt-10 w-full py-4 gold-bg text-black rounded-2xl font-black text-lg shadow-xl shadow-gold-900/20 active:scale-95 transition-all"
        >
          กลับหน้าหลัก
        </button>
      </div>
    );
  }

  // 3. Slip Upload & SlipOK Verification Screen
  if (step === 'slip' && selectedPkg) {
    return (
      <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
        <div className="py-3.5 px-3 sm:px-4 border-b border-white/10 flex items-center gap-3">
          <button onClick={() => setStep('payment')} className="text-gray-500 hover:text-white transition-colors">
            <Icons.ArrowLeft size={24} />
          </button>
          <div>
            <h2 className="text-xl font-black text-white tracking-tight">ยืนยันด้วยสลิป</h2>
            <p className="text-xs text-gray-500 font-bold">ตรวจสอบอัตโนมัติผ่าน SlipOK</p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3.5 space-y-3.5">
          {/* Summary Banner */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 flex justify-between items-center gap-3">
            <div className="min-w-0">
              <div className="text-xs text-gray-500 font-bold">แพ็คเกจที่เลือก</div>
              <div className="text-sm font-black text-white break-words">
                {selectedPkg.name} ({isSelectedYearlyDual || selectedPkg.features?.billing_cycle === 'yearly'
                  ? 'รายปี'
                  : (selectedPkg.features?.enable_yearly_option || selectedPkg.features?.billing_cycle === 'monthly')
                    ? 'รายเดือน'
                    : `${selectedPkg.duration_days} วัน`})
              </div>
            </div>
            <div className="text-right shrink-0">
              {discountAmount > 0 && (
                <div className="text-[0.6875rem] text-gray-500 line-through font-bold">
                  {formatCurrency(basePrice)}
                </div>
              )}
              <div className="text-xl font-black gold-text">{formatCurrency(finalPrice)}</div>
            </div>
          </div>

          {/* Upload Area */}
          <div
            onClick={() => slipInputRef.current?.click()}
            className="glass-dark rounded-2xl border-2 border-dashed border-gold-primary/40 p-5 text-center cursor-pointer hover:border-gold-primary transition-all"
          >
            {slipPreview ? (
              <div className="space-y-3">
                <img
                  src={slipPreview}
                  alt="Slip Preview"
                  className="max-h-72 mx-auto rounded-xl object-contain shadow-lg"
                />
                <p className="text-xs text-gold-primary font-bold">แตะที่รูปเพื่อเปลี่ยนสลิป</p>
              </div>
            ) : (
              <div className="py-10 space-y-3">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-gold-primary/15 text-gold-primary flex items-center justify-center">
                  <Icons.Upload size={32} />
                </div>
                <div className="text-sm font-black text-white">แตะเพื่อเลือกรูปสลิปโอนเงิน</div>
                <div className="text-xs text-gray-500 font-bold">รองรับ JPG, PNG, WEBP (ไม่เกิน 5MB)</div>
              </div>
            )}
            <input
              ref={slipInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,image/webp"
              onChange={handleSlipFileChange}
              className="hidden"
            />
          </div>

          {/* 15-Minute Rule & Support Notice */}
          <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-1.5 text-xs font-bold leading-relaxed">
            <div className="text-amber-400 font-black flex items-center gap-1.5">
              <Icons.Clock size={14} className="shrink-0" />
              กรุณายืนยันสลิปภายใน 15 นาทีหลังโอนเงิน
            </div>
            <p className="text-gray-400">
              • โอนยอดตรงตามแพ็คเกจและแนบสลิปภายใน 15 นาที ระบบจะเปิดใช้งานให้อัตโนมัติทันที<br />
              • หากสลิปเกิน 15 นาที ยอดไม่ตรง หรือมีปัญหา ระบบจะส่งให้ Admin ตรวจสอบและอนุมัติแทน<br />
              • หากพบปัญหาเพิ่มเติม สามารถแจ้งทีมงานได้ที่แท็บ <span className="text-white">"ฉัน" → "แจ้งปัญหา / เสนอฟีเจอร์"</span>
            </p>
          </div>
        </div>

        <div className="p-4 border-t border-white/10">
          <button
            onClick={handleVerifySlipSubmit}
            disabled={processing || !slipPreview}
            className="w-full py-4 gold-bg text-black rounded-2xl font-black text-base shadow-xl shadow-gold-900/20 active:scale-95 transition-all disabled:opacity-40"
          >
            {processing ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin"></div>
                กำลังตรวจสอบสลิป...
              </span>
            ) : 'ตรวจสอบสลิปและเปิดใช้งาน'}
          </button>
        </div>
      </div>
    );
  }

  // 4. Payment Channel & PromptPay QR Screen
  if (step === 'payment' && selectedPkg) {
    const isRenewing =
      currentPackage?.id === selectedPkg.id &&
      Number(selectedPkg.price) > 0 &&
      Number(selectedPkg.duration_days) > 0;
    const currentExpiryDate = subscription?.expires_at ? new Date(subscription.expires_at) : null;
    const hasFutureExpiry = Boolean(currentExpiryDate && currentExpiryDate > new Date());
    return (
      <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
        <div className="py-3.5 px-3 sm:px-4 border-b border-white/10 flex items-center gap-3">
          <button onClick={() => { setStep('list'); setSelectedPkg(null); }} className="text-gray-500 hover:text-white transition-colors">
            <Icons.ArrowLeft size={24} />
          </button>
          <h2 className="text-xl font-black text-white tracking-tight">
            {Number(selectedPkg.price) <= 0 ? 'ยืนยันเปลี่ยนแพ็คเกจ' : isRenewing ? 'ต่ออายุแพ็คเกจ' : 'ชำระเงิน'}
          </h2>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3.5 space-y-3.5">
          {isRenewing && hasFutureExpiry && (
            <div className="p-3.5 rounded-xl bg-green-500/10 border border-green-500/25 text-xs font-bold text-green-500 leading-relaxed">
              ต่ออายุล่วงหน้า: ระบบจะบวกเพิ่ม {isSelectedYearlyDual ? '1 ปี' : selectedPkg.features?.enable_yearly_option ? '1 เดือน' : `+${selectedPkg.duration_days} วัน`} ต่อจากวันหมดอายุเดิม ({currentExpiryDate.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' })}) ให้โดยไม่เสียวันที่เหลือครับ
            </div>
          )}
          {/* Package Summary */}
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
            <div className="flex items-center gap-3 mb-3">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${getPackageColor(selectedPkg.slug).bg} ${getPackageColor(selectedPkg.slug).text}`}>
                {getPackageIcon(selectedPkg.slug)}
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-black text-white break-words">{selectedPkg.name}</h3>
                <p className="text-xs text-gray-500 font-bold break-words">
                  {isSelectedYearlyDual && selectedPkg.features?.yearly_description
                    ? selectedPkg.features.yearly_description
                    : selectedPkg.description}
                </p>
              </div>
            </div>
            <div className="border-t border-white/5 pt-3 flex justify-between items-center">
              <span className="text-sm text-gray-400 font-bold">ราคา</span>
              <div className="text-right">
                {discountAmount > 0 && (
                  <div className="text-xs text-gray-500 line-through font-bold">
                    {formatCurrency(basePrice)}
                  </div>
                )}
                <span className="text-2xl font-black text-white">
                  {finalPrice === 0 ? 'ฟรี' : formatCurrency(finalPrice)}
                </span>
              </div>
            </div>
            {discountAmount > 0 && (
              <div className="flex justify-between items-center mt-1 text-xs font-bold text-green-500">
                <span>ส่วนลดโค้ด {appliedPromo?.code}</span>
                <span>-{formatCurrency(discountAmount)}</span>
              </div>
            )}
            <div className="flex justify-between items-center mt-1.5">
              <span className="text-sm text-gray-400 font-bold">ระยะเวลา</span>
              <span className="text-sm font-black text-gold-primary">
                {isSelectedYearlyDual || selectedPkg.features?.billing_cycle === 'yearly'
                  ? 'รายปี (หมดวันที่เดิมปีหน้า)'
                  : (selectedPkg.features?.enable_yearly_option || selectedPkg.features?.billing_cycle === 'monthly')
                    ? 'รายเดือน (หมดวันที่เดิมเดือนหน้า)'
                    : selectedPkg.duration_days > 0
                      ? `${selectedPkg.duration_days} วัน`
                      : 'ไม่หมดอายุ'}
              </span>
            </div>

            {Number(selectedPkg.price) > 0 && (
              <div className="mt-3 pt-3 border-t border-white/10 space-y-1.5">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="กรอกโค้ดส่วนลด (ถ้ามี)"
                    className="flex-1 min-w-0 px-3 py-2 bg-white/5 border border-white/10 rounded-xl text-xs font-black text-white uppercase tracking-wider outline-none focus:border-gold-primary/50"
                  />
                  {appliedPromo ? (
                    <button
                      type="button"
                      onClick={() => { setAppliedPromo(null); setPromoInput(''); setPromoError(''); }}
                      className="px-3 py-2 rounded-xl bg-red-500/15 text-red-400 border border-red-500/30 text-xs font-black shrink-0"
                    >
                      ยกเลิก
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={promoChecking || !promoInput.trim()}
                      onClick={handleApplyPromo}
                      className="px-3.5 py-2 rounded-xl gold-bg text-black text-xs font-black shrink-0 disabled:opacity-50"
                    >
                      {promoChecking ? '...' : 'ใช้โค้ด'}
                    </button>
                  )}
                </div>
                {promoError && <p className="text-[0.6875rem] text-red-400 font-bold">{promoError}</p>}
              </div>
            )}
          </div>

          {selectedPkg.slug === 'free' ? (
            <div className="glass-dark p-4 rounded-2xl border border-red-500/20">
              <div className="flex items-center gap-3 mb-2">
                <Icons.AlertCircle size={20} className="text-red-400" />
                <h3 className="text-sm font-black text-red-400">คำเตือน</h3>
              </div>
              <p className="text-xs text-gray-400 font-bold leading-relaxed">
                การเปลี่ยนเป็นแพ็คเกจฟรีจะทำให้คุณไม่สามารถใช้ฟีเจอร์พรีเมียมได้
                เช่น สั่งงานด้วยเสียง, อ่านสลิป AI, จัดการกระเป๋าเงิน, ส่งออก CSV
                แต่ข้อมูลทั้งหมดจะยังคงอยู่
              </p>
            </div>
          ) : (
            <>
              {/* Payment Channels from SuperAdmin */}
              <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10">
                <h3 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-3">ช่องทางชำระเงิน</h3>
                {bankAccounts.length === 0 ? (
                  <div className="text-center py-6 text-xs text-amber-400 font-bold">
                    ยังไม่ได้ตั้งค่าบัญชีรับเงิน กรุณาติดต่อ Admin เพื่อเพิ่มบัญชีในหน้า Admin Dashboard
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {bankAccounts.map(acc => {
                      const isSel = acc.id === selectedBankId;
                      return (
                        <div
                          key={acc.id}
                          onClick={() => setSelectedBankId(acc.id)}
                          className={`p-3.5 rounded-xl cursor-pointer transition-all ${isSel ? 'bg-gold-primary/5 border-2 border-gold-primary shadow-sm' : 'bg-white/[0.02] border border-white/10 hover:border-white/20'}`}
                        >
                          <div className="flex items-start gap-3">
                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${acc.account_type === 'promptpay' ? 'bg-gold-primary/20 text-gold-primary' : 'bg-blue-500/20 text-blue-400'}`}>
                              <Icons.CreditCard size={18} />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-black text-white leading-snug break-words">
                                {acc.account_type === 'promptpay' ? 'PromptPay / QR Code' : acc.bank_name}
                              </div>
                              <div className="text-xs text-gray-400 font-bold leading-snug break-words mt-0.5">{acc.account_name}</div>
                              {acc.account_type === 'promptpay' ? (
                                <div className="text-xs gold-text font-black tracking-wide break-all mt-1">{acc.account_no}</div>
                              ) : (
                                <div className="mt-2 flex items-center justify-between gap-2">
                                  <div className="text-sm font-black gold-text tracking-wider whitespace-nowrap">
                                    {acc.account_no}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedBankId(acc.id);
                                      handleCopyAccount(acc.account_no, acc.id);
                                    }}
                                    title={copiedId === acc.id ? 'คัดลอกแล้ว' : 'คัดลอกเลขบัญชี'}
                                    aria-label="คัดลอกเลขบัญชี"
                                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition-all active:scale-95 ${
                                      copiedId === acc.id
                                        ? 'bg-green-500 text-white'
                                        : 'gold-bg text-black'
                                    }`}
                                  >
                                    {copiedId === acc.id ? <Icons.Check size={14} /> : <Icons.Copy size={14} />}
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* PromptPay QR or Bank Transfer Details */}
              {selectedBank && (
                <div className="glass-dark p-4 rounded-2xl border border-white/10 text-center space-y-3.5">
                  {canGenerateQr && qrUrl ? (
                    <>
                      <div className="inline-block p-2.5 bg-white rounded-2xl shadow-lg">
                        <img src={qrUrl} alt="PromptPay QR" className="w-48 h-48 object-contain" />
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm font-black text-white break-words">{selectedBank.account_name}</p>
                        <p className="text-xs text-gray-400 font-bold break-all">
                          PromptPay: {selectedBank.account_no}
                        </p>
                        <p className="text-sm font-black gold-text">
                          ยอดโอน {formatCurrency(finalPrice)}
                        </p>
                      </div>
                      <p className="text-xs text-gray-500 font-bold">สแกน QR Code ด้วยแอปธนาคารเพื่อชำระเงิน</p>
                    </>
                  ) : (
                    <div className="space-y-2 py-1">
                      <div className="text-xs font-black text-gray-400 uppercase tracking-widest break-words">{selectedBank.bank_name}</div>
                      <div className="text-xl font-black gold-text tracking-wider break-all">{selectedBank.account_no}</div>
                      <div className="text-sm font-bold text-white break-words">{selectedBank.account_name}</div>
                      <div className="text-xs text-gray-400 font-bold">ยอดโอน: {formatCurrency(finalPrice)}</div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopyAccount(selectedBank.account_no, 'detail')}
                    className={`w-full py-3 px-4 rounded-xl text-xs font-black flex items-center justify-center gap-2 active:scale-95 transition-all shadow-md ${
                      copiedId === 'detail'
                        ? 'bg-green-500 text-white'
                        : 'gold-bg text-black'
                    }`}
                  >
                    {copiedId === 'detail' ? <Icons.Check size={16} /> : <Icons.Copy size={16} />}
                    <span className="break-all">{copiedId === 'detail' ? 'คัดลอกเลขบัญชีแล้ว!' : `คัดลอกเลขบัญชี (${selectedBank.account_no})`}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Confirm / Next Button */}
        <div className="p-4 border-t border-white/10">
          <button
            onClick={() => {
              if (Number(selectedPkg.price) <= 0) {
                handleConfirmFreePackage(selectedPkg);
              } else {
                setStep('slip');
              }
            }}
            disabled={processing || (Number(selectedPkg.price) > 0 && bankAccounts.length === 0)}
            className="w-full py-4 gold-bg text-black rounded-2xl font-black text-base shadow-xl shadow-gold-900/20 active:scale-95 transition-all disabled:opacity-50"
          >
            {processing ? (
              <span className="flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-black border-t-transparent rounded-full animate-spin"></div>
                กำลังดำเนินการ...
              </span>
            ) : Number(selectedPkg.price) <= 0
              ? 'ยืนยันเปลี่ยนแพ็คเกจ'
              : `ยืนยันชำระ ${formatCurrency(finalPrice)} (แนบสลิป)`}
          </button>
        </div>
      </div>
    );
  }

  // 5. Package List Screen
  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-3.5 px-3 sm:px-4 border-b border-white/10 flex items-center gap-3">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.ArrowLeft size={24} />
        </button>
        <div>
          <h2 className="text-xl font-black text-white tracking-tight">เลือกแพ็คเกจ</h2>
          <p className="text-xs text-gray-500 font-bold">เลือกแพ็คเกจที่เหมาะกับคุณ</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-3.5 space-y-3 pb-32">
        {userVisiblePackages.map(pkg => {
          const colors = getPackageColor(pkg.slug);
          const isCurrent = currentPackage?.id === pkg.id;
          const features = pkg.features || {};
          const hasDualBilling = Boolean(
            features.enable_yearly_option &&
            Number(features.yearly_price) > 0 &&
            Number(pkg.price) > 0
          );
          const activeCycle = hasDualBilling ? (cardCycles[pkg.id] || 'monthly') : null;
          const displayPrice = hasDualBilling && activeCycle === 'yearly'
            ? Number(features.yearly_price)
            : Number(pkg.price);
          const monthly12 = Number(pkg.price) * 12;
          const yearlySavePct = hasDualBilling && monthly12 > Number(features.yearly_price)
            ? Math.round(((monthly12 - Number(features.yearly_price)) / monthly12) * 100)
            : 0;

          return (
            <div
              key={pkg.id}
              onClick={() => {
                if (!hasDualBilling) handleSelectPackage(pkg, activeCycle);
              }}
              className={`glass-dark p-3.5 sm:p-4 rounded-2xl border transition-all ${!hasDualBilling ? 'cursor-pointer active:scale-[0.98]' : ''} ${isCurrent ? `${colors.border} ring-1 ring-gold-primary/20` : 'border-white/10 hover:border-white/20'}`}
            >
              {/* Header */}
              <div className="flex items-center gap-3 mb-3">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${colors.bg} ${colors.text}`}>
                  {getPackageIcon(pkg.slug)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-black text-white">{pkg.name}</h3>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-lg gold-bg text-black text-[0.6875rem] font-black">ใช้อยู่</span>
                    )}
                    {(pkg.slug === 'yearly' || (hasDualBilling && activeCycle === 'yearly')) && !isCurrent && (
                      <span className="px-2 py-0.5 rounded-lg bg-green-500/20 text-green-400 text-[0.6875rem] font-black">คุ้มสุด</span>
                    )}
                  </div>
                  <p className="text-xs text-gray-500 font-bold">
                    {hasDualBilling && activeCycle === 'yearly' && features.yearly_description
                      ? features.yearly_description
                      : pkg.description}
                  </p>
                </div>
              </div>

              {/* Price */}
              <div className="mb-3">
                <span className="text-3xl font-black text-white tabular-nums">
                  {displayPrice === 0 ? 'ฟรี' : formatCurrency(displayPrice).replace('฿', '')}
                </span>
                {displayPrice > 0 && (
                  <span className="text-sm text-gray-500 font-bold ml-1">
                    บาท / {hasDualBilling
                      ? (activeCycle === 'yearly' ? 'ปี' : 'เดือน')
                      : features.billing_cycle === 'monthly' || pkg.duration_days === 30
                        ? 'เดือน'
                        : features.billing_cycle === 'yearly' || pkg.duration_days === 365
                          ? 'ปี'
                          : pkg.duration_days > 0
                            ? `${pkg.duration_days} วัน`
                            : 'ไม่หมดอายุ'}
                  </span>
                )}
              </div>

              {/* Features */}
              <div className="space-y-2 border-t border-white/5 pt-4">
                {featureList.map(feat => {
                  const hasLineSlip = features.line_bot !== undefined
                    ? Boolean(features.line_bot)
                    : Boolean(features.slip_reader !== undefined ? features.slip_reader : features.voice);
                  const enabled =
                    feat.key === 'app_record'
                      ? true
                      : feat.key === 'line_bot'
                      ? true
                      : feat.key === 'max_wallets'
                      ? (features.max_wallets > 1)
                      : feat.key === 'slip_reader'
                      ? (features.slip_reader !== undefined ? Boolean(features.slip_reader) : Boolean(features.voice))
                      : feat.key === 'ai_chat'
                      ? (features.ai_chat !== undefined ? Boolean(features.ai_chat) : Boolean(features.voice))
                      : feat.key === 'debt_manager'
                      ? (features.debt_manager !== undefined ? Boolean(features.debt_manager) : Boolean(features.wallet_edit))
                      : Boolean(features[feat.key]);
                  const displayLabel = feat.key === 'line_bot'
                    ? (hasLineSlip ? 'LINE OA Bot จดผ่านแชท/สลิป/ใบเสร็จ' : 'LINE OA Bot จดผ่านแชทไลน์')
                    : feat.label;
                  const limitDays = feat.key === 'line_bot' && !hasLineSlip
                    ? 0
                    : (Number(features.feature_days?.[feat.key]) || 0);
                  return (
                    <div key={feat.key} className={`flex items-center gap-3 text-xs font-bold ${enabled ? 'text-white' : 'text-gray-500 opacity-60 line-through'}`}>
                      <span className={enabled ? 'text-green-500' : 'text-gray-500'}>
                        {enabled ? <Icons.Check size={14} /> : <Icons.X size={14} />}
                      </span>
                      <span>
                        {displayLabel}
                        {enabled && limitDays > 0 && (
                          <span className="ml-1.5 text-[0.6875rem] font-black text-amber-400">({limitDays} วัน)</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Bottom Monthly/Yearly Switcher + Full-Width Payment CTA */}
              {hasDualBilling ? (
                <div className="mt-4 pt-4 border-t border-white/10 space-y-2.5">
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="grid grid-cols-2 gap-1.5 bg-white/5 border border-white/10 p-1 rounded-xl"
                  >
                    <button
                      type="button"
                      onClick={() => setCardCycles(prev => ({ ...prev, [pkg.id]: 'monthly' }))}
                      className={`py-2 px-2 rounded-lg text-xs font-black transition-all cursor-pointer ${
                        activeCycle === 'monthly'
                          ? 'gold-bg text-black shadow-sm'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      รายเดือน (฿{Number(pkg.price).toLocaleString()})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCardCycles(prev => ({ ...prev, [pkg.id]: 'yearly' }))}
                      className={`py-2 px-2 rounded-lg text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1 ${
                        activeCycle === 'yearly'
                          ? 'gold-bg text-black shadow-sm'
                          : 'text-gray-400 hover:text-white'
                      }`}
                    >
                      <span>รายปี (฿{Number(features.yearly_price).toLocaleString()})</span>
                      {yearlySavePct > 0 && (
                        <span className={`px-1.5 py-0.5 rounded text-[0.5625rem] font-black ${
                          activeCycle === 'yearly' ? 'bg-black/20 text-black' : 'bg-green-500/20 text-green-400'
                        }`}>
                          -{yearlySavePct}%
                        </span>
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectPackage(pkg, activeCycle);
                    }}
                    className="w-full py-3 gold-bg text-black rounded-xl font-black text-sm shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all cursor-pointer"
                  >
                    {isCurrent
                      ? `ต่ออายุล่วงหน้า • เลือกช่องทางชำระเงิน (${formatCurrency(displayPrice)})`
                      : `เลือกช่องทางชำระเงิน (${formatCurrency(displayPrice)})`}
                  </button>
                </div>
              ) : isCurrent && Number(pkg.price) > 0 && Number(pkg.duration_days) > 0 ? (
                <div className="mt-4 pt-4 border-t border-white/5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectPackage(pkg, activeCycle);
                    }}
                    className="w-full py-3 gold-bg text-black rounded-xl font-black text-xs shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all"
                  >
                    ต่ออายุล่วงหน้า (+{pkg.duration_days} วัน ทบจากวันหมดอายุเดิม)
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <ConfirmModal
        isOpen={Boolean(confirmFreePkg)}
        type={Number(currentPackage?.price) > 0 ? 'warning' : 'gold'}
        title={confirmFreePkg ? `เปลี่ยนเป็นแพ็คเกจ "${confirmFreePkg.name}"?` : ''}
        message={
          Number(currentPackage?.price) > 0
            ? `คุณกำลังใช้งานแพ็คเกจแบบเสียเงิน (${currentPackage.name}) อยู่\nหากยืนยันเปลี่ยนเป็นแพ็คเกจฟรี แพ็คเกจแบบเสียเงินเดิมจะสิ้นสุดโดยอัตโนมัติทันที\n(ข้อมูลทั้งหมดของคุณจะยังคงอยู่)`
            : 'แพ็คเกจนี้ฟรี ไม่มีค่าใช้จ่าย\nหมายเหตุ: หากกำลังใช้งานแพ็คเกจแบบเสียเงินอยู่ แพ็คเกจเดิมจะสิ้นสุดโดยอัตโนมัติทันที'
        }
        confirmText={processing ? 'กำลังดำเนินการ...' : 'ยืนยันเปลี่ยนแพ็คเกจ'}
        cancelText="ยกเลิก"
        onConfirm={() => handleConfirmFreePackage(confirmFreePkg)}
        onCancel={() => !processing && setConfirmFreePkg(null)}
      />
    </div>
  );
};

export default ScreenPackages;
