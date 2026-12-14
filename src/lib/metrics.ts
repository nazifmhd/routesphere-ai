// KPIs and live operational metrics, calculated from the workspace records.

import type { Route, RouteSphereState, Shipment } from "./types";
import { atRiskStops, isOverdue, routeCost, routeLoad, utilisation, windowMs } from "./rules";
import { clockNow, isoDate, round2 } from "./util";

type S = Pick<RouteSphereState, "shipments" | "events" | "routes" | "vehicles" | "drivers" | "exceptions" | "depots" | "pods" | "incidents" | "dailyStats" | "stops">;

const dayOffset = (now: Date, n: number) => isoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));

export interface Kpis {
  onTimePct: number;
  costPerShipment: number;
  utilisationPct: number;
  failedPct: number;
  resolutionHrs: number;
  etaAccuracyPct: number;
  attempts: number;
  delivered: number;
  failed: number;
  routes: number;
  resolved: number;
}

/** The six blueprint KPIs over a date range (inclusive), using only outcomes that have happened. */
export function kpis(state: S, from: string, to: string, now = clockNow()): Kpis {
  const inRange = (d: string) => d >= from && d <= to;
  const nowIso = now.toISOString();
  const attemptsEv = state.events.filter((e) => (e.type === "Delivered" || e.type === "Failed attempt") && e.at <= nowIso && inRange(e.at.slice(0, 10)) && !e.note.startsWith("Second attempt"));
  const shipById = new Map(state.shipments.map((s) => [s.id, s]));
  const delivered = attemptsEv.filter((e) => e.type === "Delivered");
  const failed = attemptsEv.filter((e) => e.type === "Failed attempt");
  const onTime = delivered.filter((e) => {
    const s = shipById.get(e.shipmentId);
    return s && new Date(e.at).getTime() <= windowMs(s.window).to;
  });
  const routes = state.routes.filter((r) => inRange(r.date) && (r.status === "Completed" || r.status === "Dispatched") && r.stops.some((s) => s.completedAt && s.completedAt <= nowIso));
  let cost = 0;
  let util = 0;
  let routeAttempts = 0;
  for (const r of routes) {
    const v = state.vehicles.find((x) => x.id === r.vehicleId)!;
    const d = state.drivers.find((x) => x.id === r.driverId)!;
    const done = r.stops.filter((s) => s.completedAt && s.completedAt <= nowIso);
    const share = done.length / Math.max(1, r.stops.length);
    cost += routeCost(r, v, d).total * (r.status === "Completed" ? 1 : share);
    const load = routeLoad(state, r);
    util += utilisation(load.kg, load.m3, v);
    routeAttempts += done.length;
  }
  const resolved = state.exceptions.filter((x) => x.resolvedAt && x.resolvedAt <= nowIso && inRange(x.openedAt.slice(0, 10)));
  const withEta = delivered.map((e) => shipById.get(e.shipmentId)!).filter((s) => s?.etaAtDelivery && s.deliveredAt);
  const accurate = withEta.filter((s) => s.deliveredAt! >= s.etaAtDelivery!.from && s.deliveredAt! <= s.etaAtDelivery!.to);
  return {
    onTimePct: round2((onTime.length / Math.max(1, delivered.length)) * 100),
    costPerShipment: round2(cost / Math.max(1, routeAttempts)),
    utilisationPct: Math.round(util / Math.max(1, routes.length)),
    failedPct: round2((failed.length / Math.max(1, attemptsEv.length)) * 100),
    resolutionHrs: round2(resolved.reduce((a, x) => a + (new Date(x.resolvedAt!).getTime() - new Date(x.openedAt).getTime()) / 3_600_000, 0) / Math.max(1, resolved.length)),
    etaAccuracyPct: round2((accurate.length / Math.max(1, withEta.length)) * 100),
    attempts: attemptsEv.length,
    delivered: delivered.length,
    failed: failed.length,
    routes: routes.length,
    resolved: resolved.length,
  };
}

export function last7(state: S, now = clockNow()) {
  return kpis(state, dayOffset(now, -6), dayOffset(now, 0), now);
}

/** Live control-tower numbers for today. */
export function liveOps(state: S, now = clockNow()) {
  const today = isoDate(now);
  const routes = state.routes.filter((r) => r.date === today && r.status !== "Cancelled");
  const active = routes.filter((r) => r.status === "Dispatched");
  const stops = routes.flatMap((r) => r.stops.filter((s) => s.status !== "Removed"));
  const done = stops.filter((s) => s.status === "Delivered" || s.status === "Failed");
  const delayed = active.filter((r) => r.delayMin > 0 || atRiskStops(state, r).length > 0);
  const atRisk = routes.flatMap((r) => atRiskStops(state, r));
  const todays = state.shipments.filter((s) => s.window.date === today && s.status !== "Cancelled");
  const delivered = todays.filter((s) => s.status === "Delivered");
  const lateDelivered = delivered.filter((s) => s.deliveredAt && new Date(s.deliveredAt).getTime() > windowMs(s.window).to);
  const openEx = state.exceptions.filter((x) => x.status !== "Resolved");
  const byDepot = state.depots.map((d) => {
    const ds = state.shipments.filter((s) => s.depotId === d.id && s.status !== "Cancelled");
    return {
      depot: d,
      inbound: ds.filter((s) => s.status === "Booked" && s.window.date <= dayOffset(now, 1)).length,
      atDepot: ds.filter((s) => (s.status === "Received" || s.status === "Sorted") && s.window.date <= dayOffset(now, 1)).length,
      unplannedToday: ds.filter((s) => (s.status === "Received" || s.status === "Sorted") && s.window.date === today && !s.routeId).length,
      loading: routes.filter((r) => r.depotId === d.id && (r.status === "Approved" || r.status === "Loading")).length,
      onRoad: active.filter((r) => r.depotId === d.id).length,
      exceptions: openEx.filter((x) => x.depotId === d.id).length,
    };
  });
  return {
    routes,
    active,
    stopsTotal: stops.length,
    stopsDone: done.length,
    delayed,
    atRisk,
    todays,
    delivered: delivered.length,
    lateDelivered: lateDelivered.length,
    failedToday: todays.filter((s) => s.status === "Failed attempt").length,
    openExceptions: openEx.length,
    overdueExceptions: openEx.filter((x) => isOverdue(x, now)).length,
    activeIncidents: state.incidents.filter((i) => i.active),
    byDepot,
  };
}

