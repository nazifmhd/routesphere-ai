"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Ban, CalendarClock, MapPin, MessageSquare, PenLine, Undo2 } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { canDispute, CUSTOMER_STAGE, MAX_ATTEMPTS, stopLateBy, windowLabel, workingDay } from "@/lib/rules";
import { clockNow, fmtDate, gbp, hhmm } from "@/lib/util";
import { Badge, Button, Card, CardHeader, done, EmptyState, Field, Input, Modal, StatusBadge, Tabs, Textarea, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { EtaChip, PodSummary, StageTracker, Timeline } from "@/components/bits";
import { RouteMap } from "@/components/route-map";
import { Assistant, AssistantPanel } from "@/components/assistant";

export default function ShipmentDetail() {
  return (
    <Guard perm="shipments.view" what="shipments">
      <Detail />
    </Guard>
  );
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const s = useStore();
  const me = useMe()!;
  useNow(20_000);
  const [internal, setInternal] = useState(true);
  const [modal, setModal] = useState<null | "address" | "rebook" | "cancel" | "return" | "notify" | "dispute">(null);
  const sh = s.shipments.find((x) => x.id === id);
  if (!sh) return <EmptyState title="Shipment not found" action={<Link href="/console/shipments" className="text-brand">Back to shipments</Link>} />;
  const st = s.stops.find((x) => x.id === sh.stopId)!;
  const customer = s.customers.find((c) => c.id === sh.customerId)!;
  const depot = s.depots.find((d) => d.id === sh.depotId)!;
  const route = s.routes.find((r) => r.id === sh.routeId);
  const rs = route?.stops.find((x) => x.shipmentId === sh.id && x.status !== "Removed");
  const pods = s.pods.filter((p) => p.shipmentId === sh.id).sort((a, b) => b.at.localeCompare(a.at));
  const exceptions = s.exceptions.filter((x) => x.shipmentIds.includes(sh.id));
  const events = s.events.filter((e) => e.shipmentId === sh.id);
  const delivered = pods.find((p) => p.outcome === "Delivered");
  const editable = can(me, "shipments.edit");

  return (
    <div className="space-y-4">
      <Link href="/console/shipments" className="inline-flex items-center gap-1 text-[0.8rem] font-semibold text-ink-3 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> Shipments
      </Link>
      <div className="animate-rise flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[0.72rem] font-bold tracking-[0.14em] text-brand uppercase">{customer.name}</p>
          <h1 className="font-display mt-1 flex flex-wrap items-center gap-2.5 text-[1.7rem] font-extrabold text-ink">
            {sh.ref} <StatusBadge status={sh.status} />
            {sh.attempts > 0 && <Badge tone={sh.attempts >= MAX_ATTEMPTS ? "rose" : "amber"}>Attempt {sh.attempts} of {MAX_ATTEMPTS}</Badge>}
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            {CUSTOMER_STAGE[sh.status].label} · {sh.service} · {fmtDate(sh.window.date, { weekday: "short", day: "numeric", month: "short" })} {windowLabel(sh.window)} · ref {sh.customerRef || "—"}
          </p>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            {can(me, "notifications.send") && (
              <Button variant="secondary" size="sm" icon={<MessageSquare className="h-3.5 w-3.5" />} onClick={() => setModal("notify")}>
                Message recipient
              </Button>
            )}
            {["Booked", "Received", "Sorted", "Planned", "Failed attempt"].includes(sh.status) && (
              <Button variant="secondary" size="sm" icon={<MapPin className="h-3.5 w-3.5" />} onClick={() => setModal("address")}>
                Update address
              </Button>
            )}
            {sh.status === "Failed attempt" && (
              <>
                <Button size="sm" icon={<CalendarClock className="h-3.5 w-3.5" />} onClick={() => setModal("rebook")} disabled={sh.attempts >= MAX_ATTEMPTS}>
                  Rebook
                </Button>
                <Button variant="secondary" size="sm" icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => setModal("return")}>
                  Return to sender
                </Button>
              </>
            )}
            {delivered && !delivered.dispute && !canDispute(delivered, clockNow()) && (
              <Button variant="secondary" size="sm" icon={<PenLine className="h-3.5 w-3.5" />} onClick={() => setModal("dispute")}>
                Log a dispute
              </Button>
            )}
            {can(me, "shipments.cancel") && ["Booked", "Received", "Sorted"].includes(sh.status) && (
              <Button variant="danger" size="sm" icon={<Ban className="h-3.5 w-3.5" />} onClick={() => setModal("cancel")}>
                Cancel
              </Button>
            )}
          </div>
        )}
      </div>

      <Card className="px-5 py-4">
        <StageTracker status={sh.status} />
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0 space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Delivery" subtitle={`${st.name} · ${st.contact}`} />
              <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 px-5 py-4 text-[0.82rem]">
                <dt className="text-ink-3">Address</dt>
                <dd className="text-ink">
                  {st.address.line1}, {st.address.town} {st.address.postcode}
                </dd>
                <dt className="text-ink-3">Zone</dt>
                <dd className="text-ink-2">
                  {st.address.zone} · from {depot.name}
                </dd>
                <dt className="text-ink-3">Phone</dt>
                <dd className="text-ink-2">{st.phone || "—"}</dd>
                <dt className="text-ink-3">Access</dt>
                <dd className="text-ink-2">{st.accessNotes || "—"}</dd>
                <dt className="text-ink-3">Instructions</dt>
                <dd className="text-ink-2">{sh.instructions || "—"}</dd>
                {route && (
                  <>
                    <dt className="text-ink-3">Route</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      <Link href={`/console/routes/${route.id}`} className="font-semibold text-brand hover:underline">
                        {route.ref}
                      </Link>
                      <span className="text-ink-3">
                        {s.vehicles.find((v) => v.id === route.vehicleId)?.fleetNo} · stop {rs?.seq}
                      </span>
                      {rs && (rs.status === "Pending" || rs.status === "Arrived") && <EtaChip eta={rs.eta} buffer={s.settings.etaBufferMin} late={stopLateBy(s, rs) > 0} />}
                    </dd>
                  </>
                )}
                {sh.lane && (
                  <>
                    <dt className="text-ink-3">Lane</dt>
                    <dd className="text-ink-2">{sh.lane}</dd>
                  </>
                )}
              </dl>
            </Card>
            <Card>
              <CardHeader title="Consignment" subtitle={`${sh.items.length} line${sh.items.length === 1 ? "" : "s"} · ${sh.weightKg} kg · ${sh.volumeM3} m³`} />
              <ul className="divide-y divide-line-2 px-5 py-2 text-[0.82rem]">
                {sh.items.map((it) => (
                  <li key={it.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block truncate text-ink">
                        {it.qty} × {it.description} {it.fragile && <Badge tone="amber">Fragile</Badge>}
                      </span>
                      <span className="font-mono text-[0.7rem] text-ink-3">{it.barcode}</span>
                    </span>
                    <span className="shrink-0 text-ink-3 tabular">{it.weightKg} kg</span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between border-t border-line-2 px-5 py-3 text-[0.82rem]">
                <span className="text-ink-3">Charge (rate card, ex VAT & fuel)</span>
                <span className="font-bold text-ink tabular">{gbp(sh.charge)}</span>
              </div>
            </Card>
          </div>

          {pods.length > 0 && (
            <Card>
              <CardHeader title="Proof of delivery" subtitle={`${pods.length} attempt${pods.length === 1 ? "" : "s"} recorded`} />
              <div className="space-y-4 px-5 py-4">
                {pods.map((p) => (
                  <PodSummary key={p.id} pod={p} />
                ))}
              </div>
            </Card>
          )}

          <Card>
            <div className="flex items-center justify-between border-b border-line-2 px-5 py-3">
              <p className="text-[0.95rem] font-bold text-ink">Tracking history</p>
              <Tabs value={internal ? "all" : "customer"} onChange={(v) => setInternal(v === "all")} items={[{ value: "all", label: "All events" }, { value: "customer", label: "Customer view" }]} />
            </div>
            <div className="px-6 py-4">
              <Timeline events={events} showInternal={internal} />
            </div>
          </Card>

          {exceptions.length > 0 && (
            <Card>
              <CardHeader title="Exceptions" />
              <ul className="divide-y divide-line-2">
                {exceptions.map((x) => (
                  <li key={x.id}>
                    <Link href={`/console/exceptions?x=${x.id}`} className="flex items-center justify-between gap-2 px-5 py-2.5 hover:bg-paper-2">
                      <span className="text-[0.82rem] text-ink">
                        {x.ref} · {x.title}
                      </span>
                      <StatusBadge status={x.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <RouteMap className="h-72" routeIds={route ? [route.id] : []} selectedId={route?.id ?? null} points={[{ id: sh.id, lat: st.address.lat, lng: st.address.lng, color: "#fb923c", label: st.address.town }]} focus={[depot, st.address]} showLegend={false} />
          <AssistantPanel className="h-[520px]">
            <Assistant agent="tracking" opts={{ shipmentId: sh.id, subject: sh.id }} compactIntro title="Tracking assistant" subtitle={`Answers about ${sh.ref} from its history`} starters={["Where is this delivery?", "Why did the attempt fail?", "Who signed for it?"]} resetKey={sh.id} />
          </AssistantPanel>
        </div>
      </div>

      <ActionModals modal={modal} onClose={() => setModal(null)} shipmentId={sh.id} />
    </div>
  );
}

function ActionModals({ modal, onClose, shipmentId }: { modal: null | "address" | "rebook" | "cancel" | "return" | "notify" | "dispute"; onClose: () => void; shipmentId: string }) {
  const s = useStore();
  const sh = s.shipments.find((x) => x.id === shipmentId)!;
  const st = s.stops.find((x) => x.id === sh.stopId)!;
  const [addr, setAddr] = useState({ line1: st.address.line1, town: st.address.town, postcode: st.address.postcode, accessNotes: st.accessNotes });
  const [date, setDate] = useState(workingDay(clockNow(), 1));
  const [from, setFrom] = useState(hhmm(sh.window.from));
  const [to, setTo] = useState(hhmm(sh.window.to));
  const [text, setText] = useState("");
  const [subject, setSubject] = useState(`Your delivery ${sh.ref}`);
  const toMin = (v: string) => Number(v.split(":")[0]) * 60 + Number(v.split(":")[1] || 0);
  const run = (fn: () => void, msg: string) => {
    if (done(attempt(fn), msg)) onClose();
  };
  const footer = (label: string, fn: () => void, msg: string, danger = false) => (
    <>
      <Button variant="secondary" onClick={onClose}>
        Close
      </Button>
      <Button variant={danger ? "danger" : "primary"} onClick={() => run(fn, msg)}>
        {label}
      </Button>
    </>
  );
  return (
    <>
      <Modal open={modal === "address"} onClose={onClose} title="Update delivery address" description="Allowed until the shipment is loaded. The stop is re-geocoded and its route ETAs recalculated." footer={footer("Save address", () => s.updateAddress(sh.id, addr), "Address updated")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Address">{(id) => <Input id={id} value={addr.line1} onChange={(e) => setAddr({ ...addr, line1: e.target.value })} />}</Field>
          <Field label="Town">{(id) => <Input id={id} value={addr.town} onChange={(e) => setAddr({ ...addr, town: e.target.value })} />}</Field>
          <Field label="Postcode">{(id) => <Input id={id} value={addr.postcode} onChange={(e) => setAddr({ ...addr, postcode: e.target.value.toUpperCase() })} />}</Field>
          <Field label="Access notes">{(id) => <Input id={id} value={addr.accessNotes} onChange={(e) => setAddr({ ...addr, accessNotes: e.target.value })} />}</Field>
        </div>
      </Modal>
      <Modal open={modal === "rebook"} onClose={onClose} title={`Rebook ${sh.ref}`} description={`This will be attempt ${sh.attempts + 1} of ${MAX_ATTEMPTS}. The recipient is told the new date by text.`} footer={footer("Rebook", () => s.rebookShipment(sh.id, { date, from: toMin(from), to: toMin(to) }, text), "Delivery rebooked")}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="From">{(id) => <Input id={id} type="time" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="time" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
        </div>
        <div className="mt-3">
          <Field label="Note for the driver">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="Recipient confirmed they'll be in after 2pm" />}</Field>
        </div>
      </Modal>
      <Modal open={modal === "return"} onClose={onClose} title={`Return ${sh.ref} to sender`} size="sm" footer={footer("Return to sender", () => s.returnToSender(sh.id, text || "Returned after failed delivery"), "Shipment returned", true)}>
        <Field label="Reason">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="Recipient refused / two failed attempts" />}</Field>
      </Modal>
      <Modal open={modal === "cancel"} onClose={onClose} title={`Cancel ${sh.ref}?`} size="sm" footer={footer("Cancel shipment", () => s.cancelShipment(sh.id, text || "Cancelled at customer request"), "Shipment cancelled", true)}>
        <Field label="Reason">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="Customer request" />}</Field>
      </Modal>
      <Modal open={modal === "notify"} onClose={onClose} title="Message the recipient" description={`Sent by text to ${st.phone || "the recipient"}. Logged in Notifications.`} footer={footer("Send", () => s.sendNotification(sh.id, "SMS", subject, text), "Message sent")}>
        <div className="space-y-3">
          <Field label="Subject">{(id) => <Input id={id} value={subject} onChange={(e) => setSubject(e.target.value)} />}</Field>
          <Field label="Message">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder={`Hi ${st.contact.split(" ")[0]}, …`} />}</Field>
        </div>
      </Modal>
      <Modal open={modal === "dispute"} onClose={onClose} title="Log a proof-of-delivery dispute" description="Opens a dispute exception with the POD evidence attached." footer={footer("Log dispute", () => s.raiseDispute(sh.id, text), "Dispute logged")}>
        <Field label="What does the customer say?">{(id) => <Textarea id={id} value={text} onChange={(e) => setText(e.target.value)} placeholder="Recipient says the parcel wasn't received" />}</Field>
      </Modal>
    </>
  );
}
