import { useState, useEffect } from 'react';
import { formatCurrency } from '../../lib/utils';

const DonutChart = ({ data, total }) => {
  const size = 200;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2 - 20;
  const circumference = 2 * Math.PI * radius;
  const center = size / 2;
  const hasData = data.length > 0 && total > 0;
  const safeTotal = hasData ? total : 1;

  const [animated, setAnimated] = useState(false);
  const [displayTotal, setDisplayTotal] = useState(0);

  const dataKey = `${total}_${data.map(d => `${d.id}:${d.value}`).join(',')}`;

  useEffect(() => {
    setAnimated(false);
    const timer = setTimeout(() => {
      setAnimated(true);
    }, 30);

    // Smooth count-up for the center total
    const target = hasData ? Number(total) : 0;
    const duration = 650;
    const startTime = performance.now();
    let countRaf;

    const tick = (now) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3); // easeOutCubic
      setDisplayTotal(Math.round(target * eased));
      if (progress < 1) {
        countRaf = requestAnimationFrame(tick);
      } else {
        setDisplayTotal(target);
      }
    };

    if (target > 0) {
      countRaf = requestAnimationFrame(tick);
    } else {
      setDisplayTotal(0);
    }

    return () => {
      clearTimeout(timer);
      if (countRaf) cancelAnimationFrame(countRaf);
    };
  }, [dataKey, hasData, total]);

  let currentAngle = -90;

  const labelsData = hasData ? data.map((item) => {
    const percentage = (item.value / safeTotal) * 100;
    const angle = (percentage / 100) * 360;
    const midAngle = currentAngle + angle / 2;
    currentAngle += angle;

    const rad = (midAngle * Math.PI) / 180;
    const labelRadius = radius + 35;
    const lineStart = radius + 12;
    const lineEnd = radius + 25;

    return {
      ...item,
      percentage,
      lineStartX: center + Math.cos(rad) * lineStart,
      lineStartY: center + Math.sin(rad) * lineStart,
      lineEndX: center + Math.cos(rad) * lineEnd,
      lineEndY: center + Math.sin(rad) * lineEnd,
      labelX: center + Math.cos(rad) * labelRadius,
      labelY: center + Math.sin(rad) * labelRadius,
      textAnchor: midAngle > -90 && midAngle < 90 ? 'start' : 'end'
    };
  }) : [];

  let currentOffset = 0;

  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible">
        <g className="transform -rotate-90 origin-center" style={{ transformOrigin: `${center}px ${center}px` }}>
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="transparent"
            stroke="rgba(128,128,128,0.12)"
            strokeWidth={strokeWidth}
          />
          {hasData && data.map((item, i) => {
            const percentage = (item.value / safeTotal) * 100;
            const sliceLength = (percentage / 100) * circumference;
            const strokeDasharray = animated
              ? `${sliceLength} ${circumference}`
              : `0 ${circumference}`;
            const strokeDashoffset = animated ? -currentOffset : 0;
            currentOffset += sliceLength;
            return (
              <circle
                key={`${item.id || i}_${dataKey}`}
                cx={center}
                cy={center}
                r={radius}
                fill="transparent"
                stroke={item.color}
                strokeWidth={strokeWidth}
                strokeDasharray={strokeDasharray}
                strokeDashoffset={strokeDashoffset}
                style={{
                  transition: 'stroke-dasharray 850ms cubic-bezier(0.22, 1, 0.36, 1), stroke-dashoffset 850ms cubic-bezier(0.22, 1, 0.36, 1)',
                  transitionDelay: `${Math.min(i * 45, 280)}ms`
                }}
              />
            );
          })}
        </g>
        {labelsData.filter(l => l.percentage >= 1).map((label, i) => (
          <g
            key={`${label.id || i}_lbl`}
            style={{
              opacity: animated ? 1 : 0,
              transition: 'opacity 450ms ease-out',
              transitionDelay: `${300 + Math.min(i * 40, 260)}ms`
            }}
          >
            <line
              x1={label.lineStartX}
              y1={label.lineStartY}
              x2={label.lineEndX}
              y2={label.lineEndY}
              stroke={label.color}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <text
              x={label.labelX}
              y={label.labelY}
              textAnchor="middle"
              dominantBaseline="middle"
              fill="var(--text-primary, #fff)"
              fontSize="11"
              fontWeight="bold"
            >
              {Math.round(label.percentage)}%
            </text>
          </g>
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="text-xs font-black text-gray-500 uppercase tracking-tighter">ยอดรวม</div>
        <div className="text-lg font-black text-white leading-none mt-0.5">
          {formatCurrency(displayTotal).replace('฿', '')}
        </div>
        {!hasData && (
          <div className="text-[0.6875rem] font-bold text-gray-500 mt-1">ยังไม่มีรายการ</div>
        )}
      </div>
    </div>
  );
};

export default DonutChart;