/** Cost structure and service drivers over the last seven days, by depot. */
export function costBreakdown(state: S, now = clockNow()) {
  const from = dayOffset(now, -6);
  const routes = state.routes.filter((r) => r.date >= from && r.date <= isoDate(now) && r.status === "Completed");
  const tally = { fuel: 0, driver: 0, fixed: 0, total: 0, stops: 0, km: 0 };
  const byDepot = new Map<string, { fuel: number; driver: number; fixed: number; total: number; stops: number; km: number; routes: number; util: number }>();
  for (const r of routes) {
    const v = state.vehicles.find((x) => x.id === r.vehicleId)!;
    const d = state.drivers.find((x) => x.id === r.driverId)!;
    const c = routeCost(r, v, d);
    const n = r.stops.length;
    tally.fuel += c.fuel;
    tally.driver += c.driver;
    tally.fixed += c.fixed;
    tally.total += c.total;
    tally.stops += n;
    tally.km += r.distanceKm;
    const b = byDepot.get(r.depotId) ?? { fuel: 0, driver: 0, fixed: 0, total: 0, stops: 0, km: 0, routes: 0, util: 0 };
    const load = routeLoad(state, r);
    b.fuel += c.fuel;
    b.driver += c.driver;
    b.fixed += c.fixed;
    b.total += c.total;
    b.stops += n;
    b.km += r.distanceKm;
    b.routes += 1;
    b.util += utilisation(load.kg, load.m3, v);
    byDepot.set(r.depotId, b);
  }
  const failedPods = state.pods.filter((p) => p.outcome === "Failed" && p.at.slice(0, 10) >= from);
  const reasons = new Map<string, number>();
  for (const p of failedPods) reasons.set(p.failReason ?? "Other", (reasons.get(p.failReason ?? "Other") ?? 0) + 1);
  const perStop = tally.total / Math.max(1, tally.stops);
  return {
    total: round2(tally.total),
    fuel: round2(tally.fuel),
    driver: round2(tally.driver),
    fixed: round2(tally.fixed),
    stops: tally.stops,
    km: round2(tally.km),
    routes: routes.length,
    perStop: round2(perStop),
    kmPerStop: round2(tally.km / Math.max(1, tally.stops)),
    failedAttempts: failedPods.length,
    failedCost: round2(failedPods.length * perStop),
    failReasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]).map(([reason, count]) => ({ reason, count })),
    byDepot: state.depots.map((d) => {
      const b = byDepot.get(d.id) ?? { fuel: 0, driver: 0, fixed: 0, total: 0, stops: 0, km: 0, routes: 0, util: 0 };
      return { depot: d.name, code: d.code, perStop: round2(b.total / Math.max(1, b.stops)), stopsPerRoute: round2(b.stops / Math.max(1, b.routes)), kmPerStop: round2(b.km / Math.max(1, b.stops)), utilisationPct: Math.round(b.util / Math.max(1, b.routes)), routes: b.routes, total: round2(b.total) };
    }),
  };
}

/** On-time and failure rates by depot for a date range. */
export function depotPerformance(state: S, from: string, to: string, now = clockNow()) {
  return state.depots.map((d) => {
    const sub: S = { ...state, shipments: state.shipments.filter((s) => s.depotId === d.id), routes: state.routes.filter((r) => r.depotId === d.id), exceptions: state.exceptions.filter((x) => x.depotId === d.id) };
    const ids = new Set(sub.shipments.map((s) => s.id));
    const k = kpis({ ...sub, events: state.events.filter((e) => ids.has(e.shipmentId)) }, from, to, now);
    return { depot: d, ...k };
  });
}

export function shipmentsByStatus(list: Shipment[]) {
  const out: Record<string, number> = {};
  for (const s of list) out[s.status] = (out[s.status] ?? 0) + 1;
  return out;
}

export function routeProgress(r: Route) {
  const live = r.stops.filter((s) => s.status !== "Removed");
  const done = live.filter((s) => s.status === "Delivered" || s.status === "Failed").length;
  return { done, total: live.length, pct: Math.round((done / Math.max(1, live.length)) * 100) };
}
