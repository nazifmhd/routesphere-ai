"use client";

import { useState } from "react";
import { CheckCircle2, FilePlus2, Pencil, Receipt, Send } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { invoiceOverdue } from "@/lib/rules";
import { fmtDate, gbp, sum } from "@/lib/util";
import type { Invoice, RateCard, ServiceLevel } from "@/lib/types";
import { Avatar, Button, Card, CardHeader, done, Drawer, EmptyState, Field, Input, Modal, PageHeader, Select, Stat, StatusBadge, Table, Tabs, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function Billing() {
  return (
    <Guard perm="billing.view" what="billing">
      <BillingView />
    </Guard>
  );
}

const SERVICES: ServiceLevel[] = ["Same day", "Timed", "Next day", "Economy"];

function BillingView() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const [tab, setTab] = useState<"invoices" | "rates">("invoices");
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [draftFor, setDraftFor] = useState("");
  const manage = can(me, "billing.manage");
  const statusOf = (i: Invoice) => (invoiceOverdue(i, now) ? "Overdue" : i.status);
  const invoices = s.invoices.filter((i) => !status || statusOf(i) === status).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const outstanding = s.invoices.filter((i) => i.status === "Issued" || i.status === "Overdue");
  const overdue = s.invoices.filter((i) => statusOf(i) === "Overdue");
  const unbilled = s.shipments.filter((x) => x.status === "Delivered" && !x.invoiceId);
  const unbilledBy = s.customers
    .map((c) => ({ c, list: unbilled.filter((x) => x.customerId === c.id) }))
    .filter((x) => x.list.length)
    .sort((a, b) => sum(b.list.map((x) => x.charge)) - sum(a.list.map((x) => x.charge)));
  const current = s.invoices.find((i) => i.id === open) ?? null;

  return (
    <>
      <PageHeader
        eyebrow="Billing"
        title="Billing & rates"
        description="Invoices are built from delivered consignments at each customer's rate card, with fuel surcharge and VAT."
        actions={
          manage && (
            <div className="flex gap-2">
              <Select value={draftFor} onChange={(e) => setDraftFor(e.target.value)} className="w-56" aria-label="Customer to invoice">
                <option value="">Choose a customer…</option>
                {unbilledBy.map(({ c, list }) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {list.length} delivered
                  </option>
                ))}
              </Select>
              <Button
                icon={<FilePlus2 className="h-4 w-4" />}
                disabled={!draftFor}
                onClick={() => {
                  const r = attempt(() => s.createDraftInvoice(draftFor));
                  if (done(r, "Draft invoice created")) {
                    setDraftFor("");
                    setOpen(r.value);
                  }
                }}
              >
                Draft invoice
              </Button>
            </div>
          )
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Outstanding" value={gbp(sum(outstanding.map((i) => i.total)), 0)} hint={`${outstanding.length} issued invoices`} icon={<Receipt className="h-4 w-4" />} />
        <Stat label="Overdue" value={gbp(sum(overdue.map((i) => i.total)), 0)} hint={`${overdue.length} past terms`} tone={overdue.length ? "rose" : "mint"} />
        <Stat label="Delivered, not yet invoiced" value={gbp(sum(unbilled.map((x) => x.charge)), 0)} hint={`${unbilled.length} consignments`} tone="accent" />
        <Stat label="Paid (all time)" value={gbp(sum(s.invoices.filter((i) => i.status === "Paid").map((i) => i.total)), 0)} tone="mint" />
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={tab} onChange={setTab} items={[{ value: "invoices", label: "Invoices", count: s.invoices.length }, { value: "rates", label: "Rate cards", count: s.rateCards.length }]} />
        {tab === "invoices" && (
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40" aria-label="Status">
            <option value="">All statuses</option>
            {["Draft", "Issued", "Overdue", "Paid"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </Select>
        )}
      </div>

      {tab === "invoices" ? (
        <Card className="overflow-hidden">
          {invoices.length === 0 ? (
            <EmptyState icon={<Receipt className="h-5 w-5" />} title="No invoices" body="No invoices match this filter." />
          ) : (
            <Table>
              <thead>
                <tr>
                  <Th>Invoice</Th>
                  <Th>Customer</Th>
                  <Th>Period</Th>
                  <Th className="text-right">Consignments</Th>
                  <Th className="text-right">Total</Th>
                  <Th>Due</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => {
                  const c = s.customers.find((x) => x.id === i.customerId);
                  return (
                    <tr key={i.id} onClick={() => setOpen(i.id)} className="cursor-pointer hover:bg-paper-2">
                      <Td className="font-semibold text-ink">{i.number}</Td>
                      <Td>
                        <span className="flex items-center gap-2">
                          <Avatar name={c?.name ?? "?"} hue={c?.hue} size={24} />
                          {c?.name}
                        </span>
                      </Td>
                      <Td className="text-ink-2">
                        {fmtDate(i.periodFrom, { day: "numeric", month: "short" })} – {fmtDate(i.periodTo, { day: "numeric", month: "short" })}
                      </Td>
                      <Td className="text-right tabular-nums">{i.lines.length}</Td>
                      <Td className="text-right font-semibold tabular-nums">{gbp(i.total)}</Td>
                      <Td className="text-ink-2">{i.dueDate ? fmtDate(i.dueDate) : "—"}</Td>
                      <Td>
                        <StatusBadge status={statusOf(i)} />
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {s.rateCards.map((r) => (
            <RateCardView key={r.id} card={r} />
          ))}
        </div>
      )}

      <Drawer open={!!current} onClose={() => setOpen(null)} title={current?.number ?? ""} width="max-w-xl">
        {current && <InvoiceView inv={current} status={statusOf(current)} />}
      </Drawer>
    </>
  );
}

function InvoiceView({ inv, status }: { inv: Invoice; status: string }) {
  const s = useStore();
  const me = useMe()!;
  const c = s.customers.find((x) => x.id === inv.customerId)!;
  const manage = can(me, "billing.manage");
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-ink">{c.name}</p>
          <p className="text-[0.78rem] text-ink-3">
            {c.account} · {c.paymentTermsDays}-day terms · {c.contactEmail}
          </p>
        </div>
        <StatusBadge status={status} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-[0.78rem]">
        <Meta label="Period" value={`${fmtDate(inv.periodFrom, { day: "numeric", month: "short" })} – ${fmtDate(inv.periodTo, { day: "numeric", month: "short" })}`} />
        <Meta label="Issued" value={inv.issuedAt ? fmtDate(inv.issuedAt) : "Not yet"} />
        <Meta label={inv.paidAt ? "Paid" : "Due"} value={inv.paidAt ? fmtDate(inv.paidAt) : inv.dueDate ? fmtDate(inv.dueDate) : "On issue"} />
      </div>
      <div className="overflow-hidden rounded-xl border border-line">
        <div className="scroll-thin max-h-72 overflow-y-auto">
          <Table>
            <thead>
              <tr>
                <Th>Consignment</Th>
                <Th>Service</Th>
                <Th className="text-right">Charge</Th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.shipmentId}>
                  <Td className="font-medium text-ink">{l.ref}</Td>
                  <Td className="text-ink-2">{l.description}</Td>
                  <Td className="text-right tabular-nums">{gbp(l.amount)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </div>
      <dl className="ml-auto w-64 space-y-1 text-[0.84rem]">
        <Row label="Subtotal" value={gbp(inv.subtotal)} />
        <Row label="Fuel surcharge" value={gbp(inv.fuel)} />
        <Row label={`VAT (${s.settings.vatPct}%)`} value={gbp(inv.vat)} />
        <div className="border-t border-line pt-1">
          <Row label="Total" value={gbp(inv.total)} strong />
        </div>
      </dl>
      {manage && (
        <div className="flex justify-end gap-2">
          {inv.status === "Draft" && (
            <Button icon={<Send className="h-4 w-4" />} onClick={() => done(attempt(() => s.issueInvoice(inv.id)), `${inv.number} issued and emailed to ${c.contactName}`)}>
              Issue invoice
            </Button>
          )}
          {(inv.status === "Issued" || inv.status === "Overdue") && (
            <Button variant="secondary" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => done(attempt(() => s.markInvoicePaid(inv.id)), `${inv.number} marked paid`)}>
              Mark paid
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function RateCardView({ card }: { card: RateCard }) {
  const s = useStore();
  const me = useMe()!;
  const [edit, setEdit] = useState(false);
  const [form, setForm] = useState({ base: card.base, perKg: card.perKg, fuel: card.fuelSurchargePct, discount: card.discountPct });
  const users = s.customers.filter((c) => c.rateCardId === card.id);
  return (
    <Card>
      <CardHeader
        title={card.name}
        subtitle={`${users.length} customer${users.length === 1 ? "" : "s"}: ${users.map((c) => c.name).join(", ") || "none"}`}
        action={
          can(me, "rates.manage") && (
            <Button
              size="sm"
              variant="ghost"
              icon={<Pencil className="h-3.5 w-3.5" />}
              onClick={() => {
                setForm({ base: card.base, perKg: card.perKg, fuel: card.fuelSurchargePct, discount: card.discountPct });
                setEdit(true);
              }}
            >
              Edit
            </Button>
          )
        }
      />
      <div className="grid gap-4 p-5 pt-0 sm:grid-cols-2">
        <div>
          <p className="mb-1.5 text-[0.7rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Base per consignment</p>
          <dl className="space-y-1 text-[0.82rem]">
            {SERVICES.map((sv) => (
              <Row key={sv} label={sv} value={gbp(card.base[sv])} />
            ))}
          </dl>
        </div>
        <div>
          <p className="mb-1.5 text-[0.7rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Weight & distance</p>
          <dl className="space-y-1 text-[0.82rem]">
            <Row label={`Per kg over ${card.includedKg} kg`} value={gbp(card.perKg)} />
            {card.distanceBands.map((b) => (
              <Row key={b.upToKm} label={`Up to ${Math.round(b.upToKm * 0.621)} mi`} value={b.charge ? `+${gbp(b.charge)}` : "Included"} />
            ))}
            <Row label="Fuel surcharge" value={`${card.fuelSurchargePct}%`} />
            <Row label="Account discount" value={`${card.discountPct}%`} />
          </dl>
        </div>
      </div>
      <Modal
        open={edit}
        onClose={() => setEdit(false)}
        title={`Edit ${card.name}`}
        description="Changes apply to new bookings. Existing consignments keep the price they were booked at."
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (done(attempt(() => s.updateRateCard(card.id, { base: form.base, perKg: form.perKg, fuelSurchargePct: form.fuel, discountPct: form.discount })), "Rate card updated")) setEdit(false);
              }}
            >
              Save rates
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {SERVICES.map((sv) => (
            <Field key={sv} label={`${sv} base (£)`}>
              {(id) => <Input id={id} type="number" step="0.05" value={form.base[sv]} onChange={(e) => setForm({ ...form, base: { ...form.base, [sv]: Number(e.target.value) } })} />}
            </Field>
          ))}
          <Field label="Per kg (£)">{(id) => <Input id={id} type="number" step="0.01" value={form.perKg} onChange={(e) => setForm({ ...form, perKg: Number(e.target.value) })} />}</Field>
          <Field label="Fuel surcharge (%)" hint="0–25%">
            {(id) => <Input id={id} type="number" step="0.5" value={form.fuel} onChange={(e) => setForm({ ...form, fuel: Number(e.target.value) })} />}
          </Field>
          <Field label="Account discount (%)" hint="Up to 30% without finance sign-off">
            {(id) => <Input id={id} type="number" step="0.5" value={form.discount} onChange={(e) => setForm({ ...form, discount: Number(e.target.value) })} />}
          </Field>
        </div>
      </Modal>
    </Card>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-paper-2 px-2.5 py-2">
      <p className="text-[0.66rem] font-bold tracking-[0.1em] text-ink-3 uppercase">{label}</p>
      <p className="mt-0.5 font-semibold text-ink">{value}</p>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className={strong ? "font-semibold text-ink" : "text-ink-2"}>{label}</dt>
      <dd className={strong ? "font-bold text-ink tabular-nums" : "text-ink tabular-nums"}>{value}</dd>
    </div>
  );
}
