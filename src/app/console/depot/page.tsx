"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { ArrowRightLeft, Check, CheckCircle2, Circle, PackageCheck, ScanLine, Send, Truck } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { LANES, loadingOrder, stopFor, windowLabel } from "@/lib/rules";
import { addDays, fmtTime, isoDate } from "@/lib/util";
import { Badge, Button, Card, CardHeader, cx, done, EmptyState, Input, PageHeader, Select, StatusBadge, Tabs, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { Assistant, AssistantPanel } from "@/components/assistant";

export default function DepotPage() {
  return (
    <Guard perm="depot.operate" what="depot operations">
      <Suspense>
        <Depot />
      </Suspense>
    </Guard>
  );
}

type Tab = "inbound" | "sorting" | "loading" | "transfers";

function Depot() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const now = useNow();
  const [depotId, setDepotId] = useState(me.depotId ?? s.depots[0].id);
  const [tab, setTab] = useState<Tab>((params.get("tab") as Tab) ?? "inbound");
  const today = isoDate(now);
  const tomorrow = isoDate(addDays(now, 1));
  const depot = s.depots.find((d) => d.id === depotId)!;
  const ds = s.shipments.filter((x) => x.depotId === depotId && !x.deletedAt);
  const inbound = ds.filter((x) => x.status === "Booked" && x.window.date <= tomorrow);
  const received = ds.filter((x) => x.status === "Received" && !x.routeId);
  const sorted = ds.filter((x) => x.status === "Sorted" && !x.routeId);
  const loading = s.routes.filter((r) => r.depotId === depotId && r.date === today && (r.status === "Approved" || r.status === "Loading")).sort((a, b) => a.start.localeCompare(b.start));
  const transfers = s.transfers.filter((t) => t.fromDepotId === depotId || t.toDepotId === depotId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <>
      <PageHeader
        eyebrow="Warehouse"
        title="Depot operations"
        description="Inbound scans, sorting lanes, loading manifests and transfers — every scan is checked against the manifest."
        actions={
          <Select value={depotId} onChange={(e) => setDepotId(e.target.value)} className="w-52" aria-label="Depot">
            {s.depots.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {[
          { k: "To receive", v: inbound.length, i: PackageCheck },
          { k: "To sort", v: received.length, i: ScanLine },
          { k: "In lanes", v: sorted.length, i: CheckCircle2 },
          { k: "Routes loading", v: loading.length, i: Truck },
        ].map((m) => (
          <Card key={m.k} className="flex items-center gap-3 px-4 py-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-brand-soft text-brand">
              <m.i className="h-4 w-4" />
            </span>
            <span>
              <span className="block text-[1.3rem] leading-none font-extrabold text-ink tabular">{m.v}</span>
              <span className="text-[0.72rem] font-semibold text-ink-3">{m.k}</span>
            </span>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: "inbound", label: "Inbound", count: inbound.length },
              { value: "sorting", label: "Sorting lanes", count: received.length },
              { value: "loading", label: "Loading", count: loading.length },
              { value: "transfers", label: "Transfers", count: transfers.filter((t) => t.status !== "Received").length },
            ]}
            className="w-fit"
          />
          {tab === "inbound" && <Inbound depotId={depotId} list={inbound} today={today} />}
          {tab === "sorting" && <Sorting received={received} sorted={sorted} />}
          {tab === "loading" && <Loading routes={loading} depotName={depot.name} />}
          {tab === "transfers" && <Transfers list={transfers} depotId={depotId} canApprove={can(me, "transfers.approve")} />}
        </div>
        <AssistantPanel className="h-[640px] xl:sticky xl:top-20">
          <Assistant agent="warehouse" opts={{ depotId, subject: depotId }} resetKey={depotId} title="Warehouse briefing" />
        </AssistantPanel>
      </div>
    </>
  );
}

function ScanBox({ onScan, placeholder }: { onScan: (code: string) => void; placeholder: string }) {
  const [code, setCode] = useState("");
  return (
    <form
      className="flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) onScan(code);
        setCode("");
      }}
    >
      <div className="relative flex-1">
        <ScanLine className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-brand" />
        <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder={placeholder} className="pl-9 font-mono" aria-label={placeholder} />
      </div>
      <Button type="submit" variant="secondary">
        Scan
      </Button>
    </form>
  );
}

