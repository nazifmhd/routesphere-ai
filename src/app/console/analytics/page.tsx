"use client";

import { useEffect, useMemo, useRef } from "react";
import { Download } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { costBreakdown, depotPerformance, last7, type Kpis } from "@/lib/metrics";
import { addDays, download, fmtDate, gbp, isoDate, toCsv } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";
import { Bars, Donut, Trend } from "@/components/charts";
import { Button, Card, CardHeader, cx, PageHeader, Progress, Table, Td, Th, toast, useNow } from "@/components/ui";

export default function AnalyticsPage() {
  return (
    <Guard perm="analytics.view" what="analytics">
      <Analytics />
    </Guard>
  );
}

interface KpiDef {
  key: keyof Kpis;
  label: string;
  hint: string;
  fmt: (v: number) => string;
  good: (v: number) => boolean;
  higherIsBetter: boolean;
  series: (d: { onTimePct: number; costPerShipment: number; utilisationPct: number; failedPct: number; resolutionHrs: number; etaAccuracyPct: number }) => number;
}

const KPIS: KpiDef[] = [
  { key: "onTimePct", label: "On-time delivery", hint: "Delivered inside the booked window", fmt: (v) => `${v.toFixed(1)}%`, good: (v) => v >= 95, higherIsBetter: true, series: (d) => d.onTimePct },
  { key: "costPerShipment", label: "Cost per shipment", hint: "Fuel, driver time and vehicle cost ÷ attempts", fmt: (v) => gbp(v), good: (v) => v <= 15, higherIsBetter: false, series: (d) => d.costPerShipment },
  { key: "utilisationPct", label: "Vehicle utilisation", hint: "Load against weight or volume capacity", fmt: (v) => `${Math.round(v)}%`, good: (v) => v >= 40, higherIsBetter: true, series: (d) => d.utilisationPct },
  { key: "failedPct", label: "Failed delivery rate", hint: "Attempts that ended without a delivery", fmt: (v) => `${v.toFixed(1)}%`, good: (v) => v <= 4, higherIsBetter: false, series: (d) => d.failedPct },
  { key: "resolutionHrs", label: "Exception resolution", hint: "Opened to resolved, average", fmt: (v) => `${v.toFixed(1)} h`, good: (v) => v <= 8, higherIsBetter: false, series: (d) => d.resolutionHrs },
  { key: "etaAccuracyPct", label: "ETA accuracy", hint: "Delivered inside the last estimated window sent", fmt: (v) => `${v.toFixed(1)}%`, good: (v) => v >= 90, higherIsBetter: true, series: (d) => d.etaAccuracyPct },
];

