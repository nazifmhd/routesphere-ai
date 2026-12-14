"use client";

import { useState } from "react";
import { cx } from "./ui";

/** Admissions funnel: each stage as a bar with conversion from the previous stage. */
export function Funnel({ stages }: { stages: { label: string; value: number; color?: string }[] }) {
  const max = Math.max(1, ...stages.map((s) => s.value));
  return (
    <ol className="space-y-2.5">
      {stages.map((s, i) => {
        const prev = i > 0 ? stages[i - 1].value : null;
        const conv = prev ? Math.round((s.value / Math.max(prev, 1)) * 100) : null;
        return (
          <li key={s.label} className="grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-3 text-sm">
            <span className="truncate font-medium text-ink-2">{s.label}</span>
            <div className="relative h-7 overflow-hidden rounded-lg bg-paper-2">
              <div className="absolute inset-y-0 left-0 rounded-lg transition-[width] duration-700" style={{ width: `${Math.max(4, (s.value / max) * 100)}%`, background: s.color ?? "var(--color-brand)", opacity: 1 - i * 0.09 }} />
              <span className="absolute inset-y-0 left-2.5 flex items-center text-[0.78rem] font-bold text-[#04101d] tabular-nums">{s.value}</span>
            </div>
            <span className="text-right text-[0.75rem] text-ink-3 tabular-nums">{conv !== null ? `${conv}%` : ""}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Vertical bar chart with hover values. */
export function Bars({ data, height = 160, color = "var(--color-brand)", format = (v: number) => String(v), max }: { data: { label: string; value: number; color?: string }[]; height?: number; color?: string; format?: (v: number) => string; max?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="w-full">
      <div className={cx("flex items-end", data.length > 20 ? "gap-[2px]" : data.length > 12 ? "gap-1" : "gap-2")} style={{ height }}>
        {data.map((d, i) => (
          <div key={i} className="relative flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            {hover === i && <div className="absolute -top-1 left-1/2 z-10 -translate-x-1/2 -translate-y-full rounded-md bg-raised px-2 py-1 text-[0.7rem] font-semibold whitespace-nowrap text-ink ring-1 ring-line">{format(d.value)}</div>}
            <div className={cx("w-full rounded-t-lg transition-all duration-500", hover === i && "brightness-110")} style={{ height: `${Math.max(2, (d.value / top) * 100)}%`, background: d.color ?? color }} />
          </div>
        ))}
      </div>
      <div className={cx("mt-2 flex", data.length > 20 ? "gap-[2px]" : data.length > 12 ? "gap-1" : "gap-2")}>
        {data.map((d, i) => (
          <span key={i} className={cx("min-w-0 flex-1 text-[0.7rem] text-ink-3", data.length > 12 ? "overflow-visible whitespace-nowrap" : "truncate text-center")}>
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Smooth area/line chart for trends (e.g. weekly attendance). */
export function Trend({ points, height = 140, color = "var(--color-brand)", min, max, format = (v: number) => String(v), labels }: { points: number[]; height?: number; color?: string; min?: number; max?: number; format?: (v: number) => string; labels?: string[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return <div style={{ height }} />;
  const lo = min ?? Math.min(...points) - 2;
  const hi = max ?? Math.max(...points) + 2;
  const W = 600;
  const H = 200;
  const xs = points.map((_, i) => (i / (points.length - 1)) * W);
  const ys = points.map((p) => H - ((p - lo) / Math.max(1, hi - lo)) * (H - 20) - 10);
  const line = xs.map((x, i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(" ");
  const id = `g${Math.round(Math.abs(points[0] * 1000 + points.length))}`;
  return (
    <div className="relative w-full" style={{ height }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={t} x1="0" x2={W} y1={H * t} y2={H * t} stroke="var(--color-line)" strokeDasharray="4 6" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={`${line} L${W},${H} L0,${H} Z`} fill={`url(#${id})`} />
        <path d={line} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        {xs.map((x, i) => (
          <rect key={i} x={x - W / points.length / 2} y={0} width={W / points.length} height={H} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
        ))}
      </svg>
      {hover !== null && (
        <div className="pointer-events-none absolute -translate-x-1/2 -translate-y-full rounded-md bg-raised px-2 py-1 text-[0.7rem] font-semibold whitespace-nowrap text-ink ring-1 ring-line" style={{ left: `${(xs[hover] / W) * 100}%`, top: `${(ys[hover] / H) * 100}%` }}>
          {labels?.[hover] ? `${labels[hover]}: ` : ""}
          {format(points[hover])}
        </div>
      )}
      {labels && (
        <div className="absolute inset-x-0 -bottom-5 flex justify-between text-[0.68rem] text-ink-3">
          <span>{labels[0]}</span>
          <span>{labels[labels.length - 1]}</span>
        </div>
      )}
    </div>
  );
}

/** Donut with legend. */
export function Donut({ segments, size = 132, center }: { segments: { label: string; value: number; color: string }[]; size?: number; center?: React.ReactNode }) {
  const total = Math.max(1, segments.reduce((a, s) => a + s.value, 0));
  const r = 42;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-5">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--color-line)" strokeWidth="13" />
          {segments.map((s) => {
            const len = (s.value / total) * c;
            const el = <circle key={s.label} cx="50" cy="50" r={r} fill="none" stroke={s.color} strokeWidth="13" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
            offset += len;
            return el;
          })}
        </svg>
        {center && <div className="absolute inset-0 grid place-items-center text-center">{center}</div>}
      </div>
      <ul className="min-w-0 space-y-1.5 text-sm">
        {segments.map((s) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="truncate text-ink-2">{s.label}</span>
            <span className="ml-auto pl-3 font-semibold text-ink tabular-nums">{s.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small radial gauge for a single percentage. */
export function Ring({ value, size = 64, color = "var(--color-brand)", label, dark }: { value: number; size?: number; color?: string; label?: string; dark?: boolean }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label ?? `${v}%`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke={dark ? "rgb(255 255 255 / 0.14)" : "var(--color-line)"} strokeWidth="11" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} className="transition-[stroke-dasharray] duration-700" />
      </svg>
      <span className={cx("absolute inset-0 grid place-items-center text-[0.8rem] font-bold tabular-nums", dark ? "text-white" : "text-ink")}>{Math.round(v)}%</span>
    </div>
  );
}

/** Tiny inline sparkline. */
export function Spark({ points, color = "var(--color-brand)", width = 90, height = 28 }: { points: number[]; color?: string; width?: number; height?: number }) {
  if (points.length < 2) return null;
  const lo = Math.min(...points);
  const hi = Math.max(...points);
  const d = points.map((p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * width).toFixed(1)},${(height - ((p - lo) / Math.max(1, hi - lo)) * (height - 4) - 2).toFixed(1)}`).join(" ");
  return (
    <svg width={width} height={height} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
