import { useEffect } from 'react';
import { Icons } from './Icons';
import { useTheme } from '../../context/ThemeContext';
import { useBackHandler } from '../../hooks/useBackHandler';

const SlipProgressOverlay = ({ progress }) => {
  const { theme } = useTheme();
  const isLight = theme === 'light';

  // Block Android/browser back button while AI is actively reading slips
  useBackHandler(Boolean(progress), () => {});

  useEffect(() => {
    if (!progress) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [Boolean(progress)]);

  if (!progress) return null;

  const {
    current = 1,
    completed = 0,
    total = 1,
    success = 0,
    skip = 0,
    error = 0
  } = progress;

  const isMulti = total > 1;
  const pct = isMulti ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  const displayBarWidth = isMulti ? Math.max(8, pct) : 100;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="กำลังอ่านสลิป"
      className="fixed inset-0 z-[260] bg-black/75 backdrop-blur-md flex items-center justify-center p-4 select-none"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={`w-full max-w-xs rounded-3xl p-5 border shadow-2xl text-center space-y-4 ${
          isLight
            ? 'bg-white border-amber-300/80 text-slate-900'
            : 'glass-dark border-gold-primary/30 text-white'
        }`}
      >
        {/* Animated Spinner Icon */}
        <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
          <div className="absolute inset-0 rounded-full border-4 border-gold-primary/20 border-t-gold-primary animate-spin" />
          <div className="w-11 h-11 rounded-2xl gold-bg text-black flex items-center justify-center shadow-lg">
            <Icons.ImageIcon size={22} />
          </div>
        </div>

        {/* Status Heading */}
        <div className="space-y-1">
          <div className="text-base font-black leading-snug">
            กำลังอ่านสลิปด้วย AI
          </div>
          <div className={`text-xs font-bold ${isLight ? 'text-slate-600' : 'text-gray-400'}`}>
            {isMulti
              ? `กำลังอ่านใบที่ ${Math.min(current, total)} จาก ${total} ใบ`
              : 'กำลังวิเคราะห์รายละเอียดจากรูปภาพ...'}
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className={`h-2.5 w-full rounded-full overflow-hidden ${isLight ? 'bg-slate-200' : 'bg-white/10'}`}>
            <div
              className={`h-full rounded-full gold-bg transition-all duration-300 ${!isMulti ? 'animate-pulse' : ''}`}
              style={{ width: `${displayBarWidth}%` }}
            />
          </div>
          <div className={`flex items-center justify-between text-[0.6875rem] font-black ${isLight ? 'text-slate-500' : 'text-gray-400'}`}>
            <span>{isMulti ? `เสร็จแล้ว ${completed} / ${total} ใบ` : 'กำลังประมวลผล...'}</span>
            {isMulti && <span className="gold-text">{pct}%</span>}
          </div>
        </div>

        {/* Live Counters for Multi-slip */}
        {isMulti && completed > 0 && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
            <span className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-black border ${
              isLight
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-green-500/15 text-green-400 border-green-500/30'
            }`}>
              สำเร็จ {success}
            </span>
            {skip > 0 && (
              <span className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-black border ${
                isLight
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
              }`}>
                ซ้ำ {skip}
              </span>
            )}
            {error > 0 && (
              <span className={`px-2.5 py-1 rounded-full text-[0.6875rem] font-black border ${
                isLight
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-red-500/15 text-red-400 border-red-500/30'
              }`}>
                ไม่สำเร็จ {error}
              </span>
            )}
          </div>
        )}

        {/* Helper note */}
        <p className={`text-[0.6875rem] font-bold leading-relaxed ${isLight ? 'text-slate-500' : 'text-gray-500'}`}>
          กรุณารอสักครู่ อย่าเพิ่งปิดหรือสลับหน้าจนกว่าจะอ่านเสร็จ
        </p>
      </div>
    </div>
  );
};

export default SlipProgressOverlay;
