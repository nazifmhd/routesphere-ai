// Deterministic business rules. Pricing, capacity, eligibility, schedules,
// ETAs, plan options, recovery options and status transitions are all
// calculated here — never by the AI agents, which only explain and choose
// among the options these functions produce.

import type { Customer, Depot, Driver, DriverShift, ExceptionCase, FailReason, Invoice, Licence, RateCard, Route, RouteSphereState, RouteStop, ServiceLevel, Settings, Severity, Shipment, ShipmentItem, ShipmentStatus, Stop, TimeWindow, Vehicle, VehicleType } from "./types";
import { legMinutes, project, roadKm, ZONE_NEIGHBOURS, type Zone } from "./geo";
import { atMinutes, clockNow, fmtTime, hhmm, isoDate, minutesOf, round2 } from "./util";

const MIN = 60_000;
type Pt = { lat: number; lng: number };

/* ───────── Shipments: totals, windows, validation ───────── */

export function itemTotals(items: Pick<ShipmentItem, "weightKg" | "volumeM3" | "qty">[]) {
  return { weightKg: round2(items.reduce((a, i) => a + i.weightKg, 0)), volumeM3: round2(items.reduce((a, i) => a + i.volumeM3, 0)), pieces: items.reduce((a, i) => a + i.qty, 0) };
}

export const SERVICE_INFO: Record<ServiceLevel, { label: string; desc: string; cutoff: number | null; daysAhead: number; window: [number, number] }> = {
  "Same day": { label: "Same day", desc: "Booked by 14:00, delivered by 18:00 today", cutoff: 14 * 60, daysAhead: 0, window: [13 * 60, 18 * 60] },
  Timed: { label: "Timed (by 10:30)", desc: "Next working day, 08:00–10:30", cutoff: null, daysAhead: 1, window: [8 * 60, 10 * 60 + 30] },
  "Next day": { label: "Next day", desc: "Next working day, 08:00–18:00", cutoff: null, daysAhead: 1, window: [8 * 60, 18 * 60] },
  Economy: { label: "Economy (2 days)", desc: "Within two working days, 08:00–18:00", cutoff: null, daysAhead: 2, window: [8 * 60, 18 * 60] },
};

/** Calendar day `ahead` days from `from` (the network runs seven days a week). DST-safe. */
export function workingDay(from: Date, ahead: number): string {
  return isoDate(new Date(from.getFullYear(), from.getMonth(), from.getDate() + ahead));
}

export function defaultWindow(service: ServiceLevel, now = clockNow()): TimeWindow {
  const info = SERVICE_INFO[service];
  const date = info.daysAhead === 0 ? isoDate(now) : workingDay(now, info.daysAhead);
  return { date, from: info.window[0], to: info.window[1] };
}

export interface BookingInput {
  service: ServiceLevel;
  window: TimeWindow;
  items: Pick<ShipmentItem, "description" | "qty" | "weightKg" | "volumeM3">[];
  recipient: { name: string; line1: string; town: string; postcode: string };
}

export function validateBooking(b: BookingInput, now = clockNow()): string[] {
  const errors: string[] = [];
  const today = isoDate(now);
  if (!b.recipient.name.trim()) errors.push("Recipient name is required");
  if (!b.recipient.line1.trim()) errors.push("Delivery address is required");
  if (!/^[A-Z]{1,2}\d{1,2}[A-Z]?\s?\d[A-Z]{2}$/i.test(b.recipient.postcode.trim())) errors.push("Enter a valid UK postcode");
  if (!b.items.length) errors.push("Add at least one item");
  for (const [i, it] of b.items.entries()) {
    if (!it.description.trim()) errors.push(`Item ${i + 1}: description is required`);
    if (!(it.qty >= 1)) errors.push(`Item ${i + 1}: quantity must be at least 1`);
    if (!(it.weightKg > 0)) errors.push(`Item ${i + 1}: weight must be more than 0 kg`);
    if (!(it.volumeM3 > 0)) errors.push(`Item ${i + 1}: volume must be more than 0 m³`);
  }
  const t = itemTotals(b.items.map((i) => ({ ...i })));
  if (t.weightKg > 2400) errors.push("Consignments over 2,400 kg need a dedicated vehicle — contact customer service");
  if (b.window.to - b.window.from < 60) errors.push("The delivery window must be at least one hour");
  if (b.window.from < 7 * 60 || b.window.to > 20 * 60) errors.push("Deliveries run between 07:00 and 20:00");
  if (b.window.date < today) errors.push("The delivery date can't be in the past");
  if (b.window.date === today) {
    if (b.service !== "Same day") errors.push("Only Same day service can be delivered today");
    else if (minutesOf(now) > (SERVICE_INFO["Same day"].cutoff ?? 0)) errors.push("Same day bookings close at 14:00");
  }
  if (b.window.date === today && b.window.to <= minutesOf(now) + 60) errors.push("That window has already passed or closes within the hour");
  if (b.window.date > workingDay(now, 14)) errors.push("Bookings open up to 14 days ahead");
  return errors;
}

/* ───────── Shipment status machine ───────── */

