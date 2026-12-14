"use client";

// Logistics building blocks shared by the console, driver app, portal and tracking page.

import { useRef, useState } from "react";
import { Camera, CheckCircle2, Eraser, MapPin, Package, Truck, Warehouse } from "lucide-react";
import { CUSTOMER_STAGE, etaWindow } from "@/lib/rules";
import type { ProofOfDelivery, Shipment, TrackingEvent } from "@/lib/types";
import { fmtDateTime } from "@/lib/util";
import { cx } from "./ui";

/** Five customer-facing stages: booked → at depot → scheduled → out for delivery → delivered. */
export function StageTracker({ status, compact }: { status: Shipment["status"]; compact?: boolean }) {
  const steps = [
    { label: "Booked", icon: Package },
    { label: "At depot", icon: Warehouse },
    { label: "Scheduled", icon: CheckCircle2 },
    { label: "Out for delivery", icon: Truck },
    { label: status === "Returned" ? "Returned" : "Delivered", icon: MapPin },
  ];
  const at = CUSTOMER_STAGE[status].step;
  const bad = status === "Failed attempt" || status === "Cancelled" || status === "Returned";
  return (
    <ol className="flex items-start" aria-label={`Status: ${CUSTOMER_STAGE[status].label}`}>
      {steps.map((st, i) => {
        const done = i < at || (i === at && (status === "Delivered" || status === "Returned"));
        const current = i === at;
        return (
          <li key={st.label} className="relative flex flex-1 flex-col items-center text-center">
            {i > 0 && <span className={cx("absolute top-4 right-1/2 h-0.5 w-full", i <= at ? "bg-brand" : "bg-line")} aria-hidden />}
            <span className={cx("relative z-10 grid h-8 w-8 place-items-center rounded-full ring-4 ring-card", done ? "bg-brand text-brand-ink" : current ? (bad ? "bg-rose-soft text-rose ring-rose/30" : "bg-brand-soft text-brand") : "bg-paper-2 text-ink-3")}>
              <st.icon className="h-4 w-4" />
            </span>
            {!compact && <span className={cx("mt-1.5 text-[0.7rem] font-semibold", current ? (bad ? "text-rose" : "text-ink") : "text-ink-3")}>{current && status === "Failed attempt" ? "Attempted" : st.label}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function Timeline({ events, showInternal }: { events: TrackingEvent[]; showInternal?: boolean }) {
  const list = [...events].filter((e) => showInternal || e.customerVisible).sort((a, b) => b.at.localeCompare(a.at));
  if (!list.length) return <p className="text-sm text-ink-3">No events yet.</p>;
  return (
    <ol className="relative space-y-3.5 border-l border-line pl-5">
      {list.map((e, i) => (
        <li key={e.id} className="relative">
          <span className={cx("absolute top-1 -left-[25.5px] grid h-3 w-3 place-items-center rounded-full ring-4 ring-card", i === 0 ? "bg-brand" : e.type === "Failed attempt" || e.type === "Exception" ? "bg-rose" : "bg-ink-3")} />
          <p className="flex flex-wrap items-baseline gap-x-2 text-[0.84rem]">
            <span className="font-semibold text-ink">{e.type}</span>
            <span className="text-[0.72rem] text-ink-3">{fmtDateTime(e.at)}</span>
            {!e.customerVisible && <span className="rounded bg-paper-2 px-1.5 text-[0.62rem] font-bold text-ink-3 uppercase">Internal</span>}
          </p>
          <p className="text-[0.78rem] text-ink-2">
            {e.location}
            {e.note ? ` — ${e.note}` : ""}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function EtaChip({ eta, buffer, late }: { eta: string; buffer: number; late?: boolean }) {
  const w = etaWindow(eta, buffer);
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[0.74rem] font-semibold tabular ring-1 ring-inset", late ? "bg-accent-soft text-accent ring-accent/25" : "bg-brand-soft text-brand ring-brand/20")} title="Estimated window — ETAs are estimates">
      {w.label}
      <span className="text-[0.62rem] font-bold uppercase opacity-70">est.</span>
    </span>
  );
}

export function SignatureImage({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 200 80" className={cx("rounded-lg bg-white", className)} aria-label="Captured signature">
      <path d={d} fill="none" stroke="#0b1526" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <line x1="10" x2="190" y1="68" y2="68" stroke="#cbd5e1" strokeDasharray="3 4" />
    </svg>
  );
}

/** Simulated camera capture (no device camera access is requested). */
export function PhotoPlaceholder({ label = "Delivery photo", className }: { label?: string; className?: string }) {
  return (
    <div className={cx("relative grid place-items-center overflow-hidden rounded-lg bg-gradient-to-br from-[#1b2c47] via-[#22385a] to-[#12233c] text-[#a7b4ca]", className)}>
      <div className="absolute inset-x-4 bottom-3 h-6 rounded bg-[#2d4468]" />
      <div className="absolute bottom-7 left-1/2 h-10 w-16 -translate-x-1/2 rounded-sm bg-[#c08a4b] shadow-lg" />
      <span className="relative mb-12 inline-flex items-center gap-1 text-[0.68rem] font-semibold">
        <Camera className="h-3 w-3" /> {label}
      </span>
    </div>
  );
}

export function PodSummary({ pod, light }: { pod: ProofOfDelivery; light?: boolean }) {
  return (
    <div className="@container">
    <div className={cx("grid gap-3 @md:grid-cols-[minmax(0,1fr)_10rem]", light && "text-ink")}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.82rem]">
        <dt className="text-ink-3">Outcome</dt>
        <dd className={cx("font-semibold", pod.outcome === "Delivered" ? "text-mint" : "text-rose")}>{pod.outcome === "Delivered" ? "Delivered" : `Not delivered — ${pod.failReason}`}</dd>
        <dt className="text-ink-3">Time</dt>
        <dd className="text-ink">{fmtDateTime(pod.at)}</dd>
        {pod.outcome === "Delivered" && (
          <>
            <dt className="text-ink-3">{pod.safePlace ? "Left at" : "Received by"}</dt>
            <dd className="text-ink">{pod.safePlace ?? pod.recipientName}</dd>
          </>
        )}
        {pod.note && (
          <>
            <dt className="text-ink-3">Driver note</dt>
            <dd className="text-ink-2">{pod.note}</dd>
          </>
        )}
        <dt className="text-ink-3">Location</dt>
        <dd className="text-ink-2 tabular">
          {pod.lat.toFixed(4)}, {pod.lng.toFixed(4)} <span className="text-ink-3">(device, simulated)</span>
        </dd>
        {pod.dispute && (
          <>
            <dt className="text-ink-3">Dispute</dt>
            <dd className="text-ink-2">
              <b className={pod.dispute.status === "Open" ? "text-amber" : "text-ink"}>{pod.dispute.status}</b> — {pod.dispute.reason}
              {pod.dispute.resolution ? ` · ${pod.dispute.resolution}` : ""}
            </dd>
          </>
        )}
      </dl>
      <div className="space-y-2">
        {pod.signature && <SignatureImage d={pod.signature} className="h-16 w-full" />}
        {pod.photo && <PhotoPlaceholder className="h-24 w-full" />}
      </div>
    </div>
    </div>
  );
}

/** Signature capture on a 200×80 canvas, returned as SVG path data. */
export function SignaturePad({ value, onChange }: { value: string | null; onChange: (d: string | null) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const [drawing, setDrawing] = useState(false);
  const pt = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: Math.round(((e.clientX - r.left) / r.width) * 200), y: Math.round(((e.clientY - r.top) / r.height) * 80) };
  };
  return (
    <div className="relative">
      <svg
        ref={ref}
        viewBox="0 0 200 80"
        className="h-36 w-full touch-none rounded-xl bg-white"
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          const p = pt(e);
          setDrawing(true);
          onChange(`${value ?? ""} M${p.x} ${p.y}`.trim());
        }}
        onPointerMove={(e) => {
          if (!drawing) return;
          const p = pt(e);
          onChange(`${value ?? ""} L${p.x} ${p.y}`);
        }}
        onPointerUp={() => setDrawing(false)}
        onPointerLeave={() => setDrawing(false)}
        role="img"
        aria-label="Signature pad — sign with your finger"
      >
        <line x1="10" x2="190" y1="66" y2="66" stroke="#cbd5e1" strokeDasharray="3 4" />
        {!value && (
          <text x="100" y="44" textAnchor="middle" fontSize="9" fill="#94a3b8">
            Sign here
          </text>
        )}
        {value && <path d={value} fill="none" stroke="#0b1526" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {value && (
        <button type="button" onClick={() => onChange(null)} className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[0.7rem] font-semibold text-slate-600">
          <Eraser className="h-3 w-3" /> Clear
        </button>
      )}
    </div>
  );
}

export function WindowText({ s }: { s: Pick<Shipment, "window"> }) {
  const h = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return (
    <span className="tabular">
      {h(s.window.from)}–{h(s.window.to)}
    </span>
  );
}