function Inbound({ depotId, list, today }: { depotId: string; list: ReturnType<typeof useStore.getState>["shipments"]; today: string }) {
  const s = useStore();
  const byCustomer = useMemo(() => {
    const m = new Map<string, typeof list>();
    for (const x of list) m.set(x.customerId, [...(m.get(x.customerId) ?? []), x]);
    return [...m.entries()].sort((a, b) => Number(b[1].some((x) => x.window.date === today)) - Number(a[1].some((x) => x.window.date === today)) || b[1].length - a[1].length);
  }, [list, today]);
  return (
    <Card>
      <CardHeader title="Collections arriving" subtitle="Scan each parcel, or receive a whole collection once it's counted" action={<div className="w-72"><ScanBox placeholder="Scan barcode or CN- reference" onScan={(c) => { const r = attempt(() => s.scanInbound(c, depotId)); done(r, r.ok ? `${r.value.ref} received → ${r.value.lane}` : undefined); }} /></div>} />
      {byCustomer.length === 0 ? (
        <EmptyState title="Nothing due in" body="Every booked collection for today and tomorrow has been received." />
      ) : (
        <ul className="divide-y divide-line-2">
          {byCustomer.map(([cid, items]) => {
            const c = s.customers.find((x) => x.id === cid)!;
            const same = items.filter((x) => x.window.date === today).length;
            return (
              <li key={cid} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[0.88rem] font-semibold text-ink">
                    {c.name} {same > 0 && <Badge tone="accent">{same} same day</Badge>}
                  </p>
                  <p className="text-[0.74rem] text-ink-3">
                    {items.length} parcel{items.length === 1 ? "" : "s"} · {items.reduce((a, x) => a + x.weightKg, 0).toFixed(0)} kg · {c.pickup.town} · {items.slice(0, 4).map((x) => x.ref).join(", ")}
                    {items.length > 4 ? "…" : ""}
                  </p>
                </div>
                <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => s.receiveShipments(items.map((x) => x.id), depotId)), `${items.length} received from ${c.name} and assigned to lanes`)}>
                  Receive {items.length}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function Sorting({ received, sorted }: { received: ReturnType<typeof useStore.getState>["shipments"]; sorted: ReturnType<typeof useStore.getState>["shipments"] }) {
  const s = useStore();
  return (
    <Card>
      <CardHeader
        title="Sorting lanes"
        subtitle="Lanes are assigned by delivery zone and service; same-day freight goes to L6"
        action={
          received.length > 0 && (
            <Button size="sm" onClick={() => done(attempt(() => s.sortShipments(received.map((x) => x.id))), `${received.length} sorted into lanes`)}>
              Confirm {received.length} sorted
            </Button>
          )
        }
      />
      <div className="grid gap-2.5 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {LANES.map((lane) => {
          const inLane = [...received, ...sorted].filter((x) => x.lane === lane);
          return (
            <div key={lane} className="rounded-xl border border-line bg-paper-2/60 p-3">
              <p className="flex items-center justify-between text-[0.8rem] font-bold text-ink">
                {lane} <span className="rounded-full bg-raised px-2 text-[0.7rem] text-ink-2 tabular">{inLane.length}</span>
              </p>
              <ul className="mt-2 space-y-1">
                {inLane.slice(0, 6).map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-1 text-[0.72rem]">
                    <span className="truncate text-ink-2">
                      {x.ref} · {stopFor(s, x).address.town}
                    </span>
                    {x.status === "Sorted" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-mint" /> : <Circle className="h-3.5 w-3.5 shrink-0 text-ink-3" />}
                  </li>
                ))}
                {inLane.length > 6 && <li className="text-[0.7rem] text-ink-3">+{inLane.length - 6} more</li>}
                {inLane.length === 0 && <li className="text-[0.7rem] text-ink-3">Empty</li>}
              </ul>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function Loading({ routes, depotName }: { routes: ReturnType<typeof useStore.getState>["routes"]; depotName: string }) {
  const s = useStore();
  if (!routes.length) return <Card><EmptyState icon={<Truck className="h-5 w-5" />} title="No routes to load" body={`Approved routes for ${depotName} appear here with their manifest in loading order.`} /></Card>;
  return (
    <div className="space-y-4">
      {routes.map((r) => {
        const v = s.vehicles.find((x) => x.id === r.vehicleId)!;
        const d = s.drivers.find((x) => x.id === r.driverId)!;
        const order = loadingOrder(r);
        const total = r.stops.filter((x) => x.status !== "Removed").length;
        return (
          <Card key={r.id}>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} /> {r.ref} · {v.fleetNo} · {d.name}
                </span>
              }
              subtitle={`Manifest in loading order — last drop goes on first · planned departure ${fmtTime(r.start)}`}
              action={<StatusBadge status={r.status} />}
            />
            <div className="grid gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
              <ol className="space-y-1">
                {order.map((sid, i) => {
                  const x = s.shipments.find((y) => y.id === sid)!;
                  const scanned = r.loaded.includes(sid);
                  return (
                    <li key={sid} className={cx("flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-[0.78rem]", scanned ? "bg-mint-soft" : "bg-paper-2")}>
                      <span className="min-w-0 truncate">
                        <span className="mr-2 text-ink-3 tabular">{i + 1}.</span>
                        <span className="font-semibold text-ink">{x.ref}</span> <span className="text-ink-3">· {stopFor(s, x).address.town} · {windowLabel(x.window)} · {x.lane}</span>
                      </span>
                      {scanned ? <CheckCircle2 className="h-4 w-4 shrink-0 text-mint" /> : <Circle className="h-4 w-4 shrink-0 text-ink-3" />}
                    </li>
                  );
                })}
              </ol>
              <div className="space-y-2.5">
                <p className="text-[0.8rem] font-semibold text-ink">
                  {r.loaded.length}/{total} scanned
                </p>
                <ScanBox placeholder="Scan parcel" onScan={(c) => { const res = attempt(() => s.scanLoad(r.id, c)); done(res, res.ok ? `${res.value.ref} loaded on ${v.fleetNo}` : undefined); }} />
                <Button variant="secondary" className="w-full" icon={<ScanLine className="h-4 w-4" />} disabled={r.loaded.length === total} onClick={() => done(attempt(() => s.loadAll(r.id)), "Manifest scanned in loading order")}>
                  Scan all in order
                </Button>
                <Button className="w-full" icon={<Send className="h-4 w-4" />} onClick={() => done(attempt(() => s.confirmDispatch(r.id)), `${r.ref} dispatched — recipients sent their estimated window`)}>
                  Confirm dispatch
                </Button>
              </div>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Transfers({ list, depotId, canApprove }: { list: ReturnType<typeof useStore.getState>["transfers"]; depotId: string; canApprove: boolean }) {
  const s = useStore();
  const next: Record<string, string> = { Requested: "Approve", Approved: "Mark in transit", "In transit": "Receive" };
  return (
    <Card>
      <CardHeader title="Depot transfers" subtitle="Freight moved between depots for capacity or mis-sorts" icon={<ArrowRightLeft className="h-4 w-4" />} />
      {list.length === 0 ? (
        <EmptyState title="No transfers" />
      ) : (
        <ul className="divide-y divide-line-2">
          {list.map((t) => {
            const from = s.depots.find((d) => d.id === t.fromDepotId)!;
            const to = s.depots.find((d) => d.id === t.toDepotId)!;
            const allowed = t.status === "Requested" ? canApprove : t.status === "Approved" ? t.fromDepotId === depotId : t.status === "In transit" ? t.toDepotId === depotId : false;
            return (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[0.86rem] font-semibold text-ink">
                    {t.ref} · {from.code} → {to.code} <StatusBadge status={t.status} />
                  </p>
                  <p className="text-[0.74rem] text-ink-3">
                    {t.shipmentIds.length} shipment{t.shipmentIds.length === 1 ? "" : "s"} · {t.reason}
                  </p>
                </div>
                {t.status !== "Received" && (
                  <Button size="sm" variant="secondary" disabled={!allowed} title={allowed ? undefined : t.status === "Requested" ? "A transport manager approves transfers" : "The other depot does this step"} onClick={() => done(attempt(() => s.advanceTransfer(t.id)), `${t.ref} updated`)}>
                    {next[t.status]}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
