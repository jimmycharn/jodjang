import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { toLocalDateString, generateId } from '../../lib/utils';
import { Icons } from '../ui/Icons';

const TransferModal = ({ onClose, showNotification }) => {
  const { wallets, transactions, setTransactions, transferBetweenWallets, fetchAllData } = useData();
  const [fromId, setFromId] = useState(wallets[0]?.id || '');
  const [toId, setToId] = useState(wallets[1]?.id || wallets[0]?.id || '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  const handleTransfer = async () => {
    if (!amount || fromId === toId) return;
    
    const amountNum = parseFloat(amount);
    const dateStr = toLocalDateString(new Date());
    
    const outTx = {
      id: 'trf_out_' + generateId(),
      date: dateStr,
      type: 'expense',
      categoryId: '',
      walletId: fromId,
      amount: amountNum,
      note: `[โอนออก] ${note}`
    };
    const inTx = {
      id: 'trf_in_' + generateId(),
      date: dateStr,
      type: 'income',
      categoryId: '',
      walletId: toId,
      amount: amountNum,
      note: `[โอนเข้า] ${note}`
    };
    
    setTransactions(prev => [outTx, inTx, ...prev]);
    showNotification('กำลังโอนเงิน...');
    onClose();
    
    const result = await transferBetweenWallets(fromId, toId, amountNum, dateStr, note);
    if (result.success) {
      showNotification('โอนเงินสำเร็จ');
      fetchAllData();
    } else {
      showNotification(result.error || 'เกิดข้อผิดพลาด', 'error');
      fetchAllData();
    }
  };

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[60] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      <div className="py-5 px-4 border-b border-white/10 flex justify-between items-center">
        <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
          <Icons.X />
        </button>
        <h2 className="text-xl font-black text-white tracking-tight">โอนเงินระหว่างกระเป๋า</h2>
        <div className="w-6" />
      </div>

      <div className="px-2.5 sm:px-4 py-4 flex-1 overflow-y-auto bg-[#0a0a0a] pb-32">
        <div className="glass-dark rounded-2xl p-3.5 sm:p-4 border border-white/10 space-y-3.5">
          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">จากกระเป๋า</label>
            <select
              value={fromId}
              onChange={e => setFromId(e.target.value)}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white text-sm focus:border-gold-primary/30 transition-all appearance-none"
            >
              {wallets.map(w => (
                <option key={w.id} value={w.id} className="bg-[#1a1a1a]">{w.name}</option>
              ))}
            </select>
          </div>
          
          <div className="flex justify-center py-0.5">
            <div className="w-9 h-9 gold-bg rounded-full flex items-center justify-center text-black shadow-lg">
              <Icons.ChevronRight className="rotate-90" size={18} />
            </div>
          </div>
          
          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">ไปยังกระเป๋า</label>
            <select
              value={toId}
              onChange={e => setToId(e.target.value)}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white text-sm focus:border-gold-primary/30 transition-all appearance-none"
            >
              {wallets.map(w => (
                <option key={w.id} value={w.id} className="bg-[#1a1a1a]">{w.name}</option>
              ))}
            </select>
          </div>
          
          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">จำนวนเงิน (฿)</label>
            <input
              type="number"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-black text-white focus:border-gold-primary/30 transition-all text-center text-2xl"
              placeholder="0.00"
            />
          </div>
          
          <div className="space-y-1.5">
            <label className="text-xs font-black text-gray-500 uppercase tracking-wider ml-1">บันทึกช่วยจำ</label>
            <input
              type="text"
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full p-3.5 bg-white/5 border border-white/10 rounded-xl outline-none font-bold text-white text-sm focus:border-gold-primary/30 transition-all"
              placeholder="บันทึกช่วยจำ..."
            />
          </div>
          
          <button
            onClick={handleTransfer}
            disabled={!amount || fromId === toId}
            className="w-full py-4 gold-bg text-black rounded-xl font-black text-base shadow-xl shadow-gold-900/20 active:scale-[0.98] transition-all mt-2 disabled:opacity-40"
          >
            ยืนยันการโอน
          </button>
        </div>
      </div>
    </div>
  );
};

export default TransferModal;
