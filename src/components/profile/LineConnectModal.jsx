import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { usePackage } from '../../context/PackageContext';
import { Icons } from '../ui/Icons';
import { formatThaiDate } from '../../lib/utils';

const LINE_OA_URL = import.meta.env.VITE_LINE_OA_ADD_URL || 'https://line.me/R/ti/p/@jodjang';

const generateLinkCode = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return `LINE-${out}`;
};

const LineConnectModal = ({ onClose, showNotification, onOpenPackages }) => {
  const { user, isAdmin } = useAuth();
  const { wallets } = useData();
  const { features } = usePackage();
  const [loading, setLoading] = useState(true);
  const [lineUserId, setLineUserId] = useState('');
  const [linkedAt, setLinkedAt] = useState('');
  const [defaultWalletId, setDefaultWalletId] = useState('');
  const [activeCode, setActiveCode] = useState('');
  const [codeExpiresAt, setCodeExpiresAt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [savingWallet, setSavingWallet] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [copied, setCopied] = useState(false);

  const hasAccess = isAdmin || Boolean(features?.line_bot);

  const loadStatus = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const [userRes, codeRes] = await Promise.all([
        supabase
          .from('users')
          .select('line_user_id, line_default_wallet_id, line_linked_at')
          .eq('id', user.id)
          .maybeSingle(),
        supabase
          .from('line_link_codes')
          .select('code, expires_at')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
      ]);

      if (!userRes.error && userRes.data) {
        setLineUserId(userRes.data.line_user_id || '');
        setLinkedAt(userRes.data.line_linked_at || '');
        setDefaultWalletId(userRes.data.line_default_wallet_id || wallets?.[0]?.id || '');
      }

      if (!codeRes.error && codeRes.data && new Date(codeRes.data.expires_at).getTime() > Date.now()) {
        setActiveCode(codeRes.data.code);
        setCodeExpiresAt(codeRes.data.expires_at);
      } else {
        setActiveCode('');
        setCodeExpiresAt('');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, [user?.id]);

  const handleGenerateCode = async () => {
    if (!user?.id) return;
    setGenerating(true);
    try {
      const code = generateLinkCode();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      await supabase.from('line_link_codes').delete().eq('user_id', user.id);
      const { error } = await supabase.from('line_link_codes').insert({
        code,
        user_id: user.id,
        expires_at: expiresAt
      });
      if (error) {
        showNotification?.('สร้างรหัสไม่สำเร็จ: ' + error.message, 'error');
        return;
      }
      setActiveCode(code);
      setCodeExpiresAt(expiresAt);
      showNotification?.('สร้างรหัสเชื่อมต่อ LINE แล้ว (ใช้ได้ 10 นาที)', 'success');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeCode) return;
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      showNotification?.(`คัดลอกรหัส ${activeCode} แล้ว นำไปวางในแชท LINE @jodjang ได้เลย`, 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showNotification?.('ไม่สามารถคัดลอกได้ กรุณาคัดลอกด้วยตนเอง', 'error');
    }
  };

  const handleWalletChange = async (newWalletId) => {
    setDefaultWalletId(newWalletId);
    if (!user?.id) return;
    setSavingWallet(true);
    const { error } = await supabase
      .from('users')
      .update({ line_default_wallet_id: newWalletId || null })
      .eq('id', user.id);
    setSavingWallet(false);
    if (error) {
      showNotification?.('บันทึกกระเป๋าไม่สำเร็จ: ' + error.message, 'error');
    } else {
      showNotification?.('บันทึกกระเป๋าเงินสำหรับ LINE Bot แล้ว', 'success');
    }
  };

  const handleUnlink = async () => {
    if (!user?.id) return;
    setUnlinking(true);
    const { error } = await supabase
      .from('users')
      .update({ line_user_id: null, line_linked_at: null })
      .eq('id', user.id);
    setUnlinking(false);
    if (error) {
      showNotification?.('ยกเลิกการเชื่อมต่อไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    setLineUserId('');
    setLinkedAt('');
    showNotification?.('ยกเลิกการเชื่อมต่อ LINE OA แล้ว', 'success');
  };

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center justify-between gap-2 p-4 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-white shrink-0">
            <Icons.ArrowLeft size={22} />
          </button>
          <div className="min-w-0">
            <h2 className="text-lg font-black text-white truncate">เชื่อมต่อ LINE OA</h2>
            <p className="text-xs text-gray-500 font-bold truncate">จดรายรับ-รายจ่าย & โยนสลิปผ่านแชท @jodjang</p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          title="รีเฟรชสถานะ"
          className="p-2 rounded-xl bg-white/5 border border-white/10 text-gray-400 hover:text-white shrink-0"
        >
          <Icons.RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4">
        {/* Package Info Banner for Free Users */}
        {!hasAccess && (
          <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
            <div className="flex items-center gap-2 text-amber-400 font-black text-sm">
              <Icons.Sparkles size={16} />
              แพ็คเกจฟรี: พิมพ์จดใน LINE ได้ฟรี
            </div>
            <p className="text-xs text-gray-400 font-bold leading-relaxed">
              คุณสามารถเชื่อมต่อ LINE เพื่อพิมพ์จดรายรับ-รายจ่ายได้ฟรีทันที (ส่วนการส่งรูปสลิป/ใบเสร็จให้ AI อ่านอัตโนมัติ ต้องอัปเกรดแพ็คเกจครับ)
            </p>
            {onOpenPackages && (
              <button
                type="button"
                onClick={() => { onClose(); onOpenPackages(); }}
                className="w-full py-2.5 rounded-xl gold-bg text-black text-xs font-black active:scale-95 transition-all"
              >
                ดูแพ็คเกจเพื่ออัปเกรด
              </button>
            )}
          </div>
        )}

        {/* Connection Status Card */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-sm ${
                lineUserId ? 'bg-[#06C755]/20 text-[#06C755]' : 'bg-white/5 text-gray-400'
              }`}>
                LINE
              </div>
              <div>
                <div className="text-sm font-black text-white">สถานะการเชื่อมต่อ</div>
                <div className="text-xs font-bold text-gray-500">
                  {loading
                    ? 'กำลังตรวจสอบ...'
                    : lineUserId
                    ? `เชื่อมต่อแล้ว${linkedAt ? ` (${formatThaiDate(linkedAt)})` : ''}`
                    : 'ยังไม่ได้เชื่อมต่อกับ LINE'}
                </div>
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-black shrink-0 ${
              lineUserId
                ? 'bg-[#06C755]/15 text-[#06C755]'
                : 'bg-gray-500/15 text-gray-400'
            }`}>
              {lineUserId ? 'เชื่อมต่อแล้ว' : 'ยังไม่เชื่อม'}
            </span>
          </div>

          {lineUserId ? (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <a
                href={LINE_OA_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 rounded-xl bg-[#06C755] text-white text-xs font-black flex items-center justify-center gap-2 active:scale-95 transition-all shadow-lg"
              >
                เปิดแชท LINE @jodjang เพื่อจดรายการ
              </a>
              <button
                type="button"
                disabled={unlinking}
                onClick={handleUnlink}
                className="w-full py-2.5 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-black active:scale-95 transition-all disabled:opacity-50"
              >
                {unlinking ? 'กำลังยกเลิก...' : 'ยกเลิกการเชื่อมต่อ LINE'}
              </button>
            </div>
          ) : (
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="text-xs text-gray-400 font-bold leading-relaxed">
                1. กดปุ่ม <span className="text-white">สร้างรหัสเชื่อมต่อ</span> ด้านล่าง<br />
                2. คัดลอกรหัสแล้วกด <span className="text-[#06C755]">เปิดแชท LINE @jodjang</span><br />
                3. ส่งรหัสนั้นในแชทไลน์ ระบบจะเชื่อมบัญชีให้อัตโนมัติ
              </div>

              {activeCode ? (
                <div className="p-3.5 rounded-xl bg-white/5 border border-gold-primary/30 text-center space-y-2.5">
                  <div className="text-[0.6875rem] font-bold text-gray-400">
                    รหัสเชื่อมต่อของคุณ (ใช้ได้ภายใน 10 นาที)
                  </div>
                  <div className="text-2xl font-black gold-text tracking-widest">
                    {activeCode}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="py-2.5 px-3 rounded-xl bg-white/10 text-white text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                    >
                      {copied ? <Icons.Check size={14} className="text-green-400" /> : <Icons.Copy size={14} />}
                      {copied ? 'คัดลอกแล้ว' : 'คัดลอกรหัส'}
                    </button>
                    <a
                      href={LINE_OA_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-2.5 px-3 rounded-xl bg-[#06C755] text-white text-xs font-black flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                    >
                      เปิดแชท LINE
                    </a>
                  </div>
                  <button
                    type="button"
                    disabled={generating}
                    onClick={handleGenerateCode}
                    className="text-[0.6875rem] font-bold text-gray-400 hover:text-white underline"
                  >
                    สร้างรหัสใหม่
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={generating}
                  onClick={handleGenerateCode}
                  className="w-full py-3 rounded-xl gold-bg text-black text-xs font-black active:scale-95 transition-all disabled:opacity-50"
                >
                  {generating ? 'กำลังสร้างรหัส...' : 'สร้างรหัสเชื่อมต่อ 6 หลัก'}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Default Wallet Selector */}
        {wallets && wallets.length > 0 && (
          <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-black text-white">กระเป๋าเงินเริ่มต้นสำหรับ LINE Bot</label>
              {savingWallet && <span className="text-[0.6875rem] font-bold text-gold-primary">กำลังบันทึก...</span>}
            </div>
            <p className="text-[0.6875rem] text-gray-500 font-bold">
              ทุกรายการที่จดหรือส่งสลิปผ่าน LINE จะบันทึกลงกระเป๋านี้อัตโนมัติ
            </p>
            <select
              value={defaultWalletId}
              onChange={(e) => handleWalletChange(e.target.value)}
              className="w-full p-2.5 bg-white/5 border border-white/10 rounded-xl text-xs font-bold text-white outline-none focus:border-gold-primary/50"
            >
              {wallets.map(w => (
                <option key={w.id} value={w.id} className="bg-[#1a1a1a]">
                  {w.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Usage Guide */}
        <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2.5">
          <div className="text-xs font-black text-white">คำสั่งที่ใช้ได้ในแชท LINE @jodjang</div>
          <div className="space-y-1.5 text-xs text-gray-400 font-bold">
            <div className="flex items-start gap-2">
              <span className="text-gold-primary font-black shrink-0">•</span>
              <span>พิมพ์จดได้เลย เช่น <span className="text-white">"กาแฟ 65"</span>, <span className="text-white">"รับเงินเดือน 35000"</span></span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-gold-primary font-black shrink-0">•</span>
              <span>ส่งรูป <span className="text-white">สลิปโอนเงิน / ใบเสร็จ</span> ให้บอทอ่านและบันทึกอัตโนมัติ</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-gold-primary font-black shrink-0">•</span>
              <span>พิมพ์ <span className="text-white">"กระเป๋า"</span> ดูและกดสลับกระเป๋าเงินหลักที่ใช้บันทึก</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-gold-primary font-black shrink-0">•</span>
              <span>พิมพ์ <span className="text-white">"สรุป"</span> ดูยอดรับ-จ่ายวันนี้และเดือนนี้</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-gold-primary font-black shrink-0">•</span>
              <span>พิมพ์ <span className="text-white">"ลบ"</span> ยกเลิกรายการล่าสุดที่เพิ่งจดผ่าน LINE</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LineConnectModal;
