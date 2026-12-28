import { useState, useEffect } from 'react';
import { Icons } from './Icons';
import { useTheme } from '../../context/ThemeContext';
import { useData } from '../../context/DataContext';
import { useAuth } from '../../context/AuthContext';
import { usePackage } from '../../context/PackageContext';
import { supabase } from '../../lib/supabase';

const PENDING_REF_KEY = 'jodjang_pending_ref';

const OnboardingModal = ({ isOpen, onClose, showNotification }) => {
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const { user } = useAuth();
  const { settings, saveUserSetting } = useData();
  const { fetchSubscription } = usePackage();

  const [step, setStep] = useState(0); // 0, 1, 2
  const [accountNames, setAccountNames] = useState('');
  const [refCode, setRefCode] = useState('');
  const [refBonusDays, setRefBonusDays] = useState(7);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setStep(0);
    setAccountNames(settings?.bank_account_names || user?.name || '');
    try {
      const pending = localStorage.getItem(PENDING_REF_KEY) || '';
      setRefCode(pending);
    } catch {
      setRefCode('');
    }
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'referral_bonus_days')
      .maybeSingle()
      .then(({ data }) => {
        const parsed = parseInt(data?.value, 10);
        if (!isNaN(parsed) && parsed >= 1) setRefBonusDays(parsed);
      })
      .catch(() => {});
  }, [isOpen, settings?.bank_account_names, user?.name]);

  if (!isOpen) return null;

  const markDone = async () => {
    if (user?.id) {
      try {
        localStorage.setItem(`jodjang_onboarding_done_${user.id}`, '1');
      } catch {
        // ignore
      }
      await saveUserSetting?.('onboarding_completed', '1');
    }
    onClose?.();
  };

  const handleSaveStep2 = async () => {
    const trimmed = accountNames.trim();
    if (trimmed) {
      setSaving(true);
      await saveUserSetting?.('bank_account_names', trimmed);
      setSaving(false);
    }
    setStep(2);
  };

  const handleFinish = async () => {
    setSaving(true);
    const trimmedRef = refCode.trim().toUpperCase();
    if (trimmedRef) {
      try {
        const { data, error } = await supabase.rpc('apply_referral_code', { p_code: trimmedRef });
        if (!error && data?.success) {
          try { localStorage.removeItem(PENDING_REF_KEY); } catch { /* ignore */ }
          await fetchSubscription?.();
          showNotification?.(`ใช้รหัสเพื่อนสำเร็จ! รับวันใช้งาน AI ฟรีเพิ่ม +${data.bonus_days || 7} วัน`, 'success');
        } else if (data?.error) {
          showNotification?.(data.error, 'warning');
        }
      } catch {
        // ignore if RPC not installed yet
      }
    }
    await markDone();
    setSaving(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="แนะนำการใช้งาน Jodjang"
      className="fixed inset-0 z-[240] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-4"
    >
      <div
        className={`w-full max-w-md rounded-3xl p-4 sm:p-5 border shadow-2xl space-y-4 ${
          isLight ? 'bg-white border-slate-200 text-slate-900' : 'glass-dark border-gold-primary/25 text-white'
        }`}
      >
        {/* Top bar: Progress dots + Skip */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === step
                    ? 'w-7 gold-bg'
                    : i < step
                      ? 'w-3 bg-gold-primary/60'
                      : isLight
                        ? 'w-3 bg-slate-200'
                        : 'w-3 bg-white/15'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={markDone}
            className="text-xs font-bold text-gray-500 hover:text-gold-primary transition-colors px-2 py-1"
          >
            ข้าม
          </button>
        </div>

        {/* Step 0: Welcome */}
        {step === 0 && (
          <div className="space-y-4 pt-1">
            <div className="text-center space-y-2">
              <img
                src="/icon-192.png"
                alt="Jodjang"
                className="w-16 h-16 rounded-2xl mx-auto shadow-lg object-contain"
              />
              <h2 className="text-xl font-black tracking-tight">ยินดีต้อนรับสู่ Jodjang!</h2>
              <p className={`text-xs font-bold leading-relaxed ${isLight ? 'text-slate-600' : 'text-gray-400'}`}>
                จดรายรับ–รายจ่ายให้เสร็จใน 3 วินาทีด้วยผู้ช่วย AI ส่วนตัว
              </p>
            </div>

            <div className="space-y-2">
              {[
                {
                  icon: <Icons.ImageIcon size={18} />,
                  title: 'อ่านสลิป & บิลร้านค้าอัตโนมัติ',
                  desc: 'อัปโหลดได้ทีละหลายใบ แยกหมวดหมู่และกันสลิปซ้ำให้เอง'
                },
                {
                  icon: <Icons.Mic size={18} />,
                  title: 'พูดด้วยเสียงภาษาไทย',
                  desc: 'แค่พูดว่า "กินก๋วยเตี๋ยว 65 บาท" ระบบลงบัญชีให้ทันที'
                },
                {
                  icon: <Icons.Sparkles size={18} />,
                  title: 'วิเคราะห์ & ถาม AI การเงิน',
                  desc: 'คาดการณ์เงินเหลือสิ้นเดือน เตือนงบ และถามยอดย้อนหลังได้'
                }
              ].map((f, idx) => (
                <div
                  key={idx}
                  className={`p-3 rounded-2xl border flex items-start gap-3 ${
                    isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'
                  }`}
                >
                  <div className="w-9 h-9 rounded-xl gold-bg text-black flex items-center justify-center shrink-0">
                    {f.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black leading-snug">{f.title}</div>
                    <div className={`text-[0.6875rem] font-bold mt-0.5 leading-snug ${isLight ? 'text-slate-600' : 'text-gray-400'}`}>
                      {f.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setStep(1)}
              className="w-full py-3.5 gold-bg text-black rounded-2xl font-black text-sm shadow-lg active:scale-[0.98] transition-all"
            >
              ตั้งค่าเริ่มต้น (ใช้เวลา 15 วินาที) →
            </button>
          </div>
        )}

        {/* Step 1: Bank Account Names for Accurate Slip AI */}
        {step === 1 && (
          <div className="space-y-4 pt-1">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl gold-bg text-black flex items-center justify-center mx-auto shadow-lg">
                <Icons.CreditCard size={24} />
              </div>
              <h2 className="text-lg font-black">ตั้งชื่อบัญชีธนาคารของคุณ</h2>
              <p className={`text-xs font-bold leading-relaxed ${isLight ? 'text-slate-600' : 'text-gray-400'}`}>
                ช่วยให้ AI แยกได้แม่นยำตั้งแต่สลิปใบแรกว่าใบไหนเป็น <span className="text-green-500">รายรับ</span> หรือ <span className="text-red-500">รายจ่าย</span>
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-black text-gray-500 ml-1">
                ชื่อ-นามสกุลบนสลิป (คั่นด้วยจุลภาคได้หลายชื่อ)
              </label>
              <input
                type="text"
                value={accountNames}
                onChange={(e) => setAccountNames(e.target.value)}
                placeholder="เช่น นายสมชาย ใจดี, สมชาย, Somchai"
                className={`w-full p-3.5 rounded-xl border text-sm font-bold outline-none focus:border-gold-primary/60 ${
                  isLight ? 'bg-slate-50 border-slate-300 text-slate-900' : 'bg-white/5 border-white/15 text-white'
                }`}
              />
              <p className="text-[0.6875rem] text-gray-500 font-bold ml-1">
                * สามารถแก้ไขเพิ่มเติมภายหลังได้ที่เมนู ตั้งค่า → ข้อมูลบัญชีสำหรับอ่านสลิป
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setStep(0)}
                className={`py-3 rounded-xl font-black text-xs border ${
                  isLight ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-gray-300'
                }`}
              >
                ← ย้อนกลับ
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveStep2}
                className="py-3 gold-bg text-black rounded-xl font-black text-xs shadow-lg active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {saving ? 'กำลังบันทึก...' : 'ถัดไป →'}
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Quick Buttons + Optional Referral Code */}
        {step === 2 && (
          <div className="space-y-4 pt-1">
            <div className="text-center space-y-1.5">
              <div className="w-12 h-12 rounded-2xl gold-bg text-black flex items-center justify-center mx-auto shadow-lg">
                <Icons.Sparkles size={24} />
              </div>
              <h2 className="text-lg font-black">พร้อมเริ่มจดแล้ว!</h2>
              <p className={`text-xs font-bold ${isLight ? 'text-slate-600' : 'text-gray-400'}`}>
                จำ 3 ปุ่มลัดด้านล่างหน้าจอไว้ใช้งานทุกวัน
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className={`p-3 rounded-2xl border space-y-1.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'}`}>
                <div className="w-9 h-9 rounded-full gold-bg text-black flex items-center justify-center mx-auto">
                  <Icons.ImageIcon size={16} />
                </div>
                <div className="text-xs font-black">ซ้าย: สลิป</div>
                <div className="text-[0.6875rem] text-gray-500 font-bold leading-tight">เลือก 1 หรือหลายใบ</div>
              </div>
              <div className={`p-3 rounded-2xl border space-y-1.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'}`}>
                <div className="w-9 h-9 rounded-xl gold-bg text-black flex items-center justify-center mx-auto">
                  <Icons.PlusCircle size={18} />
                </div>
                <div className="text-xs font-black">กลาง: จดเอง</div>
                <div className="text-[0.6875rem] text-gray-500 font-bold leading-tight">เพิ่มรายการไวๆ</div>
              </div>
              <div className={`p-3 rounded-2xl border space-y-1.5 ${isLight ? 'bg-slate-50 border-slate-200' : 'bg-white/5 border-white/10'}`}>
                <div className="w-9 h-9 rounded-full gold-bg text-black flex items-center justify-center mx-auto">
                  <Icons.Mic size={16} />
                </div>
                <div className="text-xs font-black">ขวา: เสียง</div>
                <div className="text-[0.6875rem] text-gray-500 font-bold leading-tight">พูดแล้วลงบัญชีเลย</div>
              </div>
            </div>

            {/* Optional Referral Code */}
            <div className={`p-3 rounded-2xl border space-y-1.5 ${isLight ? 'bg-amber-50/70 border-amber-200' : 'bg-gold-primary/5 border-gold-primary/20'}`}>
              <label className="text-xs font-black gold-text flex items-center gap-1.5">
                <Icons.Star size={13} /> มีรหัสแนะนำจากเพื่อนไหม? (รับฟรี +{refBonusDays} วัน)
              </label>
              <input
                type="text"
                value={refCode}
                onChange={(e) => setRefCode(e.target.value.toUpperCase())}
                placeholder="เช่น JOD-A1B2C3 (ไม่บังคับ)"
                className={`w-full px-3 py-2.5 rounded-xl border text-xs font-black uppercase tracking-wider outline-none focus:border-gold-primary/60 ${
                  isLight ? 'bg-white border-amber-200 text-slate-900' : 'bg-black/30 border-white/15 text-white'
                }`}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setStep(1)}
                className={`py-3 rounded-xl font-black text-xs border ${
                  isLight ? 'bg-slate-100 border-slate-200 text-slate-700' : 'bg-white/5 border-white/10 text-gray-300'
                }`}
              >
                ← ย้อนกลับ
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className="py-3 gold-bg text-black rounded-xl font-black text-xs shadow-lg active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {saving ? 'กำลังเริ่ม...' : 'เริ่มใช้งานเลย!'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default OnboardingModal;
