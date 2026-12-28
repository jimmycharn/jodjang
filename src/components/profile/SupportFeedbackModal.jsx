import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { Icons } from '../ui/Icons';
import { formatThaiDate, generateId } from '../../lib/utils';

const CATEGORIES = [
  { id: 'bug', label: 'แจ้งปัญหา/บั๊ก' },
  { id: 'feature', label: 'เสนอฟีเจอร์ใหม่' },
  { id: 'billing', label: 'แพ็คเกจ/ชำระเงิน' },
  { id: 'other', label: 'อื่นๆ' }
];

const SupportFeedbackModal = ({ onClose, showNotification }) => {
  const { user } = useAuth();
  const [category, setCategory] = useState('bug');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadHistory = async () => {
    if (!user?.id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('feedback_messages')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20);
    if (!error && Array.isArray(data)) setHistory(data);
    setLoading(false);
  };

  useEffect(() => {
    loadHistory();
  }, [user?.id]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!message.trim() || !user?.id) return;
    setSending(true);
    const { error } = await supabase.from('feedback_messages').insert({
      id: 'fb_' + generateId(),
      user_id: user.id,
      category,
      message: message.trim(),
      status: 'open'
    });
    setSending(false);
    if (error) {
      showNotification?.('ส่งข้อความไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    showNotification?.('ส่งข้อความถึงทีมงานเรียบร้อย ขอบคุณครับ!', 'success');
    setMessage('');
    loadHistory();
  };

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center gap-3 p-4 border-b border-white/10">
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-white">
          <Icons.ArrowLeft size={22} />
        </button>
        <div>
          <h2 className="text-lg font-black text-white">แจ้งปัญหา / เสนอฟีเจอร์</h2>
          <p className="text-xs text-gray-500 font-bold">ส่งข้อความถึงผู้ดูแลระบบโดยตรง</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-4">
        <form onSubmit={handleSubmit} className="glass-dark p-4 rounded-2xl border border-white/10 space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            {CATEGORIES.map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`py-2 px-2.5 rounded-xl text-xs font-black border transition-all ${
                  category === c.id
                    ? 'gold-bg text-black border-gold-primary'
                    : 'bg-white/5 text-gray-400 border-white/10'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="พิมพ์รายละเอียดปัญหาที่พบ หรือฟีเจอร์ที่อยากให้เพิ่ม..."
            required
            className="w-full p-3 bg-white/5 border border-white/10 rounded-xl text-sm font-bold text-white placeholder-gray-500 outline-none focus:border-gold-primary/50 resize-none"
          />

          <button
            type="submit"
            disabled={sending || !message.trim()}
            className="w-full py-3.5 gold-bg text-black rounded-xl font-black text-sm active:scale-95 transition-all disabled:opacity-50"
          >
            {sending ? 'กำลังส่ง...' : 'ส่งข้อความถึงแอดมิน'}
          </button>
        </form>

        <div className="space-y-2">
          <div className="text-xs font-black text-gray-400 px-1">ประวัติการติดต่อของคุณ</div>
          {loading ? (
            <div className="text-center py-4 text-xs text-gray-500 font-bold">กำลังโหลด...</div>
          ) : history.length === 0 ? (
            <div className="glass-dark p-5 rounded-2xl border border-white/10 text-center text-xs text-gray-500 font-bold">
              ยังไม่มีประวัติการแจ้งปัญหา
            </div>
          ) : (
            history.map(h => (
              <div key={h.id} className="glass-dark p-3.5 rounded-2xl border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black gold-text">
                    {CATEGORIES.find(c => c.id === h.category)?.label || h.category}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-black ${
                    h.status === 'resolved'
                      ? 'bg-green-500/15 text-green-400'
                      : 'bg-amber-500/15 text-amber-400'
                  }`}>
                    {h.status === 'resolved' ? 'แก้ไขแล้ว' : 'รอดำเนินการ'}
                  </span>
                </div>
                <p className="text-xs text-white font-bold whitespace-pre-wrap leading-relaxed">{h.message}</p>
                {h.admin_reply && (
                  <div className="p-2.5 rounded-xl bg-gold-primary/10 border border-gold-primary/20 text-xs text-gold-primary font-bold">
                    ตอบกลับจากแอดมิน: {h.admin_reply}
                  </div>
                )}
                <div className="text-[0.6875rem] text-gray-500 font-bold">{formatThaiDate(h.created_at)}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default SupportFeedbackModal;
