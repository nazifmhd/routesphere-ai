"use client";

// Application service layer: a persisted, per-browser workspace. Every
// mutating action authorises the signed-in user (independently of what the
// screen shows), applies the deterministic rules, records tracking events and
// writes an audit event. Notifications are simulated and logged, never sent.

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { AiRun, Customer, ExceptionCase, ExceptionType, FailReason, Invoice, Notification, ProofOfDelivery, RateCard, Route, RouteSphereState, RouteStop, ServiceLevel, Settings, Severity, Shipment, TimeWindow, TrackingEvent, User, Vehicle } from "./types";
import { createSeed, ROUTE_COLORS, signaturePath, STATE_VERSION } from "./seed";
import { can, PermissionError, type Permission } from "./rbac";
import { atRiskStops, buildInvoice, canDispute, canTransition, etaWindow, itemTotals, laneFor, loadingOrder, planDispatch, priceShipment, recoveryOptions, refreshEtas, routeFinish, routeLoad, schedStop, schedule, serviceMinutes, SEVERITY_FOR, slaDue, stopFor, stopLateBy, validateBooking, validateGroup, validatePod, workingDay, type PlanGroup } from "./rules";
import { geocode, type ParsedRow } from "./fixtures";
import { roadKm, ZONE_DEPOT, type Zone } from "./geo";
import { atMinutes, clockNow, fmtTime, isoDate, nowIso, rng, round2, setClock, uuid } from "./util";

export interface Session {
  userId: string | null;
  tourOpen: boolean;
}

export interface NewShipment {
  customerId: string;
  service: ServiceLevel;
  window: TimeWindow;
  customerRef: string;
  instructions: string;
  recipient: { name: string; contact: string; phone: string; email: string; line1: string; town: string; postcode: string; accessNotes: string };
  items: { description: string; qty: number; weightKg: number; volumeM3: number; fragile: boolean }[];
  source: Shipment["source"];
  batchId?: string | null;
}

export interface IncidentPreset {
  id: string;
  title: string;
  road: string;
  zones: Zone[];
  delayMin: number;
}

export const INCIDENT_PRESETS: IncidentPreset[] = [
  { id: "m42", title: "M42 J1–J3 closed after a collision (Bromsgrove–Redditch)", road: "M42", zones: ["South"], delayMin: 55 },
  { id: "m6", title: "M6 J6–J7 heavy congestion (Spaghetti Junction)", road: "M6", zones: ["Birmingham Central", "North"], delayMin: 35 },
  { id: "a38", title: "A38 Tyburn Road lane closure", road: "A38", zones: ["North"], delayMin: 30 },
  { id: "m5", title: "M5 J1–J2 slow traffic (West Bromwich)", road: "M5", zones: ["Black Country"], delayMin: 25 },
  { id: "a45", title: "A45 Coventry Road gas main works", road: "A45", zones: ["Coventry & Warwickshire"], delayMin: 30 },
];

type NewRec = "id" | "workspaceId" | "createdAt" | "updatedAt" | "deletedAt";

interface Actions {
  signIn(userId: string | null): void;
  setTour(open: boolean): void;
  reset(): void;
  log(action: string, entity: string, detail: string): void;
  updateSettings(patch: Partial<Settings>): void;
  tick(): number;

  // Shipments
  createShipment(input: NewShipment): string;
  importBatch(customerId: string, rows: ParsedRow[], fileName: string): { created: string[]; skipped: { line: number; reason: string }[]; batchId: string };
  cancelShipment(shipmentId: string, reason: string): void;
  updateAddress(shipmentId: string, patch: { line1: string; town: string; postcode: string; accessNotes: string }): void;
  rebookShipment(shipmentId: string, window: TimeWindow, note: string): void;
  returnToSender(shipmentId: string, note: string): void;
  sendNotification(shipmentId: string, channel: Notification["channel"], subject: string, body: string): void;

  // Depot
  receiveShipments(shipmentIds: string[], depotId: string): number;
  scanInbound(code: string, depotId: string): Shipment;
  sortShipments(shipmentIds: string[]): number;
  scanLoad(routeId: string, code: string): Shipment;
  loadAll(routeId: string): number;
  confirmDispatch(routeId: string): void;
  requestTransfer(fromDepotId: string, toDepotId: string, shipmentIds: string[], reason: string): string;
  advanceTransfer(transferId: string): void;

  // Dispatch & routes
  approvePlan(depotId: string, date: string, groups: Pick<PlanGroup, "vehicleId" | "driverId" | "shipmentIds">[], aiRunId?: string | null): string[];
  reorderStops(routeId: string, shipmentIds: string[], reason: string): void;
  removeFromRoute(routeId: string, shipmentId: string): void;
  cancelRoute(routeId: string, reason: string): void;
  simulateIncident(presetId: string): { routes: string[]; exceptions: string[] };
  clearIncident(incidentId: string): void;
  applyRecovery(routeId: string, optionId: string, aiRunId?: string | null): string;

  // Driver
  vehicleCheck(): void;
  arriveAtStop(routeId: string, stopId: string): void;
  recordPod(routeId: string, stopId: string, input: { outcome: "Delivered" | "Failed"; recipientName: string; signature: string | null; photo: boolean; safePlace: string | null; failReason: FailReason | null; note: string }): void;
  reportIssue(routeId: string, kind: "Delay" | "Vehicle issue" | "Damaged item" | "Access problem", note: string, shipmentId?: string | null): string;

  // Exceptions & disputes
  createException(input: { type: ExceptionType; title: string; detail: string; shipmentIds: string[]; routeId?: string | null; depotId?: string | null; severity?: Severity }): string;
  assignException(exceptionId: string, userId: string): void;
  addExceptionNote(exceptionId: string, text: string): void;
  resolveException(exceptionId: string, resolution: string): void;
  raiseDispute(shipmentId: string, reason: string): void;
  resolveDispute(shipmentId: string, outcome: "Upheld" | "Rejected", resolution: string): void;

  // Fleet
  setVehicleStatus(vehicleId: string, status: Vehicle["status"], note: string): void;

  // Billing
  createDraftInvoice(customerId: string): string;
  issueInvoice(invoiceId: string): void;
  markInvoicePaid(invoiceId: string): void;
  updateRateCard(rateCardId: string, patch: Partial<Pick<RateCard, "base" | "perKg" | "fuelSurchargePct" | "discountPct">>): void;

  // AI
  recordAiRun(run: Omit<AiRun, NewRec | "approval" | "feedback"> & { approval?: AiRun["approval"] }): string;
  setRunFeedback(runId: string, feedback: "up" | "down"): void;
  resolveRun(runId: string, approval: "approved" | "dismissed"): void;
}

export type Store = RouteSphereState & Session & Actions;

const MIN = 60_000;
const baseRec = (ws: string) => ({ id: uuid(), workspaceId: ws, createdAt: nowIso(), updatedAt: nowIso(), deletedAt: null });
const fresh = (): RouteSphereState & Session => {
  const s = createSeed(new Date());
  setClock(s.clock.anchor, s.clock.startedAt);
  return { ...s, userId: null, tourOpen: false };
};

