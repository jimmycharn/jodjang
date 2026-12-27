import { Icons } from './Icons';

const TrendChart = ({ data, color = '#D4AF37' }) => {
  if (!data || data.length === 0) return null;
  
  const max = Math.max(...data.map(d => d.value), 100);
  const width = 320;
  const height = 84;
  const padX = 10;
  const padY = 12;

  const points = data.map((d, i) => {
    const x = (i / Math.max(data.length - 1, 1)) * (width - 2 * padX) + padX;
    const y = height - padY - (d.value / max) * (height - 2 * padY);
    return { x, y };
  });

  const pathData = points.length > 0
    ? `M ${points[0].x} ${points[0].y} ` + points.slice(1).map(p => `L ${p.x} ${p.y}`).join(' ')
    : '';
  const areaData = pathData + ` L ${points[points.length - 1].x} ${height - padY} L ${points[0].x} ${height - padY} Z`;

  return (
    <div className="w-full h-32 mt-3 glass rounded-2xl p-3.5 border border-white/5 overflow-hidden flex flex-col">
      <div className="flex justify-between items-center mb-1.5 shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-black text-gold-primary uppercase tracking-wider">
          <Icons.TrendingUp size={14} /> ภาพรวมการใช้จ่าย
        </div>
        <div className="text-xs font-bold text-gray-500">30 วันล่าสุด</div>
      </div>
      <div className="w-full flex-1 min-h-0">
        <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" className="w-full h-full block">
          <defs>
            <linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={areaData} fill="url(#trendGradient)" className="trend-line" />
          <path d={pathData} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="trend-line" />
          {points.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="2.8" fill="white" stroke={color} strokeWidth="1.8" className="trend-dot" />
          ))}
        </svg>
      </div>
    </div>
  );
};

export default TrendChart;
