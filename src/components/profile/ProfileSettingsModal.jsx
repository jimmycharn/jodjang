import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { Icons } from '../ui/Icons';

const ProfileSettingsModal = ({ onClose, showNotification }) => {
  const { user, updateProfileName, changePassword, sendPasswordResetEmail } = useAuth();
  const { settings, saveUserSetting } = useData();

  // Display name state
  const [name, setName] = useState(user?.name || '');
  const [savingName, setSavingName] = useState(false);

  // Own bank account names for accurate slip income/expense detection
  const [bankNames, setBankNames] = useState(settings?.bank_account_names || '');
  const [savingBankNames, setSavingBankNames] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);

  const handleSaveName = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      showNotification?.('กรุณากรอกชื่อ', 'error');
      return;
    }
    setSavingName(true);
    const res = await updateProfileName(name);
    setSavingName(false);
    if (res.success) {
      showNotification?.('เปลี่ยนชื่อเรียบร้อยแล้ว', 'success');
    } else {
      showNotification?.(res.message || 'เปลี่ยนชื่อไม่สำเร็จ', 'error');
    }
  };

  const handleSaveBankNames = async (e) => {
    e.preventDefault();
    setSavingBankNames(true);
    const res = await saveUserSetting('bank_account_names', bankNames.trim());
    setSavingBankNames(false);
    if (res.success) {
      showNotification?.('บันทึกชื่อบัญชีธนาคารเรียบร้อยแล้ว', 'success');
    } else {
      showNotification?.(res.error || 'บันทึกไม่สำเร็จ', 'error');
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword) {
      showNotification?.('กรุณากรอกรหัสผ่านปัจจุบัน', 'error');
      return;
    }
    if (newPassword.length < 6) {
      showNotification?.('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showNotification?.('รหัสผ่านใหม่และยืนยันรหัสผ่านไม่ตรงกัน', 'error');
      return;
    }
    setSavingPassword(true);
    const res = await changePassword(currentPassword, newPassword);
    setSavingPassword(false);
    if (res.success) {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showNotification?.('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว', 'success');
    } else {
      showNotification?.(res.message || 'เปลี่ยนรหัสผ่านไม่สำเร็จ', 'error');
    }
  };

  const handleForgotPassword = async () => {
    setSendingReset(true);
    const res = await sendPasswordResetEmail(user?.email);
    setSendingReset(false);
    if (res.success) {
      showNotification?.(res.message, 'success');
    } else {
      showNotification?.(res.message || 'ส่งอีเมลไม่สำเร็จ', 'error');
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      {/* Header */}
      <div className="py-4 px-4 border-b border-white/10 flex items-center justify-between">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.ArrowLeft size={24} />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">ตั้งค่าโปรไฟล์</h2>
        <div className="w-6" />
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-4 pb-32">
        {/* Section 1: Change Display Name */}
        <form onSubmit={handleSaveName} className="glass-dark p-4 rounded-2xl border border-white/10 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gold-primary/15 text-gold-primary flex items-center justify-center shrink-0">
              <Icons.User size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">ข้อมูลส่วนตัว</h3>
              <p className="text-[11px] text-gray-500 font-bold break-all">{user?.email || user?.username}</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1">ชื่อที่แสดง</label>
            <input
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="กรอกชื่อของคุณ"
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40 transition-all"
              required
            />
          </div>

          <button
            type="submit"
            disabled={savingName || !name.trim() || name.trim() === (user?.name || '').trim()}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all disabled:opacity-40"
          >
            {savingName ? 'กำลังบันทึก...' : 'บันทึกชื่อใหม่'}
          </button>
        </form>

        {/* Section 1.5: Own Bank Account Names (for AI Slip Income/Expense Detection) */}
        <form onSubmit={handleSaveBankNames} className="glass-dark p-4 rounded-2xl border border-white/10 space-y-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-green-500/15 text-green-500 flex items-center justify-center shrink-0">
              <Icons.CreditCard size={18} />
            </div>
            <div>
              <h3 className="text-sm font-black text-white">ชื่อบัญชีธนาคารของฉัน</h3>
              <p className="text-[11px] text-gray-500 font-bold leading-snug">
                ช่วยให้ AI แยกสลิปโอนเงินว่าเป็นรายรับหรือรายจ่ายได้แม่นยำขึ้น
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1">
              ชื่อ-นามสกุล (ใส่หลายชื่อคั่นด้วยเครื่องหมาย , ได้)
            </label>
            <input
              type="text"
              value={bankNames}
              onChange={e => setBankNames(e.target.value)}
              placeholder="เช่น ยุทธศักดิ์ ทองมั่นคง, Yuttasak"
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40 transition-all"
            />
            <p className="text-[10px] text-gray-500 font-bold leading-relaxed px-1">
              • ถ้าผู้รับในสลิปตรงกับชื่อนี้ → บันทึกเป็น <span className="text-green-500">รายรับ</span><br />
              • ถ้าผู้โอนในสลิปตรงกับชื่อนี้ → บันทึกเป็น <span className="text-red-400">รายจ่าย</span>
            </p>
          </div>

          <button
            type="submit"
            disabled={savingBankNames || bankNames.trim() === (settings?.bank_account_names || '').trim()}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all disabled:opacity-40"
          >
            {savingBankNames ? 'กำลังบันทึก...' : 'บันทึกชื่อบัญชี'}
          </button>
        </form>

        {/* Section 2: Change Password & Forgot Password */}
        <form onSubmit={handleChangePassword} className="glass-dark p-4 rounded-2xl border border-white/10 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-500/15 text-blue-400 flex items-center justify-center shrink-0">
                <Icons.Lock size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-white">เปลี่ยนรหัสผ่าน</h3>
                <p className="text-[11px] text-gray-500 font-bold">รหัสผ่านใหม่อย่างน้อย 6 ตัวอักษร</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowPasswords(v => !v)}
              className="p-2 text-gray-500 hover:text-white transition-colors"
              title={showPasswords ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
            >
              {showPasswords ? <Icons.EyeOff size={18} /> : <Icons.Eye size={18} />}
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1">รหัสผ่านปัจจุบัน</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              value={currentPassword}
              onChange={e => setCurrentPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านปัจจุบัน"
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40 transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1">รหัสผ่านใหม่</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              value={newPassword}
              onChange={e => setNewPassword(e.target.value)}
              placeholder="อย่างน้อย 6 ตัวอักษร"
              minLength={6}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40 transition-all"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-gray-500 uppercase tracking-widest ml-1">ยืนยันรหัสผ่านใหม่</label>
            <input
              type={showPasswords ? 'text' : 'password'}
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              placeholder="กรอกรหัสผ่านใหม่อีกครั้ง"
              minLength={6}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/40 transition-all"
            />
          </div>

          <button
            type="submit"
            disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm shadow-lg shadow-gold-900/20 active:scale-[0.98] transition-all disabled:opacity-40"
          >
            {savingPassword ? 'กำลังเปลี่ยนรหัสผ่าน...' : 'ยืนยันเปลี่ยนรหัสผ่าน'}
          </button>

          <div className="pt-3 border-t border-white/5 text-center space-y-2">
            <p className="text-[11px] text-gray-500 font-bold">จำรหัสผ่านเดิมไม่ได้?</p>
            <button
              type="button"
              disabled={sendingReset}
              onClick={handleForgotPassword}
              className="w-full py-3 rounded-xl bg-white/5 border border-white/10 text-xs font-black gold-text hover:border-gold-primary/40 active:scale-[0.98] transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Icons.Mail size={15} />
              <span>{sendingReset ? 'กำลังส่งอีเมล...' : 'ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมล'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProfileSettingsModal;