export const useStore = create<Store>()(
  persist(
    (set, get) => {
      const me = (): User | null => {
        const s = get();
        return s.users.find((u) => u.id === s.userId) ?? null;
      };
      const audit = (action: string, entity: string, entityId: string | null, detail: string) => {
        const s = get();
        set({ audit: [{ ...baseRec(s.workspaceId), actorId: s.userId, action, entity, entityId, detail }, ...s.audit].slice(0, 700) });
      };
      /** Blocked attempts are written to the audit log before the error is raised. */
      const deny = (perm: Permission) => {
        const u = me();
        audit("access.denied", "permission", null, `${u?.name ?? "Anonymous"} was blocked from ${perm}`);
        return new PermissionError(perm);
      };
      const authorize = (...perms: Permission[]) => {
        const u = me();
        if (!perms.some((p) => can(u, p))) throw deny(perms[0]);
        return u!;
      };
      /** A business rule stopped the action: log it, then explain why. */
      const block = (entity: string, entityId: string | null, reason: string): never => {
        audit("rule.blocked", entity, entityId, reason);
        throw new Error(reason);
      };
      const ship = (id: string) => {
        const s = get().shipments.find((x) => x.id === id);
        if (!s) throw new Error("Shipment not found");
        return s;
      };
      const routeOf = (id: string) => {
        const r = get().routes.find((x) => x.id === id);
        if (!r) throw new Error("Route not found");
        return r;
      };
      const depotName = (id: string) => get().depots.find((d) => d.id === id)?.name ?? "Depot";
      const custName = (id: string) => get().customers.find((c) => c.id === id)?.name ?? "the sender";
      const patchShip = (id: string, patch: Partial<Shipment>) => set((s) => ({ shipments: s.shipments.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)) }));
      const patchRoute = (id: string, patch: Partial<Route>) => set((s) => ({ routes: s.routes.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)) }));
      const patchVehicle = (id: string, patch: Partial<Vehicle>) => set((s) => ({ vehicles: s.vehicles.map((x) => (x.id === id ? { ...x, ...patch, updatedAt: nowIso() } : x)) }));
      const event = (shipmentId: string, type: TrackingEvent["type"], location: string, note = "", customerVisible = true, system = false, at?: string) => {
        const s = get();
        set({ events: [...s.events, { ...baseRec(s.workspaceId), shipmentId, type, at: at ?? nowIso(), location, by: system ? null : s.userId, note, customerVisible }] });
      };
      const notify = (n: Omit<Notification, NewRec | "status" | "by"> & { system?: boolean }) => {
        const s = get();
        const { system, ...rest } = n;
        set({ notifications: [{ ...baseRec(s.workspaceId), ...rest, status: "Delivered" as const, by: system ? null : s.userId }, ...s.notifications].slice(0, 500) });
      };
      const transition = (sh: Shipment, to: Shipment["status"]) => {
        if (sh.status !== to && !canTransition(sh.status, to)) block("shipment", sh.id, `${sh.ref} can't move from ${sh.status} to ${to}`);
      };
      const openException = (x: { type: ExceptionType; title: string; detail: string; shipmentIds: string[]; routeId?: string | null; depotId?: string | null; severity?: Severity; ownerId?: string | null; source: ExceptionCase["source"] }) => {
        const s = get();
        const sev = x.severity ?? SEVERITY_FOR[x.type] ?? "Medium";
        const e: ExceptionCase = { ...baseRec(s.workspaceId), ref: `EX-${2201 + s.exceptions.length + Math.floor(Math.random() * 20)}`, type: x.type, severity: sev, title: x.title, detail: x.detail, shipmentIds: x.shipmentIds, routeId: x.routeId ?? null, depotId: x.depotId ?? null, ownerId: x.ownerId ?? null, status: "Open", openedAt: nowIso(), slaDue: slaDue(sev, s.settings.exceptionSla, clockNow()), resolvedAt: null, resolution: null, notes: [], source: x.source };
        while (get().exceptions.some((y) => y.ref === e.ref)) e.ref = `EX-${2201 + Math.floor(Math.random() * 9000)}`;
        set({ exceptions: [e, ...get().exceptions] });
        for (const id of x.shipmentIds) event(id, "Exception", "", x.title, false, true);
        audit("exception.opened", "exception", e.id, `${e.ref} ${e.type}: ${e.title}`);
        return e;
      };
      const dispatcherFor = (depotId: string) => get().users.find((u) => u.role === "dispatcher" && u.depotId === depotId)?.id ?? get().users.find((u) => u.role === "manager")?.id ?? null;
      const csOwner = () => get().users.find((u) => u.role === "cs")?.id ?? null;
      const delayZones = () => [...new Set(get().incidents.filter((i) => i.active).flatMap((i) => i.zones))];
      /** Recalculate a route's ETAs (including any live incident delay) and store them. */
      const recalc = (routeId: string) => {
        const s = get();
        const r = routeOf(routeId);
        const stops = refreshEtas(s, r, clockNow(), { delayMin: r.delayMin, delayZones: delayZones() });
        patchRoute(routeId, { stops });
        return routeOf(routeId);
      };
      const snapshot = (r: Route, reason: string) => {
        const s = get();
        const ids = r.stops.filter((x) => x.status !== "Removed").sort((a, b) => a.seq - b.seq).map((x) => x.shipmentId);
        const late = atRiskStops(s, r).length;
        return { rev: r.rev + 1, at: nowIso(), by: s.userId, reason, stopShipmentIds: ids, distanceKm: r.distanceKm, finish: routeFinish(s, r).toISOString(), lateStops: late };
      };
      const routeKm = (r: Route) => {
        const s = get();
        const depot = s.depots.find((d) => d.id === r.depotId)!;
        const live = r.stops.filter((x) => x.status !== "Removed").sort((a, b) => a.seq - b.seq);
        const sch = schedule(depot, new Date(r.start).getTime(), live.map((x) => schedStop(s, ship(x.shipmentId))), { serviceMin: s.settings.serviceMinutes, returnTo: depot });
        return sch.km;
      };
      /** Sets a new stop order on a route (pending stops only), re-estimates and records a plan revision. */
      const applyOrder = (routeId: string, order: string[], reason: string, extra: Partial<Route> = {}) => {
        const r = routeOf(routeId);
        const done = r.stops.filter((x) => x.status === "Delivered" || x.status === "Failed").sort((a, b) => a.seq - b.seq);
        const byShip = new Map(r.stops.map((x) => [x.shipmentId, x]));
        const pending: RouteStop[] = order.map((id, i) => {
          const ex = byShip.get(id);
          return ex ? { ...ex, seq: done.length + i + 1, status: ex.status === "Removed" ? "Pending" : ex.status } : { id: uuid(), seq: done.length + i + 1, shipmentId: id, plannedEta: nowIso(), eta: nowIso(), status: "Pending", arrivedAt: null, completedAt: null };
        });
        const next: Route = { ...r, ...extra, stops: [...done, ...pending] };
        patchRoute(routeId, { ...extra, stops: next.stops });
        let after = recalc(routeId);
        after = { ...after, distanceKm: routeKm(after) };
        patchRoute(routeId, { distanceKm: after.distanceKm, rev: after.rev + 1, history: [...after.history, snapshot(after, reason)] });
        return routeOf(routeId);
      };
      const sendEta = (sh: Shipment, eta: string, template: string, lead: string) => {
        const st = stopFor(get(), sh);
        const w = etaWindow(eta, get().settings.etaBufferMin);
        notify({ channel: "SMS", to: st.phone, audience: "Recipient", template, subject: lead, body: `${lead}: your delivery from ${custName(sh.customerId)} (${sh.ref}) is now estimated ${w.label}. Track: /track/${sh.ref}`, shipmentId: sh.id, customerId: sh.customerId, system: false });
        return w;
      };
      /** Completes a stop — from the driver app, or by the simulation for background rounds. */
      const completeStop = (routeId: string, stopId: string, input: { outcome: "Delivered" | "Failed"; recipientName: string; signature: string | null; photo: boolean; safePlace: string | null; failReason: FailReason | null; note: string }, system: boolean, atOverride?: string) => {
        const s = get();
        const r = routeOf(routeId);
        const stop = r.stops.find((x) => x.id === stopId)!;
        const sh = ship(stop.shipmentId);
        const st = stopFor(s, sh);
        const at = atOverride ?? nowIso();
        const comm = etaWindow(stop.eta, s.settings.etaBufferMin);
        const loc = `${st.address.town} ${st.address.postcode.split(" ")[0]}`;
        const pod: ProofOfDelivery = { ...baseRec(s.workspaceId), shipmentId: sh.id, routeId, outcome: input.outcome, recipientName: input.recipientName.trim(), signature: input.signature, photo: input.photo, safePlace: input.safePlace, failReason: input.outcome === "Failed" ? input.failReason : null, note: input.note, at, lat: st.address.lat, lng: st.address.lng, driverId: r.driverId, dispute: null };
        set({ pods: [pod, ...get().pods] });
        const stops = r.stops.map((x) => (x.id === stopId ? { ...x, status: input.outcome === "Delivered" ? ("Delivered" as const) : ("Failed" as const), arrivedAt: x.arrivedAt ?? at, completedAt: at } : x));
        const zones = delayZones();
        const absorbed = zones.includes(st.address.zone) ? 0 : r.delayMin;
        patchRoute(routeId, { stops, delayMin: absorbed });
        if (input.outcome === "Delivered") {
          patchShip(sh.id, { status: "Delivered", deliveredAt: at, attempts: sh.attempts + 1, etaAtDelivery: { from: comm.from, to: comm.to } });
          event(sh.id, "Delivered", loc, input.safePlace ? `Left in safe place: ${input.safePlace}` : `Signed for by ${input.recipientName.trim()}`, true, system, at);
          notify({ channel: "SMS", to: st.phone, audience: "Recipient", template: "delivered", subject: "Delivered", body: `${sh.ref} was delivered at ${fmtTime(at)}${input.safePlace ? ` and left in a safe place (${input.safePlace})` : ""}.`, shipmentId: sh.id, customerId: sh.customerId, system });
        } else {
          patchShip(sh.id, { status: "Failed attempt", attempts: sh.attempts + 1, lane: "L7 Returns" });
          event(sh.id, "Failed attempt", loc, input.failReason ?? "", true, system, at);
          notify({ channel: "SMS", to: st.phone, audience: "Recipient", template: "failed-attempt", subject: "We missed you", body: `We tried to deliver ${sh.ref} but couldn't (${(input.failReason ?? "").toLowerCase()}). Choose a new day: /track/${sh.ref}`, shipmentId: sh.id, customerId: sh.customerId, system });
          openException({ type: "Failed delivery", title: `Failed delivery — ${sh.ref} (${input.failReason})`, detail: `${input.note || `Driver recorded "${input.failReason}".`} Recipient has been sent a rebooking link.`, shipmentIds: [sh.id], routeId, depotId: r.depotId, ownerId: csOwner(), source: "Driver" });
        }
        // Simulated rounds keep their planned timings; live rounds are re-estimated from now.
        const after = system ? routeOf(routeId) : recalc(routeId);
        if (after.stops.every((x) => x.status !== "Pending" && x.status !== "Arrived")) {
          patchRoute(routeId, { status: "Completed", completedAt: new Date(new Date(at).getTime() + 25 * MIN).toISOString() });
          patchVehicle(r.vehicleId, { status: "Available" });
          audit("route.completed", "route", routeId, `${r.ref} completed`);
        }
      };

      return {
        ...fresh(),

        signIn(userId) {
          set({ userId });
          if (userId) audit("auth.login", "user", userId, `${get().users.find((u) => u.id === userId)?.name} signed in`);
        },
        setTour(open) {
          set({ tourOpen: open });
        },
        reset() {
          const userId = get().userId;
          set({ ...fresh(), userId });
          audit("workspace.reset", "workspace", null, "Starting data restored");
        },
        log(action, entity, detail) {
          audit(action, entity, null, detail);
        },
        updateSettings(patch) {
          authorize("settings.manage");
          set((s) => ({ settings: { ...s.settings, ...patch } }));
          audit("settings.update", "settings", null, Object.keys(patch).join(", "));
        },

        /** Background simulation: seeded rounds deliver on the operations clock; incidents expire. */
        tick() {
          const s = get();
          const now = clockNow();
          let changed = 0;
          for (const inc of s.incidents.filter((i) => i.active && new Date(i.endsAt).getTime() < now.getTime())) {
            set({ incidents: get().incidents.map((i) => (i.id === inc.id ? { ...i, active: false } : i)) });
            changed++;
          }
          if (!s.settings.autoSimulation) return changed;
          for (const r of get().routes.filter((x) => x.auto && x.status === "Dispatched")) {
            for (const stop of [...routeOf(r.id).stops].sort((a, b) => a.seq - b.seq)) {
              if (stop.status !== "Pending" && stop.status !== "Arrived") continue;
              const sh = ship(stop.shipmentId);
              const due = new Date(stop.eta).getTime() + serviceMinutes(sh.weightKg, s.settings.serviceMinutes) * MIN;
              if (due > now.getTime() || !stop.sim) break;
              const r2 = rng(sh.ref.length * 7919 + Number(sh.ref.replace(/\D/g, "")));
              completeStop(r.id, stop.id, { outcome: stop.sim.outcome, recipientName: stop.sim.recipient, signature: stop.sim.outcome === "Delivered" ? signaturePath(r2) : null, photo: stop.sim.outcome === "Failed", safePlace: null, failReason: stop.sim.reason ?? null, note: stop.sim.outcome === "Failed" ? "Card left" : "" }, true, new Date(Math.min(due, now.getTime())).toISOString());
              changed++;
            }
          }
          return changed;
        },

        /* ── Shipments ── */
        createShipment(input) {
          const u = authorize("shipments.create");
          if (u.role === "customer" && u.customerId !== input.customerId) throw deny("shipments.create");
          const s = get();
          const customer = s.customers.find((c) => c.id === input.customerId);
          if (!customer) throw new Error("Customer not found");
          if (customer.status === "On hold") block("customer", customer.id, `${customer.name}'s account is on hold — bookings are paused until accounts clears it`);
          const errors = validateBooking({ service: input.service, window: input.window, items: input.items, recipient: input.recipient }, clockNow());
          if (errors.length) block("shipment", null, errors[0]);
          const geo = geocode(input.recipient.postcode, input.recipient.town, input.recipient.line1);
          if (!geo) block("shipment", null, `${input.recipient.postcode} is outside our delivery area`);
          if (input.customerRef && s.shipments.some((x) => x.customerId === input.customerId && x.customerRef === input.customerRef && x.status !== "Cancelled")) block("shipment", null, `Reference ${input.customerRef} has already been booked — duplicate submission blocked`);
          const zone = geo!.town.zone;
          const depot = s.depots.find((d) => d.code === ZONE_DEPOT[zone])!;
          const stop = { ...baseRec(s.workspaceId), customerId: customer.id, name: input.recipient.name.trim(), contact: input.recipient.contact.trim() || input.recipient.name.trim(), phone: input.recipient.phone.trim(), email: input.recipient.email.trim(), address: { line1: input.recipient.line1.trim(), town: geo!.town.name, postcode: input.recipient.postcode.trim().toUpperCase(), lat: geo!.lat, lng: geo!.lng, zone }, accessNotes: input.recipient.accessNotes.trim() };
          const items = input.items.map((i) => ({ id: uuid(), description: i.description.trim(), qty: i.qty, weightKg: round2(i.weightKg), volumeM3: round2(i.volumeM3), fragile: i.fragile, barcode: `LFL${Math.floor(10_000_000 + Math.random() * 89_999_999)}` }));
          const t = itemTotals(items);
          const card = s.rateCards.find((c) => c.id === customer.rateCardId)!;
          const refNo = 482_116 + s.shipments.length + 1;
          let ref = `CN-${refNo}`;
          while (get().shipments.some((x) => x.ref === ref)) ref = `CN-${refNo + Math.floor(Math.random() * 900)}`;
          const sh: Shipment = { ...baseRec(s.workspaceId), ref, customerId: customer.id, customerRef: input.customerRef.trim(), batchId: input.batchId ?? null, service: input.service, stopId: stop.id, depotId: depot.id, window: input.window, items, weightKg: t.weightKg, volumeM3: t.volumeM3, status: "Booked", routeId: null, lane: null, attempts: 0, charge: priceShipment(card, input.service, t.weightKg, roadKm(depot, stop.address)).net, invoiceId: null, instructions: input.instructions.trim(), deliveredAt: null, etaAtDelivery: null, source: input.source };
          set({ stops: [...get().stops, stop], shipments: [...get().shipments, sh] });
          event(sh.id, "Booked", input.source === "Portal" || input.source === "Batch import" ? "Customer portal" : "Customer service", `${input.service} · ${t.weightKg} kg`);
          audit("shipment.created", "shipment", sh.id, `${sh.ref} for ${customer.name} (${input.source})`);
          return sh.id;
        },
        importBatch(customerId, rows, fileName) {
          const u = authorize("shipments.create");
          if (u.role === "customer" && u.customerId !== customerId) throw deny("shipments.create");
          const batchId = `B-${Date.now().toString(36).toUpperCase().slice(-6)}`;
          const created: string[] = [];
          const skipped: { line: number; reason: string }[] = [];
          for (const row of rows) {
            if (row.errors.length) {
              skipped.push({ line: row.line, reason: row.errors.join("; ") });
              continue;
            }
            const windowDate = row.service === "Same day" ? isoDate(clockNow()) : workingDay(clockNow(), row.service === "Economy" ? 2 : 1);
            try {
              created.push(
                get().createShipment({ customerId, service: row.service as ServiceLevel, window: { date: windowDate, from: row.windowFrom, to: row.windowTo }, customerRef: row.customerRef, instructions: row.instructions, recipient: { name: row.recipient, contact: row.contact, phone: row.phone, email: "", line1: row.address, town: row.town, postcode: row.postcode, accessNotes: row.instructions }, items: [{ description: row.description, qty: row.qty, weightKg: row.weightKg, volumeM3: row.volumeM3, fragile: /fragile/i.test(row.instructions) || /glass|ceramic|mirror|lamp/i.test(row.description) }], source: "Batch import", batchId }),
              );
            } catch (e) {
              skipped.push({ line: row.line, reason: e instanceof Error ? e.message : "Rejected" });
            }
          }
          audit("shipment.batch_imported", "batch", batchId, `${fileName}: ${created.length} created, ${skipped.length} skipped`);
          return { created, skipped, batchId };
        },
        cancelShipment(shipmentId, reason) {
          const u = authorize("shipments.cancel");
          const sh = ship(shipmentId);
          if (u.role === "customer" && (u.customerId !== sh.customerId || sh.status !== "Booked")) {
            if (u.customerId !== sh.customerId) throw deny("shipments.cancel");
            block("shipment", sh.id, "Once we've collected a shipment, contact customer service to cancel it");
          }
          if (!reason.trim()) block("shipment", sh.id, "Give a reason for cancelling");
          transition(sh, "Cancelled");
          if (sh.routeId) {
            const r = routeOf(sh.routeId);
            if (r.loaded.includes(sh.id)) block("shipment", sh.id, `${sh.ref} is already loaded on ${r.ref} — unload it first`);
            patchRoute(r.id, { stops: r.stops.filter((x) => x.shipmentId !== sh.id) });
            recalc(r.id);
          }
          patchShip(sh.id, { status: "Cancelled", routeId: null });
          event(sh.id, "Cancelled", "", reason.trim());
          audit("shipment.cancelled", "shipment", sh.id, `${sh.ref}: ${reason.trim()}`);
        },
        updateAddress(shipmentId, patch) {
          authorize("shipments.edit");
          const s = get();
          const sh = ship(shipmentId);
          if (!["Booked", "Received", "Sorted", "Failed attempt"].includes(sh.status)) block("shipment", sh.id, `The address can't be changed once ${sh.ref} is ${sh.status.toLowerCase()} — remove it from the route first`);
          const geo = geocode(patch.postcode, patch.town, patch.line1);
          if (!geo) block("shipment", sh.id, `${patch.postcode} is outside our delivery area`);
          const st = stopFor(s, sh);
          const newDepot = s.depots.find((d) => d.code === ZONE_DEPOT[geo!.town.zone])!;
          set({ stops: s.stops.map((x) => (x.id === st.id ? { ...x, accessNotes: patch.accessNotes, address: { line1: patch.line1.trim(), town: geo!.town.name, postcode: patch.postcode.trim().toUpperCase(), lat: geo!.lat, lng: geo!.lng, zone: geo!.town.zone }, updatedAt: nowIso() } : x)) });
          if (newDepot.id !== sh.depotId) patchShip(sh.id, { depotId: sh.status === "Booked" ? newDepot.id : sh.depotId });
          event(sh.id, "Address updated", "", `${patch.line1}, ${geo!.town.name}`);
          audit("shipment.address_updated", "shipment", sh.id, `${sh.ref} → ${patch.postcode}`);
        },
        rebookShipment(shipmentId, window, note) {
          authorize("shipments.edit", "exceptions.manage");
          const sh = ship(shipmentId);
          if (!["Failed attempt", "Received", "Sorted"].includes(sh.status)) block("shipment", sh.id, `${sh.ref} can only be rebooked after a failed attempt or while it's at the depot`);
          if (sh.attempts >= 2 && sh.status === "Failed attempt") block("shipment", sh.id, `${sh.ref} has had ${sh.attempts} attempts — return it to the sender or agree a collection`);
          if (window.date < isoDate(clockNow())) block("shipment", sh.id, "Choose today or a later date");
          if (window.to - window.from < 60) block("shipment", sh.id, "The delivery window must be at least one hour");
          const st = stopFor(get(), sh);
          patchShip(sh.id, { status: "Sorted", routeId: null, window, lane: laneFor({ service: sh.service, status: "Sorted" }, st.address.zone) });
          event(sh.id, "Rebooked", depotName(sh.depotId), `New delivery ${window.date} ${fmtTime(atMinutes(window.date, window.from))}–${fmtTime(atMinutes(window.date, window.to))}${note ? ` · ${note}` : ""}`);
          notify({ channel: "SMS", to: st.phone, audience: "Recipient", template: "rebooked", subject: "Delivery rebooked", body: `Your delivery ${sh.ref} is rebooked for ${new Date(window.date + "T00:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" })}, ${fmtTime(atMinutes(window.date, window.from))}–${fmtTime(atMinutes(window.date, window.to))}.`, shipmentId: sh.id, customerId: sh.customerId });
          const open = get().exceptions.filter((e) => e.status !== "Resolved" && e.type === "Failed delivery" && e.shipmentIds.includes(sh.id));
          for (const e of open) get().resolveException(e.id, `Rebooked for ${window.date}`);
          audit("shipment.rebooked", "shipment", sh.id, `${sh.ref} → ${window.date}`);
        },
        returnToSender(shipmentId, note) {
          authorize("shipments.edit", "exceptions.manage");
          const sh = ship(shipmentId);
          if (sh.status !== "Failed attempt") block("shipment", sh.id, "Only shipments with a failed attempt can be returned");
          patchShip(sh.id, { status: "Returned", routeId: null });
          event(sh.id, "Returned", depotName(sh.depotId), note || "Returned to sender");
          const open = get().exceptions.filter((e) => e.status !== "Resolved" && e.shipmentIds.includes(sh.id));
          for (const e of open) get().resolveException(e.id, "Returned to sender");
          audit("shipment.returned", "shipment", sh.id, sh.ref);
        },
        sendNotification(shipmentId, channel, subject, body) {
          authorize("notifications.send");
          const sh = ship(shipmentId);
          if (!body.trim()) block("notification", null, "Write a message first");
          const st = stopFor(get(), sh);
          notify({ channel, to: channel === "SMS" ? st.phone : st.email || st.phone, audience: "Recipient", template: "manual", subject: subject.trim() || "Update on your delivery", body: body.trim(), shipmentId, customerId: sh.customerId });
          audit("notification.sent", "shipment", sh.id, `${channel} to recipient of ${sh.ref}`);
        },

        /* ── Depot ── */
        receiveShipments(shipmentIds, depotId) {
          authorize("depot.operate");
          let n = 0;
          for (const id of shipmentIds) {
            const sh = ship(id);
            if (sh.status !== "Booked") continue;
            if (sh.depotId !== depotId) block("shipment", sh.id, `${sh.ref} belongs to ${depotName(sh.depotId)} — raise a transfer instead`);
            const st = stopFor(get(), sh);
            event(sh.id, "Collected", custName(sh.customerId), "", true);
            patchShip(sh.id, { status: "Received", lane: laneFor(sh, st.address.zone) });
            event(sh.id, "Received at depot", depotName(depotId), `Lane ${laneFor(sh, st.address.zone)}`);
            n++;
          }
          if (n) audit("depot.received", "depot", depotId, `${n} shipment${n === 1 ? "" : "s"} received at ${depotName(depotId)}`);
          return n;
        },
        scanInbound(code, depotId) {
          authorize("depot.operate");
          const c = code.trim().toUpperCase();
          const sh = get().shipments.find((x) => x.ref === c || x.items.some((i) => i.barcode === c));
          if (!sh) block("scan", null, `No shipment matches “${code.trim()}”`);
          if (sh!.status !== "Booked") block("shipment", sh!.id, `${sh!.ref} has already been received (${sh!.status})`);
          get().receiveShipments([sh!.id], depotId);
          return ship(sh!.id);
        },
        sortShipments(shipmentIds) {
          authorize("depot.operate");
          let n = 0;
          for (const id of shipmentIds) {
            const sh = ship(id);
            if (sh.status !== "Received") continue;
            const lane = sh.lane ?? laneFor(sh, stopFor(get(), sh).address.zone);
            patchShip(id, { status: "Sorted", lane });
            event(id, "Sorted", depotName(sh.depotId), lane, false);
            n++;
          }
          if (n) audit("depot.sorted", "depot", null, `${n} shipment${n === 1 ? "" : "s"} sorted to lanes`);
          return n;
        },
        scanLoad(routeId, code) {
          authorize("depot.operate");
          const r = routeOf(routeId);
          if (!["Approved", "Loading"].includes(r.status)) block("route", r.id, `${r.ref} is ${r.status.toLowerCase()} — loading is closed`);
          const c = code.trim().toUpperCase();
          const sh = get().shipments.find((x) => x.ref === c || x.items.some((i) => i.barcode === c));
          if (!sh) block("scan", null, `No shipment matches “${code.trim()}”`);
          if (!r.stops.some((x) => x.shipmentId === sh!.id && x.status !== "Removed")) block("route", r.id, `${sh!.ref} is not on the ${r.ref} manifest — check the lane`);
          if (r.loaded.includes(sh!.id)) block("route", r.id, `${sh!.ref} is already scanned onto ${r.ref}`);
          transition(sh!, "Loaded");
          patchShip(sh!.id, { status: "Loaded" });
          patchRoute(r.id, { status: "Loading", loaded: [...r.loaded, sh!.id] });
          patchVehicle(r.vehicleId, { status: "Loading" });
          event(sh!.id, "Loaded", depotName(r.depotId), `${r.ref}`, false);
          return ship(sh!.id);
        },
        loadAll(routeId) {
          authorize("depot.operate");
          const r = routeOf(routeId);
          let n = 0;
          for (const id of loadingOrder(r)) {
            if (routeOf(routeId).loaded.includes(id)) continue;
            get().scanLoad(routeId, ship(id).ref);
            n++;
          }
          if (n) audit("depot.loaded", "route", routeId, `${n} scanned onto ${r.ref} in loading order`);
          return n;
        },
        confirmDispatch(routeId) {
          authorize("depot.operate");
          const r = routeOf(routeId);
          if (!["Approved", "Loading"].includes(r.status)) block("route", r.id, `${r.ref} is ${r.status.toLowerCase()}`);
          const live = r.stops.filter((x) => x.status !== "Removed");
          const missing = live.filter((x) => !r.loaded.includes(x.shipmentId));
          if (missing.length) block("route", r.id, `${missing.length} shipment${missing.length === 1 ? " is" : "s are"} not loaded yet — scan them before dispatch`);
          const v = get().vehicles.find((x) => x.id === r.vehicleId)!;
          if (v.status === "Maintenance" || v.status === "Off road") block("vehicle", v.id, `${v.fleetNo} is ${v.status.toLowerCase()} — it can't be dispatched`);
          patchRoute(r.id, { status: "Dispatched", departedAt: nowIso(), start: nowIso() });
          patchVehicle(r.vehicleId, { status: "On route" });
          const after = recalc(r.id);
          for (const st of after.stops.filter((x) => x.status === "Pending")) {
            const sh = ship(st.shipmentId);
            patchShip(sh.id, { status: "Out for delivery" });
            const w = etaWindow(st.eta, get().settings.etaBufferMin);
            event(sh.id, "Out for delivery", depotName(r.depotId), `Estimated ${w.label}`);
            sendEta(sh, st.eta, "out-for-delivery", "Out for delivery today");
          }
          audit("route.dispatched", "route", r.id, `${r.ref} left ${depotName(r.depotId)} with ${live.length} stops`);
        },
        requestTransfer(fromDepotId, toDepotId, shipmentIds, reason) {
          const u = authorize("transfers.request");
          if (fromDepotId === toDepotId) block("transfer", null, "Choose a different destination depot");
          if (!shipmentIds.length) block("transfer", null, "Select at least one shipment");
          if (!reason.trim()) block("transfer", null, "Give a reason for the transfer");
          const s = get();
          const t = { ...baseRec(s.workspaceId), ref: `TR-${413 + s.transfers.length}`, fromDepotId, toDepotId, shipmentIds, status: "Requested" as const, requestedBy: u.id, reason: reason.trim() };
          set({ transfers: [t, ...s.transfers] });
          audit("transfer.requested", "transfer", t.id, `${t.ref}: ${shipmentIds.length} from ${depotName(fromDepotId)} to ${depotName(toDepotId)}`);
          return t.id;
        },
        advanceTransfer(transferId) {
          const s = get();
          const t = s.transfers.find((x) => x.id === transferId);
          if (!t) throw new Error("Transfer not found");
          if (t.status === "Requested") authorize("transfers.approve");
          else authorize("depot.operate");
          const next = ({ Requested: "Approved", Approved: "In transit", "In transit": "Received", Received: "Received" } as const)[t.status];
          if (next === "Received" && t.status === "Received") return;
          set({ transfers: s.transfers.map((x) => (x.id === t.id ? { ...x, status: next, updatedAt: nowIso() } : x)) });
          if (next === "Received") for (const id of t.shipmentIds) {
            patchShip(id, { depotId: t.toDepotId });
            event(id, "Transferred", depotName(t.toDepotId), `Arrived from ${depotName(t.fromDepotId)}`, false);
          }
          audit(`transfer.${next.toLowerCase().replace(" ", "_")}`, "transfer", t.id, `${t.ref} ${next}`);
        },

        /* ── Dispatch & routes ── */
        approvePlan(depotId, date, groups, aiRunId) {
          authorize("dispatch.approve");
          if (!groups.length) block("plan", null, "There's nothing to approve — run the planner first");
          const s0 = get();
          for (const g of groups) {
            const errs = validateGroup(s0, g, date);
            if (errs.length) block("plan", null, errs[0]);
          }
          const seen = new Set<string>();
          for (const g of groups) for (const id of g.shipmentIds) {
            if (seen.has(id)) block("plan", null, `${ship(id).ref} appears in two groups`);
            seen.add(id);
          }
          const created: string[] = [];
          for (const g of groups) {
            const s = get();
            const depot = s.depots.find((d) => d.id === depotId)!;
            const shift = s.shifts.find((x) => x.driverId === g.driverId && x.date === date)!;
            const now = clockNow();
            const startMin = Math.max(shift.start, date === isoDate(now) ? now.getHours() * 60 + now.getMinutes() + 40 : 0, 7 * 60);
            const startMs = new Date(atMinutes(date, startMin)).getTime();
            const sch = schedule(depot, startMs, g.shipmentIds.map((id) => schedStop(s, ship(id))), { serviceMin: s.settings.serviceMinutes, returnTo: depot, delayMin: 0 });
            const stops: RouteStop[] = sch.legs.map((l, i) => ({ id: uuid(), seq: i + 1, shipmentId: l.shipmentId, plannedEta: new Date(l.start).toISOString(), eta: new Date(l.start).toISOString(), status: "Pending", arrivedAt: null, completedAt: null }));
            const refNo = 3100 + s.routes.length + 1;
            const route: Route = { ...baseRec(s.workspaceId), ref: `RT-${refNo}`, date, depotId, vehicleId: g.vehicleId, driverId: g.driverId, status: "Approved", stops, start: new Date(startMs).toISOString(), departedAt: null, completedAt: null, distanceKm: sch.km, delayMin: 0, rev: 1, history: [{ rev: 1, at: nowIso(), by: s.userId, reason: aiRunId ? "Plan approved (AI-assisted)" : "Plan approved", stopShipmentIds: g.shipmentIds, distanceKm: sch.km, finish: new Date(sch.finish).toISOString(), lateStops: sch.late }], source: aiRunId ? "AI-assisted (approved)" : "Manual", aiRunId: aiRunId ?? null, loaded: [], auto: false, color: ROUTE_COLORS[(s.routes.filter((x) => x.date === date).length + 3) % ROUTE_COLORS.length] };
            set({ routes: [...get().routes, route] });
            const v = s.vehicles.find((x) => x.id === g.vehicleId)!;
            for (const id of g.shipmentIds) {
              const sh = ship(id);
              patchShip(id, { status: "Planned", routeId: route.id, lane: sh.lane ?? laneFor(sh, stopFor(get(), sh).address.zone) });
              event(id, "Planned", depotName(depotId), `${route.ref} · ${v.fleetNo}`, true);
            }
            created.push(route.id);
            audit("route.created", "route", route.id, `${route.ref}: ${g.shipmentIds.length} stops on ${v.fleetNo}`);
          }
          if (aiRunId) set((st) => ({ aiRuns: st.aiRuns.map((r) => (r.id === aiRunId ? { ...r, approval: "approved", kind: "completed", tools: [...r.tools, "approve_plan"] } : r)) }));
          audit("dispatch.plan_approved", "plan", null, `${created.length} route${created.length === 1 ? "" : "s"} for ${depotName(depotId)} on ${date}${aiRunId ? " (AI-assisted)" : ""}`);
          return created;
        },
        reorderStops(routeId, shipmentIds, reason) {
          authorize("routes.manage");
          const r = routeOf(routeId);
          if (r.status === "Completed" || r.status === "Cancelled") block("route", r.id, `${r.ref} is ${r.status.toLowerCase()}`);
          const pending = r.stops.filter((x) => x.status === "Pending" || x.status === "Arrived").map((x) => x.shipmentId).sort();
          if ([...shipmentIds].sort().join() !== pending.join()) block("route", r.id, "The new order must contain exactly the stops still to do");
          applyOrder(routeId, shipmentIds, reason || "Stops re-ordered by dispatcher");
          audit("route.reordered", "route", r.id, `${r.ref} re-sequenced`);
        },
        removeFromRoute(routeId, shipmentId) {
          authorize("routes.manage");
          const r = routeOf(routeId);
          const sh = ship(shipmentId);
          if (r.loaded.includes(shipmentId)) block("route", r.id, `${sh.ref} is loaded — unload it at the depot first`);
          const remaining = r.stops.filter((x) => x.shipmentId !== shipmentId && (x.status === "Pending" || x.status === "Arrived")).sort((a, b) => a.seq - b.seq).map((x) => x.shipmentId);
          patchRoute(r.id, { stops: r.stops.filter((x) => x.shipmentId !== shipmentId) });
          applyOrder(routeId, remaining, `${sh.ref} removed`);
          patchShip(shipmentId, { status: "Sorted", routeId: null });
          event(shipmentId, "Rebooked", depotName(r.depotId), `Taken off ${r.ref}`, false);
          audit("route.stop_removed", "route", r.id, `${sh.ref} removed from ${r.ref}`);
        },
        cancelRoute(routeId, reason) {
          authorize("routes.manage");
          const r = routeOf(routeId);
          if (!["Planned", "Approved"].includes(r.status)) block("route", r.id, `${r.ref} has started loading — it can't be cancelled`);
          for (const st of r.stops) {
            patchShip(st.shipmentId, { status: "Sorted", routeId: null });
            event(st.shipmentId, "Rebooked", depotName(r.depotId), `${r.ref} cancelled`, false);
          }
          patchRoute(r.id, { status: "Cancelled" });
          audit("route.cancelled", "route", r.id, `${r.ref}: ${reason}`);
        },
        simulateIncident(presetId) {
          authorize("incidents.simulate");
          const p = INCIDENT_PRESETS.find((x) => x.id === presetId);
          if (!p) throw new Error("Unknown incident");
          const s = get();
          if (s.incidents.some((i) => i.active && i.road === p.road)) block("incident", null, `There's already an active ${p.road} incident`);
          const now = clockNow();
          const inc = { ...baseRec(s.workspaceId), title: p.title, road: p.road, zones: p.zones, delayMin: p.delayMin, startsAt: nowIso(), endsAt: new Date(now.getTime() + 3 * 3_600_000).toISOString(), active: true };
          set({ incidents: [inc, ...s.incidents] });
          audit("incident.simulated", "incident", inc.id, `${p.title} (+${p.delayMin} min, simulated feed)`);
          const today = isoDate(now);
          const affected: string[] = [];
          const opened: string[] = [];
          for (const r of get().routes.filter((x) => x.date === today && ["Approved", "Loading", "Dispatched"].includes(x.status))) {
            const pendingZones = r.stops.filter((x) => x.status === "Pending" || x.status === "Arrived").map((x) => stopFor(get(), ship(x.shipmentId)).address.zone);
            if (!pendingZones.some((z) => (p.zones as string[]).includes(z))) continue;
            const before = atRiskStops(get(), r).map((x) => x.shipmentId);
            patchRoute(r.id, { delayMin: r.delayMin + p.delayMin });
            const after = recalc(r.id);
            affected.push(r.id);
            const risk = atRiskStops(get(), after);
            for (const st of after.stops.filter((x) => x.status === "Pending")) if (r.status === "Dispatched") event(st.shipmentId, "ETA updated", "", `Traffic delay — new estimate ${etaWindow(st.eta, get().settings.etaBufferMin).label}`, true, true);
            const fresh = risk.filter((x) => !before.includes(x.shipmentId));
            if (fresh.length) {
              const v = get().vehicles.find((x) => x.id === r.vehicleId)!;
              const e = openException({ type: "Late risk", title: `${r.ref} (${v.fleetNo}) — ${risk.length} stop${risk.length === 1 ? "" : "s"} now forecast late`, detail: `${p.title}. Estimated delay ${p.delayMin} min (simulated traffic feed). ${risk.map((x) => `${ship(x.shipmentId).ref} by ${stopLateBy(get(), x)} min`).join(", ")}.`, shipmentIds: risk.map((x) => x.shipmentId), routeId: r.id, depotId: r.depotId, ownerId: dispatcherFor(r.depotId), source: "System" });
              opened.push(e.id);
            }
          }
          return { routes: affected, exceptions: opened };
        },
        clearIncident(incidentId) {
          authorize("incidents.simulate");
          const inc = get().incidents.find((i) => i.id === incidentId);
          if (!inc) return;
          set({ incidents: get().incidents.map((i) => (i.id === incidentId ? { ...i, active: false, endsAt: nowIso() } : i)) });
          for (const r of get().routes.filter((x) => x.delayMin > 0 && ["Approved", "Loading", "Dispatched"].includes(x.status) && x.stops.some((st) => (st.status === "Pending" || st.status === "Arrived") && inc.zones.includes(stopFor(get(), ship(st.shipmentId)).address.zone)))) {
            patchRoute(r.id, { delayMin: Math.max(0, r.delayMin - inc.delayMin) });
            recalc(r.id);
          }
          audit("incident.cleared", "incident", incidentId, inc.title);
        },
        applyRecovery(routeId, optionId, aiRunId) {
          authorize("routes.manage");
          const s = get();
          const r = routeOf(routeId);
          const { options } = recoveryOptions(s, routeId, clockNow());
          const opt = options.find((o) => o.id === optionId);
          if (!opt) block("route", r.id, "That option is no longer valid — the situation has changed. Re-run the analysis.");
          let result = "";
          if (opt!.kind === "transfer" && opt!.otherRouteId) {
            const other = routeOf(opt!.otherRouteId);
            for (const m of opt!.moves) if (r.loaded.includes(m.shipmentId)) block("route", r.id, `${ship(m.shipmentId).ref} is already loaded on ${r.ref}`);
            patchRoute(r.id, { stops: r.stops.filter((x) => !opt!.moves.some((m) => m.shipmentId === x.shipmentId)) });
            applyOrder(r.id, opt!.newOrder ?? [], `${opt!.moves.length} stop${opt!.moves.length === 1 ? "" : "s"} moved to ${other.ref}`);
            applyOrder(other.id, opt!.otherOrder ?? [], `${opt!.moves.length} stop${opt!.moves.length === 1 ? "" : "s"} taken over from ${r.ref}`);
            const ov = get().vehicles.find((x) => x.id === other.vehicleId)!;
            for (const m of opt!.moves) {
              patchShip(m.shipmentId, { routeId: other.id });
              event(m.shipmentId, "Planned", depotName(r.depotId), `Moved to ${other.ref} · ${ov.fleetNo} to avoid a traffic delay`, true);
              const st = routeOf(other.id).stops.find((x) => x.shipmentId === m.shipmentId)!;
              if (routeOf(other.id).status === "Dispatched") sendEta(ship(m.shipmentId), st.eta, "eta-revised", "Delivery update");
            }
            result = `Moved ${opt!.moves.length} to ${other.ref}`;
          } else if (opt!.kind === "resequence") {
            applyOrder(r.id, opt!.newOrder ?? [], "Re-sequenced around the delay");
            result = "Stops re-sequenced";
          } else if (opt!.kind === "rebook") {
            const tomorrow = workingDay(clockNow(), 1);
            patchRoute(r.id, { stops: r.stops.filter((x) => !opt!.moves.some((m) => m.shipmentId === x.shipmentId)) });
            applyOrder(r.id, opt!.newOrder ?? [], `${opt!.moves.length} at-risk stop${opt!.moves.length === 1 ? "" : "s"} rebooked for tomorrow`);
            for (const m of opt!.moves) {
              const sh = ship(m.shipmentId);
              const st = stopFor(get(), sh);
              patchShip(sh.id, { status: r.loaded.includes(sh.id) ? "Sorted" : "Sorted", routeId: null, window: { ...sh.window, date: tomorrow } });
              event(sh.id, "Rebooked", depotName(r.depotId), `Traffic disruption — moved to ${tomorrow}`, true);
              notify({ channel: "SMS", to: st.phone, audience: "Recipient", template: "rebooked", subject: "Delivery moved", body: `Because of traffic disruption we've moved ${sh.ref} to tomorrow, same time window. Sorry for the change. Track: /track/${sh.ref}`, shipmentId: sh.id, customerId: sh.customerId });
            }
            if (r.loaded.length) patchRoute(r.id, { loaded: routeOf(r.id).loaded.filter((id) => !opt!.moves.some((m) => m.shipmentId === id)) });
            result = `Rebooked ${opt!.moves.length} for tomorrow`;
          } else {
            for (const m of opt!.moves) {
              const st = r.stops.find((x) => x.shipmentId === m.shipmentId)!;
              sendEta(ship(m.shipmentId), st.eta, "eta-revised", "Delivery update");
              event(m.shipmentId, "ETA updated", "", `Revised estimate ${etaWindow(st.eta, get().settings.etaBufferMin).label}`, true);
            }
            result = `Revised ETAs sent to ${opt!.moves.length} recipient${opt!.moves.length === 1 ? "" : "s"}`;
          }
          // Update the related late-risk exception
          const left = atRiskStops(get(), routeOf(r.id)).length;
          for (const e of get().exceptions.filter((x) => x.routeId === r.id && x.type === "Late risk" && x.status !== "Resolved")) {
            if (left === 0 || opt!.kind === "notify") get().resolveException(e.id, `${opt!.title}. ${left ? `${left} stop${left === 1 ? "" : "s"} still forecast late; recipients informed.` : "All remaining stops now forecast within their windows."}`);
            else set({ exceptions: get().exceptions.map((x) => (x.id === e.id ? { ...x, status: "In progress", notes: [...x.notes, { at: nowIso(), by: get().userId, text: `${opt!.title} — ${left} still at risk` }] } : x)) });
          }
          if (aiRunId) set((st) => ({ aiRuns: st.aiRuns.map((x) => (x.id === aiRunId ? { ...x, approval: "approved", kind: "completed", tools: [...x.tools, `applied:${opt!.id}`] } : x)) }));
          audit("route.revised", "route", r.id, `${r.ref}: ${opt!.title}${aiRunId ? " (approved AI recommendation)" : ""}`);
          return result;
        },

        /* ── Driver app ── */
        vehicleCheck() {
          const u = authorize("driver.app");
          const today = isoDate(clockNow());
          const shift = get().shifts.find((x) => x.driverId === u.driverId && x.date === today);
          if (!shift) block("shift", null, "You're not on shift today");
          set({ shifts: get().shifts.map((x) => (x.id === shift!.id ? { ...x, checkedAt: nowIso(), status: "On shift" } : x)) });
          audit("driver.vehicle_check", "shift", shift!.id, `${u.name} completed the walk-round check`);
        },
        arriveAtStop(routeId, stopId) {
          const u = authorize("driver.app");
          const r = routeOf(routeId);
          if (r.driverId !== u.driverId) throw deny("driver.app");
          if (r.status !== "Dispatched") block("route", r.id, "Your route hasn't been dispatched yet — check with the depot");
          patchRoute(r.id, { stops: r.stops.map((x) => (x.id === stopId ? { ...x, status: "Arrived", arrivedAt: nowIso() } : x)) });
          const st = r.stops.find((x) => x.id === stopId)!;
          event(st.shipmentId, "Arrived", "", "Driver at the delivery address", false);
        },
        recordPod(routeId, stopId, input) {
          const u = authorize("driver.app");
          const r = routeOf(routeId);
          if (r.driverId !== u.driverId) throw deny("driver.app");
          if (r.status !== "Dispatched") block("route", r.id, "Your route hasn't been dispatched yet — check with the depot");
          const shift = get().shifts.find((x) => x.driverId === u.driverId && x.date === r.date);
          if (!shift?.checkedAt) block("route", r.id, "Complete the vehicle walk-round check before your first stop");
          const stop = r.stops.find((x) => x.id === stopId);
          if (!stop || (stop.status !== "Pending" && stop.status !== "Arrived")) block("route", r.id, "This stop has already been completed");
          const errs = validatePod(input);
          if (errs.length) block("pod", null, errs[0]);
          completeStop(routeId, stopId, input, false);
          audit(input.outcome === "Delivered" ? "pod.delivered" : "pod.failed", "shipment", stop!.shipmentId, `${ship(stop!.shipmentId).ref}${input.outcome === "Failed" ? ` — ${input.failReason}` : ""}`);
        },
        reportIssue(routeId, kind, note, shipmentId) {
          const u = authorize("driver.app");
          const r = routeOf(routeId);
          if (r.driverId !== u.driverId) throw deny("driver.app");
          if (!note.trim()) block("issue", null, "Add a short note for the dispatcher");
          const type: ExceptionType = kind === "Vehicle issue" ? "Vehicle issue" : kind === "Damaged item" ? "Damaged" : kind === "Delay" ? "Late risk" : "Failed delivery";
          const v = get().vehicles.find((x) => x.id === r.vehicleId)!;
          const e = openException({ type, title: `${kind} reported on ${r.ref} (${v.fleetNo})`, detail: note.trim(), shipmentIds: shipmentId ? [shipmentId] : [], routeId, depotId: r.depotId, ownerId: dispatcherFor(r.depotId), source: "Driver" });
          return e.id;
        },

        /* ── Exceptions & disputes ── */
        createException(input) {
          const u = authorize("exceptions.manage");
          if (!input.title.trim()) block("exception", null, "Give the exception a title");
          const e = openException({ ...input, ownerId: u.id, source: u.role === "warehouse" ? "Warehouse" : u.role === "cs" ? "Customer service" : "System" });
          return e.id;
        },
        assignException(exceptionId, userId) {
          authorize("exceptions.manage");
          const owner = get().users.find((u) => u.id === userId);
          set({ exceptions: get().exceptions.map((x) => (x.id === exceptionId ? { ...x, ownerId: userId, status: x.status === "Open" ? "In progress" : x.status, notes: [...x.notes, { at: nowIso(), by: get().userId, text: `Assigned to ${owner?.name}` }] } : x)) });
          audit("exception.assigned", "exception", exceptionId, `Owner: ${owner?.name}`);
        },
        addExceptionNote(exceptionId, text) {
          authorize("exceptions.manage");
          if (!text.trim()) return;
          set({ exceptions: get().exceptions.map((x) => (x.id === exceptionId ? { ...x, status: x.status === "Open" ? "In progress" : x.status, notes: [...x.notes, { at: nowIso(), by: get().userId, text: text.trim() }] } : x)) });
          audit("exception.note", "exception", exceptionId, text.trim().slice(0, 80));
        },
        resolveException(exceptionId, resolution) {
          authorize("exceptions.manage", "dispatch.approve", "routes.manage");
          const e = get().exceptions.find((x) => x.id === exceptionId);
          if (!e) throw new Error("Exception not found");
          if (e.status === "Resolved") return;
          if (!resolution.trim()) block("exception", e.id, "Describe how it was resolved");
          if (e.type === "Dispute") {
            const pod = get().pods.find((p) => e.shipmentIds.includes(p.shipmentId) && p.dispute);
            if (pod?.dispute?.status === "Open") block("exception", e.id, "Decide the dispute (uphold or reject) before closing it");
          }
          set({ exceptions: get().exceptions.map((x) => (x.id === exceptionId ? { ...x, status: "Resolved", resolvedAt: nowIso(), resolution: resolution.trim() } : x)) });
          audit("exception.resolved", "exception", exceptionId, `${e.ref}: ${resolution.trim()}`);
        },
        raiseDispute(shipmentId, reason) {
          const u = authorize("portal.use", "disputes.resolve", "exceptions.manage");
          const sh = ship(shipmentId);
          if (u.role === "customer" && u.customerId !== sh.customerId) throw deny("portal.use");
          const pod = get().pods.find((p) => p.shipmentId === shipmentId && p.outcome === "Delivered");
          if (!pod) block("shipment", sh.id, "There's no proof of delivery to dispute yet");
          const why = canDispute(pod!, clockNow());
          if (why) block("shipment", sh.id, why);
          if (!reason.trim()) block("shipment", sh.id, "Tell us what went wrong");
          set({ pods: get().pods.map((p) => (p.id === pod!.id ? { ...p, dispute: { status: "Open", reason: reason.trim(), raisedAt: nowIso(), raisedBy: u.id, resolution: null, resolvedAt: null } } : p)) });
          openException({ type: "Dispute", title: `Proof-of-delivery dispute — ${sh.ref}`, detail: reason.trim(), shipmentIds: [sh.id], routeId: sh.routeId, depotId: sh.depotId, ownerId: csOwner(), source: u.role === "customer" ? "Customer" : "Customer service" });
          audit("dispute.raised", "shipment", sh.id, `${sh.ref}: ${reason.trim()}`);
        },
        resolveDispute(shipmentId, outcome, resolution) {
          authorize("disputes.resolve");
          const sh = ship(shipmentId);
          const pod = get().pods.find((p) => p.shipmentId === shipmentId && p.dispute?.status === "Open");
          if (!pod) block("shipment", sh.id, "No open dispute on this shipment");
          if (resolution.trim().length < 10) block("shipment", sh.id, "Explain the decision to the customer (at least a sentence)");
          set({ pods: get().pods.map((p) => (p.id === pod!.id ? { ...p, dispute: { ...p.dispute!, status: outcome, resolution: resolution.trim(), resolvedAt: nowIso() } } : p)) });
          const c = get().customers.find((x) => x.id === sh.customerId)!;
          notify({ channel: "Email", to: c.contactEmail, audience: "Customer", template: "dispute-outcome", subject: `Your dispute on ${sh.ref}: ${outcome === "Upheld" ? "upheld" : "not upheld"}`, body: resolution.trim(), shipmentId: sh.id, customerId: c.id });
          for (const e of get().exceptions.filter((x) => x.type === "Dispute" && x.status !== "Resolved" && x.shipmentIds.includes(sh.id))) get().resolveException(e.id, `Dispute ${outcome.toLowerCase()}: ${resolution.trim()}`);
          audit(`dispute.${outcome.toLowerCase()}`, "shipment", sh.id, `${sh.ref}: ${resolution.trim()}`);
        },

        /* ── Fleet ── */
        setVehicleStatus(vehicleId, status, note) {
          authorize("fleet.manage");
          const v = get().vehicles.find((x) => x.id === vehicleId);
          if (!v) throw new Error("Vehicle not found");
          if ((status === "Maintenance" || status === "Off road") && get().routes.some((r) => r.vehicleId === v.id && ["Approved", "Loading", "Dispatched"].includes(r.status))) block("vehicle", v.id, `${v.fleetNo} has an active route — reassign it before taking the vehicle off the road`);
          if (status === "On route" || status === "Loading") block("vehicle", v.id, "On route and Loading are set by dispatch, not by hand");
          patchVehicle(v.id, { status, notes: note.trim() || v.notes });
          audit("vehicle.status", "vehicle", v.id, `${v.fleetNo} → ${status}${note ? ` (${note})` : ""}`);
        },

        /* ── Billing ── */
        createDraftInvoice(customerId) {
          authorize("billing.manage");
          const s = get();
          const c = s.customers.find((x) => x.id === customerId)!;
          const card = s.rateCards.find((x) => x.id === c.rateCardId)!;
          const due = s.shipments.filter((x) => x.customerId === customerId && x.status === "Delivered" && !x.invoiceId);
          if (!due.length) block("invoice", null, `No delivered, uninvoiced shipments for ${c.name}`);
          if (s.invoices.some((i) => i.customerId === customerId && i.status === "Draft")) block("invoice", null, `${c.name} already has a draft invoice — issue or update that one`);
          const b = buildInvoice(c, card, due, s.settings.vatPct);
          const dates = due.map((x) => x.window.date).sort();
          const today = isoDate(clockNow());
          const inv: Invoice = { ...baseRec(s.workspaceId), number: `INV-${today.slice(2, 4)}${today.slice(5, 7)}-${String(301 + s.invoices.length).padStart(4, "0")}`, customerId, periodFrom: dates[0], periodTo: dates[dates.length - 1], lines: b.lines, subtotal: b.subtotal, fuel: b.fuel, vat: b.vat, total: b.total, status: "Draft", issuedAt: null, dueDate: null, paidAt: null };
          set({ invoices: [inv, ...s.invoices], shipments: s.shipments.map((x) => (due.some((d) => d.id === x.id) ? { ...x, invoiceId: inv.id } : x)) });
          audit("invoice.drafted", "invoice", inv.id, `${inv.number} for ${c.name}: ${b.lines.length} shipments`);
          return inv.id;
        },
        issueInvoice(invoiceId) {
          authorize("billing.manage");
          const inv = get().invoices.find((x) => x.id === invoiceId);
          if (!inv) throw new Error("Invoice not found");
          if (inv.status !== "Draft") block("invoice", inv.id, `${inv.number} has already been issued`);
          const c = get().customers.find((x) => x.id === inv.customerId)!;
          const due = isoDate(new Date(clockNow().getTime() + c.paymentTermsDays * 86_400_000));
          set({ invoices: get().invoices.map((x) => (x.id === inv.id ? { ...x, status: "Issued", issuedAt: nowIso(), dueDate: due, updatedAt: nowIso() } : x)) });
          notify({ channel: "Email", to: c.contactEmail, audience: "Customer", template: "invoice", subject: `Invoice ${inv.number}`, body: `Invoice ${inv.number} for ${inv.lines.length} shipments is ready. Total £${inv.total.toFixed(2)}, due ${due}.`, shipmentId: null, customerId: c.id });
          audit("invoice.issued", "invoice", inv.id, `${inv.number} issued to ${c.name}`);
        },
        markInvoicePaid(invoiceId) {
          authorize("billing.manage");
          const inv = get().invoices.find((x) => x.id === invoiceId);
          if (!inv || (inv.status !== "Issued" && inv.status !== "Overdue")) block("invoice", invoiceId, "Only issued invoices can be marked paid");
          set({ invoices: get().invoices.map((x) => (x.id === invoiceId ? { ...x, status: "Paid", paidAt: nowIso() } : x)) });
          audit("invoice.paid", "invoice", invoiceId, inv!.number);
        },
        updateRateCard(rateCardId, patch) {
          authorize("rates.manage");
          const card = get().rateCards.find((x) => x.id === rateCardId);
          if (!card) throw new Error("Rate card not found");
          if (patch.discountPct !== undefined && (patch.discountPct < 0 || patch.discountPct > 30)) block("rate_card", card.id, "Discounts above 30% need finance director sign-off");
          if (patch.fuelSurchargePct !== undefined && (patch.fuelSurchargePct < 0 || patch.fuelSurchargePct > 25)) block("rate_card", card.id, "Fuel surcharge must be between 0% and 25%");
          if (patch.base && Object.values(patch.base).some((v) => !(v > 0))) block("rate_card", card.id, "Base rates must be positive");
          set({ rateCards: get().rateCards.map((x) => (x.id === rateCardId ? { ...x, ...patch, updatedAt: nowIso() } : x)) });
          audit("rate_card.updated", "rate_card", rateCardId, `${card.name}: ${Object.keys(patch).join(", ")}`);
        },

        /* ── AI ── */
        recordAiRun(run) {
          const s = get();
          const r: AiRun = { ...baseRec(s.workspaceId), ...run, approval: run.approval ?? (run.kind === "awaiting-approval" ? "pending" : null), feedback: null };
          set({ aiRuns: [r, ...s.aiRuns].slice(0, 300) });
          audit("ai.run", "ai_run", r.id, `${run.agent} · ${run.mode === "live" ? run.model : "rules engine"} · ${run.validation}`);
          return r.id;
        },
        setRunFeedback(runId, feedback) {
          set((s) => ({ aiRuns: s.aiRuns.map((r) => (r.id === runId ? { ...r, feedback } : r)) }));
          audit("ai.feedback", "ai_run", runId, feedback === "up" ? "Helpful" : "Not helpful");
        },
        resolveRun(runId, approval) {
          authorize("ai.approve", "portal.use", "exceptions.manage");
          set((s) => ({ aiRuns: s.aiRuns.map((x) => (x.id === runId ? { ...x, approval, kind: approval === "approved" ? "completed" : x.kind } : x)) }));
          audit(`ai.${approval}`, "ai_run", runId, `AI output ${approval}`);
        },
      };
    },
    {
      name: "routesphere-workspace",
      version: STATE_VERSION,
      storage: createJSONStorage(() => ({
        getItem: (k) => {
          try {
            return localStorage.getItem(k);
          } catch {
            return null;
          }
        },
        setItem: (k, v) => {
          try {
            localStorage.setItem(k, v);
          } catch {
            /* storage full or blocked: keep working in memory */
          }
        },
        removeItem: (k) => {
          try {
            localStorage.removeItem(k);
          } catch {
            /* ignore */
          }
        },
      })),
      partialize: (s) => Object.fromEntries(Object.entries(s).filter(([, v]) => typeof v !== "function")) as Partial<Store>,
      // The stored workspace's own operations clock takes over once it loads.
      onRehydrateStorage: () => (state) => {
        if (state?.clock) setClock(state.clock.anchor, state.clock.startedAt);
      },
      // A stored workspace from an older build is replaced by a fresh dataset.
      migrate: () => fresh() as unknown as Store,
    },
  ),
);

export function useMe(): User | null {
  return useStore((s) => s.users.find((u) => u.id === s.userId) ?? null);
}

/** Runs a store action and turns permission/rule errors into a toast-friendly message. */
export function attempt<T>(fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof PermissionError) return { ok: false, error: "You don't have permission to do that. The action was blocked and logged." };
    return { ok: false, error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

/** Re-exported for screens that compute plans before approval. */
export { planDispatch, recoveryOptions, routeLoad };
export type { Customer };
