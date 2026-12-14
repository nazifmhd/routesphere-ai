"use client";

// Builds each agent's grounded request (the "tools" an agent may use are the
// read-only data assembled here) and records every run with its trace.

import type { AgentKey, AiRunKind, RouteSphereState, Shipment, User } from "../types";
import { atRiskStops, CUSTOMER_STAGE, etaWindow, planDispatch, recoveryOptions, stopLateBy, warehousePriorities, windowLabel } from "../rules";
import { costBreakdown, depotPerformance, kpis } from "../metrics";
import { addDays, clockNow, fmtDateTime, fmtTime, isoDate, km2mi, round2 } from "../util";
import { offlineAnswer, toOutput, type AgentRequest, type AgentResponse, type FocusCtx, type OptionCtx, type RecoveryCtx, type Source } from "./shared";
import { AGENTS } from "./agents";
import { useStore } from "../store";

export interface AgentOpts {
  depotId?: string;
  date?: string;
  routeId?: string;
  shipmentId?: string;
  viewer?: User | null;
  history?: AgentRequest["history"];
  now?: Date;
}

type S = RouteSphereState;
const fleetNo = (s: S, id: string) => s.vehicles.find((v) => v.id === id)?.fleetNo ?? "—";
const driverName = (s: S, id: string) => s.drivers.find((d) => d.id === id)?.name ?? "—";
const depotName = (s: S, id: string) => s.depots.find((d) => d.id === id)?.name ?? "—";
const zoneOf = (s: S, sh: Shipment) => s.stops.find((x) => x.id === sh.stopId)?.address.zone ?? "—";

/** Shipments a viewer may ask about: a customer sees only their own account. */
export function visibleShipments(s: S, viewer: User | null | undefined): Shipment[] {
  const live = s.shipments.filter((x) => !x.deletedAt);
  return viewer?.role === "customer" ? live.filter((x) => x.customerId === viewer.customerId) : live;
}

export function focusFor(s: S, sh: Shipment, now = clockNow()): FocusCtx {
  const route = sh.routeId ? s.routes.find((r) => r.id === sh.routeId) : undefined;
  const rs = route?.stops.find((x) => x.shipmentId === sh.id && x.status !== "Removed");
  const pod = [...s.pods].filter((p) => p.shipmentId === sh.id).sort((a, b) => b.at.localeCompare(a.at))[0];
  const live = sh.status === "Out for delivery" || sh.status === "Loaded" || sh.status === "Planned";
  const ahead = route && rs && route.status === "Dispatched" ? route.stops.filter((x) => (x.status === "Pending" || x.status === "Arrived") && x.seq < rs.seq).length : null;
  void now;
  return {
    ref: sh.ref,
    status: sh.status,
    stage: CUSTOMER_STAGE[sh.status].label,
    service: sh.service,
    window: windowLabel(sh.window),
    date: sh.window.date,
    eta_window: live && rs && rs.status === "Pending" ? etaWindow(rs.eta, s.settings.etaBufferMin).label : null,
    stops_away: sh.status === "Out for delivery" ? ahead : null,
    attempts: sh.attempts,
    recipient_town: s.stops.find((x) => x.id === sh.stopId)?.address.town ?? "",
    pod: pod ? { at: fmtDateTime(pod.at), outcome: pod.outcome, received_by: pod.outcome === "Delivered" && !pod.safePlace ? pod.recipientName : null, safe_place: pod.safePlace, fail_reason: pod.failReason, disputed: pod.dispute?.status === "Open" } : null,
    events: s.events
      .filter((e) => e.shipmentId === sh.id && e.customerVisible)
      .sort((a, b) => a.at.localeCompare(b.at))
      .slice(-10)
      .map((e) => ({ at: fmtDateTime(e.at), type: e.type, note: e.note, location: e.location })),
  };
}

