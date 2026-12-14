"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Ban, Eye, History, MinusCircle, ShieldCheck } from "lucide-react";
import { attempt, recoveryOptions, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { routeProgress } from "@/lib/metrics";
import { atRiskStops, loadingOrder, routeFinish, stopFor, stopLateBy, windowLabel } from "@/lib/rules";
import { fmtDateTime, fmtTime, miles } from "@/lib/util";
import { Badge, Button, Card, CardHeader, cx, done, EmptyState, Modal, Progress, StatusBadge, Table, Td, Textarea, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { RouteMap, type Ghost } from "@/components/route-map";
import { EtaChip } from "@/components/bits";
import { Assistant, AssistantPanel } from "@/components/assistant";

export default function RouteDetail() {
  return (
    <Guard perm="routes.view" what="routes">
      <Detail />
    </Guard>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const me = useMe()!;
  const now = useNow();
  const [preview, setPreview] = useState<string | null>(null);
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState("");
  const r = s.routes.find((x) => x.id === id);
  const rec = useMemo(() => (r ? recoveryOptions(s, r.id, now) : { options: [], atRisk: [], delayZones: [] }), [s, r, now]);
  if (!r) return <EmptyState title="Route not found" action={<Link href="/console/routes" className="text-brand">Back to routes</Link>} />;
  const v = s.vehicles.find((x) => x.id === r.vehicleId)!;
  const d = s.drivers.find((x) => x.id === r.driverId)!;
  const depot = s.depots.find((x) => x.id === r.depotId)!;
  const p = routeProgress(r);
  const stops = r.stops.filter((x) => x.status !== "Removed").sort((a, b) => a.seq - b.seq);
  const pendingIds = stops.filter((x) => x.status === "Pending" || x.status === "Arrived").map((x) => x.shipmentId);
  const risk = atRiskStops(s, r);
  const manage = can(me, "routes.manage") && !["Completed", "Cancelled"].includes(r.status);
  const opt = rec.options.find((o) => o.id === preview);
  const addr = (sid: string) => stopFor(s, s.shipments.find((x) => x.id === sid)!).address;
  const lastDone = stops.filter((x) => x.status === "Delivered" || x.status === "Failed").pop();
  const ghosts: Ghost[] = opt
    ? [
        { id: "after", color: "#e7eef9", points: [lastDone && r.status === "Dispatched" ? addr(lastDone.shipmentId) : depot, ...(opt.newOrder ?? []).map(addr), depot], label: "After" },
        ...(opt.otherOrder && opt.otherRouteId ? [{ id: "other", color: "#fb923c", points: [depot, ...opt.otherOrder.map(addr), depot] }] : []),
      ]
    : [];

  const move = (sid: string, dir: -1 | 1) => {
    const order = [...pendingIds];
    const i = order.indexOf(sid);
    const j = i + dir;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    done(attempt(() => s.reorderStops(r.id, order, "Stops re-ordered by dispatcher")), "Stops re-ordered — ETAs recalculated");
  };

  return (
    <div className="space-y-4">
      <Link href="/console/routes" className="inline-flex items-center gap-1 text-[0.8rem] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Routes
      </Link>
      <div className="animate-rise flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.72rem] font-bold tracking-[0.14em] text-brand uppercase">
            {depot.name} · {r.date}
          </p>
          <h1 className="font-display mt-1 flex flex-wrap items-center gap-2.5 text-[1.7rem] font-extrabold text-ink">
            <span className="h-3.5 w-3.5 rounded-full" style={{ background: r.color }} />
            {r.ref} <StatusBadge status={r.status} />
            {r.delayMin > 0 && <Badge tone="accent">+{r.delayMin} min traffic</Badge>}
            {risk.length > 0 && <Badge tone="rose">{risk.length} forecast late</Badge>}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            {v.fleetNo} {v.type} · {d.name} · {p.done}/{p.total} stops · {miles(r.distanceKm)} · departs {fmtTime(r.departedAt ?? r.start)} · finish {r.status === "Completed" ? fmtTime(r.completedAt) : `${fmtTime(routeFinish(s, r))} (est.)`}
          </p>
        </div>
        {manage && ["Planned", "Approved"].includes(r.status) && (
          <Button variant="danger" size="sm" icon={<Ban className="h-3.5 w-3.5" />} onClick={() => setCancel(true)}>
            Cancel route
          </Button>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="min-w-0 space-y-4">
          <div className="relative">
            <RouteMap className="h-[400px]" routeIds={[r.id, ...(opt?.otherRouteId ? [opt.otherRouteId] : [])]} selectedId={r.id} ghosts={ghosts} />
            {opt && (
              <div className="absolute top-3 left-3 rounded-lg bg-nav/90 px-3 py-2 text-[0.74rem] ring-1 ring-line backdrop-blur">
                <p className="font-semibold text-ink">Previewing: {opt.title}</p>
                <p className="text-ink-3">White dashes = {r.ref} after the change{opt.otherOrder ? "; orange = receiving route" : ""}</p>
              </div>
            )}
          </div>

          <Card>
            <CardHeader title="Stops" subtitle="Windows are booked by the customer; ETAs are estimates (± buffer) and recalculate after every event." />
            <Table>
              <thead>
                <tr>
                  <Th>#</Th>
                  <Th>Shipment</Th>
                  <Th>Recipient</Th>
                  <Th>Window</Th>
                  <Th>ETA</Th>
                  <Th>Status</Th>
                  {manage && <Th className="text-right">Order</Th>}
                </tr>
              </thead>
              <tbody>
                {stops.map((x) => {
                  const sh = s.shipments.find((y) => y.id === x.shipmentId)!;
                  const st = stopFor(s, sh);
                  const late = stopLateBy(s, x);
                  const pend = x.status === "Pending" || x.status === "Arrived";
                  const idx = pendingIds.indexOf(x.shipmentId);
                  return (
                    <tr key={x.id} className={cx(late > 0 && pend && "bg-accent-soft/40")}>
                      <Td className="tabular">{x.seq}</Td>
                      <Td>
                        <Link href={`/console/shipments/${sh.id}`} className="font-semibold text-ink hover:text-brand">
                          {sh.ref}
                        </Link>
                        <span className="block text-[0.7rem] text-ink-3">
                          {sh.weightKg} kg{r.loaded.includes(sh.id) ? " · loaded" : ""}
                        </span>
                      </Td>
                      <Td>
                        <span className="block max-w-44 truncate text-ink">{st.name}</span>
                        <span className="text-[0.72rem] text-ink-3">
                          {st.address.town} · {st.address.zone}
                        </span>
                      </Td>
                      <Td className="tabular">{windowLabel(sh.window)}</Td>
                      <Td>
                        {pend ? (
                          <span className="flex flex-col items-start gap-0.5">
                            <EtaChip eta={x.eta} buffer={s.settings.etaBufferMin} late={late > 0} />
                            {late > 0 && <span className="text-[0.68rem] font-semibold text-accent">{late} min past window</span>}
                          </span>
                        ) : (
                          <span className="text-[0.78rem] tabular">{fmtTime(x.completedAt)}</span>
                        )}
                      </Td>
                      <Td>
                        <StatusBadge status={x.status} />
                      </Td>
                      {manage && (
                        <Td className="text-right whitespace-nowrap">
                          {pend && (
                            <>
                              <button onClick={() => move(sh.id, -1)} disabled={idx <= 0} className="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30" aria-label={`Move ${sh.ref} earlier`}>
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button onClick={() => move(sh.id, 1)} disabled={idx === pendingIds.length - 1} className="rounded p-1 text-ink-3 hover:text-ink disabled:opacity-30" aria-label={`Move ${sh.ref} later`}>
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              {!r.loaded.includes(sh.id) && (
                                <button onClick={() => done(attempt(() => s.removeFromRoute(r.id, sh.id)), `${sh.ref} taken off ${r.ref}`)} className="rounded p-1 text-ink-3 hover:text-rose" aria-label={`Remove ${sh.ref}`}>
                                  <MinusCircle className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </>
                          )}
                        </Td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {(r.status === "Approved" || r.status === "Loading") && (
              <p className="border-t border-line-2 px-4 py-2.5 text-[0.75rem] text-ink-3">
                Loading order (last drop on first): {loadingOrder(r).map((sid) => s.shipments.find((x) => x.id === sid)?.ref).join(" → ")}
              </p>
            )}
          </Card>

          <Card>
            <CardHeader title="Plan history" subtitle="Every revision is kept with its reason, distance and late stops" icon={<History className="h-4 w-4" />} />
            <ol className="divide-y divide-line-2">
              {[...r.history].reverse().map((h) => (
                <li key={h.rev} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-[0.8rem]">
                  <span>
                    <b className="text-ink">Rev {h.rev}</b> <span className="text-ink-2">· {h.reason}</span>
                    <span className="block text-[0.7rem] text-ink-3">
                      {fmtDateTime(h.at)} · {s.users.find((u) => u.id === h.by)?.name ?? "System"}
                    </span>
                  </span>
                  <span className="text-[0.74rem] text-ink-3 tabular">
                    {h.stopShipmentIds.length} stops · {miles(h.distanceKm)} · finish {fmtTime(h.finish)} · {h.lateStops} late
                  </span>
                </li>
              ))}
              {r.history.length === 0 && <li className="px-5 py-4 text-[0.8rem] text-ink-3">No revisions recorded.</li>}
            </ol>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Recovery options" subtitle={rec.options.length ? "Verified by the rules engine — preview on the map before approving" : "Every remaining stop is forecast inside its window"} icon={<ShieldCheck className="h-4 w-4" />} />
            <div className="space-y-2 p-4">
              {rec.options.length === 0 && <p className="text-[0.8rem] text-ink-3">Nothing to recover. If traffic changes, options appear here.</p>}
              {rec.options.map((o) => (
                <div key={o.id} className={cx("rounded-xl border p-3", preview === o.id ? "border-brand bg-brand-tint" : "border-line bg-paper-2/60")}>
                  <p className="text-[0.82rem] font-bold text-ink">{o.title}</p>
                  <p className="mt-0.5 text-[0.74rem] text-ink-3">{o.detail}</p>
                  <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[0.7rem]">
                    <Metric k="Late stops" a={o.lateBefore} b={o.lateAfter} good={o.lateAfter < o.lateBefore} />
                    <Metric k="Finish" a={fmtTime(o.finishBefore)} b={fmtTime(o.finishAfter)} />
                    <Metric k="Distance" a={miles(o.kmBefore)} b={miles(o.kmAfter)} />
                  </div>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" variant="ghost" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => setPreview(preview === o.id ? null : o.id)}>
                      {preview === o.id ? "Hide" : "Preview"}
                    </Button>
                    {manage && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const res = attempt(() => s.applyRecovery(r.id, o.id, null));
                          if (done(res, res.ok ? res.value : undefined)) setPreview(null);
                        }}
                      >
                        Approve
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <AssistantPanel className="h-[560px]">
            <Assistant agent="exception" opts={{ routeId: r.id, subject: r.id }} resetKey={`${r.id}-${r.rev}`} compactIntro onApplied={() => setPreview(null)} />
          </AssistantPanel>
          <Card className="p-4">
            <p className="text-[0.8rem] font-bold text-ink">Load</p>
            <div className="mt-2 flex items-center gap-2">
              <Progress value={p.pct} className="h-1.5" />
              <span className="text-[0.72rem] text-ink-3 tabular">{p.pct}% complete</span>
            </div>
            <p className="mt-2 text-[0.75rem] text-ink-3">
              {v.capacityKg} kg / {v.capacityM3} m³ payload · licence {v.licence} · {d.name} ({d.licences.join("/")})
            </p>
          </Card>
        </div>
      </div>

      <Modal
        open={cancel}
        onClose={() => setCancel(false)}
        title={`Cancel ${r.ref}?`}
        description="Its shipments go back to the depot as unplanned."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancel(false)}>
              Keep route
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (done(attempt(() => s.cancelRoute(r.id, reason || "Cancelled by dispatcher")), "Route cancelled")) setCancel(false);
              }}
            >
              Cancel route
            </Button>
          </>
        }
      >
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason" aria-label="Reason" />
      </Modal>
    </div>
  );
}

function Metric({ k, a, b, good }: { k: string; a: React.ReactNode; b: React.ReactNode; good?: boolean }) {
  return (
    <div className="rounded-lg bg-card px-1 py-1.5 ring-1 ring-line-2">
      <p className="font-semibold text-ink-3">{k}</p>
      <p className="mt-0.5 font-bold text-ink tabular">
        {a} → <span className={good ? "text-mint" : undefined}>{b}</span>
      </p>
    </div>
  );
}
