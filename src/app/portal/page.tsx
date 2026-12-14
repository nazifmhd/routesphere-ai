"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ExternalLink, FileUp, PackagePlus, Receipt, Search, ShieldAlert, Truck } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { ROLE_HOME } from "@/lib/rbac";
import { canDispute, CUSTOMER_STAGE, invoiceOverdue, windowLabel } from "@/lib/rules";
import { fmtDate, gbp, relTime } from "@/lib/util";
import type { Shipment } from "@/lib/types";
import { Button, Card, CardHeader, cx, done, EmptyState, Modal, StatusBadge, Table, Tabs, Td, Textarea, Th, useNow } from "@/components/ui";
import { AccountSwitcher } from "@/components/console-shell";
import { Logo } from "@/components/providers";
import { Assistant } from "@/components/assistant";
import { BatchImport, BookingForm } from "@/components/booking";
import { ShipmentTracking } from "@/components/tracking";

type Tab = "track" | "book" | "invoices";

export default function Portal() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!me) router.replace("/");
    else if (me.role !== "customer") router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  if (!me || me.role !== "customer") return null;
  return (
    <Suspense>
      <PortalView />
    </Suspense>
  );
}

function PortalView() {
  const s = useStore();
  const me = useMe()!;
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("tab") as Tab) || "track";
  const setTab = (t: Tab) => router.replace(`/portal?tab=${t}`);
  const customer = s.customers.find((c) => c.id === me.customerId)!;
  const mine = s.shipments.filter((x) => x.customerId === customer.id);
  const active = mine.filter((x) => !["Delivered", "Returned", "Cancelled"].includes(x.status));

  return (
    <div className="theme-light min-h-dvh">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
          <Logo />
          <span className="hidden h-6 w-px bg-line sm:block" />
          <span className="hidden text-[0.84rem] font-semibold text-ink-2 sm:block">{customer.name}</span>
          <div className="ml-auto">
            <AccountSwitcher light />
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[0.74rem] font-bold tracking-[0.12em] text-brand uppercase">Customer portal</p>
            <h1 className="font-display text-[1.7rem] font-extrabold text-ink">Hello, {me.name.split(" ")[0]}</h1>
            <p className="text-[0.86rem] text-ink-2">
              {active.length} shipments in progress · account {customer.account}
            </p>
          </div>
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: "track", label: "Track", count: active.length },
              { value: "book", label: "Book" },
              { value: "invoices", label: "Invoices" },
            ]}
          />
        </div>
        {tab === "track" && <Track mine={mine} />}
        {tab === "book" && <Book customerId={customer.id} onDone={() => setTab("track")} />}
        {tab === "invoices" && <Invoices customerId={customer.id} />}
      </div>
    </div>
  );
}

