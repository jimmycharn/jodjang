import { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { usePackage } from '../../context/PackageContext';
import { supabase } from '../../lib/supabase';
import { Icons } from '../ui/Icons';
import { formatThaiDate } from '../../lib/utils';
import ScreenPackages from '../packages/ScreenPackages';
import ProfileSettingsModal from './ProfileSettingsModal';
import ReferralModal from './ReferralModal';
import PaymentHistoryModal from './PaymentHistoryModal';
import SupportFeedbackModal from './SupportFeedbackModal';
import LineConnectModal from './LineConnectModal';
import { useBackHandler } from '../../hooks/useBackHandler';

const ScreenMe = ({ onOpenAdmin, onOpenOnboarding, showNotification, initialModal, onConsumeInitialModal }) => {
  const { user, logout, isAdmin } = useAuth();
  const { currentPackage, subscription, isPremium, loading: pkgLoading, fetchSubscription } = usePackage();
  const [showPackages, setShowPackages] = useState(() => initialModal === 'packages');
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const [showReferral, setShowReferral] = useState(false);
  const [showPaymentHistory, setShowPaymentHistory] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [showLineConnect, setShowLineConnect] = useState(() => initialModal === 'line');
  const [refBonusDays, setRefBonusDays] = useState(7);

  useEffect(() => {
    fetchSubscription?.({ silent: true });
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
  }, [fetchSubscription]);

  useBackHandler(showPackages, () => {
    setShowPackages(false);
    if (initialModal === 'packages') onConsumeInitialModal?.();
  });
  useBackHandler(showProfileSettings, () => setShowProfileSettings(false));
  useBackHandler(showReferral, () => setShowReferral(false));
  useBackHandler(showPaymentHistory, () => setShowPaymentHistory(false));
  useBackHandler(showSupport, () => setShowSupport(false));
  useBackHandler(showLineConnect, () => {
    setShowLineConnect(false);
    if (initialModal === 'line') onConsumeInitialModal?.();
  });

  useEffect(() => {
    if (initialModal === 'packages') {
      setShowPackages(true);
    } else if (initialModal === 'line') {
      setShowLineConnect(true);
    }
  }, [initialModal]);

  const expiresAt = subscription?.expires_at ? new Date(subscription.expires_at) : null;
  const daysLeft = expiresAt ? Math.max(0, Math.ceil((expiresAt - new Date()) / (1000 * 60 * 60 * 24))) : null;

  const getPackageIcon = (slug) => {
    switch (slug) {
      case 'free': return <Icons.Package size={20} />;
      case 'monthly': return <Icons.Zap size={20} />;
      case 'yearly': return <Icons.Crown size={20} />;
      default: return <Icons.Package size={20} />;
    }
  };

  return (
    <div className="px-2.5 sm:px-4 pt-10 bg-[#0a0a0a] min-h-screen flex flex-col items-center max-w-md mx-auto w-full">
      <div className="relative mb-5">
        <div className="w-24 h-24 gold-bg rounded-2xl flex items-center justify-center text-black shadow-2xl shadow-gold-900/40 animate-pulse-slow">
          <Icons.User size={48} />
        </div>
        <div className="absolute -bottom-2 -right-2 w-8 h-8 bg-green-500 border-4 border-[#0a0a0a] rounded-full"></div>
      </div>
      
      <h2 className="text-2xl font-black text-white tracking-tight mb-1">{user?.name}</h2>
      <p className="text-gold-primary font-bold text-sm mb-1 opacity-80">{user?.email || user?.username}</p>
      <div className="flex items-center gap-2 mb-5">
        {isAdmin && (
          <span className="px-3 py-1 rounded-xl gold-bg text-black text-xs font-black">ADMIN</span>
        )}
      </div>

      <div className="w-full space-y-2.5 pb-32">
        {/* Admin Dashboard Button (top priority for admins) */}
        {isAdmin && (
          <button
            onClick={onOpenAdmin}
            className="w-full py-4 bg-white/5 text-gold-primary rounded-2xl font-black text-base border border-gold-primary/20 hover:bg-gold-primary/5 transition-all active:scale-95 flex items-center justify-center gap-2.5"
          >
            <Icons.Shield size={22} />
            Admin Dashboard
          </button>
        )}

        {/* Current Package Card - Clean minimal layout */}
        <div
          onClick={() => setShowPackages(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 cursor-pointer hover:border-gold-primary/30 transition-all active:scale-[0.98]"
        >
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-bold text-gray-500">แพ็คเกจปัจจุบัน</span>
            <div className="flex items-center gap-2">
              {isPremium && (
                <span className="px-2 py-0.5 rounded-full bg-green-500/15 text-green-500 text-[0.6875rem] font-black tracking-wide">
                  ACTIVE
                </span>
              )}
              <Icons.ChevronRight size={16} className="text-gray-500" />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${isPremium ? 'bg-gold-primary/15 text-gold-primary' : 'bg-gray-500/15 text-gray-400'}`}>
              {getPackageIcon(currentPackage?.slug)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-base font-black text-white truncate">
                {currentPackage?.name || 'ฟรี'}
              </div>
              {expiresAt && daysLeft !== null ? (
                <div className="flex items-center justify-between gap-2 mt-1 text-xs font-bold">
                  <span className={`inline-flex items-center gap-1 whitespace-nowrap ${daysLeft <= 7 ? 'text-red-500' : 'text-gold-primary'}`}>
                    <Icons.Clock size={12} className="shrink-0" />
                    {daysLeft <= 0 ? 'หมดอายุแล้ว' : `เหลือ ${daysLeft} วัน`}
                  </span>
                  <span className="text-gray-500 text-xs whitespace-nowrap">
                    ถึง {formatThaiDate(subscription.expires_at)}
                  </span>
                </div>
              ) : (
                <div className="text-xs text-gray-500 font-bold mt-0.5 truncate">
                  แตะเพื่อดูหรือเปลี่ยนแพ็คเกจ
                </div>
              )}
            </div>
          </div>
        </div>

        {/* LINE OA Bot Connect Card */}
        <div
          onClick={() => setShowLineConnect(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-[#06C755]/30 cursor-pointer hover:border-[#06C755]/50 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#06C755]/15 text-[#06C755] flex items-center justify-center shrink-0 font-black text-xs">
              LINE
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">เชื่อมต่อ LINE OA (@jodjang)</div>
              <div className="text-xs text-gray-500 font-bold">พิมพ์จด & โยนสลิปในแชทไลน์ได้เลย</div>
            </div>
          </div>
          <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
        </div>

        {/* Referral Card */}
        <div
          onClick={() => setShowReferral(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-gold-primary/25 cursor-pointer hover:border-gold-primary/40 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl gold-bg text-black flex items-center justify-center shrink-0">
              <Icons.Star size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">ชวนเพื่อนรับวันใช้ AI ฟรี</div>
              <div className="text-xs text-gray-500 font-bold">แชร์รหัสรับโบนัส +{refBonusDays} วันทั้งคู่</div>
            </div>
          </div>
          <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
        </div>

        {/* Payment History */}
        <div
          onClick={() => setShowPaymentHistory(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 cursor-pointer hover:border-gold-primary/30 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
              <Icons.CreditCard size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">ประวัติการชำระเงิน</div>
              <div className="text-xs text-gray-500 font-bold">ดูรายการสมัครและต่ออายุแพ็คเกจ</div>
            </div>
          </div>
          <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
        </div>

        {/* Support / Feedback */}
        <div
          onClick={() => setShowSupport(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 cursor-pointer hover:border-gold-primary/30 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-green-500/15 text-green-400 flex items-center justify-center shrink-0">
              <Icons.AlertCircle size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">แจ้งปัญหา / เสนอฟีเจอร์</div>
              <div className="text-xs text-gray-500 font-bold">ติดต่อทีมงานและติดตามคำตอบ</div>
            </div>
          </div>
          <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
        </div>

        {/* Reopen Onboarding Guide */}
        {onOpenOnboarding && (
          <div
            onClick={onOpenOnboarding}
            className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 cursor-pointer hover:border-gold-primary/30 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-purple-500/15 text-purple-400 flex items-center justify-center shrink-0">
                <Icons.Sparkles size={20} />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-black text-white">คู่มือเริ่มต้นใช้งาน</div>
                <div className="text-xs text-gray-500 font-bold">ตั้งค่าชื่อบัญชีอ่านสลิป & แนะนำปุ่มลัด</div>
              </div>
            </div>
            <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
          </div>
        )}

        {/* Profile Settings Button */}
        <div
          onClick={() => setShowProfileSettings(true)}
          className="w-full glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 cursor-pointer hover:border-gold-primary/30 transition-all active:scale-[0.98] flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-gold-primary/15 text-gold-primary flex items-center justify-center shrink-0">
              <Icons.Settings size={20} />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white">ตั้งค่าโปรไฟล์</div>
              <div className="text-xs text-gray-500 font-bold truncate">เปลี่ยนชื่อ, เปลี่ยนรหัสผ่าน</div>
            </div>
          </div>
          <Icons.ChevronRight size={16} className="text-gray-500 shrink-0" />
        </div>

        {/* Upgrade Button for free users */}
        {!isPremium && (
          <button
            onClick={() => setShowPackages(true)}
            className="w-full py-4 bg-gradient-to-r from-gold-primary/20 to-gold-primary/5 text-gold-primary rounded-2xl font-black text-base border border-gold-primary/20 hover:border-gold-primary/40 transition-all active:scale-95 flex items-center justify-center gap-2.5"
          >
            <Icons.Crown size={22} />
            อัพเกรดแพ็คเกจ
          </button>
        )}

        <button
          onClick={logout}
          className="w-full py-4 bg-white/5 text-red-500 rounded-2xl font-black text-base border border-red-500/10 hover:bg-red-500/5 transition-all active:scale-95"
        >
          ออกจากระบบ
        </button>
      </div>

      {showPackages && (
        <ScreenPackages
          onClose={() => {
            setShowPackages(false);
            if (initialModal === 'packages') onConsumeInitialModal?.();
            fetchSubscription?.({ silent: true });
          }}
          showNotification={showNotification}
        />
      )}
      {showProfileSettings && (
        <ProfileSettingsModal onClose={() => setShowProfileSettings(false)} showNotification={showNotification} />
      )}
      {showReferral && (
        <ReferralModal onClose={() => setShowReferral(false)} showNotification={showNotification} />
      )}
      {showPaymentHistory && (
        <PaymentHistoryModal onClose={() => setShowPaymentHistory(false)} />
      )}
      {showSupport && (
        <SupportFeedbackModal onClose={() => setShowSupport(false)} showNotification={showNotification} />
      )}
      {showLineConnect && (
        <LineConnectModal
          onClose={() => {
            setShowLineConnect(false);
            if (initialModal === 'line') onConsumeInitialModal?.();
          }}
          showNotification={showNotification}
          onOpenPackages={() => setShowPackages(true)}
        />
      )}
    </div>
  );
};

export default ScreenMe;
