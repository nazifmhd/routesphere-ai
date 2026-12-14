"use client";

import { Clock, MapPin, Package, Truck } from "lucide-react";
import { useStore } from "@/lib/store";
import { CUSTOMER_STAGE, etaWindow, windowLabel } from "@/lib/rules";
import { fmtDate } from "@/lib/util";
import type { Shipment } from "@/lib/types";
import { cx } from "./ui";
import { PodSummary, StageTracker, Timeline } from "./bits";

/** Customer-facing view of one shipment: stage, estimated window, proof of delivery
 *  and customer-visible events. Never shows the driver's position or phone. */
export function ShipmentTracking({ sh, showPod = true }: { sh: Shipment; showPod?: boolean }) {
  const s = useStore();
  const route = sh.routeId ? s.routes.find((r) => r.id === sh.routeId) : undefined;
  const rs = route?.stops.find((x) => x.shipmentId === sh.id && x.status !== "Removed");
  const loc = s.stops.find((x) => x.id === sh.stopId);
  const pod = s.pods.filter((p) => p.shipmentId === sh.id).sort((a, b) => b.at.localeCompare(a.at))[0];
  const live = (sh.status === "Out for delivery" || sh.status === "Loaded" || sh.status === "Planned") && rs?.status === "Pending";
  const eta = live && rs ? etaWindow(rs.eta, s.settings.etaBufferMin) : null;
  const ahead = route && rs && route.status === "Dispatched" && sh.status === "Out for delivery" ? route.stops.filter((x) => (x.status === "Pending" || x.status === "Arrived") && x.seq < rs.seq).length : null;
  const events = s.events.filter((e) => e.shipmentId === sh.id && e.customerVisible).sort((a, b) => b.at.localeCompare(a.at));
  const late = rs && eta ? new Date(rs.eta).getTime() > new Date(`${sh.window.date}T00:00:00`).getTime() + sh.window.to * 60_000 : false;

  return (
    <div className="@container space-y-5">
      <div>
        <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">{sh.ref}</p>
        <p className="font-display mt-0.5 text-[1.5rem] leading-tight font-extrabold text-ink">{CUSTOMER_STAGE[sh.status].label}</p>
        <div className="mt-4">
          <StageTracker status={sh.status} />
        </div>
      </div>

      <div className="grid gap-3 @lg:grid-cols-3">
        <Tile icon={<Clock className="h-4 w-4" />} label={eta ? "Estimated arrival" : "Delivery window"} value={eta ? eta.label : windowLabel(sh.window)} sub={eta ? (late ? "Running later than booked — sorry" : `Booked ${windowLabel(sh.window)}`) : fmtDate(sh.window.date, { weekday: "short", day: "numeric", month: "short" })} tone={late ? "accent" : "brand"} />
        <Tile icon={<Truck className="h-4 w-4" />} label="Progress" value={ahead === null ? (sh.status === "Delivered" ? "Delivered" : CUSTOMER_STAGE[sh.status].label) : ahead === 0 ? "You're next" : `${ahead} stop${ahead === 1 ? "" : "s"} away`} sub={sh.attempts > 1 ? `Attempt ${sh.attempts}` : sh.service} />
        <Tile icon={<MapPin className="h-4 w-4" />} label="Delivering to" value={loc ? `${loc.address.town}` : "—"} sub={loc?.address.postcode ?? ""} />
      </div>

      {eta && <p className="text-[0.74rem] text-ink-3">Times are estimates and update as the route progresses. For privacy we don&apos;t show the driver&apos;s location.</p>}

      {showPod && pod && (
        <div className="rounded-2xl border border-line bg-card p-4">
          <p className="mb-2 flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">
            <Package className="h-3.5 w-3.5" /> Proof of delivery
          </p>
          <PodSummary pod={pod} light />
        </div>
      )}

      <div>
        <p className="mb-2 text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Tracking history</p>
        <Timeline events={events} />
      </div>
    </div>
  );
}

function Tile({ icon, label, value, sub, tone = "brand" }: { icon: React.ReactNode; label: string; value: string; sub?: string; tone?: "brand" | "accent" }) {
  return (
    <div className="rounded-2xl border border-line bg-card p-4">
      <p className={cx("flex items-center gap-1.5 text-[0.72rem] font-semibold", tone === "accent" ? "text-accent" : "text-brand")}>
        {icon} {label}
      </p>
      <p className="mt-1 text-[1rem] leading-snug font-bold text-ink">{value}</p>
      {sub && <p className="text-[0.74rem] text-ink-3">{sub}</p>}
    </div>
  );
}