function Track({ mine }: { mine: Shipment[] }) {
  const s = useStore();
  const now = useNow(15_000);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"active" | "all">("active");
  const list = mine
    .filter((x) => (filter === "active" ? !["Delivered", "Returned", "Cancelled"].includes(x.status) || x.window.date >= new Date(now.getTime() - 2 * 86_400_000).toISOString().slice(0, 10) : true))
    .filter((x) => !q.trim() || `${x.ref} ${x.customerRef} ${s.stops.find((st) => st.id === x.stopId)?.address.postcode ?? ""} ${s.stops.find((st) => st.id === x.stopId)?.name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.window.date.localeCompare(a.window.date) || a.window.from - b.window.from)
    .slice(0, 120);
  const [sel, setSel] = useState<string | null>(null);
  const current = list.find((x) => x.id === sel) ?? list[0] ?? null;
  const [dispute, setDispute] = useState(false);
  const [reason, setReason] = useState("");
  const pod = current ? s.pods.filter((p) => p.shipmentId === current.id && p.outcome === "Delivered").sort((a, b) => b.at.localeCompare(a.at))[0] : undefined;
  const disputeBlock = pod ? canDispute(pod, now) : "No proof of delivery yet";

  return (
    <div className="grid gap-5 lg:grid-cols-[21rem_minmax(0,1fr)] xl:grid-cols-[19rem_minmax(0,1fr)_21rem]">
      <Card className="overflow-hidden">
        <div className="space-y-2 border-b border-line-2 p-3">
          <label className="flex h-10 items-center gap-2 rounded-lg border border-line bg-field px-3">
            <Search className="h-4 w-4 text-ink-3" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Reference, order no. or postcode" className="flex-1 bg-transparent text-[0.86rem] text-ink outline-none placeholder:text-ink-3" aria-label="Search shipments" />
          </label>
          <Tabs value={filter} onChange={setFilter} items={[{ value: "active", label: "Recent" }, { value: "all", label: "All" }]} />
        </div>
        {list.length === 0 ? (
          <EmptyState icon={<Truck className="h-5 w-5" />} title="No shipments" body="Nothing matches that search." />
        ) : (
          <ul className="scroll-thin max-h-[68vh] divide-y divide-line-2 overflow-y-auto">
            {list.map((x) => {
              const st = s.stops.find((y) => y.id === x.stopId);
              return (
                <li key={x.id}>
                  <button onClick={() => setSel(x.id)} className={cx("block w-full px-4 py-3 text-left transition hover:bg-paper", current?.id === x.id && "bg-brand-tint")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[0.84rem] font-semibold text-ink">{x.ref}</span>
                      <StatusBadge status={CUSTOMER_STAGE[x.status].label === "At our depot" ? "At depot" : x.status} />
                    </span>
                    <span className="mt-0.5 block truncate text-[0.76rem] text-ink-2">
                      {st?.name} · {st?.address.town}
                    </span>
                    <span className="block text-[0.7rem] text-ink-3">
                      {x.customerRef} · {fmtDate(x.window.date, { day: "numeric", month: "short" })} {windowLabel(x.window)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {current ? (
        <Card className="p-5">
          <ShipmentTracking sh={current} />
          <div className="mt-5 flex flex-wrap gap-2 border-t border-line-2 pt-4">
            <Link href={`/track/${current.ref}`} target="_blank" className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-[0.8rem] font-semibold text-ink-2 hover:text-ink">
              <ExternalLink className="h-3.5 w-3.5" /> Recipient tracking page
            </Link>
            {pod && !disputeBlock && (
              <Button variant="secondary" size="sm" icon={<ShieldAlert className="h-3.5 w-3.5" />} onClick={() => setDispute(true)}>
                Dispute this delivery
              </Button>
            )}
            {pod?.dispute && <span className="self-center text-[0.78rem] text-ink-3">Dispute {pod.dispute.status.toLowerCase()} · raised {relTime(pod.dispute.raisedAt)}</span>}
          </div>
        </Card>
      ) : (
        <Card>
          <EmptyState title="Select a shipment" />
        </Card>
      )}

      <div className="lg:col-span-2 xl:col-span-1">
        <Assistant agent="tracking" opts={current ? { shipmentId: current.id, subject: current.ref } : {}} resetKey={current?.id} title="Tracking Assistant" subtitle="Ask about any of your shipments" className="xl:sticky xl:top-4" />
      </div>

      <Modal
        open={dispute}
        onClose={() => setDispute(false)}
        title={`Dispute ${current?.ref ?? ""}`}
        description="Our customer service team reviews the signature, photo and delivery location and replies within one working day."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDispute(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (current && done(attempt(() => s.raiseDispute(current.id, reason)), "Dispute raised — we'll be in touch")) {
                  setReason("");
                  setDispute(false);
                }
              }}
            >
              Raise dispute
            </Button>
          </>
        }
      >
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={4} placeholder="The recipient says nothing was delivered and doesn't know the person who signed." aria-label="What went wrong" />
      </Modal>
    </div>
  );
}

function Book({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const [mode, setMode] = useState<"single" | "batch">("batch");
  return (
    <div className="space-y-4">
      <Tabs
        value={mode}
        onChange={setMode}
        items={[
          { value: "batch", label: <span className="flex items-center gap-1.5"><FileUp className="h-4 w-4" /> Upload a batch</span> },
          { value: "single", label: <span className="flex items-center gap-1.5"><PackagePlus className="h-4 w-4" /> Single shipment</span> },
        ]}
      />
      {mode === "batch" ? <BatchImport customerId={customerId} onDone={onDone} /> : <BookingForm customerId={customerId} source="Portal" onDone={onDone} />}
    </div>
  );
}

function Invoices({ customerId }: { customerId: string }) {
  const s = useStore();
  const now = useNow(60_000);
  const list = s.invoices.filter((i) => i.customerId === customerId && i.status !== "Draft").sort((a, b) => (b.issuedAt ?? "").localeCompare(a.issuedAt ?? ""));
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Invoices" subtitle="Built from delivered consignments at your agreed rates" icon={<Receipt className="h-4 w-4" />} />
      {list.length === 0 ? (
        <EmptyState title="No invoices yet" />
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Invoice</Th>
              <Th>Issued</Th>
              <Th className="text-right">Consignments</Th>
              <Th className="text-right">Total</Th>
              <Th>Due</Th>
              <Th>Status</Th>
            </tr>
          </thead>
          <tbody>
            {list.map((i) => (
              <tr key={i.id}>
                <Td className="font-semibold text-ink">{i.number}</Td>
                <Td>{fmtDate(i.issuedAt)}</Td>
                <Td className="text-right tabular-nums">{i.lines.length}</Td>
                <Td className="text-right font-semibold tabular-nums">{gbp(i.total)}</Td>
                <Td>{fmtDate(i.dueDate)}</Td>
                <Td>
                  <StatusBadge status={invoiceOverdue(i, now) ? "Overdue" : i.status} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );
}