export const TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
  Booked: ["Received", "Cancelled"],
  Received: ["Sorted", "Planned", "Cancelled"],
  Sorted: ["Planned", "Cancelled"],
  Planned: ["Loaded", "Sorted", "Received", "Cancelled"],
  Loaded: ["Out for delivery", "Sorted"],
  "Out for delivery": ["Delivered", "Failed attempt"],
  "Failed attempt": ["Received", "Sorted", "Planned", "Returned"],
  Delivered: [],
  Returned: [],
  Cancelled: [],
};
export function canTransition(from: ShipmentStatus, to: ShipmentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export const CUSTOMER_STAGE: Record<ShipmentStatus, { label: string; step: number }> = {
  Booked: { label: "Booked — awaiting collection", step: 0 },
  Received: { label: "At our depot", step: 1 },
  Sorted: { label: "At our depot", step: 1 },
  Planned: { label: "Scheduled for delivery", step: 2 },
  Loaded: { label: "Loaded on the vehicle", step: 2 },
  "Out for delivery": { label: "Out for delivery", step: 3 },
  Delivered: { label: "Delivered", step: 4 },
  "Failed attempt": { label: "Delivery attempted", step: 3 },
  Returned: { label: "Returned to sender", step: 4 },
  Cancelled: { label: "Cancelled", step: 0 },
};

/* ───────── Pricing (rate cards) ───────── */

export function distanceCharge(card: RateCard, km: number): number {
  for (const b of card.distanceBands) if (km <= b.upToKm) return b.charge;
  return card.distanceBands[card.distanceBands.length - 1]?.charge ?? 0;
}

export function priceShipment(card: RateCard, service: ServiceLevel, weightKg: number, km: number) {
  const base = card.base[service];
  const weight = round2(Math.max(0, weightKg - card.includedKg) * card.perKg);
  const distance = distanceCharge(card, km);
  const gross = base + weight + distance;
  const discount = round2((gross * card.discountPct) / 100);
  const net = round2(gross - discount);
  const fuel = round2((net * card.fuelSurchargePct) / 100);
  return { base, weight, distance, discount, net, fuel, total: round2(net + fuel) };
}

export function depotKm(depot: Pt, stop: Pt) {
  return roadKm(depot, stop);
}

/* ───────── Fleet eligibility ───────── */

export const VEHICLE_LICENCE: Record<VehicleType, Licence> = { Van: "B", "E-van": "B", "7.5t rigid": "C1", "18t rigid": "C" };
const LICENCE_COVERS: Record<Licence, Licence[]> = { B: ["B"], C1: ["B", "C1"], C: ["B", "C1", "C"] };

export function driverCanDrive(driver: Pick<Driver, "licences">, vehicle: Pick<Vehicle, "licence">): boolean {
  return driver.licences.some((l) => LICENCE_COVERS[l].includes(vehicle.licence));
}

export function shiftOn(shifts: DriverShift[], driverId: string, date: string): DriverShift | undefined {
  return shifts.find((s) => s.driverId === driverId && s.date === date && s.status !== "Absent");
}

const ACTIVE_ROUTE = ["Planned", "Approved", "Loading", "Dispatched"];
export function activeRouteFor(routes: Route[], key: "vehicleId" | "driverId", id: string, date: string): Route | undefined {
  return routes.find((r) => r[key] === id && r.date === date && ACTIVE_ROUTE.includes(r.status));
}

/* ───────── Schedules & ETAs ───────── */

export interface SchedStop {
  shipmentId: string;
  lat: number;
  lng: number;
  window: TimeWindow;
  weightKg: number;
  zone: string;
}

export interface Leg {
  shipmentId: string;
  km: number;
  arrive: number; // ms
  start: number; // service starts (after any wait)
  depart: number;
  waitMin: number;
  lateMin: number;
}

export interface Schedule {
  legs: Leg[];
  km: number;
  finish: number; // back at depot
  late: number;
  lateMin: number;
}

export function windowMs(w: TimeWindow) {
  return { from: new Date(atMinutes(w.date, w.from)).getTime(), to: new Date(atMinutes(w.date, w.to)).getTime() };
}

export function serviceMinutes(weightKg: number, base: number) {
  return base + Math.ceil(weightKg / 40);
}

/** Builds a timed schedule: travel, wait for the window to open, service time, return to depot. */
export function schedule(from: Pt, startMs: number, stops: SchedStop[], opts: { serviceMin: number; delayMin?: number; delayZones?: string[]; returnTo?: Pt | null }): Schedule {
  let t = startMs;
  let pos = from;
  let km = 0;
  let delayLeft = opts.delayMin ?? 0;
  const legs: Leg[] = [];
  for (const s of stops) {
    const d = roadKm(pos, s);
    km += d;
    let travel = legMinutes(d);
    if (delayLeft > 0 && (!opts.delayZones || opts.delayZones.includes(s.zone))) {
      travel += delayLeft;
      delayLeft = 0;
    }
    const arrive = t + travel * MIN;
    const w = windowMs(s.window);
    const start = Math.max(arrive, w.from);
    const waitMin = Math.round((start - arrive) / MIN);
    const lateMin = Math.max(0, Math.round((start - w.to) / MIN));
    const depart = start + serviceMinutes(s.weightKg, opts.serviceMin) * MIN;
    legs.push({ shipmentId: s.shipmentId, km: d, arrive, start, depart, waitMin, lateMin });
    t = depart;
    pos = s;
  }
  let finish = t;
  if (opts.returnTo) {
    const back = roadKm(pos, opts.returnTo);
    km += back;
    finish = t + legMinutes(back) * MIN;
  }
  return { legs, km: Math.round(km * 10) / 10, finish, late: legs.filter((l) => l.lateMin > 0).length, lateMin: legs.reduce((a, l) => a + l.lateMin, 0) };
}

const cost = (s: Schedule) => s.km + s.lateMin * 3 + s.late * 60 + s.legs.reduce((a, l) => a + l.waitMin * 0.15, 0);

/** Orders stops: earliest-deadline greedy with travel awareness, then 2-opt improvement. */
export function sequence(from: Pt, startMs: number, stops: SchedStop[], opts: { serviceMin: number; delayMin?: number; delayZones?: string[]; returnTo?: Pt | null }): SchedStop[] {
  if (stops.length <= 1) return [...stops];
  const left = [...stops];
  const order: SchedStop[] = [];
  let pos: Pt = from;
  let t = startMs;
  while (left.length) {
    let best = 0;
    let bestScore = Infinity;
    for (const [i, s] of left.entries()) {
      const d = roadKm(pos, s);
      const arrive = t + legMinutes(d) * MIN;
      const w = windowMs(s.window);
      const slack = (w.to - arrive) / MIN; // minutes before the window closes
      const wait = Math.max(0, (w.from - arrive) / MIN);
      const score = d + (slack < 0 ? 500 - slack : slack < 45 ? 45 - slack : 0) * 0.8 + wait * 0.4 + (w.to - startMs) / MIN / 25;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    const s = left.splice(best, 1)[0];
    const d = roadKm(pos, s);
    const w = windowMs(s.window);
    t = Math.max(t + legMinutes(d) * MIN, w.from) + serviceMinutes(s.weightKg, opts.serviceMin) * MIN;
    pos = s;
    order.push(s);
  }
  // 2-opt
  let bestOrder = order;
  let bestCost = cost(schedule(from, startMs, bestOrder, opts));
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 40) {
    improved = false;
    for (let i = 0; i < bestOrder.length - 1; i++) {
      for (let j = i + 1; j < bestOrder.length; j++) {
        const cand = [...bestOrder.slice(0, i), ...bestOrder.slice(i, j + 1).reverse(), ...bestOrder.slice(j + 1)];
        const c = cost(schedule(from, startMs, cand, opts));
        if (c + 0.01 < bestCost) {
          bestCost = c;
          bestOrder = cand;
          improved = true;
        }
      }
    }
  }
  return bestOrder;
}

/* ───────── State helpers ───────── */

export function stopFor(state: Pick<RouteSphereState, "stops">, sh: Shipment): Stop {
  return state.stops.find((s) => s.id === sh.stopId)!;
}

export function schedStop(state: Pick<RouteSphereState, "stops">, sh: Shipment): SchedStop {
  const st = stopFor(state, sh);
  return { shipmentId: sh.id, lat: st.address.lat, lng: st.address.lng, window: sh.window, weightKg: sh.weightKg, zone: st.address.zone };
}

/** Where the vehicle is now (simulated): last completed stop, or the depot. */
export function routePosition(state: Pick<RouteSphereState, "stops" | "shipments" | "depots">, route: Route): Pt {
  const depot = state.depots.find((d) => d.id === route.depotId)!;
  const done = route.stops.filter((s) => s.status === "Delivered" || s.status === "Failed").sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
  if (!done.length) return depot;
  const sh = state.shipments.find((x) => x.id === done[0].shipmentId)!;
  const st = stopFor(state, sh);
  return st.address;
}

/** Recalculates ETAs for the stops still to do. Used at approval, dispatch, each delivery, incidents and revisions. */
export function refreshEtas(state: Pick<RouteSphereState, "stops" | "shipments" | "depots" | "settings">, route: Route, now: Date, opts: { delayMin?: number; delayZones?: string[] } = {}): RouteStop[] {
  const pending = route.stops.filter((s) => s.status === "Pending" || s.status === "Arrived").sort((a, b) => a.seq - b.seq);
  if (!pending.length) return route.stops;
  const depot = state.depots.find((d) => d.id === route.depotId)!;
  const started = route.status === "Dispatched";
  const from = started ? routePosition(state, route) : depot;
  const startMs = started ? now.getTime() : Math.max(new Date(route.start).getTime(), now.getTime());
  const sched = schedule(from, startMs, pending.map((p) => schedStop(state, state.shipments.find((x) => x.id === p.shipmentId)!)), { serviceMin: state.settings.serviceMinutes, delayMin: opts.delayMin, delayZones: opts.delayZones, returnTo: depot });
  const eta = new Map(sched.legs.map((l) => [l.shipmentId, new Date(l.start).toISOString()]));
  return route.stops.map((s) => (eta.has(s.shipmentId) ? { ...s, eta: eta.get(s.shipmentId)! } : s));
}

export function routeFinish(state: Pick<RouteSphereState, "stops" | "shipments" | "depots" | "settings">, route: Route): Date {
  const pending = route.stops.filter((s) => s.status === "Pending" || s.status === "Arrived").sort((a, b) => a.seq - b.seq);
  const depot = state.depots.find((d) => d.id === route.depotId)!;
  if (!pending.length) return new Date(route.completedAt ?? route.start);
  const last = pending[pending.length - 1];
  const sh = state.shipments.find((x) => x.id === last.shipmentId)!;
  const back = legMinutes(roadKm(stopFor(state, sh).address, depot));
  return new Date(new Date(last.eta).getTime() + (serviceMinutes(sh.weightKg, state.settings.serviceMinutes) + back) * MIN);
}

/** Minutes a stop's current ETA is past its delivery window (0 when on time). */
export function stopLateBy(state: Pick<RouteSphereState, "shipments">, stop: RouteStop): number {
  const sh = state.shipments.find((x) => x.id === stop.shipmentId)!;
  return Math.max(0, Math.round((new Date(stop.eta).getTime() - windowMs(sh.window).to) / MIN));
}

export function atRiskStops(state: Pick<RouteSphereState, "shipments">, route: Route): RouteStop[] {
  return route.stops.filter((s) => (s.status === "Pending" || s.status === "Arrived") && stopLateBy(state, s) > 0);
}

/** The ETA window communicated to recipients — always labelled as an estimate. */
export function etaWindow(eta: string, bufferMin: number): { from: string; to: string; label: string } {
  const t = new Date(eta).getTime();
  const from = new Date(Math.floor((t - bufferMin * MIN) / (5 * MIN)) * 5 * MIN);
  const to = new Date(Math.ceil((t + bufferMin * MIN) / (5 * MIN)) * 5 * MIN);
  return { from: from.toISOString(), to: to.toISOString(), label: `${fmtTime(from)}–${fmtTime(to)}` };
}

export function routeLoad(state: Pick<RouteSphereState, "shipments">, route: Pick<Route, "stops">) {
  const ships = route.stops.filter((s) => s.status !== "Removed").map((s) => state.shipments.find((x) => x.id === s.shipmentId)!);
  return { kg: round2(ships.reduce((a, s) => a + s.weightKg, 0)), m3: round2(ships.reduce((a, s) => a + s.volumeM3, 0)), count: ships.length };
}

export function utilisation(kg: number, m3: number, v: Pick<Vehicle, "capacityKg" | "capacityM3">): number {
  return Math.round(Math.max(kg / v.capacityKg, m3 / v.capacityM3) * 100);
}

export function routeCost(route: Pick<Route, "distanceKm" | "start" | "completedAt">, vehicle: Pick<Vehicle, "costPerKm" | "fixedDaily">, driver: Pick<Driver, "hourlyCost">, finishMs?: number): { fuel: number; driver: number; fixed: number; total: number } {
  const end = finishMs ?? (route.completedAt ? new Date(route.completedAt).getTime() : new Date(route.start).getTime() + 6 * 3_600_000);
  const hours = Math.max(1, (end - new Date(route.start).getTime()) / 3_600_000 + 0.5);
  const fuel = round2(route.distanceKm * vehicle.costPerKm);
  const drv = round2(hours * driver.hourlyCost);
  return { fuel, driver: drv, fixed: vehicle.fixedDaily, total: round2(fuel + drv + vehicle.fixedDaily) };
}

/* ───────── Dispatch planning ───────── */

export interface Resource {
  vehicle: Vehicle;
  driver: Driver;
  shift: DriverShift;
}

export interface PlanGroup {
  vehicleId: string;
  driverId: string;
  shipmentIds: string[];
  kg: number;
  m3: number;
  utilPct: number;
  km: number;
  start: string;
  finish: string;
  late: number;
  lateMin: number;
  cost: number;
  zones: string[];
  etas: { shipmentId: string; eta: string; lateMin: number }[];
  issues: string[];
}

export interface PlanOption {
  id: string;
  title: string;
  strategy: string;
  groups: PlanGroup[];
  unassigned: { shipmentId: string; reason: string }[];
  vehicles: number;
  km: number;
  late: number;
  cost: number;
  recommended: boolean;
}

export interface PlanResult {
  depotId: string;
  date: string;
  shipmentIds: string[];
  resources: Resource[];
  options: PlanOption[];
  blockers: string[];
}

export const LOADING_MINUTES = 40;

export function eligibleForPlanning(state: Pick<RouteSphereState, "shipments">, depotId: string, date: string): Shipment[] {
  return state.shipments.filter((s) => s.depotId === depotId && s.window.date === date && (s.status === "Received" || s.status === "Sorted") && !s.routeId && !s.deletedAt);
}

export function availableResources(state: Pick<RouteSphereState, "vehicles" | "drivers" | "shifts" | "routes">, depotId: string, date: string, now: Date): Resource[] {
  const vehicles = state.vehicles.filter((v) => v.depotId === depotId && v.status === "Available" && !activeRouteFor(state.routes, "vehicleId", v.id, date)).sort((a, b) => a.capacityKg - b.capacityKg);
  const nowMin = date === isoDate(now) ? minutesOf(now) : 0;
  const drivers = state.drivers
    .filter((d) => d.depotId === depotId && d.status === "Active" && !activeRouteFor(state.routes, "driverId", d.id, date))
    .map((d) => ({ d, shift: shiftOn(state.shifts, d.id, date) }))
    .filter((x): x is { d: Driver; shift: DriverShift } => Boolean(x.shift) && x.shift!.end - Math.max(nowMin, x.shift!.start) >= 120)
    .sort((a, b) => a.d.licences.length - b.d.licences.length || b.shift.end - a.shift.end);
  const used = new Set<string>();
  const out: Resource[] = [];
  for (const v of vehicles) {
    const pick = drivers.find((x) => !used.has(x.d.id) && driverCanDrive(x.d, v));
    if (pick) {
      used.add(pick.d.id);
      out.push({ vehicle: v, driver: pick.d, shift: pick.shift });
    }
  }
  return out;
}

/** Sweep clustering: order stops by bearing from the depot and cut into k groups of similar weight. */
export function sweep(depot: Pt, stops: SchedStop[], k: number): SchedStop[][] {
  if (k <= 1) return [stops];
  const o = project(depot.lat, depot.lng);
  const withAngle = stops.map((s) => {
    const p = project(s.lat, s.lng);
    return { s, a: Math.atan2(p.y - o.y, p.x - o.x) };
  });
  withAngle.sort((a, b) => a.a - b.a);
  // start after the widest angular gap so groups don't straddle it
  let gapAt = 0;
  let gap = -1;
  for (let i = 0; i < withAngle.length; i++) {
    const next = withAngle[(i + 1) % withAngle.length];
    const g = (next.a - withAngle[i].a + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
    if (g > gap) {
      gap = g;
      gapAt = (i + 1) % withAngle.length;
    }
  }
  const ordered = [...withAngle.slice(gapAt), ...withAngle.slice(0, gapAt)].map((x) => x.s);
  const total = ordered.reduce((a, s) => a + s.weightKg, 0);
  const groups: SchedStop[][] = [];
  let cur: SchedStop[] = [];
  let acc = 0;
  for (const s of ordered) {
    const target = (total * (groups.length + 1)) / k;
    if (cur.length && groups.length < k - 1 && acc + s.weightKg / 2 > target) {
      groups.push(cur);
      cur = [];
    }
    cur.push(s);
    acc += s.weightKg;
  }
  groups.push(cur);
  return groups.filter((g) => g.length);
}

function buildGroups(state: Pick<RouteSphereState, "shipments" | "stops" | "settings">, depot: Depot, clusters: SchedStop[][], resources: Resource[], now: Date, date: string): { groups: PlanGroup[]; ok: boolean } {
  const used = new Set<string>();
  const groups: PlanGroup[] = [];
  const sorted = [...clusters].sort((a, b) => b.reduce((x, s) => x + s.weightKg, 0) - a.reduce((x, s) => x + s.weightKg, 0));
  const nowMin = date === isoDate(now) ? minutesOf(now) : 0;
  for (const cl of sorted) {
    const ships = cl.map((c) => state.shipments.find((s) => s.id === c.shipmentId)!);
    const kg = round2(ships.reduce((a, s) => a + s.weightKg, 0));
    const m3 = round2(ships.reduce((a, s) => a + s.volumeM3, 0));
    const res = resources.find((r) => !used.has(r.vehicle.id) && r.vehicle.capacityKg >= kg && r.vehicle.capacityM3 >= m3);
    if (!res) return { groups, ok: false };
    used.add(res.vehicle.id);
    const startMin = Math.max(res.shift.start, nowMin + LOADING_MINUTES, 7 * 60);
    const startMs = new Date(atMinutes(date, startMin)).getTime();
    const seq = sequence(depot, startMs, cl, { serviceMin: state.settings.serviceMinutes, returnTo: depot });
    const sch = schedule(depot, startMs, seq, { serviceMin: state.settings.serviceMinutes, returnTo: depot });
    const issues: string[] = [];
    const shiftEnd = new Date(atMinutes(date, res.shift.end)).getTime();
    if (sch.finish > shiftEnd) issues.push(`Finishes ${Math.round((sch.finish - shiftEnd) / MIN)} min after ${res.driver.name.split(" ")[0]}'s shift ends`);
    if (res.vehicle.rangeKm && sch.km > res.vehicle.rangeKm * 0.9) issues.push(`Route is ${Math.round(sch.km)} km — beyond the e-van's safe range`);
    const c = routeCost({ distanceKm: sch.km, start: new Date(startMs).toISOString(), completedAt: new Date(sch.finish).toISOString() }, res.vehicle, res.driver);
    groups.push({
      vehicleId: res.vehicle.id,
      driverId: res.driver.id,
      shipmentIds: seq.map((s) => s.shipmentId),
      kg,
      m3,
      utilPct: utilisation(kg, m3, res.vehicle),
      km: sch.km,
      start: new Date(startMs).toISOString(),
      finish: new Date(sch.finish).toISOString(),
      late: sch.late,
      lateMin: sch.lateMin,
      cost: c.total,
      zones: [...new Set(seq.map((s) => s.zone))],
      etas: sch.legs.map((l) => ({ shipmentId: l.shipmentId, eta: new Date(l.start).toISOString(), lateMin: l.lateMin })),
      issues,
    });
  }
  return { groups, ok: true };
}

/** Produces the plan options a dispatcher (and the Dispatch Planning Agent) chooses between. */
export function planDispatch(state: Pick<RouteSphereState, "shipments" | "stops" | "settings" | "depots" | "vehicles" | "drivers" | "shifts" | "routes">, depotId: string, date: string, now = clockNow()): PlanResult {
  const depot = state.depots.find((d) => d.id === depotId)!;
  const ships = eligibleForPlanning(state, depotId, date);
  const resources = availableResources(state, depotId, date, now);
  const blockers: string[] = [];
  const result: PlanResult = { depotId, date, shipmentIds: ships.map((s) => s.id), resources, options: [], blockers };
  if (!ships.length) {
    blockers.push("No received shipments are waiting to be planned for this depot and date.");
    return result;
  }
  if (!resources.length) {
    blockers.push("No vehicle with an available, correctly licensed driver on shift.");
    return result;
  }
  const maxKg = Math.max(...resources.map((r) => r.vehicle.capacityKg));
  const maxM3 = Math.max(...resources.map((r) => r.vehicle.capacityM3));
  const unassigned: PlanOption["unassigned"] = [];
  const plannable: SchedStop[] = [];
  for (const s of ships) {
    if (s.weightKg > maxKg || s.volumeM3 > maxM3) unassigned.push({ shipmentId: s.id, reason: "Larger than any available vehicle" });
    else plannable.push(schedStop(state, s));
  }
  const candidates: { k: number; groups: PlanGroup[] }[] = [];
  for (let k = 1; k <= resources.length; k++) {
    const { groups, ok } = buildGroups(state, depot, sweep(depot, plannable, k), resources, now, date);
    if (ok) candidates.push({ k, groups });
  }
  if (!candidates.length) {
    blockers.push("The shipments don't fit the available vehicles — add a vehicle or split the load.");
    return result;
  }
  const summarise = (c: { k: number; groups: PlanGroup[] }) => ({ vehicles: c.groups.length, km: round2(c.groups.reduce((a, g) => a + g.km, 0)), late: c.groups.reduce((a, g) => a + g.late, 0), cost: round2(c.groups.reduce((a, g) => a + g.cost, 0)), issues: c.groups.reduce((a, g) => a + g.issues.length, 0) });
  const fewest = candidates[0];
  const onTime = candidates.find((c) => summarise(c).late === 0 && summarise(c).issues === 0) ?? [...candidates].sort((a, b) => summarise(a).late - summarise(b).late || summarise(a).vehicles - summarise(b).vehicles)[0];
  const mk = (id: string, title: string, strategy: string, c: { k: number; groups: PlanGroup[] }): PlanOption => ({ id, title, strategy, groups: c.groups, unassigned, ...summarise(c), recommended: false });
  if (fewest.k === onTime.k) result.options.push(mk("opt-A", fewest.k === 1 ? "Single vehicle" : `${fewest.k} vehicles`, "Fewest vehicles that meet every delivery window", fewest));
  else {
    result.options.push(mk("opt-A", `Fewest vehicles (${fewest.k})`, "Packs the load onto as few vehicles as capacity allows", fewest));
    result.options.push(mk("opt-B", `On-time first (${onTime.k})`, "Adds vehicles until every delivery window is met", onTime));
  }
  const best = [...result.options].sort((a, b) => a.late - b.late || a.vehicles - b.vehicles || a.cost - b.cost)[0];
  best.recommended = true;
  return result;
}

/** Re-validates a (possibly edited) group before routes are created. */
export function validateGroup(state: Pick<RouteSphereState, "vehicles" | "drivers" | "shifts" | "routes" | "shipments">, g: Pick<PlanGroup, "vehicleId" | "driverId" | "shipmentIds">, date: string): string[] {
  const errors: string[] = [];
  const v = state.vehicles.find((x) => x.id === g.vehicleId);
  const d = state.drivers.find((x) => x.id === g.driverId);
  if (!v) return ["Vehicle not found"];
  if (!d) return ["Driver not found"];
  if (v.status !== "Available") errors.push(`${v.fleetNo} is ${v.status.toLowerCase()} and can't be assigned`);
  if (activeRouteFor(state.routes, "vehicleId", v.id, date)) errors.push(`${v.fleetNo} already has a route today`);
  if (activeRouteFor(state.routes, "driverId", d.id, date)) errors.push(`${d.name} already has a route today`);
  if (!driverCanDrive(d, v)) errors.push(`${d.name} isn't licensed for a ${v.type} (needs category ${v.licence})`);
  if (!shiftOn(state.shifts, d.id, date)) errors.push(`${d.name} isn't on shift that day`);
  const ships = g.shipmentIds.map((id) => state.shipments.find((s) => s.id === id)!);
  const kg = ships.reduce((a, s) => a + s.weightKg, 0);
  const m3 = ships.reduce((a, s) => a + s.volumeM3, 0);
  if (kg > v.capacityKg) errors.push(`Load ${Math.round(kg)} kg exceeds ${v.fleetNo}'s ${v.capacityKg} kg payload`);
  if (m3 > v.capacityM3) errors.push(`Load ${m3.toFixed(1)} m³ exceeds ${v.fleetNo}'s ${v.capacityM3} m³ load space`);
  for (const s of ships) if (s.routeId || !["Received", "Sorted"].includes(s.status)) errors.push(`${s.ref} is no longer waiting to be planned`);
  return errors;
}

/* ───────── Delay recovery ───────── */

export interface RecoveryOption {
  id: string;
  kind: "transfer" | "resequence" | "notify" | "rebook";
  title: string;
  detail: string;
  lateBefore: number;
  lateAfter: number;
  finishBefore: string;
  finishAfter: string;
  kmBefore: number;
  kmAfter: number;
  moves: { shipmentId: string; toRouteId?: string }[];
  newOrder?: string[]; // shipment ids for this route after the change
  otherOrder?: string[]; // receiving route order (transfer)
  otherRouteId?: string;
}

function pendingOf(route: Route) {
  return route.stops.filter((s) => s.status === "Pending" || s.status === "Arrived").sort((a, b) => a.seq - b.seq);
}

/** Verified recovery options for a delayed route; the Route Exception Agent may only choose among these. */
export function recoveryOptions(state: Pick<RouteSphereState, "shipments" | "stops" | "settings" | "depots" | "routes" | "vehicles" | "incidents">, routeId: string, now = clockNow()): { options: RecoveryOption[]; atRisk: string[]; delayZones: string[] } {
  const route = state.routes.find((r) => r.id === routeId)!;
  const depot = state.depots.find((d) => d.id === route.depotId)!;
  const pending = pendingOf(route);
  const atRisk = pending.filter((s) => stopLateBy(state, s) > 0).map((s) => s.shipmentId);
  const delayZones = [...new Set(state.incidents.filter((i) => i.active).flatMap((i) => i.zones))];
  const out: RecoveryOption[] = [];
  if (!atRisk.length) return { options: out, atRisk, delayZones };
  const started = route.status === "Dispatched";
  const from = started ? routePosition(state, route) : depot;
  const startMs = started ? now.getTime() : Math.max(new Date(route.start).getTime(), now.getTime());
  const sOpts = { serviceMin: state.settings.serviceMinutes, delayMin: route.delayMin, delayZones, returnTo: depot };
  const toSched = (ids: string[]) => ids.map((id) => schedStop(state, state.shipments.find((s) => s.id === id)!));
  const ids = pending.map((p) => p.shipmentId);
  const base = schedule(from, startMs, toSched(ids), sOpts);
  const before = { lateBefore: base.late, finishBefore: new Date(base.finish).toISOString(), kmBefore: base.km };
  // A fresh estimate from the vehicle's current position is back inside every window: nothing to recover.
  if (base.late === 0) return { options: out, atRisk: [], delayZones };

  // 1. Transfer to another route from the same depot that hasn't left yet (stops not yet loaded):
  //    either the stops inside the delayed area (removes the delay from this round) or the at-risk stops.
  const canMove = (id: string) => !(started && route.loaded.includes(id));
  const inZone = ids.filter((id) => canMove(id) && delayZones.includes(stopFor(state, state.shipments.find((s) => s.id === id)!).address.zone));
  const movable = atRisk.filter(canMove);
  const sets: string[][] = [];
  if (inZone.length && inZone.length < ids.length) sets.push(inZone);
  for (let n = movable.length; n >= 1; n--) sets.push(movable.slice(0, n));
  const others = state.routes.filter((r) => r.id !== route.id && r.depotId === route.depotId && r.date === route.date && (r.status === "Approved" || r.status === "Planned" || r.status === "Loading"));
  for (const other of others) {
    const v = state.vehicles.find((x) => x.id === other.vehicleId)!;
    const load = routeLoad(state, other);
    const oPending = pendingOf(other).map((p) => p.shipmentId);
    const oStart = Math.max(new Date(other.start).getTime(), now.getTime());
    const oOpts = { serviceMin: state.settings.serviceMinutes, delayMin: other.delayMin, delayZones, returnTo: depot };
    const oBase = schedule(depot, oStart, toSched(oPending), oOpts);
    let best: RecoveryOption | null = null;
    for (const move of sets) {
      const addKg = move.reduce((a, id) => a + state.shipments.find((s) => s.id === id)!.weightKg, 0);
      const addM3 = move.reduce((a, id) => a + state.shipments.find((s) => s.id === id)!.volumeM3, 0);
      if (load.kg + addKg > v.capacityKg || load.m3 + addM3 > v.capacityM3) continue;
      const oSeq = sequence(depot, oStart, toSched([...oPending, ...move]), oOpts);
      const oAfter = schedule(depot, oStart, oSeq, oOpts);
      const keep = ids.filter((id) => !move.includes(id));
      const mSeq = keep.length ? sequence(from, startMs, toSched(keep), sOpts) : [];
      const mAfter = schedule(from, startMs, mSeq, sOpts);
      const lateAfter = mAfter.late + oAfter.late;
      if (!(lateAfter < base.late + oBase.late)) continue;
      if (best && (lateAfter > best.lateAfter || (lateAfter === best.lateAfter && move.length >= best.moves.length))) continue;
      const n = move.length;
      const why = move === inZone ? `${n === 1 ? "the stop" : `the ${n} stops`} in the delayed area` : `${n} at-risk stop${n === 1 ? "" : "s"}`;
      best = { id: `transfer:${other.id}:${n}`, kind: "transfer", title: `Move ${why} to ${v.fleetNo} (${other.ref})`, detail: `${other.ref} hasn't left the depot and has room (${Math.round(load.kg + addKg)} of ${v.capacityKg} kg). ${n === 1 ? "That stop is" : "Those stops are"} re-sequenced into its round; ${route.ref} keeps the rest.`, ...before, lateAfter, finishAfter: new Date(mAfter.finish).toISOString(), kmAfter: mAfter.km, moves: move.map((id) => ({ shipmentId: id, toRouteId: other.id })), newOrder: mSeq.map((s) => s.shipmentId), otherOrder: oSeq.map((s) => s.shipmentId), otherRouteId: other.id };
    }
    if (best) out.push(best);
  }

  // 2. Re-sequence the remaining stops around the delay
  const reseq = sequence(from, startMs, toSched(ids), sOpts);
  const rAfter = schedule(from, startMs, reseq, sOpts);
  if (rAfter.late < base.late && reseq.map((s) => s.shipmentId).join() !== ids.join()) out.push({ id: "resequence", kind: "resequence", title: "Re-sequence the remaining stops", detail: "Delivers the tightest windows first and routes around the delayed area.", ...before, lateAfter: rAfter.late, finishAfter: new Date(rAfter.finish).toISOString(), kmAfter: rAfter.km, moves: [], newOrder: reseq.map((s) => s.shipmentId) });

  // 3. Rebook the at-risk stops to the next working day
  const keep = ids.filter((id) => !atRisk.includes(id));
  const kAfter = schedule(from, startMs, toSched(keep), sOpts);
  out.push({ id: "rebook", kind: "rebook", title: `Rebook ${atRisk.length} at-risk stop${atRisk.length === 1 ? "" : "s"} for tomorrow`, detail: "Recipients are told before the window is missed; no failed attempt is recorded.", ...before, lateAfter: kAfter.late, finishAfter: new Date(kAfter.finish).toISOString(), kmAfter: kAfter.km, moves: atRisk.map((id) => ({ shipmentId: id })), newOrder: keep });

  // 4. Keep the plan and tell recipients the revised ETA
  out.push({ id: "notify", kind: "notify", title: "Keep the plan and send revised ETAs", detail: `Sends each affected recipient a revised estimated window. ${base.late} stop${base.late === 1 ? "" : "s"} will still miss the booked window.`, ...before, lateAfter: base.late, finishAfter: before.finishBefore, kmAfter: base.km, moves: atRisk.map((id) => ({ shipmentId: id })), newOrder: ids });
  return { options: out, atRisk, delayZones };
}

/* ───────── Proof of delivery ───────── */

export const FAIL_REASONS: FailReason[] = ["No one home", "Access issue", "Refused", "Damaged on arrival", "Address not found", "Out of time"];

export function validatePod(p: { outcome: "Delivered" | "Failed"; recipientName: string; signature: string | null; photo: boolean; safePlace: string | null; failReason: FailReason | null }): string[] {
  const e: string[] = [];
  if (p.outcome === "Delivered") {
    if (p.safePlace) {
      if (!p.photo) e.push("A photo is required when leaving in a safe place");
    } else {
      if (p.recipientName.trim().length < 2) e.push("Enter the name of the person who received it");
      if (!p.signature) e.push("Capture a signature (or choose a safe place with a photo)");
    }
  } else if (!p.failReason) e.push("Choose why the delivery couldn't be made");
  return e;
}

export const MAX_ATTEMPTS = 2;
export const DISPUTE_DAYS = 14;

export function canDispute(pod: { outcome: string; at: string; dispute: unknown }, now = clockNow()): string | null {
  if (pod.outcome !== "Delivered") return "Only completed deliveries can be disputed";
  if (pod.dispute) return "A dispute is already open for this delivery";
  if (now.getTime() - new Date(pod.at).getTime() > DISPUTE_DAYS * 86_400_000) return `Disputes must be raised within ${DISPUTE_DAYS} days of delivery`;
  return null;
}

/* ───────── Exceptions ───────── */

export function slaDue(severity: Severity, sla: Settings["exceptionSla"], from = clockNow()): string {
  return new Date(from.getTime() + sla[severity] * 3_600_000).toISOString();
}
export function isOverdue(x: Pick<ExceptionCase, "status" | "slaDue">, now = clockNow()): boolean {
  return x.status !== "Resolved" && new Date(x.slaDue).getTime() < now.getTime();
}
export function resolutionHours(x: Pick<ExceptionCase, "openedAt" | "resolvedAt">): number | null {
  if (!x.resolvedAt) return null;
  return round2((new Date(x.resolvedAt).getTime() - new Date(x.openedAt).getTime()) / 3_600_000);
}
export const SEVERITY_FOR: Record<string, Severity> = { "Late risk": "Medium", "Late delivery": "Medium", Damaged: "High", Missing: "High", "Failed delivery": "Medium", Capacity: "High", "Vehicle issue": "High", Dispute: "Medium" };

/* ───────── Warehouse ───────── */

export const LANES = ["L1 Central", "L2 North", "L3 South", "L4 Black Country", "L5 Coventry", "L6 Same day", "L7 Returns"];

export function laneFor(sh: Pick<Shipment, "service" | "status">, zone: string): string {
  if (sh.status === "Failed attempt") return "L7 Returns";
  if (sh.service === "Same day") return "L6 Same day";
  const z = zone as Zone;
  if (z === "North") return "L2 North";
  if (z === "South") return "L3 South";
  if (z === "Black Country" || z === "Shropshire") return "L4 Black Country";
  if (z === "Coventry & Warwickshire") return "L5 Coventry";
  return "L1 Central";
}

/** Loading order: last drop goes on first. */
export function loadingOrder(route: Pick<Route, "stops">): string[] {
  return route.stops.filter((s) => s.status === "Pending" || s.status === "Arrived").sort((a, b) => b.seq - a.seq).map((s) => s.shipmentId);
}

export interface Priority {
  id: string;
  kind: "load" | "sort" | "inbound" | "transfer" | "damaged";
  title: string;
  detail: string;
  urgency: number; // lower = sooner
}

export function warehousePriorities(state: Pick<RouteSphereState, "shipments" | "routes" | "vehicles" | "transfers" | "exceptions" | "customers" | "depots">, depotId: string, now = clockNow()): Priority[] {
  const out: Priority[] = [];
  const today = isoDate(now);
  for (const r of state.routes.filter((x) => x.depotId === depotId && x.date === today && (x.status === "Approved" || x.status === "Loading"))) {
    const v = state.vehicles.find((x) => x.id === r.vehicleId);
    const total = r.stops.filter((s) => s.status !== "Removed").length;
    const mins = Math.round((new Date(r.start).getTime() - now.getTime()) / MIN);
    out.push({ id: `load:${r.id}`, kind: "load", title: `Load ${r.ref} (${v?.fleetNo})`, detail: `${r.loaded.length}/${total} scanned · departs ${fmtTime(r.start)}${mins < 0 ? " — overdue" : ` (in ${mins} min)`}`, urgency: mins });
  }
  const received = state.shipments.filter((s) => s.depotId === depotId && s.status === "Received" && !s.routeId);
  const lanes = new Map<string, number>();
  for (const s of received) lanes.set(s.window.date === today ? "today" : "later", (lanes.get(s.window.date === today ? "today" : "later") ?? 0) + 1);
  if (lanes.get("today")) out.push({ id: "sort:today", kind: "sort", title: `Sort ${lanes.get("today")} shipments for today`, detail: "Received but not yet in a lane — needed before planning", urgency: 30 });
  if (lanes.get("later")) out.push({ id: "sort:later", kind: "sort", title: `Sort ${lanes.get("later")} shipments for later days`, detail: "Can wait until outbound loading is done", urgency: 400 });
  const booked = state.shipments.filter((s) => s.depotId === depotId && s.status === "Booked" && s.window.date >= today);
  const byCustomer = new Map<string, number>();
  for (const s of booked) byCustomer.set(s.customerId, (byCustomer.get(s.customerId) ?? 0) + 1);
  for (const [cid, n] of [...byCustomer.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)) {
    const c = state.customers.find((x) => x.id === cid);
    const sameDay = booked.filter((s) => s.customerId === cid && s.window.date === today).length;
    out.push({ id: `inbound:${cid}`, kind: "inbound", title: `Receive ${n} from ${c?.name}`, detail: sameDay ? `${sameDay} due out today` : "For later delivery days", urgency: sameDay ? 20 : 300 });
  }
  for (const t of state.transfers.filter((x) => (x.toDepotId === depotId || x.fromDepotId === depotId) && x.status !== "Received")) {
    out.push({ id: `transfer:${t.id}`, kind: "transfer", title: `${t.ref}: ${t.shipmentIds.length} to ${t.toDepotId === depotId ? "receive" : "send"}`, detail: t.reason, urgency: 200 });
  }
  for (const x of state.exceptions.filter((e) => e.depotId === depotId && e.type === "Damaged" && e.status !== "Resolved")) {
    out.push({ id: `damaged:${x.id}`, kind: "damaged", title: `Inspect damaged goods — ${x.ref}`, detail: x.title, urgency: 60 });
  }
  return out.sort((a, b) => a.urgency - b.urgency);
}

/* ───────── Billing ───────── */

export function buildInvoice(customer: Customer, card: RateCard, shipments: Shipment[], vatPct: number) {
  const lines = shipments.map((s) => ({ shipmentId: s.id, ref: s.ref, description: `${s.service} · ${s.weightKg} kg`, amount: s.charge }));
  const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
  const fuel = round2((subtotal * card.fuelSurchargePct) / 100);
  const vat = round2(((subtotal + fuel) * vatPct) / 100);
  return { lines, subtotal, fuel, vat, total: round2(subtotal + fuel + vat), dueDays: customer.paymentTermsDays };
}

export function invoiceOverdue(inv: Pick<Invoice, "status" | "dueDate">, now = clockNow()): boolean {
  return inv.status === "Issued" && Boolean(inv.dueDate) && inv.dueDate! < isoDate(now);
}

/* ───────── Formatting helpers ───────── */

export function windowLabel(w: TimeWindow): string {
  return `${hhmm(w.from)}–${hhmm(w.to)}`;
}

export function neighbours(zone: string): string[] {
  return ZONE_NEIGHBOURS[zone as Zone] ?? [];
}
