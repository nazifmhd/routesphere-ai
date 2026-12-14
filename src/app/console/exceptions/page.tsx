"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ArrowRight, CalendarClock, CheckCircle2, Clock, MessageSquarePlus, ShieldAlert } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { isOverdue, MAX_ATTEMPTS, workingDay } from "@/lib/rules";
import { clockNow, fmtDateTime, relTime } from "@/lib/util";
import type { ExceptionCase, ExceptionType } from "@/lib/types";
import { Avatar, Badge, Button, Card, cx, done, EmptyState, Field, PageHeader, Select, StatusBadge, Tabs, Textarea, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";
import { PodSummary } from "@/components/bits";

export default function Exceptions() {
  return (
    <Guard perm="exceptions.view" what="exceptions">
      <Suspense>
        <Queue />
      </Suspense>
    </Guard>
  );
}

const TYPES: ExceptionType[] = ["Late risk", "Late delivery", "Failed delivery", "Damaged", "Missing", "Capacity", "Vehicle issue", "Dispute"];

function Queue() {
  const s = useStore();
  const params = useSearchParams();
  const now = useNow(30_000);
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const [type, setType] = useState<string>(params.get("type") ?? "");
  const [sel, setSel] = useState<string | null>(params.get("x"));
  const list = s.exceptions
    .filter((x) => (status === "open" ? x.status !== "Resolved" : x.status === "Resolved") && (!type || x.type === type))
    .sort((a, b) => (status === "open" ? Number(isOverdue(b, now)) - Number(isOverdue(a, now)) || ["High", "Medium", "Low"].indexOf(a.severity) - ["High", "Medium", "Low"].indexOf(b.severity) || a.slaDue.localeCompare(b.slaDue) : (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? "")));
  useEffect(() => {
    if (!sel && list[0]) setSel(list[0].id);
  }, [sel, list]);
  const current = s.exceptions.find((x) => x.id === sel) ?? null;
  const open = s.exceptions.filter((x) => x.status !== "Resolved");

  return (
    <>
      <PageHeader eyebrow="Exceptions" title="Exception management" description="Late risks, failed deliveries, damage, capacity and disputes — each with an owner and an SLA by severity." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={setStatus} items={[{ value: "open", label: "Open", count: open.length }, { value: "resolved", label: "Resolved", count: s.exceptions.length - open.length }]} />
        <Select value={type} onChange={(e) => setType(e.target.value)} className="w-48" aria-label="Type">
          <option value="">All types</option>
          {TYPES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
        <span className="ml-auto text-[0.78rem] text-ink-3">
          SLA: High {s.settings.exceptionSla.High} h · Medium {s.settings.exceptionSla.Medium} h · Low {s.settings.exceptionSla.Low} h
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
        <Card className="overflow-hidden">
          {list.length === 0 ? (
            <EmptyState icon={<CheckCircle2 className="h-5 w-5" />} title="Nothing here" body="No exceptions match these filters." />
          ) : (
            <ul className="scroll-thin max-h-[70vh] divide-y divide-line-2 overflow-y-auto">
              {list.map((x) => (
                <li key={x.id}>
                  <button onClick={() => setSel(x.id)} className={cx("block w-full px-4 py-3 text-left transition hover:bg-paper-2", sel === x.id && "bg-brand-tint")}>
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-[0.72rem] font-bold text-ink-3">
                        {x.ref} · {x.type}
                      </span>
                      <StatusBadge status={x.severity} />
                    </span>
                    <span className="mt-0.5 block text-[0.84rem] font-semibold text-ink">{x.title}</span>
                    <span className="mt-1 flex items-center justify-between text-[0.7rem]">
                      <span className="text-ink-3">{s.users.find((u) => u.id === x.ownerId)?.name ?? "Unassigned"}</span>
                      {x.status === "Resolved" ? <span className="text-mint">Resolved {relTime(x.resolvedAt!)}</span> : <span className={cx(isOverdue(x, now) ? "font-semibold text-rose" : "text-ink-3")}>{isOverdue(x, now) ? `SLA passed ${relTime(x.slaDue)}` : `Due ${relTime(x.slaDue)}`}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {current ? <CaseView x={current} /> : <Card><EmptyState title="Select an exception" /></Card>}
      </div>
    </>
  );
}

function CaseView({ x }: { x: ExceptionCase }) {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(30_000);
  const [note, setNote] = useState("");
  const [resolution, setResolution] = useState("");
  const manage = can(me, "exceptions.manage");
  const ships = x.shipmentIds.map((id) => s.shipments.find((y) => y.id === id)).filter(Boolean) as typeof s.shipments;
  const route = s.routes.find((r) => r.id === x.routeId);
  const pod = x.type === "Dispute" ? s.pods.filter((p) => p.shipmentId === x.shipmentIds[0] && p.outcome === "Delivered").sort((a, b) => b.at.localeCompare(a.at))[0] : undefined;
  const failed = x.type === "Failed delivery" ? ships.find((sh) => sh.status === "Failed attempt") : undefined;
  const staff = s.users.filter((u) => ["manager", "dispatcher", "warehouse", "cs"].includes(u.role));
  useEffect(() => {
    setNote("");
    setResolution("");
  }, [x.id]);

  return (
    <Card className="animate-fade">
      <div className="border-b border-line-2 px-5 py-4">
        <p className="text-[0.72rem] font-bold text-ink-3">
          {x.ref} · {x.type} · raised by {x.source.toLowerCase()} {relTime(x.openedAt)}
        </p>
        <h2 className="font-display mt-1 text-[1.25rem] font-extrabold text-ink">{x.title}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={x.status} />
          <StatusBadge status={x.severity} />
          {x.status !== "Resolved" && (
            <Badge tone={isOverdue(x, now) ? "rose" : "slate"}>
              <Clock className="h-3 w-3" /> SLA {fmtDateTime(x.slaDue)}
            </Badge>
          )}
        </div>
        <p className="mt-3 text-[0.86rem] text-ink-2">{x.detail}</p>
      </div>

      <div className="grid gap-5 p-5 xl:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="space-y-5">
          {ships.length > 0 && (
            <div>
              <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Shipments</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {ships.map((sh) => (
                  <li key={sh.id}>
                    <Link href={`/console/shipments/${sh.id}`} className="inline-flex items-center gap-1.5 rounded-lg bg-paper-2 px-2.5 py-1 text-[0.78rem] font-semibold text-ink hover:text-brand">
                      {sh.ref} <StatusBadge status={sh.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {route && x.type === "Late risk" && x.status !== "Resolved" && (
            <div className="rounded-xl border border-brand/25 bg-brand-tint p-3.5">
              <p className="text-[0.84rem] font-semibold text-ink">Recover on the route</p>
              <p className="mt-0.5 text-[0.78rem] text-ink-2">The Route Exception Agent ranks verified options for {route.ref} — moving stops, re-sequencing, rebooking or revised ETAs. Approving one resolves this case.</p>
              <Link href={`/console/routes/${route.id}`} className="mt-2 inline-flex items-center gap-1 text-[0.8rem] font-semibold text-brand hover:underline">
                Open {route.ref} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}

          {failed && x.status !== "Resolved" && can(me, "shipments.edit") && (
            <div className="rounded-xl border border-line bg-paper-2/60 p-3.5">
              <p className="text-[0.84rem] font-semibold text-ink">
                {failed.ref} — attempt {failed.attempts} of {MAX_ATTEMPTS}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" icon={<CalendarClock className="h-3.5 w-3.5" />} disabled={failed.attempts >= MAX_ATTEMPTS} onClick={() => done(attempt(() => s.rebookShipment(failed.id, { date: workingDay(clockNow(), 1), from: failed.window.from, to: failed.window.to }, "Rebooked from exception queue")), `${failed.ref} rebooked for tomorrow — recipient told`)}>
                  Rebook for tomorrow
                </Button>
                <Button size="sm" variant="secondary" onClick={() => done(attempt(() => s.returnToSender(failed.id, "Returned from exception queue")), `${failed.ref} returned to sender`)}>
                  Return to sender
                </Button>
              </div>
            </div>
          )}

          {pod && (
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">
                <ShieldAlert className="h-3.5 w-3.5" /> Proof-of-delivery evidence
              </p>
              <div className="rounded-xl border border-line p-3.5">
                <PodSummary pod={pod} />
              </div>
              {pod.dispute?.status === "Open" && can(me, "disputes.resolve") && (
                <div className="mt-3 space-y-2">
                  <Field label="Resolution">{(id) => <Textarea id={id} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Signature and photo match the recipient's address — dispute rejected / goods re-sent at no charge" />}</Field>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => done(attempt(() => s.resolveDispute(pod.shipmentId, "Upheld", resolution)), "Dispute upheld — customer credited")}>
                      Uphold (credit customer)
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => done(attempt(() => s.resolveDispute(pod.shipmentId, "Rejected", resolution)), "Dispute rejected — evidence shared with customer")}>
                      Reject with evidence
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div>
            <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Notes</p>
            <ol className="mt-2 space-y-2">
              {x.notes.length === 0 && <li className="text-[0.8rem] text-ink-3">No notes yet.</li>}
              {x.notes.map((n, i) => (
                <li key={i} className="rounded-lg bg-paper-2 px-3 py-2 text-[0.8rem]">
                  <p className="text-ink">{n.text}</p>
                  <p className="mt-0.5 text-[0.68rem] text-ink-3">
                    {s.users.find((u) => u.id === n.by)?.name ?? "System"} · {fmtDateTime(n.at)}
                  </p>
                </li>
              ))}
            </ol>
            {manage && x.status !== "Resolved" && (
              <div className="mt-2 flex gap-2">
                <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={1} className="min-h-10" placeholder="Add a note…" aria-label="Note" />
                <Button
                  variant="secondary"
                  icon={<MessageSquarePlus className="h-4 w-4" />}
                  onClick={() => {
                    if (done(attempt(() => s.addExceptionNote(x.id, note)), "Note added")) setNote("");
                  }}
                >
                  Add
                </Button>
              </div>
            )}
          </div>
        </div>

        <aside className="space-y-4">
          <div>
            <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Owner</p>
            {manage && x.status !== "Resolved" ? (
              <Select value={x.ownerId ?? ""} onChange={(e) => done(attempt(() => s.assignException(x.id, e.target.value)), "Owner updated")} className="mt-1.5" aria-label="Owner">
                <option value="" disabled>
                  Unassigned
                </option>
                {staff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} · {u.title}
                  </option>
                ))}
              </Select>
            ) : (
              <p className="mt-1.5 flex items-center gap-2 text-[0.84rem] text-ink">
                {x.ownerId && <Avatar name={s.users.find((u) => u.id === x.ownerId)?.name ?? "?"} size={24} />}
                {s.users.find((u) => u.id === x.ownerId)?.name ?? "Unassigned"}
              </p>
            )}
          </div>
          {x.status === "Resolved" ? (
            <div className="rounded-xl bg-mint-soft p-3.5 text-[0.8rem]">
              <p className="font-semibold text-mint">Resolved {fmtDateTime(x.resolvedAt)}</p>
              <p className="mt-1 text-ink-2">{x.resolution}</p>
            </div>
          ) : (
            manage &&
            x.type !== "Dispute" && (
              <div className="space-y-2">
                <Field label="Resolution">{(id) => <Textarea id={id} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="What was done" />}</Field>
                <Button className="w-full" icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => done(attempt(() => s.resolveException(x.id, resolution)), `${x.ref} resolved`)}>
                  Resolve
                </Button>
              </div>
            )
          )}
        </aside>
      </div>
    </Card>
  );
}
