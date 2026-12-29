import { useState, useEffect } from 'react';
import QRCode from 'qrcode';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import { formatThaiDate } from '../../lib/utils';

const ReferralModal = ({ onClose, showNotification }) => {
  const { user } = useAuth();
  const { fetchSubscription } = usePackage();
  const [myCode, setMyCode] = useState('');
  const [bonusDays, setBonusDays] = useState(7);
  const [redeemWindowDays, setRedeemWindowDays] = useState(7);
  const [referrals, setReferrals] = useState([]);
  const [myRedeemed, setMyRedeemed] = useState(null);
  const [alreadyRedeemed, setAlreadyRedeemed] = useState(false);
  const [friendCode, setFriendCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [redeeming, setRedeeming] = useState(false);
  const [copiedType, setCopiedType] = useState('');
  const [qrUrl, setQrUrl] = useState('');

  const fallbackCode = user?.id
    ? 'JOD-' + String(user.id).replace(/-/g, '').slice(0, 6).toUpperCase()
    : '';

  const loadData = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const [userRes, refRes, setRes] = await Promise.all([
        supabase.from('users').select('referral_code, referred_by').eq('id', user.id).maybeSingle(),
        supabase.from('referrals').select('*').order('created_at', { ascending: false }),
        supabase.from('app_settings').select('key, value').in('key', ['referral_bonus_days', 'referral_redeem_window_days'])
      ]);

      const resolvedCode = userRes.data?.referral_code || fallbackCode;
      setMyCode(resolvedCode);
      if (!userRes.data?.referral_code && fallbackCode) {
        supabase.from('users').update({ referral_code: fallbackCode }).eq('id', user.id).then(() => {});
      }
      if (userRes.data?.referred_by) setAlreadyRedeemed(true);
      if (!setRes.error && Array.isArray(setRes.data)) {
        const map = Object.fromEntries(setRes.data.map(r => [r.key, r.value]));
        if (map.referral_bonus_days !== undefined) {
          const parsed = parseInt(map.referral_bonus_days, 10);
          if (!isNaN(parsed) && parsed >= 1) setBonusDays(parsed);
        }
        if (map.referral_redeem_window_days !== undefined) {
          const parsedWin = parseInt(map.referral_redeem_window_days, 10);
          if (!isNaN(parsedWin) && parsedWin >= 0) setRedeemWindowDays(parsedWin);
        }
      }

      if (!refRes.error && Array.isArray(refRes.data)) {
        const myInvited = refRes.data.filter(r => r.referrer_id === user.id);
        setReferrals(myInvited);
        const redeemedRow = refRes.data.find(r => r.referred_id === user.id) || null;
        setMyRedeemed(redeemedRow);
        if (redeemedRow) {
          setAlreadyRedeemed(true);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user?.id]);

  const shareUrl = `${window.location.origin}/?ref=${myCode || fallbackCode}`;

  useEffect(() => {
    if (!shareUrl || !(myCode || fallbackCode)) return;
    QRCode.toDataURL(shareUrl, { width: 200, margin: 2 })
      .then(url => setQrUrl(url))
      .catch(() => setQrUrl(''));
  }, [shareUrl, myCode, fallbackCode]);

  const copyText = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      showNotification?.(type === 'link' ? 'คัดลอกลิงก์ชวนเพื่อนแล้ว!' : 'คัดลอกรหัสชวนเพื่อนแล้ว!', 'success');
      setTimeout(() => setCopiedType(''), 2000);
    } catch {
      showNotification?.('ไม่สามารถคัดลอกได้ กรุณาคัดลอกด้วยตนเอง', 'error');
    }
  };

  const handleRedeem = async (e) => {
    e.preventDefault();
    const clean = friendCode.trim().toUpperCase();
    if (!clean) return;
    setRedeeming(true);
    try {
      const { data, error } = await supabase.rpc('apply_referral_code', { p_code: clean });
      if (error) {
        showNotification?.('ใช้รหัสไม่สำเร็จ: ' + error.message, 'error');
      } else if (!data?.success) {
        showNotification?.(data?.error || 'รหัสไม่ถูกต้อง', 'error');
      } else {
        showNotification?.(`สำเร็จ! คุณและเพื่อนได้รับวันใช้งาน AI เพิ่ม +${data.bonus_days || 7} วัน`, 'success');
        setFriendCode('');
        setAlreadyRedeemed(true);
        await fetchSubscription?.();
        loadData();
      }
    } finally {
      setRedeeming(false);
    }
  };

  const invitedBonusDays = referrals.reduce((s, r) => s + Number(r.bonus_days || 7), 0);
  const redeemedBonusDays = myRedeemed ? Number(myRedeemed.bonus_days || 7) : 0;
  const totalBonusDays = invitedBonusDays + redeemedBonusDays;

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center gap-3 p-4 border-b border-white/10">
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-white">
          <Icons.ArrowLeft size={22} />
        </button>
        <div>
          <h2 className="text-lg font-black text-white">ชวนเพื่อนรับวันใช้ AI ฟรี</h2>
          <p className="text-xs text-gray-500 font-bold">เพื่อนสมัครรับฟรี +{bonusDays} วัน คุณก็ได้เพิ่ม +{bonusDays} วัน</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4">
        {/* My Referral Code & QR Card */}
        <div className="glass-dark p-4 sm:p-5 rounded-2xl border border-gold-primary/30 text-center space-y-3">
          {qrUrl ? (
            <div className="space-y-1.5">
              <div className="inline-block p-2.5 bg-white rounded-2xl shadow-lg">
                <img src={qrUrl} alt="QR ชวนเพื่อน Jodjang" className="w-40 h-40 object-contain" />
              </div>
              <div className="text-[0.6875rem] text-gray-400 font-bold">
                ให้เพื่อนเปิดกล้องสแกน QR เพื่อสมัครและรับวันฟรีทันที
              </div>
            </div>
          ) : (
            <div className="w-12 h-12 rounded-2xl gold-bg text-black flex items-center justify-center mx-auto shadow-lg">
              <Icons.Star size={24} />
            </div>
          )}
          <div>
            <div className="text-xs font-bold text-gray-400">รหัสแนะนำเพื่อนของคุณ</div>
            <div className="text-2xl font-black gold-text tracking-widest mt-0.5">
              {myCode || fallbackCode}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => copyText(myCode || fallbackCode, 'code')}
              className="py-2.5 px-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black text-white flex items-center justify-center gap-1.5 active:scale-95 transition-all"
            >
              {copiedType === 'code' ? <Icons.Check size={14} className="text-green-400" /> : <Icons.Copy size={14} />}
              {copiedType === 'code' ? 'คัดลอกแล้ว' : 'คัดลอกรหัส'}
            </button>
            <button
              type="button"
              onClick={() => copyText(shareUrl, 'link')}
              className="py-2.5 px-3 rounded-xl gold-bg text-black text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all"
            >
              {copiedType === 'link' ? <Icons.Check size={14} /> : <Icons.Copy size={14} />}
              {copiedType === 'link' ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกลิงก์แชร์'}
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="glass-dark p-3.5 rounded-2xl border border-white/10 text-center">
            <div className="text-xs text-gray-500 font-bold">เพื่อนที่ชวนสำเร็จ</div>
            <div className="text-2xl font-black text-white mt-1">{referrals.length} คน</div>
          </div>
          <div className="glass-dark p-3.5 rounded-2xl border border-white/10 text-center">
            <div className="text-xs text-gray-500 font-bold">วันโบนัสที่ได้รับ</div>
            <div className="text-2xl font-black gold-text mt-1">+{totalBonusDays} วัน</div>
          </div>
        </div>

        {/* Redeemed Bonus Confirmation Banner (for invited user) */}
        {myRedeemed && (
          <div className="p-3.5 rounded-2xl bg-green-500/10 border border-green-500/30 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-black text-green-500">
                ✓ รับโบนัสจากรหัสเพื่อนแล้ว ({myRedeemed.code_used})
              </div>
              <div className="text-[0.6875rem] text-gray-400 font-bold mt-0.5">
                รับสิทธิ์เมื่อ {formatThaiDate(myRedeemed.created_at)} • ต่อวันใช้งานแพ็คเกจให้แล้ว
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-green-500/20 text-green-500 font-black text-xs shrink-0">
              +{myRedeemed.bonus_days || 7} วัน
            </span>
          </div>
        )}

        {/* Redeem Friend's Code */}
        {!alreadyRedeemed && (
          <form onSubmit={handleRedeem} className="glass-dark p-4 rounded-2xl border border-white/10 space-y-2.5">
            <div className="text-xs font-black text-white">มีรหัสแนะนำจากเพื่อน?</div>
            <p className="text-[0.6875rem] text-gray-500 font-bold">
              กรอกรหัสของเพื่อนเพื่อรับวันใช้งาน AI ฟรีเพิ่ม +{bonusDays} วันทันที{' '}
              {redeemWindowDays > 0
                ? `(ใช้ได้ 1 ครั้ง ภายใน ${redeemWindowDays} วันหลังสมัคร)`
                : '(ใช้ได้ 1 ครั้งต่อบัญชี)'}
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={friendCode}
                onChange={(e) => setFriendCode(e.target.value.toUpperCase())}
                placeholder="เช่น JOD-A1B2C3"
                className="flex-1 min-w-0 px-3 py-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-black text-white uppercase tracking-wider outline-none focus:border-gold-primary/50"
              />
              <button
                type="submit"
                disabled={redeeming || !friendCode.trim()}
                className="px-4 py-2.5 gold-bg text-black rounded-xl text-xs font-black shrink-0 disabled:opacity-50"
              >
                {redeeming ? '...' : 'รับสิทธิ์'}
              </button>
            </div>
          </form>
        )}

        {/* Invited History */}
        <div className="glass-dark p-4 rounded-2xl border border-white/10 space-y-2.5">
          <div className="text-xs font-black text-gray-400">ประวัติการชวนเพื่อน</div>
          {loading ? (
            <div className="text-center py-4 text-xs text-gray-500 font-bold">กำลังโหลด...</div>
          ) : referrals.length === 0 ? (
            <div className="text-center py-4 text-xs text-gray-500 font-bold">
              ยังไม่มีเพื่อนที่สมัครผ่านรหัสของคุณ แชร์ลิงก์เลย!
            </div>
          ) : (
            <div className="space-y-2">
              {referrals.map((r, i) => (
                <div key={r.id} className="p-3 rounded-xl bg-white/5 border border-white/5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-black text-white">เพื่อนคนที่ #{referrals.length - i}</div>
                    <div className="text-[0.6875rem] text-gray-500 font-bold">{formatThaiDate(r.created_at)}</div>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-green-500/15 text-green-400 font-black text-[0.6875rem]">
                    +{r.bonus_days || 7} วัน
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReferralModal;
