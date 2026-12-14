"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Toaster } from "./ui";
import { GuidedTour } from "./guided-tour";

export function Providers({ children }: { children: React.ReactNode }) {
  // Render only after the workspace has been read from storage, so server and
  // client markup never disagree.
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const unsub = useStore.persist.onFinishHydration(() => setHydrated(true));
    if (useStore.persist.hasHydrated()) setHydrated(true);
    return unsub;
  }, []);
  // Operations clock: a workspace left for more than 20 hours starts a fresh day,
  // and background routes progress while the console is open.
  useEffect(() => {
    if (!hydrated) return;
    const st = useStore.getState();
    if (Date.now() - st.clock.startedAt > 20 * 3_600_000) st.reset();
    st.tick();
    const t = setInterval(() => useStore.getState().tick(), 15_000);
    return () => clearInterval(t);
  }, [hydrated]);
  const primary = useStore((s) => s.settings.primary);
  const accent = useStore((s) => s.settings.accent);
  const tour = useStore((s) => s.settings.tourEnabled);

  useEffect(() => {
    document.documentElement.style.setProperty("--brand", primary);
    document.documentElement.style.setProperty("--accent", accent);
  }, [primary, accent]);

  return (
    <>
      {hydrated ? children : <Splash />}
      {hydrated && tour && <GuidedTour />}
      <Toaster />
    </>
  );
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center">
      <div className="flex flex-col items-center gap-3">
        <LogoMark size={44} />
        <div className="h-1 w-28 overflow-hidden rounded-full bg-line-2">
          <div className="skeleton h-full w-full" />
        </div>
      </div>
    </div>
  );
}

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="rs-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b2540" />
          <stop offset="1" stopColor="#06121f" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill="url(#rs-g)" />
      <circle cx="32" cy="32" r="19" fill="none" stroke="#22d3ee" strokeOpacity="0.35" strokeWidth="2" />
      <path d="M15 40c8-2 9-14 17-16s10 8 17 4" fill="none" stroke="#22d3ee" strokeWidth="4" strokeLinecap="round" />
      <circle cx="15" cy="40" r="4" fill="#22d3ee" />
      <circle cx="49" cy="28" r="5" fill="#fb923c" />
    </svg>
  );
}

export function Logo({ compact, dark }: { compact?: boolean; dark?: boolean }) {
  const name = useStore((s) => s.settings.shortName);
  const product = useStore((s) => s.settings.productName);
  const powered = useStore((s) => s.settings.poweredBy);
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark size={32} />
      {!compact && (
        <div className="leading-tight">
          <p className={`font-display text-[0.98rem] font-extrabold ${dark ? "text-white" : "text-ink"}`}>{product}</p>
          <p className={`text-[0.64rem] font-semibold ${dark ? "text-white/55" : "text-ink-3"}`}>{powered ? name : "Logistics control tower"}</p>
        </div>
      )}
    </div>
  );
}
