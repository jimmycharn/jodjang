import { useRef } from 'react';
import { formatThaiDate } from '../../lib/utils';
import { Icons } from './Icons';

const ThaiDateInput = ({ value, onChange, className = '' }) => {
  const inputRef = useRef(null);

  const handleOpenPicker = () => {
    try {
      inputRef.current?.showPicker?.();
    } catch {
      inputRef.current?.focus();
    }
  };

  return (
    <div
      onClick={handleOpenPicker}
      className={`relative flex items-center justify-between gap-2 cursor-pointer select-none ${className}`}
    >
      <span className="truncate">{formatThaiDate(value) || 'เลือกวันที่'}</span>
      <Icons.Calendar size={16} className="text-gray-500 shrink-0" />
      <input
        ref={inputRef}
        type="date"
        value={value}
        onChange={e => onChange(e.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
      />
    </div>
  );
};

export default ThaiDateInput;
