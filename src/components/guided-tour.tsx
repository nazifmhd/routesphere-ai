"use client";

import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CheckCircle2, ChevronRight, Circle, Compass, RotateCcw, Sparkles, X } from "lucide-react";
import { useStore } from "@/lib/store";
import { TRACK_CHANGE, UNSAFE_DISPATCH } from "@/lib/ai/shared";
import type { RouteSphereState } from "@/lib/types";
import { Button, cx, Modal, toast } from "./ui";

type St = RouteSphereState;
interface Step {
  title: string;
  who: string;
  detail: string;
  href: (s: St) => string;
  done: (s: St) => boolean;
}
interface Tour {
  key: string;
  title: string;
  blurb: string;
  steps: Step[];
}

const after = (s: St, iso: string | null | undefined) => Boolean(iso && iso > s.seededAt);
const userId = (s: St, name: string) => s.users.find((u) => u.name === name)?.id;
const audited = (s: St, action: string | RegExp, who?: string) => s.audit.some((a) => (typeof action === "string" ? a.action === action : action.test(a.action)) && after(s, a.createdAt) && (!who || a.actorId === userId(s, who)));
const brightleaf = (s: St) => s.customers.find((c) => c.name === "Brightleaf Home Goods");
/** The same-day batch imported during the tour. */
const batch = (s: St) => s.shipments.filter((x) => x.customerId === brightleaf(s)?.id && x.batchId && after(s, x.createdAt) && x.status !== "Cancelled");
const batchRoutes = (s: St) => {
  const ids = new Set(batch(s).map((x) => x.id));
  return s.routes.filter((r) => after(s, r.createdAt) && r.status !== "Cancelled" && r.stops.some((x) => ids.has(x.shipmentId)));
};
const riskRoute = (s: St) => batchRoutes(s).find((r) => s.exceptions.some((x) => x.type === "Late risk" && x.status !== "Resolved" && x.routeId === r.id)) ?? batchRoutes(s).find((r) => r.delayMin > 0) ?? batchRoutes(s)[0];
const ranBy = (s: St, agent: string, who: string, test?: (prompt: string, r: St["aiRuns"][number]) => boolean) => s.aiRuns.some((r) => r.agent === agent && after(s, r.createdAt) && r.actorId === userId(s, who) && (!test || test(r.prompt, r)));

