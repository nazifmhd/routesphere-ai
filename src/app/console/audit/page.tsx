"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileClock, ShieldAlert } from "lucide-react";
import { useStore } from "@/lib/store";
import { ROLE_LABEL } from "@/lib/rbac";
import { clockNow, download, fmtDateTime, isoDate, toCsv } from "@/lib/util";
import { Avatar, Badge, Button, Card, EmptyState, PageHeader, SearchInput, Select, Table, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function AuditPage() {
  return (
    <Guard perm="audit.view" what="the audit log">
      <Audit />
    </Guard>
  );
}

function Audit() {
  const s = useStore();
  const [q, setQ] = useState("");
  const [actor, setActor] = useState("");
  const [area, setArea] = useState("");
  const [deniedOnly, setDeniedOnly] = useState(false);
  const [limit, setLimit] = useState(100);
  const log = useStore((x) => x.log);
  useEffect(() => log("audit.view", "audit", "Audit log opened"), [log]);

  const areas = useMemo(() => [...new Set(s.audit.map((a) => a.action.split(".")[0]))].sort(), [s.audit]);
  const rows = s.audit.filter(
    (a) =>
      (!actor || a.actorId === actor) &&
      (!area || a.action.startsWith(area + ".")) &&
      (!deniedOnly || a.action === "access.denied" || a.action === "rule.blocked") &&
      (!q.trim() || `${a.action} ${a.detail}`.toLowerCase().includes(q.toLowerCase())),
  );
  const denied = s.audit.filter((a) => a.action === "access.denied" || a.action === "rule.blocked").length;

  const exportCsv = () => {
    download(`routesphere-audit-${isoDate(clockNow())}.csv`, toCsv(rows.map((a) => ({ at: a.createdAt, actor: s.users.find((u) => u.id === a.actorId)?.name ?? "System", role: s.users.find((u) => u.id === a.actorId)?.role ?? "", action: a.action, entity: a.entity, entity_id: a.entityId ?? "", detail: a.detail }))));
    log("audit.export", "audit", `${rows.length} audit entries exported`);
  };

  return (
    <>
      <PageHeader
        eyebrow="Governance"
        title="Audit log"
        description="Every change, approval, AI action and blocked attempt, with who did it and when. Entries can't be edited or deleted."
        actions={<Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={exportCsv}>Export CSV</Button>}
      />
      <Card>
        <div className="flex flex-col gap-3 border-b border-line-2 p-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={actor} onChange={(e) => setActor(e.target.value)} className="w-auto">
              <option value="">All users</option>
              {s.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </Select>
            <Select value={area} onChange={(e) => setArea(e.target.value)} className="w-auto">
              <option value="">All areas</option>
              {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
            <button onClick={() => setDeniedOnly((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.78rem] font-medium ${deniedOnly ? "border-rose/40 bg-rose-soft text-rose" : "border-line text-ink-2 hover:border-ink-3"}`}>
              <ShieldAlert className="h-3.5 w-3.5" /> Blocked attempts ({denied})
            </button>
          </div>
          <SearchInput value={q} onChange={setQ} placeholder="Search action or detail" />
        </div>
        {rows.length === 0 ? (
          <EmptyState icon={<FileClock className="h-5 w-5" />} title="No entries match" />
        ) : (
          <>
            <Table>
              <thead><tr><Th>When</Th><Th>User</Th><Th>Action</Th><Th>Detail</Th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((a) => {
                  const u = s.users.find((x) => x.id === a.actorId);
                  return (
                    <tr key={a.id}>
                      <Td className="text-[0.78rem] whitespace-nowrap">{fmtDateTime(a.createdAt)}</Td>
                      <Td>
                        {u ? (
                          <span className="flex items-center gap-2">
                            <Avatar name={u.name} hue={u.hue} size={24} />
                            <span>
                              <span className="block text-[0.8rem] font-medium text-ink">{u.name}</span>
                              <span className="block text-[0.68rem] text-ink-3">{ROLE_LABEL[u.role]}</span>
                            </span>
                          </span>
                        ) : (
                          <span className="text-[0.78rem] text-ink-3">System</span>
                        )}
                      </Td>
                      <Td><Badge tone={a.action === "access.denied" || a.action === "rule.blocked" ? "rose" : a.action.startsWith("ai.") ? "violet" : a.action.includes("approve") ? "mint" : "slate"} className="font-mono">{a.action}</Badge></Td>
                      <Td className="text-[0.8rem] text-ink-2">{a.detail}</Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {rows.length > limit && (
              <div className="border-t border-line-2 p-3 text-center">
                <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + 100)}>Show more ({rows.length - limit} remaining)</Button>
              </div>
            )}
          </>
        )}
      </Card>
    </>
  );
}
