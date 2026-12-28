import { useState, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { Icons } from '../ui/Icons';
import { formatCurrency, formatThaiDate } from '../../lib/utils';

const STATUS_BADGE = {
  approved: { label: 'อนุมัติแล้ว', cls: 'bg-green-500/15 text-green-500 border-green-500/30' },
  pending: { label: 'รอตรวจสอบ', cls: 'bg-amber-500/15 text-amber-500 border-amber-500/30' },
  rejected: { label: 'ไม่ผ่าน', cls: 'bg-red-500/15 text-red-500 border-red-500/30' }
};

const PaymentHistoryModal = ({ onClose }) => {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      if (!user?.id) return;
      setLoading(true);
      const { data, error } = await supabase
        .from('payment_requests')
        .select('id, amount, status, promo_code, discount_amount, created_at, verified_at, rejection_reason, packages(name)')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(50);
      if (!error && Array.isArray(data)) setItems(data);
      setLoading(false);
    };
    load();
  }, [user?.id]);

  return (
    <div className="fixed inset-0 z-[150] bg-[#0a0a0a] flex flex-col max-w-md mx-auto">
      <div className="flex items-center gap-3 p-4 border-b border-white/10">
        <button onClick={onClose} className="p-2 text-gray-400 hover:text-white">
          <Icons.ArrowLeft size={22} />
        </button>
        <div>
          <h2 className="text-lg font-black text-white">ประวัติการชำระเงิน</h2>
          <p className="text-xs text-gray-500 font-bold">รายการสมัครและต่ออายุแพ็คเกจของคุณ</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-2.5">
        {loading ? (
          <div className="text-center py-12 text-xs text-gray-500 font-bold">กำลังโหลดประวัติ...</div>
        ) : items.length === 0 ? (
          <div className="glass-dark p-8 rounded-2xl border border-white/10 text-center space-y-2">
            <Icons.CreditCard size={32} className="mx-auto text-gray-500" />
            <div className="text-sm font-black text-white">ยังไม่มีประวัติการชำระเงิน</div>
            <p className="text-xs text-gray-500 font-bold">รายการสมัครแพ็คเกจจะแสดงที่นี่</p>
          </div>
        ) : (
          items.map(item => {
            const st = STATUS_BADGE[item.status] || STATUS_BADGE.pending;
            return (
              <div key={item.id} className="glass-dark p-3.5 sm:p-4 rounded-2xl border border-white/10 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-black text-white">
                      {item.packages?.name || 'แพ็คเกจ Jodjang'}
                    </div>
                    <div className="text-xs text-gray-500 font-bold mt-0.5">
                      {formatThaiDate(item.created_at)}
                    </div>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full text-[0.6875rem] font-black border shrink-0 ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs">
                  <span className="text-gray-400 font-bold">
                    {item.promo_code ? `โค้ด ${item.promo_code} (-${formatCurrency(item.discount_amount || 0)})` : 'ยอดชำระ'}
                  </span>
                  <span className="text-sm font-black gold-text">{formatCurrency(item.amount || 0)}</span>
                </div>

                {item.status === 'rejected' && item.rejection_reason && (
                  <div className="text-[0.6875rem] text-red-400 font-bold bg-red-500/10 p-2 rounded-xl">
                    เหตุผล: {item.rejection_reason}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default PaymentHistoryModal;
