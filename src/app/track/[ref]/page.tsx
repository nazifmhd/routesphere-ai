"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Lock, Search } from "lucide-react";
import { useStore } from "@/lib/store";
import { Button, Card, EmptyState, Input } from "@/components/ui";
import { Logo } from "@/components/providers";
import { ShipmentTracking } from "@/components/tracking";

export default function PublicTracking() {
  const { ref } = useParams<{ ref: string }>();
  const router = useRouter();
  const s = useStore();
  const code = decodeURIComponent(ref ?? "").trim().toUpperCase();
  const sh = s.shipments.find((x) => x.ref.toUpperCase() === code);
  const stop = sh ? s.stops.find((x) => x.id === sh.stopId) : undefined;
  const [q, setQ] = useState(code);
  const [pc, setPc] = useState("");
  const [verified, setVerified] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const norm = (v: string) => v.replace(/\s+/g, "").toUpperCase();

  return (
    <div className="theme-light min-h-dvh">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <Logo />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (q.trim()) router.push(`/track/${encodeURIComponent(q.trim().toUpperCase())}`);
            }}
            className="flex items-center gap-2"
          >
            <label className="flex h-9 items-center gap-2 rounded-lg border border-line bg-field px-2.5">
              <Search className="h-4 w-4 text-ink-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="CN-123456" className="w-28 bg-transparent text-[0.84rem] text-ink outline-none sm:w-36" aria-label="Tracking reference" />
            </label>
            <Button size="sm" type="submit">
              Track
            </Button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        {!sh ? (
          <Card>
            <EmptyState icon={<Search className="h-5 w-5" />} title="We couldn't find that reference" body="Check the tracking number on your delivery email or text — it starts with CN-." />
          </Card>
        ) : (
          <Card className="p-6">
            <ShipmentTracking sh={sh} showPod={verified} />
            {!verified && s.pods.some((p) => p.shipmentId === sh.id) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (stop && norm(pc) === norm(stop.address.postcode)) {
                    setVerified(true);
                    setErr(null);
                  } else setErr("That postcode doesn't match the delivery address.");
                }}
                className="mt-5 rounded-2xl border border-line bg-paper p-4"
              >
                <p className="flex items-center gap-1.5 text-[0.86rem] font-semibold text-ink">
                  <Lock className="h-4 w-4 text-ink-3" /> See proof of delivery
                </p>
                <p className="mt-0.5 text-[0.78rem] text-ink-3">Enter the delivery postcode to see the signature and photo.</p>
                <div className="mt-2 flex gap-2">
                  <Input value={pc} onChange={(e) => setPc(e.target.value)} placeholder="B1 1AA" className="max-w-40" aria-label="Delivery postcode" />
                  <Button type="submit" variant="secondary">
                    Show
                  </Button>
                </div>
                {err && <p className="mt-1.5 text-[0.78rem] text-rose">{err}</p>}
              </form>
            )}
          </Card>
        )}
        <p className="mt-6 text-center text-[0.74rem] text-ink-3">Delivered by {s.settings.organisation}. Questions? {s.settings.supportEmail}</p>
      </main>
    </div>
  );
}
