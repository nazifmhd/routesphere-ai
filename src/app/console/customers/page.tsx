"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { Building2, Mail, MapPin, Phone } from "lucide-react";
import { useStore } from "@/lib/store";
import { invoiceOverdue } from "@/lib/rules";
import { addDays, fmtDate, gbp, isoDate, relTime, sum } from "@/lib/util";
import type { Customer } from "@/lib/types";
import { Avatar, Card, CardHeader, cx, EmptyState, PageHeader, SearchInput, Stat, StatusBadge, Table, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function Customers() {
  return (
    <Guard perm="customers.view" what="customer accounts">
      <Suspense>
        <CustomersView />
      </Suspense>
    </Guard>
  );
}

function CustomersView() {
  const s = useStore();
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(params.get("c"));
  const list = s.customers.filter((c) => !q.trim() || `${c.name} ${c.account} ${c.sector} ${c.contactName}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const current = s.customers.find((c) => c.id === sel) ?? list[0] ?? null;

  return (
    <>
      <PageHeader eyebrow="Customers" title="Customer accounts" description="Shippers, their collection sites, rate cards, service performance and billing position." />
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          <div className="border-b border-line-2 p-3">
            <SearchInput value={q} onChange={setQ} placeholder="Search accounts…" />
          </div>
          {list.length === 0 ? (
            <EmptyState icon={<Building2 className="h-5 w-5" />} title="No accounts match" />
          ) : (
            <ul className="scroll-thin max-h-[70vh] divide-y divide-line-2 overflow-y-auto">
              {list.map((c) => {
                const open = s.shipments.filter((x) => x.customerId === c.id && !["Delivered", "Returned", "Cancelled"].includes(x.status)).length;
                return (
                  <li key={c.id}>
                    <button onClick={() => setSel(c.id)} className={cx("flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-paper-2", current?.id === c.id && "bg-brand-tint")}>
                      <Avatar name={c.name} hue={c.hue} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.86rem] font-semibold text-ink">{c.name}</span>
                        <span className="block truncate text-[0.72rem] text-ink-3">
                          {c.account} · {c.sector}
                        </span>
                      </span>
                      <span className="text-right text-[0.7rem] text-ink-3">
                        <span className="block font-semibold text-ink tabular-nums">{open}</span>
                        in flight
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {current && <Account c={current} />}
      </div>
    </>
  );
}

function Account({ c }: { c: Customer }) {
  const s = useStore();
  const now = useNow(60_000);
  const from = isoDate(addDays(now, -29));
  const ships = useMemo(() => s.shipments.filter((x) => x.customerId === c.id), [s.shipments, c.id]);
  const month = ships.filter((x) => x.window.date >= from && x.window.date <= isoDate(now));
  const delivered = month.filter((x) => x.status === "Delivered");
  const onTime = delivered.filter((x) => x.deliveredAt && new Date(x.deliveredAt).getTime() <= new Date(`${x.window.date}T00:00:00`).getTime() + x.window.to * 60_000);
  const attempts = s.pods.filter((p) => month.some((x) => x.id === p.shipmentId));
  const failed = attempts.filter((p) => p.outcome === "Failed");
  const invoices = s.invoices.filter((i) => i.customerId === c.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const outstanding = invoices.filter((i) => i.status === "Issued" || i.status === "Overdue");
  const card = s.rateCards.find((r) => r.id === c.rateCardId);
  const depot = s.depots.find((d) => d.id === c.depotId);
  const openEx = s.exceptions.filter((x) => x.status !== "Resolved" && x.shipmentIds.some((id) => ships.some((y) => y.id === id)));
  const recent = [...ships].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12);

  return (
    <div className="animate-fade space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={c.name} hue={c.hue} size={52} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-[1.3rem] font-extrabold text-ink">{c.name}</h2>
              <StatusBadge status={c.status} />
            </div>
            <p className="text-[0.8rem] text-ink-3">
              {c.account} · {c.sector} · customer since {fmtDate(c.since, { month: "short", year: "numeric" })}
            </p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[0.8rem] text-ink-2">
              <span className="flex items-center gap-1.5">
                <Avatar name={c.contactName} size={20} /> {c.contactName}
              </span>
              <span className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-ink-3" /> {c.contactEmail}
              </span>
              <span className="flex items-center gap-1.5">
                <Phone className="h-3.5 w-3.5 text-ink-3" /> {c.phone}
              </span>
              <span className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-ink-3" /> Collect from {c.pickup.line1}, {c.pickup.town} → {depot?.name}
              </span>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Shipments (30 days)" value={month.length} hint={`${delivered.length} delivered`} />
        <Stat label="On time" value={delivered.length ? `${Math.round((onTime.length / delivered.length) * 100)}%` : "—"} tone={delivered.length && onTime.length / delivered.length < 0.95 ? "amber" : "mint"} hint="Inside the booked window" />
        <Stat label="Failed attempts" value={attempts.length ? `${((failed.length / attempts.length) * 100).toFixed(1)}%` : "—"} tone={failed.length / Math.max(1, attempts.length) > 0.04 ? "amber" : "mint"} hint={`${failed.length} of ${attempts.length}`} />
        <Stat label="Outstanding" value={gbp(sum(outstanding.map((i) => i.total)), 0)} tone={outstanding.some((i) => invoiceOverdue(i, now)) ? "rose" : "brand"} hint={`${c.paymentTermsDays}-day terms · ${card?.name ?? ""}`} />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card className="overflow-hidden">
          <CardHeader title="Recent shipments" subtitle={`${ships.length} on record`} />
          <Table>
            <thead>
              <tr>
                <Th>Reference</Th>
                <Th>Deliver to</Th>
                <Th>Window</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {recent.map((x) => {
                const stop = s.stops.find((st) => st.id === x.stopId);
                return (
                  <tr key={x.id} className="hover:bg-paper-2">
                    <Td>
                      <Link href={`/console/shipments/${x.id}`} className="font-semibold text-ink hover:text-brand">
                        {x.ref}
                      </Link>
                      <p className="text-[0.7rem] text-ink-3">{x.customerRef}</p>
                    </Td>
                    <Td className="text-ink-2">
                      {stop?.name}
                      <p className="text-[0.7rem] text-ink-3">{stop?.address.town}</p>
                    </Td>
                    <Td className="text-[0.8rem] whitespace-nowrap text-ink-2">{fmtDate(x.window.date, { day: "numeric", month: "short" })}</Td>
                    <Td>
                      <StatusBadge status={x.status} />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
        <div className="space-y-4">
          <Card>
            <CardHeader title="Open exceptions" subtitle={openEx.length ? `${openEx.length} need attention` : "None open"} />
            <ul className="space-y-2 p-4 pt-0">
              {openEx.slice(0, 6).map((x) => (
                <li key={x.id}>
                  <Link href={`/console/exceptions?x=${x.id}`} className="block rounded-lg bg-paper-2 px-3 py-2 hover:text-brand">
                    <span className="flex items-center justify-between gap-2 text-[0.7rem] text-ink-3">
                      {x.ref} · {x.type} <StatusBadge status={x.severity} />
                    </span>
                    <span className="mt-0.5 block text-[0.8rem] font-medium text-ink">{x.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader title="Invoices" />
            <ul className="divide-y divide-line-2 px-4 pb-3">
              {invoices.slice(0, 6).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-[0.8rem]">
                  <span>
                    <span className="block font-semibold text-ink">{i.number}</span>
                    <span className="text-[0.7rem] text-ink-3">{i.issuedAt ? `Issued ${relTime(i.issuedAt)}` : "Draft"}</span>
                  </span>
                  <span className="text-right">
                    <span className="block font-semibold text-ink tabular-nums">{gbp(i.total)}</span>
                    <StatusBadge status={invoiceOverdue(i, now) ? "Overdue" : i.status} />
                  </span>
                </li>
              ))}
              {invoices.length === 0 && <li className="py-2 text-[0.8rem] text-ink-3">No invoices yet.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
