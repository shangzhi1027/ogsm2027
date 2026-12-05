import React from 'react';

export function Chip({
  text,
  tone = 'neutral',
}: {
  text: string;
  tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue';
}) {
  return <span className={`chip ${tone}`}>{text}</span>;
}

export function RingGauge({
  percent,
  label,
  tone = 'blue',
  size = 48,
  stroke = 4.5,
}: {
  percent: number | null;
  label: string;
  tone?: 'neutral' | 'green' | 'amber' | 'red' | 'blue';
  size?: number;
  stroke?: number;
}) {
  const clamped = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - clamped / 100);
  return (
    <span className="ring-gauge" data-tone={tone} style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle className="ring-gauge-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        {percent !== null && (
          <circle
            className="ring-gauge-fill"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            strokeWidth={stroke}
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        )}
      </svg>
      <span className="ring-gauge-label">{label}</span>
    </span>
  );
}

export function NodeTag({
  text,
  kind,
  className = '',
}: {
  text: string;
  kind?: string;
  className?: string;
}) {
  return (
    <span className={`node-tag ${className}`.trim()} data-kind={kind}>
      {text}
    </span>
  );
}

export function OrText({ value, placeholder = '待填写' }: { value?: string; placeholder?: string }) {
  return value ? <>{value}</> : <span className="muted">{placeholder}</span>;
}

export function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name.replace(/[\\/:*?"<>|]/g, '');
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function todayStamp(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}
