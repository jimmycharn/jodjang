import { Icons } from './Icons';

const ConfirmModal = ({
  isOpen,
  title,
  message,
  onConfirm,
  onCancel,
  type = 'danger',
  confirmText = 'ยืนยัน',
  cancelText = 'ยกเลิก',
  hideCancel = false
}) => {
  if (!isOpen) return null;

  const iconStyle =
    type === 'danger'
      ? 'bg-red-500/15 text-red-500 border border-red-500/25'
      : type === 'warning'
      ? 'bg-amber-500/15 text-amber-500 border border-amber-500/25'
      : 'bg-gold-primary/15 text-gold-primary border border-gold-primary/25';

  const confirmBtnStyle =
    type === 'danger'
      ? 'bg-red-500 text-white shadow-red-900/30 hover:bg-red-600'
      : type === 'warning'
      ? 'bg-amber-500 text-black shadow-amber-900/30 hover:bg-amber-400'
      : 'gold-bg text-black shadow-gold-900/20';

  return (
    <div
      onClick={onCancel}
      className="fixed inset-0 z-[200] flex items-center justify-center p-3 sm:p-5 bg-black/70 backdrop-blur-md animate-fade-in"
    >
      <div
        onClick={e => e.stopPropagation()}
        className="glass-dark w-full max-w-sm rounded-3xl p-5 sm:p-6 shadow-2xl animate-scale-in text-center border border-white/10"
      >
        <div className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-5 ${iconStyle}`}>
          <Icons.AlertCircle size={32} />
        </div>
        <h3 className="text-lg font-black text-white mb-2 tracking-tight">{title}</h3>
        <p className="text-gray-400 text-xs font-bold mb-7 leading-relaxed whitespace-pre-line">
          {message}
        </p>
        <div className="flex gap-3">
          {!hideCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-3.5 bg-white/5 text-gray-400 hover:text-white font-black text-sm rounded-2xl active:scale-95 transition-all border border-white/10"
            >
              {cancelText}
            </button>
          )}
          <button
            type="button"
            onClick={onConfirm}
            className={`flex-1 py-3.5 font-black text-sm rounded-2xl active:scale-95 transition-all shadow-lg ${confirmBtnStyle}`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