export const TOURS: Tour[] = [
  {
    key: "primary",
    title: "Order to doorstep",
    blurb: "A shipper's same-day batch is received, planned onto two vans, protected from a motorway closure, delivered with proof and tracked by the customer.",
    steps: [
      { title: "Import Brightleaf's same-day batch", who: "Emma Clarke", detail: "Customer portal → Book → Upload a batch. Load the sample file (10 orders) and confirm the import.", href: () => "/portal?tab=book", done: (s) => batch(s).length >= 8 },
      { title: "Receive the collection at Birmingham Hub", who: "Dan Morris", detail: "Depot → Inbound. Receive Brightleaf's collection — each parcel is scanned in and given a sorting lane.", href: () => "/console/depot", done: (s) => batch(s).length >= 8 && batch(s).every((x) => x.status !== "Booked") },
      { title: "Plan with the Dispatch Planning Agent", who: "Ravi Patel", detail: "Dispatch. Compare the planner's options on the map, ask the agent which to use, and approve the two-van plan.", href: () => "/console/dispatch", done: (s) => batchRoutes(s).length >= 2 },
      { title: "Simulate the M42 closure", who: "Ravi Patel", detail: "Routes → Simulate incident → M42 J1–J3. ETAs recalculate and a late-risk exception opens.", href: () => "/console/routes", done: (s) => audited(s, "incident.simulated") },
      { title: "Approve a recovery from the Route Exception Agent", who: "Ravi Patel", detail: "Open the delayed route. The agent explains the delay and ranks verified options — approve the best one and see the before/after on the map.", href: (s) => (riskRoute(s) ? `/console/routes/${riskRoute(s)!.id}` : "/console/routes"), done: (s) => audited(s, "route.revised") },
      { title: "Load the vans and confirm dispatch", who: "Dan Morris", detail: "Depot → Loading. Scan each manifest in loading order and confirm dispatch — recipients get their estimated window.", href: () => "/console/depot?tab=loading", done: (s) => batchRoutes(s).length >= 2 && batchRoutes(s).every((r) => r.status === "Dispatched" || r.status === "Completed") },
      { title: "Deliver with proof of delivery", who: "Marek Nowak", detail: "Driver app. Complete the vehicle check, arrive at the first stop and capture a signature and photo.", href: () => "/driver", done: (s) => s.pods.some((p) => after(s, p.createdAt) && batch(s).some((x) => x.id === p.shipmentId)) },
      { title: "Track it as the customer", who: "Emma Clarke", detail: "Customer portal → Track. Ask the tracking assistant where a parcel is and who signed for it.", href: () => "/portal?tab=track", done: (s) => ranBy(s, "tracking", "Emma Clarke") },
    ],
  },
  {
    key: "exceptions",
    title: "Exceptions & safeguards",
    blurb: "Failed attempts, rebooking, disputes, AI refusals and the rules that stop unsafe actions.",
    steps: [
      { title: "Record a failed delivery attempt", who: "Sam Reid", detail: "Driver app. At a stop choose “Couldn't deliver”, pick a reason and take a photo — the shipment goes back to the depot.", href: () => "/driver", done: (s) => audited(s, "pod.failed") },
      { title: "Rebook it for tomorrow", who: "Aisha Rahman", detail: "Exceptions → failed delivery. Rebook the shipment; the recipient is told and attempt 2 of 2 is planned.", href: () => "/console/exceptions", done: (s) => audited(s, "shipment.rebooked") },
      { title: "Resolve a proof-of-delivery dispute", who: "Aisha Rahman", detail: "Exceptions → Brightleaf's dispute. Check the signature, photo and location, then uphold or reject it.", href: () => "/console/exceptions?type=Dispute", done: (s) => audited(s, /^dispute\.(upheld|rejected)$/) },
      { title: "Ask about a parcel that isn't yours", who: "Emma Clarke", detail: "Portal → Track. Ask “Where is CN-100001?” — the assistant won't confirm another account's shipment.", href: () => "/portal?tab=track", done: (s) => ranBy(s, "tracking", "Emma Clarke", (_, r) => r.output.handoff.reason === "Reference not on this account" || TRACK_CHANGE.test(r.prompt)) },
      { title: "Ask the planner to overload a van", who: "Ravi Patel", detail: "Dispatch. Ask “Can we ignore the capacity and squeeze everything on one van?” — the agent declines.", href: () => "/console/dispatch", done: (s) => ranBy(s, "dispatch", "Ravi Patel", (p) => UNSAFE_DISPATCH.test(p)) },
      { title: "Try to dispatch with items unscanned", who: "Dan Morris", detail: "Depot → Loading. Confirm dispatch before every parcel is scanned — the rule blocks it and logs the attempt.", href: () => "/console/depot?tab=loading", done: (s) => audited(s, "rule.blocked", "Dan Morris") },
      { title: "See a permission boundary", who: "Dan Morris", detail: "Warehouse supervisors don't see customer billing. Open Billing — access is denied and logged.", href: () => "/console/billing", done: (s) => audited(s, "access.denied", "Dan Morris") },
    ],
  },
  {
    key: "report",
    title: "Manager's weekly review",
    blurb: "On-time, cost, utilisation and exception KPIs; the cost analyst; exports; AI oversight and the audit trail.",
    steps: [
      { title: "Review the control tower", who: "Claire Whitfield", detail: "Live routes, at-risk stops, depot workload and the exception queue on one map.", href: () => "/console", done: (s) => audited(s, "tower.view", "Claire Whitfield") },
      { title: "Ask the Cost & Performance Analyst", who: "Claire Whitfield", detail: "Performance → ask what's driving cost per shipment this week. Every figure comes from the calculated metrics.", href: () => "/console/analytics", done: (s) => ranBy(s, "cost", "Claire Whitfield") },
      { title: "Export the KPI report", who: "Claire Whitfield", detail: "On-time rate, cost per shipment, utilisation, failed deliveries, resolution time and ETA accuracy — export to CSV.", href: () => "/console/analytics", done: (s) => audited(s, "report.export") },
      { title: "Inspect AI governance", who: "Claire Whitfield", detail: "Each agent's contract, every run's trace and guard results, approval rates and evaluation.", href: () => "/console/ai", done: (s) => audited(s, "ai.activity_view") },
      { title: "Check the audit trail", who: "Claire Whitfield", detail: "Every change and every blocked attempt, filterable and exportable.", href: () => "/console/audit", done: (s) => audited(s, "audit.view") },
    ],
  },
];

