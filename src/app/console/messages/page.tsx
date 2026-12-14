"use client";

import Link from "next/link";
import { useState } from "react";
import { Mail, MessageSquare } from "lucide-react";
import { useStore } from "@/lib/store";
import type { Notification } from "@/lib/types";
import { fmtDateTime, relTime } from "@/lib/util";
import { Guard } from "@/components/console-shell";
import { Badge, Card, cx, EmptyState, PageHeader, SearchInput, StatusBadge, Tabs } from "@/components/ui";

type Filter = "all" | "Recipient" | "Customer" | "Driver" | "Staff";

export default function MessagesPage() {
  return (
    <Guard perm="notifications.view" what="notifications">
      <Messages />
    </Guard>
  );
}

function Messages() {
  const s = useStore();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const list = s.notifications
    .filter((n) => filter === "all" || n.audience === filter)
    .filter((n) => !q.trim() || `${n.subject} ${n.body} ${n.to}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);
  const current = list.find((n) => n.id === sel) ?? list[0] ?? null;
  const count = (a: Notification["audience"]) => s.notifications.filter((n) => n.audience === a).length;
  const icon = (n: Notification) => (n.channel === "SMS" ? <MessageSquare className="h-3.5 w-3.5" /> : <Mail className="h-3.5 w-3.5" />);

  return (
    <div>
      <PageHeader eyebrow="Notifications" title="Notifications" description="Every SMS and email sent to recipients, customers, drivers and staff — ETA updates, delivery confirmations, rebookings and invoices." />
      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <Tabs
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "All", count: s.notifications.length },
            { value: "Recipient", label: "Recipients", count: count("Recipient") },
            { value: "Customer", label: "Customers", count: count("Customer") },
            { value: "Driver", label: "Drivers", count: count("Driver") },
            { value: "Staff", label: "Staff", count: count("Staff") },
          ]}
        />
        <div className="w-full md:w-72">
          <SearchInput value={q} onChange={setQ} placeholder="Search notifications…" />
        </div>
      </div>
      {list.length === 0 ? (
        <Card>
          <EmptyState icon={<Mail className="h-5 w-5" />} title="No notifications" body="Nothing matches this filter." />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
          <Card className="scroll-thin max-h-[70vh] divide-y divide-line-2 overflow-y-auto">
            {list.map((n) => (
              <button key={n.id} onClick={() => setSel(n.id)} className={cx("block w-full px-4 py-3 text-left transition hover:bg-paper-2", current?.id === n.id && "bg-brand-tint")}>
                <p className="flex items-center justify-between gap-2 text-[0.8rem]">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                    <span className="text-ink-3">{icon(n)}</span>
                    <span className="truncate">{n.to}</span>
                  </span>
                  <span className="shrink-0 text-[0.7rem] text-ink-3">{relTime(n.createdAt)}</span>
                </p>
                <p className="mt-0.5 truncate text-[0.8rem] text-ink-2">{n.subject}</p>
                <p className="truncate text-[0.72rem] text-ink-3">{n.body}</p>
              </button>
            ))}
          </Card>
          {current && (
            <Card className="p-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="slate">
                  {icon(current)} {current.channel}
                </Badge>
                <Badge tone="brand">{current.audience}</Badge>
                <StatusBadge status={current.status} />
                <span className="ml-auto text-[0.75rem] text-ink-3">{fmtDateTime(current.createdAt)}</span>
              </div>
              <h2 className="font-display mt-3 text-[1.15rem] font-extrabold text-ink">{current.subject}</h2>
              <p className="mt-1 text-[0.8rem] text-ink-3">
                To {current.to} · {current.by ? `sent by ${s.users.find((u) => u.id === current.by)?.name ?? "a team member"}` : "sent automatically"}
              </p>
              <p className="mt-4 rounded-xl bg-paper-2 p-4 text-[0.88rem] leading-relaxed whitespace-pre-line text-ink">{current.body}</p>
              {current.shipmentId && (
                <Link href={`/console/shipments/${current.shipmentId}`} className="mt-3 inline-block text-[0.82rem] font-semibold text-brand hover:underline">
                  Open {s.shipments.find((x) => x.id === current.shipmentId)?.ref ?? "shipment"} →
                </Link>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