function Analytics() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const logged = useRef(false);
  const week = useMemo(() => last7(s, now), [s, now]);
  const prev = useMemo(() => {
    const days = s.dailyStats.filter((d) => d.date >= isoDate(addDays(now, -13)) && d.date <= isoDate(addDays(now, -7)));
    const n = Math.max(1, days.reduce((a, d) => a + d.shipments, 0));
    const w = (f: (d: (typeof days)[number]) => number) => days.reduce((a, d) => a + f(d) * d.shipments, 0) / n;
    return { onTimePct: w((d) => d.onTimePct), costPerShipment: w((d) => d.costPerShipment), utilisationPct: w((d) => d.utilisationPct), failedPct: w((d) => d.failedPct), resolutionHrs: w((d) => d.resolutionHrs), etaAccuracyPct: w((d) => d.etaAccuracyPct) };
  }, [s.dailyStats, now]);
  const cost = useMemo(() => costBreakdown(s, now), [s, now]);
  const depots = useMemo(() => depotPerformance(s, isoDate(addDays(now, -6)), isoDate(now), now), [s, now]);
  const days = s.dailyStats.slice(-28);

  useEffect(() => {
    if (logged.current) return;
    logged.current = true;
    s.log("analytics.view", "analytics", `${me.name} opened performance analytics`);
  }, [s, me.name]);

  const exportCsv = () => {
    const rows = [
      ...KPIS.map((k) => ({ section: "KPI (last 7 days)", metric: k.label, value: k.fmt(week[k.key]), previous: k.fmt(prev[k.key as keyof typeof prev]) })),
      ...depots.map((d) => ({ section: "Depot", metric: d.depot.name, value: `${d.onTimePct}% on time`, previous: `${gbp(d.costPerShipment)} per shipment · ${d.failedPct}% failed · ${d.utilisationPct}% utilised` })),
      ...cost.failReasons.map((f) => ({ section: "Failed attempts", metric: f.reason, value: f.count, previous: "" })),
      ...days.map((d) => ({ section: "Daily", metric: d.date, value: `${d.shipments} shipments`, previous: `${d.onTimePct}% on time · ${gbp(d.costPerShipment)} · ${d.failedPct}% failed` })),
    ];
    download(`routesphere-kpis-${isoDate(now)}.csv`, toCsv(rows));
    s.log("report.export", "analytics", `${me.name} exported the KPI report (${rows.length} rows)`);
    toast.success("KPI report exported");
  };

  return (
    <div className="space-y-5">
      <PageHeader eyebrow="Analytics" title="Performance & cost" description="Service and cost measures for the last 7 days against the week before — calculated from routes, proofs of delivery and exceptions." actions={<Button icon={<Download className="h-4 w-4" />} onClick={exportCsv}>Export CSV</Button>} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {KPIS.map((k) => {
          const v = week[k.key];
          const p = prev[k.key as keyof typeof prev];
          const delta = v - p;
          const better = k.higherIsBetter ? delta >= 0 : delta <= 0;
          return (
            <Card key={k.key} className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[0.76rem] font-semibold text-ink-3">{k.label}</p>
                  <p className={cx("font-display mt-1 text-[1.6rem] leading-none font-extrabold", k.good(v) ? "text-ink" : "text-amber")}>{k.fmt(v)}</p>
                  <p className="mt-1.5 text-[0.72rem] text-ink-3">{k.hint}</p>
                </div>
                <span className={cx("rounded-full px-2 py-0.5 text-[0.7rem] font-bold tabular-nums", better ? "bg-mint-soft text-mint" : "bg-rose-soft text-rose")}>
                  {delta >= 0 ? "▲" : "▼"} {k.fmt(Math.abs(delta))}
                </span>
              </div>
              <div className="mt-3">
                <Trend points={days.map(k.series)} height={44} color={k.good(v) ? "var(--color-brand)" : "var(--color-amber)"} format={k.fmt} />
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="space-y-5">
          <Card>
            <CardHeader title="Depot comparison" subtitle="Last 7 days" />
            <Table>
              <thead>
                <tr>
                  <Th>Depot</Th>
                  <Th className="text-right">On time</Th>
                  <Th className="text-right">Cost / shipment</Th>
                  <Th className="text-right">Failed</Th>
                  <Th className="text-right">ETA accuracy</Th>
                  <Th>Utilisation</Th>
                </tr>
              </thead>
              <tbody>
                {depots.map((d) => (
                  <tr key={d.depot.id}>
                    <Td className="font-semibold text-ink">
                      {d.depot.name} <span className="text-ink-3">· {d.depot.code}</span>
                    </Td>
                    <Td className={cx("text-right tabular-nums", d.onTimePct < 95 && "text-amber")}>{d.onTimePct.toFixed(1)}%</Td>
                    <Td className="text-right tabular-nums">{gbp(d.costPerShipment)}</Td>
                    <Td className={cx("text-right tabular-nums", d.failedPct > 4 && "text-amber")}>{d.failedPct.toFixed(1)}%</Td>
                    <Td className="text-right tabular-nums">{d.etaAccuracyPct.toFixed(1)}%</Td>
                    <Td className="w-40">
                      <Progress value={d.utilisationPct} label={`${d.utilisationPct}%`} tone={d.utilisationPct >= 40 ? "brand" : "amber"} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="Where the cost goes" subtitle={`${cost.routes} completed routes · ${cost.stops} stops · ${gbp(cost.perStop)} per stop`} />
              <div className="flex items-center gap-5 p-5 pt-0">
                <Donut
                  segments={[
                    { label: "Driver time", value: cost.driver, color: "var(--color-brand)" },
                    { label: "Fuel & running", value: cost.fuel, color: "var(--color-accent)" },
                    { label: "Vehicle fixed", value: cost.fixed, color: "var(--color-violet)" },
                  ]}
                  center={
                    <span className="text-center">
                      <span className="block text-[0.95rem] font-extrabold text-ink">{gbp(cost.total, 0)}</span>
                      <span className="text-[0.62rem] text-ink-3">7 days</span>
                    </span>
                  }
                />
                <ul className="flex-1 space-y-2 text-[0.8rem]">
                  {[
                    ["Driver time", cost.driver, "bg-brand"],
                    ["Fuel & running", cost.fuel, "bg-accent"],
                    ["Vehicle fixed", cost.fixed, "bg-violet"],
                  ].map(([l, v, c]) => (
                    <li key={l as string} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-ink-2">
                        <span className={cx("h-2.5 w-2.5 rounded-sm", c as string)} /> {l}
                      </span>
                      <span className="font-semibold text-ink tabular-nums">
                        {gbp(v as number, 0)} <span className="font-normal text-ink-3">· {Math.round(((v as number) / Math.max(1, cost.total)) * 100)}%</span>
                      </span>
                    </li>
                  ))}
                  <li className="border-t border-line pt-2 text-ink-3">
                    {cost.kmPerStop.toFixed(1)} km per stop · failed attempts cost ≈ {gbp(cost.failedCost, 0)}
                  </li>
                </ul>
              </div>
            </Card>
            <Card>
              <CardHeader title="Why deliveries failed" subtitle={`${cost.failedAttempts} failed attempts in 7 days`} />
              <div className="p-5 pt-0">
                {cost.failReasons.length ? <Bars data={cost.failReasons.map((f) => ({ label: f.reason.replace("Recipient ", ""), value: f.count }))} height={150} color="var(--color-accent)" /> : <p className="text-[0.82rem] text-ink-3">No failed attempts this week.</p>}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Daily volume" subtitle={`Shipments attempted, ${fmtDate(days[0]?.date, { day: "numeric", month: "short" })} – ${fmtDate(days[days.length - 1]?.date, { day: "numeric", month: "short" })}`} />
            <div className="p-5 pt-0">
              <Bars data={days.map((d) => ({ label: fmtDate(d.date, { day: "numeric" }), value: d.shipments }))} height={140} />
            </div>
          </Card>
        </div>

        <AssistantPanel>
          <Assistant agent="cost" title="Cost & Performance Analyst" subtitle="Explains drivers behind the numbers on this page" />
        </AssistantPanel>
      </div>
    </div>
  );
}