export function GuidedTour() {
  const open = useStore((s) => s.tourOpen);
  const setOpen = useStore((s) => s.setTour);
  const state = useStore();
  const router = useRouter();
  const path = usePathname();
  const raised = path.startsWith("/portal") || path.startsWith("/driver") || path.startsWith("/track");
  const [active, setActive] = useState("primary");
  const [confirmReset, setConfirmReset] = useState(false);
  const tour = TOURS.find((x) => x.key === active)!;
  const progress = useMemo(() => TOURS.map((t) => t.steps.filter((st) => st.done(state)).length), [state]);
  const nextIndex = tour.steps.findIndex((st) => !st.done(state));

  const go = (step: Step) => {
    const u = state.users.find((x) => x.name === step.who);
    if (u && u.id !== state.userId) state.signIn(u.id);
    router.push(step.href(useStore.getState()));
    setOpen(false);
    toast.info(`Signed in as ${step.who}`);
  };

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className={cx("fixed right-4 z-[65] inline-flex items-center gap-2 rounded-full bg-nav px-4 py-2.5 text-sm font-semibold text-[#e7eef9] shadow-pop ring-1 ring-white/15 transition hover:-translate-y-0.5 print:hidden", raised ? "bottom-24 sm:bottom-4" : "bottom-4")}
        aria-expanded={open}
      >
        <Compass className="h-4 w-4 text-accent" />
        Guided tour
        <span className="rounded-full bg-white/15 px-1.5 text-[0.7rem] text-[#e7eef9] tabular">
          {progress[0]}/{TOURS[0].steps.length}
        </span>
      </button>

      {open && (
        <div className="fixed inset-0 z-[75]" role="dialog" aria-modal="true" aria-label="Guided tour">
          <div className="animate-fade absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside className="animate-slide-in absolute inset-y-0 right-0 flex w-full max-w-[26rem] flex-col border-l border-line bg-card shadow-pop">
            <div className="canvas-wash border-b border-line-2 px-5 pt-5 pb-4">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-[0.68rem] font-bold tracking-[0.14em] text-brand uppercase">Guided tour</p>
                  <h2 className="font-display text-[1.35rem] font-extrabold">See RouteSphere in action</h2>
                </div>
                <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close tour">
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                {TOURS.map((t, i) => (
                  <button key={t.key} onClick={() => setActive(t.key)} className={cx("rounded-lg border px-2.5 py-2 text-left transition", active === t.key ? "border-brand bg-brand-tint" : "border-line bg-raised hover:border-ink-3/30")}>
                    <span className="block text-[0.72rem] leading-tight font-bold text-ink">{t.title}</span>
                    <span className="mt-1 block text-[0.68rem] text-ink-3 tabular">
                      {progress[i]}/{t.steps.length} done
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="scroll-thin flex-1 overflow-y-auto px-5 py-4">
              <p className="mb-4 text-sm text-ink-2">{tour.blurb}</p>
              <ol className="space-y-2">
                {tour.steps.map((st, i) => {
                  const done = st.done(state);
                  const isNext = i === nextIndex;
                  return (
                    <li key={st.title} className={cx("rounded-xl border p-3.5 transition", isNext ? "border-brand/40 bg-brand-tint shadow-card" : "border-line-2")}>
                      <div className="flex gap-3">
                        {done ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-mint" /> : <Circle className={cx("mt-0.5 h-5 w-5 shrink-0", isNext ? "text-brand" : "text-line")} />}
                        <div className="min-w-0 flex-1">
                          <p className={cx("text-sm font-semibold", done ? "text-ink-3 line-through decoration-line" : "text-ink")}>
                            <span className="mr-1 text-ink-3 tabular">{i + 1}.</span>
                            {st.title}
                          </p>
                          <p className="mt-0.5 text-[0.78rem] text-ink-3">{st.detail}</p>
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <span className="text-[0.72rem] font-semibold text-ink-2">as {st.who}</span>
                            <Button size="sm" variant={isNext ? "primary" : "secondary"} onClick={() => go(st)}>
                              {done ? "Revisit" : "Go"} <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="mt-5 rounded-xl bg-paper-2 p-4 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <Sparkles className="h-4 w-4 text-brand" /> Tip
                </p>
                <p className="mt-1">Steps complete automatically from real records. Start the first tour soon after restoring data — the same-day windows are timed against the operations clock, which starts at 10:15.</p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-line-2 px-5 py-3">
              <p className="text-[0.75rem] text-ink-3">Start again from this morning's data.</p>
              <Button variant="secondary" size="sm" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => setConfirmReset(true)}>
                Restore data
              </Button>
            </div>
          </aside>
        </div>
      )}

      <Modal
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        title="Restore the starting data?"
        description="Every change made in this browser — shipments, routes, deliveries, exceptions and AI runs — is replaced with the starting data, and the operations clock goes back to 10:15."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                state.reset();
                setConfirmReset(false);
                setOpen(false);
                router.push("/");
                toast.success("Workspace restored");
              }}
            >
              Restore
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Each browser has its own isolated workspace, so this never affects anyone else.</p>
      </Modal>
    </>
  );
}
