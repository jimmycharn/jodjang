import { useState, useRef, useEffect } from 'react';
import { supabase } from '../../lib/supabase';
import { toLocalDateString } from '../../lib/utils';
import { buildChatFinancialContext } from '../../lib/chatContextBuilder';
import { captureVoiceSmart } from '../../lib/voiceInput';
import { Icons } from '../ui/Icons';
import { useBackHandler } from '../../hooks/useBackHandler';

const QUICK_PROMPTS = [
  'สรุปสุขภาพการเงินเดือนนี้ให้หน่อย',
  'เทียบรายจ่ายเดือนนี้กับเดือนที่แล้ว',
  'หมวดไหนใช้เงินเยอะสุดเดือนนี้?',
  'สิ้นเดือนนี้เงินจะเหลือเก็บประมาณเท่าไร?'
];

const AskJodjangModal = ({
  isOpen,
  onClose,
  transactions,
  categories,
  wallets,
  savingsGoals,
  recurringTransactions,
  activeWalletId,
  insights,
  showNotification
}) => {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const voiceRef = useRef(null);
  const scrollEndRef = useRef(null);

  useBackHandler(isOpen, onClose);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  }, [isOpen, messages, loading]);

  if (!isOpen) return null;

  const sendQuestion = async (rawQuestion) => {
    const q = String(rawQuestion || '').trim();
    if (!q || loading) return;

    const nextHistory = messages.slice(-6).map(m => ({ role: m.role, text: m.text }));
    setMessages(prev => [...prev, { role: 'user', text: q }]);
    setInput('');
    setLoading(true);

    try {
      const contextSummary = buildChatFinancialContext({
        question: q,
        transactions,
        categories,
        wallets,
        savingsGoals,
        recurringTransactions,
        activeWalletId,
        insights
      });

      const { data: { session } } = await supabase.auth.getSession();
      const resp = await fetch('/api/ai-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session?.access_token || ''}`
        },
        body: JSON.stringify({
          question: q,
          contextSummary,
          history: nextHistory,
          todayDate: toLocalDateString(new Date())
        })
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data.success) {
        setMessages(prev => [
          ...prev,
          { role: 'model', text: data.error || 'ไม่สามารถวิเคราะห์คำถามได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง', isError: true }
        ]);
      } else {
        setMessages(prev => [...prev, { role: 'model', text: data.answer }]);
      }
    } catch (err) {
      setMessages(prev => [
        ...prev,
        { role: 'model', text: `เชื่อมต่อไม่สำเร็จ: ${err.message}`, isError: true }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleVoiceQuestion = async () => {
    const voiceResult = await captureVoiceSmart({
      controllerRef: voiceRef,
      onListeningChange: setIsListening,
      showNotification
    });
    if (!voiceResult) return;

    if (voiceResult.mode === 'speech' && voiceResult.transcript) {
      sendQuestion(voiceResult.transcript);
    } else if (voiceResult.mode === 'audio') {
      showNotification?.('กรุณาพิมพ์คำถามในช่องแชท (โหมดอัดเสียงรองรับเฉพาะหน้าเพิ่มรายการ)', 'warning');
    }
  };

  const activeWalletName = activeWalletId === 'all'
    ? 'ทุกกระเป๋า'
    : (wallets.find(w => w.id === activeWalletId)?.name || 'กระเป๋าที่เลือก');

  return (
    <div className="fixed inset-0 bg-[#0a0a0a] z-[80] flex flex-col max-w-md mx-auto w-full animate-slide-up">
      {/* Header */}
      <div className="py-3.5 px-3 sm:px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button onClick={onClose} className="p-1 text-gray-400 hover:text-white transition-colors shrink-0">
            <Icons.ArrowLeft size={22} />
          </button>
          <div className="w-9 h-9 rounded-xl gold-bg text-black flex items-center justify-center shrink-0">
            <Icons.Sparkles size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-black text-white leading-tight truncate">ถาม Jodjang AI</h2>
            <p className="text-xs text-gray-500 font-bold truncate">ข้อมูลจาก: {activeWalletName}</p>
          </div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => setMessages([])}
            className="text-xs font-black text-gray-500 hover:text-white px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 shrink-0"
          >
            ล้างแชท
          </button>
        )}
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto px-2.5 sm:px-4 py-4 space-y-3">
        {messages.length === 0 ? (
          <div className="py-6 space-y-5">
            <div className="text-center space-y-2 px-2">
              <div className="w-14 h-14 rounded-2xl gold-bg text-black flex items-center justify-center mx-auto shadow-lg shadow-gold-900/30">
                <Icons.Sparkles size={28} />
              </div>
              <h3 className="text-lg font-black text-white">อยากรู้อะไรเกี่ยวกับเงินของคุณ?</h3>
              <p className="text-xs text-gray-500 font-bold leading-relaxed">
                พิมพ์ถามเป็นภาษาไทยได้เลย เช่น ยอดใช้จ่ายตามหมวดหมู่ เปรียบเทียบเดือนก่อน หรือเช็ครายการที่เคยโอน
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-black text-gray-500 px-1">คำถามแนะนำ</div>
              <div className="grid grid-cols-1 gap-2">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendQuestion(q)}
                    className="w-full text-left p-3.5 rounded-2xl glass-dark border border-white/10 hover:border-gold-primary/40 text-sm font-bold text-white flex items-center justify-between gap-2 active:scale-[0.99] transition-all"
                  >
                    <span>{q}</span>
                    <Icons.ChevronRight size={16} className="text-gold-primary shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          messages.map((m, idx) => (
            <div key={idx} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[88%] px-3.5 py-2.5 rounded-2xl text-sm font-bold leading-relaxed whitespace-pre-line break-words ${
                  m.role === 'user'
                    ? 'gold-bg text-black rounded-br-md'
                    : m.isError
                    ? 'bg-red-500/15 border border-red-500/30 text-red-400 rounded-bl-md'
                    : 'glass-dark border border-white/10 text-white rounded-bl-md'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))
        )}

        {loading && (
          <div className="flex justify-start">
            <div className="glass-dark border border-white/10 px-4 py-3 rounded-2xl rounded-bl-md flex items-center gap-2 text-xs font-bold text-gray-400">
              <div className="w-3.5 h-3.5 border-2 border-gold-primary border-t-transparent rounded-full animate-spin" />
              <span>Jodjang AI กำลังวิเคราะห์ข้อมูลของคุณ...</span>
            </div>
          </div>
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="p-2.5 sm:p-3.5 border-t border-white/10 bg-[#0a0a0a] flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          disabled={loading}
          placeholder="ถามเช่น เดือนนี้ค่าอาหารกี่บาท?"
          className="flex-1 min-w-0 px-3.5 py-3 bg-white/5 border border-white/10 rounded-xl text-sm font-bold text-white placeholder:text-gray-500 outline-none focus:border-gold-primary/40"
        />
        {!/Line/i.test(navigator.userAgent) && (window.SpeechRecognition || window.webkitSpeechRecognition) && (
          <button
            type="button"
            disabled={loading}
            onClick={handleVoiceQuestion}
            title="พูดถามด้วยเสียง"
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 transition-all active:scale-95 ${
              isListening ? 'bg-red-500 text-white animate-pulse' : 'bg-white/5 text-gray-400 border border-white/10 hover:text-white'
            }`}
          >
            <Icons.Mic size={18} />
          </button>
        )}
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="px-4 h-11 gold-bg text-black rounded-xl font-black text-sm shrink-0 active:scale-95 transition-all disabled:opacity-40"
        >
          ถาม
        </button>
      </form>
    </div>
  );
};

export default AskJodjangModal;