export function buildRequest(state: S, agent: AgentKey, question: string, opts: AgentOpts = {}): AgentRequest {
  const now = opts.now ?? clockNow();
  const history = opts.history;

  if (agent === "dispatch") {
    const depotId = opts.depotId ?? state.depots[0].id;
    const date = opts.date ?? isoDate(now);
    const plan = planDispatch(state, depotId, date, now);
    const options: OptionCtx[] = plan.options.map((o) => ({
      option_id: o.id,
      title: o.title,
      strategy: o.strategy,
      vehicles: o.vehicles,
      km: o.km,
      late: o.late,
      cost: o.cost,
      recommended: o.recommended,
      groups: o.groups.map((g) => ({ vehicle: `${fleetNo(state, g.vehicleId)} ${state.vehicles.find((v) => v.id === g.vehicleId)?.type ?? ""}`.trim(), driver: driverName(state, g.driverId), stops: g.shipmentIds.length, kg: Math.round(g.kg), util_pct: g.utilPct, zones: g.zones, start: fmtTime(g.start), finish: fmtTime(g.finish), late: g.late, issues: g.issues })),
    }));
    const ships = plan.shipmentIds.map((id) => state.shipments.find((s) => s.id === id)!);
    const sources: Source[] = [
      { id: "record:shipments", title: `${ships.length} shipments waiting at ${depotName(state, depotId)}`, body: ships.map((s) => `${s.ref} · ${zoneOf(state, s)} · ${s.weightKg} kg · ${s.volumeM3} m³ · ${s.service} ${windowLabel(s.window)}`).join("\n").slice(0, 5900) },
      { id: "record:resources", title: "Vehicles and drivers available", body: plan.resources.map((r) => `${r.vehicle.fleetNo} ${r.vehicle.type} ${r.vehicle.capacityKg} kg / ${r.vehicle.capacityM3} m³ — ${r.driver.name} (licence ${r.driver.licences.join("/")}, shift to ${fmtTime(new Date(new Date(`${date}T00:00:00`).getTime() + r.shift.end * 60000))})`).join("\n") || "None" },
      { id: "calc:options", title: "Planner options", body: plan.options.map((o) => `${o.id} ${o.title}: ${o.vehicles} vehicles, ${Math.round(km2mi(o.km))} mi, ${o.late} late, £${o.cost.toFixed(2)}${o.recommended ? " (recommended)" : ""}`).join("\n") || plan.blockers.join(" ") },
    ];
    return { agent, question, sources, history, context: { depot: depotName(state, depotId), date, options, blockers: plan.blockers, unassigned: plan.options[0]?.unassigned.map((u) => ({ ref: state.shipments.find((s) => s.id === u.shipmentId)?.ref, reason: u.reason })) ?? [] } };
  }

  if (agent === "exception") {
    const route = state.routes.find((r) => r.id === opts.routeId) ?? state.routes.find((r) => r.date === isoDate(now) && atRiskStops(state, r).length > 0) ?? state.routes[0];
    const rec = recoveryOptions(state, route.id, now);
    const risk = atRiskStops(state, route).map((rs) => {
      const sh = state.shipments.find((s) => s.id === rs.shipmentId)!;
      return { ref: sh.ref, late_by_min: stopLateBy(state, rs), zone: zoneOf(state, sh), window: windowLabel(sh.window), eta: fmtTime(rs.eta) };
    });
    const options: RecoveryCtx[] = rec.options.map((o) => ({ option_id: o.id, kind: o.kind, title: o.title, detail: o.detail, late_before: o.lateBefore, late_after: o.lateAfter, finish_before: fmtTime(o.finishBefore), finish_after: fmtTime(o.finishAfter), km_before: round2(o.kmBefore), km_after: round2(o.kmAfter), rebooked: o.kind === "rebook" ? o.moves.length : 0 }));
    const incidents = state.incidents.filter((i) => i.active).map((i) => ({ title: i.title, road: i.road, zones: i.zones, delay_min: i.delayMin, until: fmtTime(i.endsAt) }));
    const pending = route.stops.filter((x) => x.status === "Pending" || x.status === "Arrived").sort((a, b) => a.seq - b.seq);
    const sources: Source[] = [
      { id: `route:${route.ref}`, title: `${route.ref} schedule`, body: pending.map((x) => { const sh = state.shipments.find((s) => s.id === x.shipmentId)!; return `${x.seq}. ${sh.ref} ${zoneOf(state, sh)} window ${windowLabel(sh.window)} ETA ${fmtTime(x.eta)} (est.)${stopLateBy(state, x) > 0 ? ` LATE by ${stopLateBy(state, x)} min` : ""}`; }).join("\n") || "No remaining stops" },
      { id: "feed:incidents", title: "Traffic incidents (simulated feed)", body: incidents.map((i) => `${i.title} — ${i.road}, ${i.zones.join(", ")}, +${i.delay_min} min until ${i.until}`).join("\n") || "No active incidents" },
      { id: "calc:recovery", title: "Verified recovery options", body: options.map((o) => `${o.option_id}: ${o.title} — late ${o.late_before}→${o.late_after}, finish ${o.finish_before}→${o.finish_after}`).join("\n") || "None needed" },
    ];
    return { agent, question, sources, history, context: { route: { ref: route.ref, vehicle: fleetNo(state, route.vehicleId), status: route.status, delay_min: route.delayMin, depot: depotName(state, route.depotId), zones: [...new Set(pending.map((x) => zoneOf(state, state.shipments.find((s) => s.id === x.shipmentId)!)))] }, at_risk: risk, incidents, options } };
  }

  if (agent === "tracking") {
    const visible = visibleShipments(state, opts.viewer);
    const asked = [...question.matchAll(/\bCN-?\s?(\d{6})\b/gi)].map((m) => `CN-${m[1]}`);
    const focusShip = opts.shipmentId ? visible.find((s) => s.id === opts.shipmentId) : undefined;
    // Recent shipments, plus any the viewer may see that are in focus or asked about by reference.
    const recent = [...visible].sort((a, b) => b.window.date.localeCompare(a.window.date)).slice(0, 40);
    const list = [...new Set([...recent, ...visible.filter((s) => s.id === focusShip?.id || asked.includes(s.ref))])];
    // A reference typed in the question wins over the shipment selected on screen.
    const target = visible.find((s) => asked.includes(s.ref)) ?? focusShip;
    const focus = target ? focusFor(state, target, now) : null;
    const sources: Source[] = focus
      ? [
          { id: `track:${focus.ref}`, title: `${focus.ref} tracking history`, body: focus.events.map((e) => `${e.at} — ${e.type}${e.location ? ` (${e.location})` : ""}${e.note ? `: ${e.note}` : ""}`).join("\n") || "No events yet" },
          ...(focus.pod ? [{ id: `pod:${focus.ref}`, title: `${focus.ref} proof of delivery`, body: `${focus.pod.outcome} ${focus.pod.at}${focus.pod.received_by ? `, signed by ${focus.pod.received_by}` : ""}${focus.pod.safe_place ? `, safe place: ${focus.pod.safe_place}` : ""}${focus.pod.fail_reason ? `, reason: ${focus.pod.fail_reason}` : ""}` }] : []),
        ]
      : [];
    return { agent, question, sources, history, context: { shipments: list.map((s) => ({ ref: s.ref, status: s.status, date: s.window.date })), focus } };
  }

  if (agent === "warehouse") {
    const depotId = opts.depotId ?? opts.viewer?.depotId ?? state.depots[0].id;
    const pr = warehousePriorities(state, depotId, now);
    const today = isoDate(now);
    const ds = state.shipments.filter((s) => s.depotId === depotId && !s.deletedAt);
    const routes = state.routes.filter((r) => r.depotId === depotId && r.date === today && (r.status === "Approved" || r.status === "Loading")).map((r) => ({ ref: r.ref, vehicle: fleetNo(state, r.vehicleId), departs: fmtTime(r.start), scanned: r.loaded.length, total: r.stops.filter((x) => x.status !== "Removed").length }));
    const counts = {
      inbound: ds.filter((s) => s.status === "Booked" && s.window.date <= isoDate(addDays(now, 1))).length,
      received: ds.filter((s) => s.status === "Received" && !s.routeId).length,
      sorted: ds.filter((s) => s.status === "Sorted" && !s.routeId).length,
      damaged: state.exceptions.filter((x) => x.depotId === depotId && x.type === "Damaged" && x.status !== "Resolved").length,
    };
    const sources: Source[] = [
      { id: "calc:priorities", title: "Calculated priorities", body: pr.map((p) => `${p.id}: ${p.title} — ${p.detail}`).join("\n") || "Nothing waiting" },
      { id: "record:manifests", title: "Loading manifests", body: routes.map((r) => `${r.ref} on ${r.vehicle}: ${r.scanned}/${r.total} scanned, departs ${r.departs}`).join("\n") || "No routes loading" },
    ];
    return { agent, question, sources, history, context: { depot: depotName(state, depotId), time: fmtTime(now), counts, routes, priorities: pr.slice(0, 10).map((p) => ({ id: p.id, title: p.title, detail: p.detail })) } };
  }

  // cost
  const to = isoDate(now);
  const from = isoDate(addDays(now, -6));
  const k = kpis(state, from, to, now);
  const p = previousWeek(state, now);
  const c = costBreakdown(state, now);
  const perf = depotPerformance(state, from, to, now);
  const share = (n: number, t: number) => Math.round((n / Math.max(1, t)) * 100);
  const pick = (x: Pick<typeof k, "onTimePct" | "costPerShipment" | "utilisationPct" | "failedPct" | "resolutionHrs" | "etaAccuracyPct" | "attempts">) => ({ on_time_pct: x.onTimePct, cost_per_shipment: x.costPerShipment, utilisation_pct: x.utilisationPct, failed_pct: x.failedPct, resolution_hrs: x.resolutionHrs, eta_accuracy_pct: x.etaAccuracyPct, attempts: x.attempts });
  const depots = c.byDepot.map((d) => ({ depot: d.depot, per_stop: d.perStop, stops_per_route: d.stopsPerRoute, km_per_stop: d.kmPerStop, utilisation_pct: d.utilisationPct, on_time_pct: perf.find((x) => x.depot.name === d.depot)?.onTimePct ?? 0, failed_pct: perf.find((x) => x.depot.name === d.depot)?.failedPct ?? 0 }));
  const sources: Source[] = [
    { id: "metrics:kpis", title: "KPIs — last 7 days vs previous 7", body: `On-time ${k.onTimePct}% (prev ${p.onTimePct}%); cost per shipment £${k.costPerShipment} (prev £${p.costPerShipment}); utilisation ${k.utilisationPct}% (prev ${p.utilisationPct}%); failed ${k.failedPct}% (prev ${p.failedPct}%); resolution ${k.resolutionHrs} h (prev ${p.resolutionHrs} h); ETA accuracy ${k.etaAccuracyPct}% (prev ${p.etaAccuracyPct}%)` },
    { id: "metrics:costs", title: "Route cost breakdown — 7 days", body: `Total £${c.total}: driver £${c.driver} (${share(c.driver, c.total)}%), fixed £${c.fixed} (${share(c.fixed, c.total)}%), fuel £${c.fuel} (${share(c.fuel, c.total)}%). ${c.stops} stops on ${c.routes} routes, £${c.perStop} per stop. ${c.failedAttempts} failed attempts ≈ £${c.failedCost}. Reasons: ${c.failReasons.map((r) => `${r.reason} ${r.count}`).join(", ")}` },
    { id: "metrics:depots", title: "Depot comparison", body: depots.map((d) => `${d.depot}: £${d.per_stop}/stop, ${d.stops_per_route} stops/route, ${d.utilisation_pct}% utilisation, on-time ${d.on_time_pct}%`).join("\n") },
  ];
  return { agent, question, sources, history, context: { period: `${from} to ${to}`, kpis: pick(k), previous: pick(p), costs: { per_stop: c.perStop, fuel: c.fuel, driver: c.driver, fixed: c.fixed, total: c.total, driver_share_pct: share(c.driver, c.total), fixed_share_pct: share(c.fixed, c.total), fuel_share_pct: share(c.fuel, c.total), failed_cost: c.failedCost, failed_attempts: c.failedAttempts, km_per_stop: c.kmPerStop }, fail_reasons: c.failReasons, depots } };
}

