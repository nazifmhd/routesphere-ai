"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Download, Plus } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { stopLateBy, windowLabel } from "@/lib/rules";
import { addDays, download, gbp, isoDate, toCsv } from "@/lib/util";
import type { ShipmentStatus } from "@/lib/types";
import { Badge, Button, Card, EmptyState, PageHeader, SearchInput, Select, StatusBadge, Table, Tabs, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { EtaChip } from "@/components/bits";

const GROUPS: Record<string, ShipmentStatus[] | null> = {
  all: null,
  booked: ["Booked"],
  depot: ["Received", "Sorted"],
  planned: ["Planned", "Loaded"],
  out: ["Out for delivery"],
  delivered: ["Delivered"],
  failed: ["Failed attempt", "Returned"],
};

export default function Shipments() {
  return (
    <Guard perm="shipments.view" what="shipments">
      <List />
    </Guard>
  );
}

function List() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(30_000);
  const [group, setGroup] = useState("all");
  const [day, setDay] = useState<"today" | "tomorrow" | "week" | "all">("today");
  const [depotId, setDepotId] = useState(me.depotId ?? "");
  const [q, setQ] = useState("");
  const today = isoDate(now);
  const tomorrow = isoDate(addDays(now, 1));

  const base = useMemo(
    () =>
      s.shipments.filter((x) => {
        if (x.deletedAt) return false;
        if (depotId && x.depotId !== depotId) return false;
        if (day === "today" && x.window.date !== today) return false;
        if (day === "tomorrow" && x.window.date !== tomorrow) return false;
        if (day === "week" && (x.window.date < isoDate(addDays(now, -6)) || x.window.date > tomorrow)) return false;
        if (q.trim()) {
          const st = s.stops.find((y) => y.id === x.stopId);
          if (!`${x.ref} ${x.customerRef} ${st?.name} ${st?.address.postcode} ${st?.address.town} ${s.customers.find((c) => c.id === x.customerId)?.name}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
        }
        return true;
      }),
    [s.shipments, s.stops, s.customers, depotId, day, q, today, tomorrow, now],
  );
  const list = base.filter((x) => !GROUPS[group] || GROUPS[group]!.includes(x.status)).sort((a, b) => b.window.date.localeCompare(a.window.date) || a.window.from - b.window.from || a.ref.localeCompare(b.ref));
  const count = (g: string) => base.filter((x) => !GROUPS[g] || GROUPS[g]!.includes(x.status)).length;

  const exportCsv = () => {
    download(
      `shipments-${today}.csv`,
      toCsv(
        list.map((x) => {
          const st = s.stops.find((y) => y.id === x.stopId)!;
          return { reference: x.ref, customer_ref: x.customerRef, customer: s.customers.find((c) => c.id === x.customerId)?.name, recipient: st.name, town: st.address.town, postcode: st.address.postcode, service: x.service, date: x.window.date, window: windowLabel(x.window), status: x.status, route: s.routes.find((r) => r.id === x.routeId)?.ref ?? "", weight_kg: x.weightKg, charge_gbp: x.charge };
        }),
      ),
    );
    s.log("report.export", "shipments", `Exported ${list.length} shipments`);
  };

  return (
    <>
      <PageHeader
        eyebrow="Orders"
        title="Shipments"
        description="Every consignment from booking to proof of delivery."
        actions={
          <>
            <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>
              Export
            </Button>
            {can(me, "shipments.create") && (
              <Link href="/console/shipments/new">
                <Button icon={<Plus className="h-4 w-4" />}>Book shipment</Button>
              </Link>
            )}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={day} onChange={setDay} items={[{ value: "today", label: "Today" }, { value: "tomorrow", label: "Tomorrow" }, { value: "week", label: "Last 7 days" }, { value: "all", label: "All dates" }]} />
        <Select value={depotId} onChange={(e) => setDepotId(e.target.value)} className="w-48" aria-label="Depot">
          <option value="">All depots</option>
          {s.depots.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </Select>
        <div className="ml-auto">
          <SearchInput value={q} onChange={setQ} placeholder="Reference, recipient, postcode…" />
        </div>
      </div>
      <Tabs
        value={group}
        onChange={setGroup}
        className="mb-3"
        items={[
          { value: "all", label: "All", count: count("all") },
          { value: "booked", label: "Awaiting collection", count: count("booked") },
          { value: "depot", label: "At depot", count: count("depot") },
          { value: "planned", label: "Planned", count: count("planned") },
          { value: "out", label: "Out for delivery", count: count("out") },
          { value: "delivered", label: "Delivered", count: count("delivered") },
          { value: "failed", label: "Failed / returned", count: count("failed") },
        ]}
      />
      <Card>
        {list.length === 0 ? (
          <EmptyState title="No shipments match" body="Try another date, depot or status." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Reference</Th>
                <Th>Customer</Th>
                <Th>Recipient</Th>
                <Th>Service · window</Th>
                <Th>Status</Th>
                <Th>Route · ETA</Th>
                <Th className="text-right">Charge</Th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, 200).map((x) => {
                const st = s.stops.find((y) => y.id === x.stopId)!;
                const route = s.routes.find((r) => r.id === x.routeId);
                const rs = route?.stops.find((y) => y.shipmentId === x.id && (y.status === "Pending" || y.status === "Arrived"));
                return (
                  <tr key={x.id} className="transition hover:bg-paper-2/60">
                    <Td>
                      <Link href={`/console/shipments/${x.id}`} className="font-semibold text-ink hover:text-brand">
                        {x.ref}
                      </Link>
                      <span className="block text-[0.7rem] text-ink-3">{x.customerRef}</span>
                    </Td>
                    <Td className="max-w-44 truncate">{s.customers.find((c) => c.id === x.customerId)?.name}</Td>
                    <Td>
                      <span className="block max-w-48 truncate text-ink">{st.name}</span>
                      <span className="text-[0.72rem] text-ink-3">
                        {st.address.town} · {st.address.postcode}
                      </span>
                    </Td>
                    <Td>
                      <span className="block text-ink">{x.service}</span>
                      <span className="text-[0.72rem] text-ink-3">
                        {x.window.date === today ? "Today" : x.window.date === tomorrow ? "Tomorrow" : x.window.date} · {windowLabel(x.window)}
                      </span>
                    </Td>
                    <Td>
                      <StatusBadge status={x.status} />
                      {x.attempts > 1 && <Badge tone="amber" className="ml-1">Attempt {x.attempts}</Badge>}
                    </Td>
                    <Td>
                      {route ? (
                        <span className="flex flex-col items-start gap-1">
                          <Link href={`/console/routes/${route.id}`} className="text-[0.78rem] font-semibold text-brand hover:underline">
                            {route.ref}
                          </Link>
                          {rs && <EtaChip eta={rs.eta} buffer={s.settings.etaBufferMin} late={stopLateBy(s, rs) > 0} />}
                        </span>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </Td>
                    <Td className="text-right tabular">{gbp(x.charge)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        {list.length > 200 && <p className="border-t border-line-2 px-4 py-2.5 text-[0.75rem] text-ink-3">Showing 200 of {list.length}. Narrow the filters or export the full list.</p>}
      </Card>
    </>
  );
}
