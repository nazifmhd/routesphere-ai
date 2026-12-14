"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Siren, X, Zap } from "lucide-react";
import { attempt, INCIDENT_PRESETS, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { routeProgress } from "@/lib/metrics";
import { atRiskStops, routeFinish } from "@/lib/rules";
import { addDays, fmtTime, isoDate, miles } from "@/lib/util";
import { Badge, Button, Card, CardHeader, cx, done, EmptyState, PageHeader, Progress, Select, StatusBadge, Table, Tabs, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { RouteMap } from "@/components/route-map";

export default function Routes() {
  return (
    <Guard perm="routes.view" what="routes">
      <RouteList />
    </Guard>
  );
}

function RouteList() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow();
  const [day, setDay] = useState<"today" | "tomorrow" | "history">("today");
  const [depotId, setDepotId] = useState(me.depotId ?? "");
  const [selected, setSelected] = useState<string | null>(null);
  const today = isoDate(now);
  const tomorrow = isoDate(addDays(now, 1));
  const routes = useMemo(
    () =>
      s.routes
        .filter((r) => (!depotId || r.depotId === depotId) && (day === "today" ? r.date === today : day === "tomorrow" ? r.date === tomorrow : r.date < today))
        .sort((a, b) => b.date.localeCompare(a.date) || Number(b.status === "Dispatched") - Number(a.status === "Dispatched") || b.delayMin - a.delayMin || a.ref.localeCompare(b.ref)),
    [s.routes, depotId, day, today, tomorrow],
  );
  const active = s.incidents.filter((i) => i.active);

  return (
    <>
      <PageHeader
        eyebrow="Routes"
        title="Routes & ETAs"
        description="Every route's progress, estimated finish and late-risk stops. ETAs are estimates recalculated from the simulated traffic feed."
        actions={
          <>
            <Select value={depotId} onChange={(e) => setDepotId(e.target.value)} className="w-48" aria-label="Depot">
              <option value="">All depots</option>
              {s.depots.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Tabs value={day} onChange={setDay} items={[{ value: "today", label: "Today" }, { value: "tomorrow", label: "Tomorrow" }, { value: "history", label: "History" }]} />
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-4">
          {day === "today" && <RouteMap className="h-[360px]" depotId={depotId || null} selectedId={selected} onSelect={(id) => setSelected(selected === id ? null : id)} />}
          <Card>
            {routes.length === 0 ? (
              <EmptyState title="No routes" body={day === "tomorrow" ? "Plan tomorrow's work from Dispatch." : "Nothing for this filter."} />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Route</Th>
                    <Th>Vehicle · driver</Th>
                    <Th>Status</Th>
                    <Th>Progress</Th>
                    <Th>Distance</Th>
                    <Th>Finish (est.)</Th>
                    <Th>Risk</Th>
                  </tr>
                </thead>
                <tbody>
                  {routes.slice(0, 120).map((r) => {
                    const v = s.vehicles.find((x) => x.id === r.vehicleId);
                    const d = s.drivers.find((x) => x.id === r.driverId);
                    const p = routeProgress(r);
                    const risk = atRiskStops(s, r).length;
                    return (
                      <tr key={r.id} className={cx("transition hover:bg-paper-2/60", selected === r.id && "bg-brand-tint")} onMouseEnter={() => day === "today" && setSelected(r.id)}>
                        <Td>
                          <Link href={`/console/routes/${r.id}`} className="inline-flex items-center gap-2 font-semibold text-ink hover:text-brand">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                            {r.ref}
                          </Link>
                          <span className="block text-[0.7rem] text-ink-3">
                            {s.depots.find((x) => x.id === r.depotId)?.code} · {r.date === today ? "today" : r.date}
                            {r.source === "AI-assisted (approved)" && " · AI-assisted"}
                          </span>
                        </Td>
                        <Td>
                          <span className="block text-ink">{v?.fleetNo}</span>
                          <span className="text-[0.72rem] text-ink-3">{d?.name}</span>
                        </Td>
                        <Td>
                          <StatusBadge status={r.status} />
                        </Td>
                        <Td className="min-w-32">
                          <div className="flex items-center gap-2">
                            <Progress value={p.pct} className="h-1.5" tone={risk ? "amber" : "brand"} />
                            <span className="shrink-0 text-[0.72rem] tabular">
                              {p.done}/{p.total}
                            </span>
                          </div>
                        </Td>
                        <Td className="tabular">{miles(r.distanceKm)}</Td>
                        <Td className="tabular">{r.status === "Completed" ? fmtTime(r.completedAt) : fmtTime(routeFinish(s, r))}</Td>
                        <Td>
                          {r.delayMin > 0 && <Badge tone="accent">+{r.delayMin} min</Badge>} {risk > 0 && <Badge tone="rose">{risk} late</Badge>}
                          {!r.delayMin && !risk && <span className="text-ink-3">—</span>}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Traffic incidents" subtitle="Simulated feed — a live traffic provider can be connected" icon={<Siren className="h-4 w-4" />} />
            <div className="space-y-2 p-4">
              {active.length === 0 && <p className="text-[0.8rem] text-ink-3">No active incidents.</p>}
              {active.map((i) => (
                <div key={i.id} className="rounded-xl border border-accent/30 bg-accent-soft p-3">
                  <p className="text-[0.8rem] font-semibold text-ink">{i.title}</p>
                  <p className="mt-0.5 text-[0.72rem] text-ink-2">
                    +{i.delayMin} min · {i.zones.join(", ")} · until {fmtTime(i.endsAt)}
                  </p>
                  {can(me, "incidents.simulate") && (
                    <Button size="sm" variant="ghost" className="mt-1.5 -ml-2" icon={<X className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.clearIncident(i.id)), "Incident cleared — ETAs recalculated")}>
                      Clear incident
                    </Button>
                  )}
                </div>
              ))}
            </div>
            {can(me, "incidents.simulate") && (
              <div className="border-t border-line-2 p-4">
                <p className="mb-2 text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Simulate an incident</p>
                <ul className="space-y-1.5">
                  {INCIDENT_PRESETS.map((p) => {
                    const on = active.some((i) => i.road === p.road);
                    return (
                      <li key={p.id} className="flex items-center justify-between gap-2 rounded-lg bg-paper-2 px-3 py-2">
                        <span className="min-w-0">
                          <span className="block truncate text-[0.78rem] font-semibold text-ink">{p.title}</span>
                          <span className="text-[0.7rem] text-ink-3">
                            {p.zones.join(", ")} · +{p.delayMin} min
                          </span>
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={on}
                          icon={<Zap className="h-3.5 w-3.5" />}
                          onClick={() => {
                            const r = attempt(() => s.simulateIncident(p.id));
                            done(r, r.ok ? `${p.road} incident simulated — ${r.value.routes.length} route${r.value.routes.length === 1 ? "" : "s"} affected${r.value.exceptions.length ? `, ${r.value.exceptions.length} late-risk exception${r.value.exceptions.length === 1 ? "" : "s"} opened` : ""}` : undefined);
                          }}
                        >
                          {on ? "Active" : "Simulate"}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