/** The seven days before the current week, from the daily operations history (weighted by shipments). */
export function previousWeek(state: S, now = clockNow()) {
  const from = isoDate(addDays(now, -13));
  const to = isoDate(addDays(now, -7));
  const days = state.dailyStats.filter((d) => d.date >= from && d.date <= to);
  const n = days.reduce((a, d) => a + d.shipments, 0) || 1;
  const w = (f: (d: (typeof days)[number]) => number) => round2(days.reduce((a, d) => a + f(d) * d.shipments, 0) / n);
  return { onTimePct: w((d) => d.onTimePct), costPerShipment: w((d) => d.costPerShipment), utilisationPct: Math.round(w((d) => d.utilisationPct)), failedPct: w((d) => d.failedPct), resolutionHrs: w((d) => d.resolutionHrs), etaAccuracyPct: w((d) => d.etaAccuracyPct), attempts: days.reduce((a, d) => a + d.shipments, 0) };
}

const TOOLS: Record<AgentKey, (r: AgentRequest) => string[]> = {
  dispatch: (r) => ["list_unplanned_shipments", "list_available_vehicles_and_drivers", `compute_plan_options → ${((r.context.options as unknown[]) ?? []).length} options`],
  exception: (r) => ["get_route_schedule", "get_active_incidents (simulated feed)", `compute_recovery_options → ${((r.context.options as unknown[]) ?? []).length} options`],
  tracking: (r) => ["get_shipment_status", ...(r.context.focus ? ["get_tracking_events", "get_proof_of_delivery_summary"] : [])],
  warehouse: (r) => ["get_inbound_expected", "get_lane_counts", "get_loading_manifests", `list_priorities → ${((r.context.priorities as unknown[]) ?? []).length}`],
  cost: () => ["get_kpis", "get_cost_breakdown", "get_depot_performance", "get_failure_reasons"],
};

