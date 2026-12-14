"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertOctagon, ArrowRight, CheckCircle2, Clock, Gauge, Package, Radio, Siren, Target, TriangleAlert, Truck, XCircle } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { last7, liveOps, routeProgress } from "@/lib/metrics";
import { atRiskStops, isOverdue, stopFor } from "@/lib/rules";
import { fmtTime, isoDate, relTime } from "@/lib/util";
import { Badge, Card, cx, Progress, StatusBadge, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { RouteMap } from "@/components/route-map";

export default function ControlTower() {
  return (
    <Guard perm="tower.view" what="the control tower">
      <Tower />
    </Guard>
  );
}

function Tower() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow();
  const [depotId, setDepotId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const ops = useMemo(() => liveOps(s, now), [s, now]);
  const week = useMemo(() => last7(s, now), [s, now]);
  const logged = useRef(false);
  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    s.log("tower.view", "tower", `${me.name} opened the control tower`);
  }, [s, me.name]);

  const routes = ops.routes.filter((r) => !depotId || r.depotId === depotId).sort((a, b) => Number(b.status === "Dispatched") - Number(a.status === "Dispatched") || b.delayMin - a.delayMin || a.ref.localeCompare(b.ref));
  const today = isoDate(now);
  const todaysDelivered = ops.delivered;
  const onTimeToday = todaysDelivered ? Math.round(((todaysDelivered - ops.lateDelivered) / todaysDelivered) * 100) : 100;
  const openEx = s.exceptions.filter((x) => x.status !== "Resolved" && (!depotId || x.depotId === depotId)).sort((a, b) => Number(isOverdue(b, now)) - Number(isOverdue(a, now)) || (a.severity === "High" ? -1 : 1) - (b.severity === "High" ? -1 : 1) || a.slaDue.localeCompare(b.slaDue));

  const rail = useMemo(() => {
    const nowIso = now.toISOString();
    const shipDepot = new Map(s.shipments.map((x) => [x.id, x.depotId]));
    const ev = s.events
      .filter((e) => e.at <= nowIso && e.at.slice(0, 10) === today && ["Out for delivery", "Delivered", "Failed attempt", "ETA updated", "Received at depot", "Exception", "Rebooked"].includes(e.type) && (!depotId || shipDepot.get(e.shipmentId) === depotId))
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 40)
      .map((e) => ({ id: e.id, at: e.at, kind: e.type, text: `${s.shipments.find((x) => x.id === e.shipmentId)?.ref} · ${e.location}`, note: e.note, href: `/console/shipments/${e.shipmentId}` }));
    const inc = s.incidents.filter((i) => i.active).map((i) => ({ id: i.id, at: i.startsAt, kind: "Incident", text: i.title, note: `+${i.delayMin} min · ${i.zones.join(", ")} · simulated feed`, href: "/console/routes" }));
    return [...inc, ...ev].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);
  }, [s.events, s.shipments, s.incidents, now, today, depotId]);

  return (
    <div className="space-y-4">
      <div className="animate-rise flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold tracking-[0.14em] text-brand uppercase">
            <span className="dot-live h-1.5 w-1.5 rounded-full bg-mint" /> Live operations
          </p>
          <h1 className="font-display mt-1 text-[1.6rem] leading-tight font-extrabold text-ink">Control tower</h1>
        </div>
        <div className="flex flex-wrap gap-1 rounded-xl bg-paper-2 p-1" role="tablist" aria-label="Depot">
          {[{ id: null as string | null, code: "All depots" }, ...s.depots.map((d) => ({ id: d.id as string | null, code: d.name }))].map((d) => (
            <button key={d.code} role="tab" aria-selected={depotId === d.id} onClick={() => setDepotId(d.id)} className={cx("rounded-lg px-3 py-1.5 text-[0.78rem] font-semibold transition", depotId === d.id ? "bg-raised text-ink shadow-card" : "text-ink-3 hover:text-ink")}>
              {d.code}
            </button>
          ))}
        </div>
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        <Kpi icon={<Truck className="h-4 w-4" />} label="Vehicles on the road" value={ops.active.length} hint={`${ops.routes.length} routes today`} />
        <Kpi icon={<CheckCircle2 className="h-4 w-4" />} label="Stops completed" value={`${ops.stopsDone}/${ops.stopsTotal}`} hint={<Progress value={(ops.stopsDone / Math.max(1, ops.stopsTotal)) * 100} className="mt-1 h-1.5" />} />
        <Kpi icon={<Target className="h-4 w-4" />} label="On time today" value={`${onTimeToday}%`} hint={`7-day ${week.onTimePct}%`} tone={onTimeToday < 95 ? "amber" : "mint"} />
        <Kpi icon={<Clock className="h-4 w-4" />} label="At-risk stops" value={ops.atRisk.length} hint={ops.delayed.length ? `${ops.delayed.length} delayed route${ops.delayed.length === 1 ? "" : "s"}` : "No delays"} tone={ops.atRisk.length ? "accent" : "mint"} />
        <Kpi icon={<TriangleAlert className="h-4 w-4" />} label="Open exceptions" value={ops.openExceptions} hint={ops.overdueExceptions ? `${ops.overdueExceptions} past SLA` : "All within SLA"} tone={ops.overdueExceptions ? "rose" : "neutral"} />
        <Kpi icon={<Gauge className="h-4 w-4" />} label="ETA accuracy (7d)" value={`${week.etaAccuracyPct}%`} hint={`Failed ${week.failedPct}%`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          <div className="relative">
            <RouteMap className="h-[440px] sm:h-[540px]" depotId={depotId} selectedId={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />
            {ops.activeIncidents.length > 0 && (
              <div className="absolute top-3 left-3 max-w-[70%] space-y-1.5">
                {ops.activeIncidents.map((i) => (
                  <Link key={i.id} href="/console/routes" className="flex items-center gap-2 rounded-lg bg-accent-soft px-2.5 py-1.5 text-[0.74rem] font-semibold text-accent ring-1 ring-accent/30 backdrop-blur">
                    <Siren className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{i.title}</span> <span className="shrink-0 text-accent/80">+{i.delayMin} min</span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Route board */}
          <Card>
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
              <p className="text-[0.9rem] font-bold text-ink">Route board</p>
              <Link href="/console/routes" className="inline-flex items-center gap-1 text-[0.75rem] font-semibold text-brand hover:underline">
                All routes <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="scroll-thin max-h-[360px] overflow-y-auto">
              {routes.length === 0 && <p className="px-4 py-6 text-center text-sm text-ink-3">No routes today for this depot.</p>}
              {routes.map((r) => {
                const v = s.vehicles.find((x) => x.id === r.vehicleId);
                const d = s.drivers.find((x) => x.id === r.driverId);
                const p = routeProgress(r);
                const risk = atRiskStops(s, r).length;
                const next = r.stops.filter((x) => x.status === "Pending" || x.status === "Arrived").sort((a, b) => a.seq - b.seq)[0];
                const nextShip = next && s.shipments.find((x) => x.id === next.shipmentId);
                return (
                  <button key={r.id} onClick={() => setSelected(selected === r.id ? null : r.id)} className={cx("grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-line-2 px-4 py-2.5 text-left transition last:border-0 hover:bg-paper-2 sm:grid-cols-[auto_9rem_minmax(0,1fr)_8rem_auto]", selected === r.id && "bg-brand-tint")}>
                    <span className="inline-flex h-6 min-w-12 items-center justify-center rounded-full px-2 text-[0.7rem] font-extrabold text-[#04101d]" style={{ background: r.delayMin || risk ? "#fb923c" : r.color }}>
                      {v?.fleetNo}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[0.8rem] font-semibold text-ink">
                        {r.ref} <span className="font-normal text-ink-3">· {d?.name}</span>
                      </span>
                      <span className="block truncate text-[0.7rem] text-ink-3 sm:hidden">
                        {p.done}/{p.total} stops
                      </span>
                    </span>
                    <span className="hidden min-w-0 sm:block">
                      <span className="flex items-center gap-2">
                        <Progress value={p.pct} className="h-1.5" tone={risk ? "amber" : "brand"} />
                        <span className="shrink-0 text-[0.7rem] text-ink-3 tabular">
                          {p.done}/{p.total}
                        </span>
                      </span>
                    </span>
                    <span className="hidden truncate text-[0.72rem] text-ink-3 sm:block">{nextShip ? `Next ${stopFor(s, nextShip).address.town} · ${fmtTime(next!.eta)}` : r.status === "Completed" ? `Back ${fmtTime(r.completedAt)}` : "—"}</span>
                    <span className="flex items-center gap-1.5">
                      {risk > 0 && <Badge tone="accent">{risk} at risk</Badge>}
                      <StatusBadge status={r.status} />
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          {/* Live event rail */}
          <Card className="flex max-h-[540px] flex-col">
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
              <p className="flex items-center gap-1.5 text-[0.9rem] font-bold text-ink">
                <Radio className="h-4 w-4 text-brand" /> Live events
              </p>
              <span className="text-[0.7rem] text-ink-3">Updated {fmtTime(now)}</span>
            </div>
            <ol className="scroll-thin flex-1 overflow-y-auto px-2 py-2">
              {rail.length === 0 && <li className="px-2 py-6 text-center text-sm text-ink-3">Nothing yet today.</li>}
              {rail.map((e) => (
                <li key={e.id}>
                  <Link href={e.href} className="flex gap-2.5 rounded-lg px-2 py-2 transition hover:bg-paper-2">
                    <EventIcon kind={e.kind} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-[0.78rem] font-semibold text-ink">{e.kind}</span>
                        <span className="shrink-0 text-[0.68rem] text-ink-3 tabular">{fmtTime(e.at)}</span>
                      </span>
                      <span className="block truncate text-[0.72rem] text-ink-2">{e.text}</span>
                      {e.note && <span className="block truncate text-[0.7rem] text-ink-3">{e.note}</span>}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </Card>

          {/* Exception queue */}
          <Card>
            <div className="flex items-center justify-between border-b border-line-2 px-4 py-3">
              <p className="flex items-center gap-1.5 text-[0.9rem] font-bold text-ink">
                <AlertOctagon className="h-4 w-4 text-rose" /> Exception queue
              </p>
              <Link href="/console/exceptions" className="text-[0.75rem] font-semibold text-brand hover:underline">
                Open all
              </Link>
            </div>
            <ul className="divide-y divide-line-2">
              {openEx.slice(0, 6).map((x) => (
                <li key={x.id}>
                  <Link href={`/console/exceptions?x=${x.id}`} className="block px-4 py-2.5 transition hover:bg-paper-2">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[0.8rem] font-semibold text-ink">{x.title}</span>
                      <StatusBadge status={x.severity} />
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2 text-[0.7rem] text-ink-3">
                      <span>
                        {x.ref} · {x.type}
                      </span>
                      <span className={cx(isOverdue(x, now) && "font-semibold text-rose")}>{isOverdue(x, now) ? `SLA passed ${relTime(x.slaDue)}` : `SLA ${relTime(x.slaDue)}`}</span>
                    </span>
                  </Link>
                </li>
              ))}
              {openEx.length === 0 && <li className="px-4 py-6 text-center text-sm text-ink-3">No open exceptions.</li>}
            </ul>
          </Card>

          {/* Depot workload */}
          <Card className="p-4">
            <p className="text-[0.9rem] font-bold text-ink">Depot workload</p>
            <div className="mt-3 space-y-2.5">
              {ops.byDepot.map((d) => (
                <div key={d.depot.id} className="rounded-xl bg-paper-2 px-3 py-2.5">
                  <p className="flex items-center justify-between text-[0.8rem] font-semibold text-ink">
                    {d.depot.name} <span className="text-[0.68rem] font-bold text-ink-3">{d.depot.code}</span>
                  </p>
                  <div className="mt-1.5 grid grid-cols-4 gap-1 text-center">
                    {[
                      { k: "Inbound", v: d.inbound },
                      { k: "To plan", v: d.unplannedToday, warn: d.unplannedToday > 0 },
                      { k: "Loading", v: d.loading },
                      { k: "On road", v: d.onRoad },
                    ].map((m) => (
                      <div key={m.k}>
                        <p className={cx("text-[0.95rem] font-extrabold tabular", m.warn ? "text-accent" : "text-ink")}>{m.v}</p>
                        <p className="text-[0.62rem] font-semibold text-ink-3">{m.k}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Kpi({ icon, label, value, hint, tone = "brand" }: { icon: React.ReactNode; label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "brand" | "mint" | "amber" | "accent" | "rose" | "neutral" }) {
  const c = { brand: "text-brand bg-brand-soft", mint: "text-mint bg-mint-soft", amber: "text-amber bg-amber-soft", accent: "text-accent bg-accent-soft", rose: "text-rose bg-rose-soft", neutral: "text-ink-2 bg-paper-2" }[tone];
  return (
    <Card className="animate-rise px-3.5 py-3">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[0.72rem] font-semibold text-ink-3">{label}</p>
        <span className={cx("grid h-7 w-7 shrink-0 place-items-center rounded-lg", c)}>{icon}</span>
      </div>
      <p className="mt-1 text-[1.45rem] leading-none font-extrabold text-ink tabular">{value}</p>
      <div className="mt-1.5 text-[0.7rem] text-ink-3">{hint}</div>
    </Card>
  );
}

function EventIcon({ kind }: { kind: string }) {
  const map: Record<string, { i: typeof Package; c: string }> = {
    Delivered: { i: CheckCircle2, c: "text-mint bg-mint-soft" },
    "Failed attempt": { i: XCircle, c: "text-rose bg-rose-soft" },
    "Out for delivery": { i: Truck, c: "text-accent bg-accent-soft" },
    "ETA updated": { i: Clock, c: "text-amber bg-amber-soft" },
    Incident: { i: Siren, c: "text-accent bg-accent-soft" },
    Exception: { i: TriangleAlert, c: "text-rose bg-rose-soft" },
  };
  const m = map[kind] ?? { i: Package, c: "text-brand bg-brand-soft" };
  return (
    <span className={cx("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg", m.c)}>
      <m.i className="h-3.5 w-3.5" />
    </span>
  );
}
