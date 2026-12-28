import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { formatThaiDate } from '../../lib/utils';

const CAT_LABEL = {
  bug: 'แจ้งบั๊ก',
  feature: 'เสนอฟีเจอร์',
  billing: 'ชำระเงิน',
  other: 'อื่นๆ'
};

const FeedbackManager = ({ users = [], showNotification }) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [replyDrafts, setReplyDrafts] = useState({});

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('feedback_messages')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && Array.isArray(data)) setItems(data);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  const handleResolve = async (item) => {
    const reply = (replyDrafts[item.id] ?? item.admin_reply ?? '').trim();
    const nextStatus = item.status === 'resolved' ? 'open' : 'resolved';
    const { error } = await supabase
      .from('feedback_messages')
      .update({ status: nextStatus, admin_reply: reply })
      .eq('id', item.id);
    if (error) {
      showNotification?.('อัปเดตไม่สำเร็จ: ' + error.message, 'error');
      return;
    }
    setItems(prev => prev.map(x => x.id === item.id ? { ...x, status: nextStatus, admin_reply: reply } : x));
    showNotification?.(nextStatus === 'resolved' ? 'ปิดเคสและส่งคำตอบแล้ว' : 'เปิดเคสใหม่แล้ว', 'success');
  };

  const openCount = items.filter(i => i.status !== 'resolved').length;

  return (
    <div className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xs font-black text-gray-400 uppercase tracking-wider">
            ข้อความแจ้งปัญหา / เสนอฟีเจอร์
          </h3>
          {openCount > 0 && (
            <p className="text-xs text-amber-400 font-bold mt-0.5">รอตรวจสอบ {openCount} รายการ</p>
          )}
        </div>
        <button
          type="button"
          onClick={load}
          className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-[0.6875rem] font-black text-gray-300"
        >
          รีเฟรช
        </button>
      </div>

      {loading ? (
        <div className="text-center py-3 text-xs text-gray-500 font-bold">กำลังโหลด...</div>
      ) : items.length === 0 ? (
        <div className="text-center py-3 text-xs text-gray-500 font-bold">ยังไม่มีข้อความจากผู้ใช้</div>
      ) : (
        <div className="space-y-2.5">
          {items.slice(0, 10).map(item => {
            const u = users.find(x => x.id === item.user_id);
            const sender = u ? (u.name || u.email || u.username) : item.user_id?.slice(0, 8);
            return (
              <div key={item.id} className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-black text-white truncate">
                    {sender} <span className="gold-text ml-1">[{CAT_LABEL[item.category] || item.category}]</span>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[0.625rem] font-black shrink-0 ${
                    item.status === 'resolved' ? 'bg-green-500/15 text-green-400' : 'bg-amber-500/15 text-amber-400'
                  }`}>
                    {item.status === 'resolved' ? 'เสร็จแล้ว' : 'รอตรวจ'}
                  </span>
                </div>
                <p className="text-xs text-gray-300 font-bold whitespace-pre-wrap">{item.message}</p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={replyDrafts[item.id] ?? item.admin_reply ?? ''}
                    onChange={(e) => setReplyDrafts(prev => ({ ...prev, [item.id]: e.target.value }))}
                    placeholder="ตอบกลับผู้ใช้ (ไม่บังคับ)..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 bg-black/30 border border-white/10 rounded-lg text-xs font-bold text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleResolve(item)}
                    className="px-3 py-1.5 rounded-lg gold-bg text-black text-xs font-black shrink-0"
                  >
                    {item.status === 'resolved' ? 'เปิดใหม่' : 'ปิดเคส'}
                  </button>
                </div>
                <div className="text-[0.6875rem] text-gray-500 font-bold">{formatThaiDate(item.created_at)}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default FeedbackManager;