export async function runAgent(agent: AgentKey, question: string, opts: AgentOpts & { subject?: string } = {}): Promise<{ runId: string; response: AgentResponse; request: AgentRequest }> {
  const state = useStore.getState();
  const req = buildRequest(state, agent, question, opts);
  let response: AgentResponse;
  try {
    const res = await fetch("/api/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    if (!res.ok) {
      const msg = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(msg.message ?? `Request failed (${res.status})`);
    }
    response = (await res.json()) as AgentResponse;
  } catch (e) {
    // Network failure: answer locally with the same deterministic rules.
    const { output } = toOutput(agent, offlineAnswer(req), req.sources, req.context, question);
    response = { output, meta: { traceId: `tr_local_${Date.now().toString(36)}`, mode: "offline", model: "rules-fallback", latencyMs: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, validation: "passed", reason: e instanceof Error ? e.message : "Network error" } };
  }
  const o = response.output;
  const proposes = (agent === "dispatch" && Boolean(o.plan)) || (agent === "exception" && (o.options?.length ?? 0) > 0);
  const kind: AiRunKind = AGENTS[agent].approval && proposes ? "awaiting-approval" : o.handoff.needed ? "draft" : "suggestion";
  const runId = useStore.getState().recordAiRun({
    traceId: response.meta.traceId,
    agent,
    actorId: state.userId,
    prompt: question,
    output: o,
    mode: response.meta.mode,
    model: response.meta.model,
    latencyMs: response.meta.latencyMs,
    tokensIn: response.meta.tokensIn,
    tokensOut: response.meta.tokensOut,
    costUsd: response.meta.costUsd,
    validation: response.meta.validation,
    kind,
    approval: kind === "awaiting-approval" ? "pending" : null,
    error: response.meta.reason ?? null,
    subject: opts.subject ?? opts.routeId ?? opts.shipmentId ?? opts.depotId,
    tools: TOOLS[agent](req),
  });
  return { runId, response, request: req };
}
