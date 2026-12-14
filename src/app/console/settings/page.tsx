"use client";

import { Fragment, useEffect, useState } from "react";
import { Activity, Check, Minus, Palette, RotateCcw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can, MATRIX, PERM_GROUPS, ROLE_LABEL } from "@/lib/rbac";
import type { Role, Settings } from "@/lib/types";
import { Button, Callout, Card, CardHeader, cx, done, Field, Input, Modal, PageHeader, Table, Tabs, Td, Th } from "@/components/ui";
import { Guard } from "@/components/console-shell";

type Tab = "general" | "operations" | "roles" | "system";
const ROLES: Role[] = ["admin", "manager", "dispatcher", "warehouse", "driver", "cs", "customer"];

export default function SettingsPage() {
  return (
    <Guard perm="settings.manage" what="settings">
      <SettingsView />
    </Guard>
  );
}

function SettingsView() {
  const s = useStore();
  const me = useMe();
  const [tab, setTab] = useState<Tab>("general");
  const [draft, setDraft] = useState<Settings>(s.settings);
  const [restore, setRestore] = useState(false);
  useEffect(() => setDraft(s.settings), [s.settings]);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(s.settings);
  const save = () => done(attempt(() => s.updateSettings(draft)), "Settings saved");

  return (
    <>
      <PageHeader
        eyebrow="Governance"
        title="Settings"
        description={`Configuration for ${s.settings.organisation}.`}
        actions={dirty && <><Button variant="secondary" onClick={() => setDraft(s.settings)}>Discard</Button><Button onClick={save}>Save changes</Button></>}
      />
      <Tabs
        value={tab}
        onChange={setTab}
        className="mb-5"
        items={[
          { value: "general", label: "Organisation & branding" },
          { value: "operations", label: "Operations rules" },
          { value: "roles", label: "Roles & permissions" },
          { value: "system", label: "System" },
        ]}
      />

      {tab === "general" && (
        <Card className="max-w-3xl p-5">
          <CardHeader title="Organisation & branding" icon={<Palette className="h-4 w-4" />} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Organisation name">{(id) => <Input id={id} value={draft.organisation} onChange={(e) => set("organisation", e.target.value)} />}</Field>
            <Field label="Short name">{(id) => <Input id={id} value={draft.shortName} onChange={(e) => set("shortName", e.target.value)} />}</Field>
            <Field label="Product name">{(id) => <Input id={id} value={draft.productName} onChange={(e) => set("productName", e.target.value)} />}</Field>
            <div />
            <Field label="Primary colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.primary} onChange={(e) => set("primary", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.primary} onChange={(e) => set("primary", e.target.value)} /></div>}</Field>
            <Field label="Accent colour">{(id) => <div className="flex gap-2"><input id={id} type="color" value={draft.accent} onChange={(e) => set("accent", e.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-line" /><Input value={draft.accent} onChange={(e) => set("accent", e.target.value)} /></div>}</Field>
          </div>
          <div className="mt-4 space-y-2">
            <Toggle label="Show “by NEXVYRA” in the footer" checked={draft.poweredBy} onChange={(v) => set("poweredBy", v)} />
            <Toggle label="Show the guided tour button" checked={draft.tourEnabled} onChange={(v) => set("tourEnabled", v)} />
          </div>
        </Card>
      )}

      {tab === "operations" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <Card className="p-5">
            <CardHeader title="Planning & ETAs" icon={<SlidersHorizontal className="h-4 w-4" />} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Utilisation target (%)" hint="The planner aims for this load factor">{(id) => <Input id={id} type="number" min={30} max={95} value={draft.targetUtilisation} onChange={(e) => set("targetUtilisation", Number(e.target.value))} />}</Field>
              <Field label="Time at each stop (min)" hint="Base service time before weight is added">{(id) => <Input id={id} type="number" min={2} max={20} value={draft.serviceMinutes} onChange={(e) => set("serviceMinutes", Number(e.target.value))} />}</Field>
              <Field label="ETA window (± min)" hint="Half-width of the window recipients are sent">{(id) => <Input id={id} type="number" min={10} max={60} value={draft.etaBufferMin} onChange={(e) => set("etaBufferMin", Number(e.target.value))} />}</Field>
              <div />
              <Field label="Fuel surcharge (%)" hint="Default for new rate cards">{(id) => <Input id={id} type="number" min={0} max={25} step={0.5} value={draft.fuelSurchargePct} onChange={(e) => set("fuelSurchargePct", Number(e.target.value))} />}</Field>
              <Field label="VAT (%)">{(id) => <Input id={id} type="number" min={0} max={30} value={draft.vatPct} onChange={(e) => set("vatPct", Number(e.target.value))} />}</Field>
            </div>
            <div className="mt-4">
              <Toggle label="Routes progress on the operations clock" checked={draft.autoSimulation} onChange={(v) => set("autoSimulation", v)} />
            </div>
          </Card>
          <Card className="p-5">
            <CardHeader title="Exceptions & privacy" subtitle="SLA hours by severity, and what customers can see" />
            <div className="grid gap-4 sm:grid-cols-3">
              {(["High", "Medium", "Low"] as const).map((sev) => (
                <Field key={sev} label={`${sev} SLA (h)`}>{(id) => <Input id={id} type="number" min={1} max={72} value={draft.exceptionSla[sev]} onChange={(e) => set("exceptionSla", { ...draft.exceptionSla, [sev]: Number(e.target.value) })} />}</Field>
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Keep vehicle positions (days)" hint="Location history is deleted after this">{(id) => <Input id={id} type="number" min={1} max={90} value={draft.locationRetentionDays} onChange={(e) => set("locationRetentionDays", Number(e.target.value))} />}</Field>
            </div>
            <div className="mt-3">
              <Toggle label="Show live driver position on customer tracking" checked={draft.shareDriverLocationWithCustomers} onChange={(v) => set("shareDriverLocationWithCustomers", v)} />
              <p className="mt-1 px-1 text-[0.72rem] text-ink-3">Off by default: customers see the stage, ETA window and stops away — never the driver&apos;s location or phone number.</p>
            </div>
          </Card>
        </div>
      )}

      {tab === "roles" && (
        <Card>
          <CardHeader title="Role permissions" subtitle="Enforced on every action; blocked attempts are written to the audit log" icon={<ShieldCheck className="h-4 w-4" />} />
          <Table>
            <thead>
              <tr>
                <Th>Permission</Th>
                {ROLES.map((r) => <Th key={r} className="text-center text-[0.68rem]">{ROLE_LABEL[r]}</Th>)}
              </tr>
            </thead>
            <tbody>
              {PERM_GROUPS.map((g) => (
                <Fragment key={g.label}>
                  <tr className="bg-paper-2"><Td colSpan={ROLES.length + 1} className="text-[0.72rem] font-semibold uppercase tracking-wide text-ink-3">{g.label}</Td></tr>
                  {g.perms.map((p) => (
                    <tr key={p}>
                      <Td className="font-mono text-[0.74rem] text-ink-2">{p}</Td>
                      {ROLES.map((r) => (
                        <Td key={r} className="text-center">{MATRIX[p].includes(r) ? <Check className="mx-auto h-4 w-4 text-mint" /> : <Minus className="mx-auto h-3.5 w-3.5 text-line" />}</Td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </Table>
          <p className="p-4 text-[0.72rem] text-ink-3">Drivers only see their own route in the driver app. Customers only see their own shipments, invoices and tracking in the customer portal.</p>
        </Card>
      )}

      {tab === "system" && (
        <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
          <SystemHealth />
          <Card className="p-5">
            <CardHeader title="Restore starting data" icon={<RotateCcw className="h-4 w-4" />} />
            <p className="text-[0.82rem] text-ink-2">Returns this workspace to its starting data set: customers, shipments, routes, fleet, exceptions and history, with the operations clock back at 10:15. Settings changes are also reverted. This can&apos;t be undone.</p>
            <Button className="mt-4" variant="danger" disabled={!can(me, "workspace.reset")} onClick={() => setRestore(true)}>Restore starting data</Button>
          </Card>
        </div>
      )}

      <Modal open={restore} onClose={() => setRestore(false)} title="Restore starting data?" size="sm" footer={<><Button variant="secondary" onClick={() => setRestore(false)}>Cancel</Button><Button variant="danger" onClick={() => { const r = attempt(() => s.reset()); if (done(r, "Starting data restored")) setRestore(false); }}>Restore</Button></>}>
        <Callout tone="amber">All changes made in this workspace will be replaced by the starting data.</Callout>
      </Modal>
    </>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between rounded-lg px-1 py-1.5 text-[0.85rem] text-ink-2">
      {label}
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cx("relative h-6 w-11 rounded-full transition", checked ? "bg-brand" : "bg-line")}>
        <span className={cx("absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition", checked ? "left-[22px]" : "left-0.5")} />
      </button>
    </label>
  );
}

function SystemHealth() {
  const [h, setH] = useState<{ status: string; version: string; uptimeSeconds?: number; ai?: { configured: boolean } } | null>(null);
  const [ai, setAi] = useState<{ live: boolean; model: string } | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then(setH).catch(() => setErr(true));
    fetch("/api/ai").then((r) => r.json()).then(setAi).catch(() => setAi(null));
  }, []);
  const s = useStore();
  return (
    <Card className="p-5">
      <CardHeader title="Service status" icon={<Activity className="h-4 w-4" />} />
      <dl className="space-y-2.5 text-[0.82rem]">
        <Row k="Application" v={err ? "Unreachable" : h ? (h.status === "ok" ? "Operational" : h.status) : "Checking…"} good={h?.status === "ok"} />
        <Row k="Version" v={h?.version ?? "—"} />
        <Row k="AI service" v={ai ? (ai.live ? `Connected · ${ai.model}` : "Rules engine (AI service not configured)") : "Checking…"} good={ai?.live} />
        <Row k="Workspace" v={s.workspaceId.slice(0, 8)} />
        <Row k="Records" v={`${s.shipments.length} shipments · ${s.routes.length} routes · ${s.vehicles.length} vehicles · ${s.customers.length} customers`} />
      </dl>
    </Card>
  );
}

function Row({ k, v, good }: { k: string; v: string; good?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line-2 pb-2 last:border-0">
      <dt className="text-ink-3">{k}</dt>
      <dd className={cx("text-right font-medium", good === undefined ? "text-ink" : good ? "text-mint" : "text-amber")}>{v}</dd>
    </div>
  );
}
