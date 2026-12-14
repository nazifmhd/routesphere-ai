"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AlertTriangle, Check, Clock, Package, Truck, UserRound } from "lucide-react";
import { attempt, planDispatch, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { stopFor, windowLabel } from "@/lib/rules";
import { addDays, fmtTime, gbp, hhmm, isoDate, miles } from "@/lib/util";
import { Badge, Button, Callout, Card, CardHeader, cx, done, EmptyState, PageHeader, Progress, Select, Tabs, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { RouteMap, type Ghost } from "@/components/route-map";
import { Assistant, AssistantPanel } from "@/components/assistant";

const GHOST_COLORS = ["#22d3ee", "#a78bfa", "#f472b6", "#34d399", "#fbbf24"];

export default function Dispatch() {
  return (
    <Guard perm="dispatch.plan" what="dispatch planning">
      <Planner />
    </Guard>
  );
}

function Planner() {
  const s = useStore();
  const me = useMe()!;
  const router = useRouter();
  const now = useNow(30_000);
  const [depotId, setDepotId] = useState(me.depotId ?? s.depots.find((d) => d.code === "BHX")!.id);
  const [day, setDay] = useState<"today" | "tomorrow">("today");
  const date = isoDate(day === "today" ? now : addDays(now, 1));
  const plan = useMemo(() => planDispatch(s, depotId, date, now), [s, depotId, date, now]);
  const [pick, setPick] = useState<string | null>(null);
  const option = plan.options.find((o) => o.id === pick) ?? plan.options.find((o) => o.recommended) ?? null;
  const depot = s.depots.find((d) => d.id === depotId)!;
  const ships = plan.shipmentIds.map((id) => s.shipments.find((x) => x.id === id)!);

  const ghosts: Ghost[] = (option?.groups ?? []).map((g, i) => ({ id: `${option!.id}-${i}`, color: GHOST_COLORS[i % GHOST_COLORS.length], points: [depot, ...g.shipmentIds.map((id) => stopFor(s, s.shipments.find((x) => x.id === id)!).address), depot] }));
  const points = option ? [] : ships.map((x) => ({ id: x.id, ...stopFor(s, x).address, color: "#e7eef9" }));

  const approve = () => {
    if (!option) return;
    const r = attempt(() => s.approvePlan(depotId, date, option.groups, null));
    if (done(r, `${option.title} approved — ${r.ok ? r.value.length : 0} routes created`)) router.push("/console/routes");
  };

  return (
    <>
      <PageHeader
        eyebrow="Dispatch"
        title="Dispatch planning"
        description="The planner groups waiting shipments by geography and delivery window onto vehicles with a correctly licensed driver on shift. You choose and approve."
        actions={
          <>
            <Select value={depotId} onChange={(e) => setDepotId(e.target.value)} className="w-48" aria-label="Depot">
              {s.depots.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Tabs value={day} onChange={setDay} items={[{ value: "today", label: "Today" }, { value: "tomorrow", label: "Tomorrow" }]} />
          </>
        }
      />

      <div className="grid gap-4 2xl:grid-cols-[19rem_minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_24rem]">
        {/* Waiting work + resources */}
        <div className="space-y-4 xl:col-span-2 2xl:col-span-1">
          <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-1">
            <Card>
              <CardHeader title={`${ships.length} waiting to plan`} subtitle={`${depot.name} · ${day}`} icon={<Package className="h-4 w-4" />} />
              <ul className="scroll-thin max-h-72 divide-y divide-line-2 overflow-y-auto">
                {ships.length === 0 && <li className="px-4 py-5 text-center text-[0.8rem] text-ink-3">Nothing received and unplanned for this day.</li>}
                {ships
                  .sort((a, b) => a.window.to - b.window.to)
                  .map((x) => {
                    const st = stopFor(s, x);
                    const un = option?.unassigned.find((u) => u.shipmentId === x.id);
                    return (
                      <li key={x.id} className="flex items-center justify-between gap-2 px-4 py-2 text-[0.78rem]">
                        <span className="min-w-0">
                          <span className="block font-semibold text-ink">
                            {x.ref} <span className="font-normal text-ink-3">· {st.address.town}</span>
                          </span>
                          <span className="block text-[0.7rem] text-ink-3">
                            {x.service} {windowLabel(x.window)} · {x.weightKg} kg
                          </span>
                        </span>
                        {un ? <Badge tone="rose">Can't fit</Badge> : <Badge tone="slate">{st.address.zone.replace("Coventry & Warwickshire", "Coventry")}</Badge>}
                      </li>
                    );
                  })}
              </ul>
            </Card>
            <Card>
              <CardHeader title="Vehicles & drivers available" subtitle="Available vehicle + licensed driver on shift" icon={<Truck className="h-4 w-4" />} />
              <ul className="divide-y divide-line-2">
                {plan.resources.length === 0 && <li className="px-4 py-5 text-center text-[0.8rem] text-ink-3">No vehicle with a licensed driver on shift.</li>}
                {plan.resources.map((r) => (
                  <li key={r.vehicle.id} className="flex items-center justify-between gap-2 px-4 py-2 text-[0.78rem]">
                    <span className="min-w-0">
                      <span className="block font-semibold text-ink">
                        {r.vehicle.fleetNo} <span className="font-normal text-ink-3">· {r.vehicle.type}</span>
                      </span>
                      <span className="flex items-center gap-1 text-[0.7rem] text-ink-3">
                        <UserRound className="h-3 w-3" /> {r.driver.name} · {r.driver.licences.join("/")} · until {hhmm(r.shift.end)}
                      </span>
                    </span>
                    <span className="shrink-0 text-[0.7rem] text-ink-3 tabular">{r.vehicle.capacityKg} kg</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>

        {/* Options + map */}
        <div className="min-w-0 space-y-4">
          {plan.blockers.length > 0 && <Callout tone="amber" icon={<AlertTriangle className="h-4 w-4" />} title="Nothing to plan">{plan.blockers.join(" ")}</Callout>}
          {plan.options.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {plan.options.map((o) => (
                <button key={o.id} onClick={() => setPick(o.id)} className={cx("rounded-2xl border p-4 text-left transition", option?.id === o.id ? "border-brand bg-brand-tint shadow-lift" : "border-line bg-card hover:border-ink-3/40")}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[0.95rem] font-bold text-ink">{o.title}</span>
                    {o.recommended && <Badge tone="brand">Recommended</Badge>}
                  </span>
                  <span className="mt-0.5 block text-[0.75rem] text-ink-3">{o.strategy}</span>
                  <span className="mt-3 grid grid-cols-4 gap-2 text-center">
                    {[
                      { k: "Vehicles", v: o.vehicles },
                      { k: "Distance", v: miles(o.km) },
                      { k: "Late stops", v: o.late, bad: o.late > 0 },
                      { k: "Route cost", v: gbp(o.cost, 0) },
                    ].map((m) => (
                      <span key={m.k} className="rounded-lg bg-paper-2 px-1 py-1.5">
                        <span className={cx("block text-[0.95rem] font-extrabold tabular", m.bad ? "text-accent" : "text-ink")}>{m.v}</span>
                        <span className="block text-[0.62rem] font-semibold text-ink-3">{m.k}</span>
                      </span>
                    ))}
                  </span>
                </button>
              ))}
            </div>
          )}
          <RouteMap className="h-[380px] sm:h-[440px]" routeIds={[]} ghosts={ghosts} points={points} depotId={depotId} focus={ghosts.length ? undefined : [depot, ...ships.map((x) => stopFor(s, x).address)]} />
          {option && (
            <Card>
              <CardHeader
                title={`${option.title}: vehicle groups`}
                subtitle="Sequenced by delivery window and travel time. Times are estimates from the simulated traffic model."
                action={
                  can(me, "dispatch.approve") ? (
                    <Button icon={<Check className="h-4 w-4" />} onClick={approve}>
                      Approve plan
                    </Button>
                  ) : undefined
                }
              />
              <div className="grid gap-3 p-4 lg:grid-cols-2">
                {option.groups.map((g, i) => {
                  const v = s.vehicles.find((x) => x.id === g.vehicleId)!;
                  const d = s.drivers.find((x) => x.id === g.driverId)!;
                  return (
                    <div key={g.vehicleId} className="rounded-xl border border-line bg-paper-2/60 p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span className="h-3 w-3 rounded-full" style={{ background: GHOST_COLORS[i % GHOST_COLORS.length] }} />
                          <span className="text-[0.85rem] font-bold text-ink">
                            {v.fleetNo} · {d.name}
                          </span>
                        </span>
                        {g.late > 0 ? <Badge tone="accent">{g.late} late</Badge> : <Badge tone="mint">On time</Badge>}
                      </div>
                      <p className="mt-1 text-[0.72rem] text-ink-3">
                        {g.zones.join(" & ")} · {g.shipmentIds.length} stops · {miles(g.km)} · {fmtTime(g.start)}–{fmtTime(g.finish)}
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <Progress value={g.utilPct} className="h-1.5" tone={g.utilPct > 90 ? "amber" : "brand"} />
                        <span className="shrink-0 text-[0.7rem] text-ink-3 tabular">{g.utilPct}% full</span>
                      </div>
                      <ol className="mt-2.5 space-y-1">
                        {g.etas.map((e, k) => {
                          const x = s.shipments.find((y) => y.id === e.shipmentId)!;
                          return (
                            <li key={e.shipmentId} className="flex items-center justify-between gap-2 text-[0.74rem]">
                              <span className="min-w-0 truncate text-ink-2">
                                <span className="mr-1.5 text-ink-3 tabular">{k + 1}.</span>
                                {x.ref} · {stopFor(s, x).address.town}
                              </span>
                              <span className={cx("shrink-0 tabular", e.lateMin ? "font-semibold text-accent" : "text-ink-3")}>
                                <Clock className="mr-0.5 inline h-3 w-3" />
                                {fmtTime(e.eta)} {e.lateMin ? `(+${e.lateMin})` : ""}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                      {g.issues.map((iss) => (
                        <p key={iss} className="mt-2 text-[0.72rem] font-semibold text-amber">
                          {iss}
                        </p>
                      ))}
                    </div>
                  );
                })}
              </div>
              {option.unassigned.length > 0 && <p className="border-t border-line-2 px-4 py-2.5 text-[0.75rem] text-rose">{option.unassigned.length} shipment(s) can't fit any available vehicle — move them to another depot or day.</p>}
            </Card>
          )}
          {!option && plan.blockers.length === 0 && <EmptyState title="No plan yet" />}
        </div>

        {/* Agent */}
        <AssistantPanel className="h-[720px] xl:sticky xl:top-20">
          <Assistant agent="dispatch" opts={{ depotId, date, subject: depotId }} resetKey={`${depotId}-${date}`} onApplied={() => router.push("/console/routes")} />
        </AssistantPanel>
      </div>
    </>
  );
}
