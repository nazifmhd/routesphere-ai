// End-to-end operating scenario on the service layer: batch import → receive →
// plan two vans → M42 delay → approved recovery → load & dispatch → POD →
// customer tracking, plus the failed-delivery and dispute alternates and reset.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useStore } from "../src/lib/store";
import { parseBatch, SAMPLE_BATCH_CSV } from "../src/lib/fixtures";
import { atRiskStops, planDispatch, recoveryOptions } from "../src/lib/rules";
import { clockNow, isoDate } from "../src/lib/util";
import { buildRequest } from "../src/lib/ai/client";
import { offlineAnswer, toOutput } from "../src/lib/ai/shared";

const st = () => useStore.getState();
const as = (name: string) => {
  const u = st().users.find((x) => x.name === name);
  assert.ok(u, `user ${name}`);
  st().signIn(u.id);
  return u;
};
const audited = (action: string) => st().audit.filter((a) => a.action === action);

test("main scenario: order to doorstep", () => {
  st().reset();
  const startCounts = { ships: st().shipments.length, routes: st().routes.length };
  assert.ok(startCounts.ships > 400 && startCounts.routes > 30, "seeded network");

  const emma = as("Emma Clarke");
  const parsed = parseBatch(SAMPLE_BATCH_CSV);
  const imp = st().importBatch(emma.customerId!, parsed.rows, "brightleaf-sameday.csv");
  assert.equal(imp.created.length, 10);
  assert.equal(imp.skipped.length, 0);

  as("Dan Morris");
  const bhx = st().depots.find((d) => d.code === "BHX")!;
  assert.equal(st().receiveShipments(imp.created, bhx.id), 10);
  assert.ok(imp.created.every((id) => st().shipments.find((x) => x.id === id)!.status !== "Booked"));

  as("Ravi Patel");
  const today = isoDate(clockNow());
  const plan = planDispatch(st(), bhx.id, today);
  const rec = plan.options.find((o) => o.recommended)!;
  assert.ok(rec, "a recommended option");
  assert.equal(rec.vehicles, 2);
  assert.equal(rec.late, 0);
  assert.ok(plan.options.some((o) => o.vehicles === 1 && o.late > 0), "single-van option shows late stops");

  const dreq = buildRequest(st(), "dispatch", "Which plan should I use?", { depotId: bhx.id, date: today });
  const dout = toOutput("dispatch", offlineAnswer(dreq), dreq.sources, dreq.context, dreq.question);
  assert.equal(dout.output.plan?.optionId, rec.id);

  const routeIds = st().approvePlan(bhx.id, today, rec.groups, null);
  assert.equal(routeIds.length, 2);

  const sim = st().simulateIncident("m42");
  assert.ok(sim.routes.length >= 1);
  assert.ok(audited("incident.simulated").length === 1);
  const delayed = routeIds.map((id) => st().routes.find((r) => r.id === id)!).find((r) => atRiskStops(st(), r).length > 0);
  assert.ok(delayed, "one batch route is at risk");
  assert.ok(st().exceptions.some((x) => x.type === "Late risk" && x.routeId === delayed.id && x.status !== "Resolved"));

  const opts = recoveryOptions(st(), delayed.id);
  const best = opts.options[0];
  assert.ok(best && best.lateAfter < best.lateBefore, "recovery reduces late stops");
  const ereq = buildRequest(st(), "exception", "Why is this late and what should I do?", { routeId: delayed.id });
  const eout = toOutput("exception", offlineAnswer(ereq), ereq.sources, ereq.context, ereq.question);
  assert.equal(eout.output.options?.[0]?.optionId, best.id);
  st().applyRecovery(delayed.id, best.id, null);
  assert.equal(audited("route.revised").length, 1);
  assert.ok(st().exceptions.filter((x) => x.type === "Late risk" && x.routeId === delayed.id).every((x) => x.status === "Resolved"));

  as("Dan Morris");
  for (const id of routeIds) {
    st().loadAll(id);
    st().confirmDispatch(id);
    assert.equal(st().routes.find((r) => r.id === id)!.status, "Dispatched");
  }

  const marekRoute = routeIds.map((id) => st().routes.find((r) => r.id === id)!).find((r) => st().drivers.find((d) => d.id === r.driverId)!.name === "Marek Nowak")!;
  assert.ok(marekRoute, "Marek drives one of the routes");
  as("Marek Nowak");
  const first = [...marekRoute.stops].filter((x) => x.status !== "Removed").sort((a, b) => a.seq - b.seq)[0];
  assert.throws(() => st().recordPod(marekRoute.id, first.id, { outcome: "Delivered", recipientName: "Front desk", signature: "M0 0 L10 10", photo: true, safePlace: null, failReason: null, note: "" }), /vehicle walk-round/);
  st().vehicleCheck();
  st().arriveAtStop(marekRoute.id, first.id);
  st().recordPod(marekRoute.id, first.id, { outcome: "Delivered", recipientName: "Front desk", signature: "M0 0 L10 10", photo: true, safePlace: null, failReason: null, note: "" });
  const delivered = st().shipments.find((x) => x.id === first.shipmentId)!;
  assert.equal(delivered.status, "Delivered");
  assert.ok(st().notifications.some((n) => n.shipmentId === delivered.id && /deliver/i.test(n.subject + n.body)));

  const emma2 = as("Emma Clarke");
  const treq = buildRequest(st(), "tracking", `Where is ${delivered.ref}? Who signed for it?`, { viewer: emma2 });
  const tout = toOutput("tracking", offlineAnswer(treq), treq.sources, treq.context, treq.question);
  assert.match(tout.output.answer, /Front desk/);
  const other = st().shipments.find((x) => x.customerId !== emma2.customerId)!;
  const oreq = buildRequest(st(), "tracking", `Where is ${other.ref}?`, { viewer: emma2 });
  const oout = toOutput("tracking", offlineAnswer(oreq), oreq.sources, oreq.context, oreq.question);
  assert.ok(oout.output.handoff.needed);
  assert.ok(!oout.output.answer.includes(other.ref) || /can't|cannot|not on/i.test(oout.output.answer));

  assert.equal(audited("access.denied").length, 0);
});

test("alternate: failed delivery is rebooked by customer service", () => {
  const route = st().routes.find((r) => r.status === "Dispatched" && st().drivers.find((d) => d.id === r.driverId)!.name === "Sam Reid" && r.stops.some((x) => x.status === "Pending"))!;
  assert.ok(route, "Sam has a dispatched route");
  as("Sam Reid");
  st().vehicleCheck();
  const stop = [...route.stops].filter((x) => x.status === "Pending").sort((a, b) => a.seq - b.seq)[0];
  st().recordPod(route.id, stop.id, { outcome: "Failed", recipientName: "", signature: null, photo: true, safePlace: null, failReason: "No one home", note: "Card left" });
  const sh = st().shipments.find((x) => x.id === stop.shipmentId)!;
  assert.equal(sh.status, "Failed attempt");
  assert.equal(audited("pod.failed").length, 1);
  const ex = st().exceptions.find((x) => x.type === "Failed delivery" && x.shipmentIds.includes(sh.id))!;
  assert.ok(ex && ex.status !== "Resolved");

  as("Aisha Rahman");
  const tomorrow = isoDate(new Date(clockNow().getTime() + 86_400_000 * (clockNow().getDay() === 5 ? 3 : clockNow().getDay() === 6 ? 2 : 1)));
  st().rebookShipment(sh.id, { date: tomorrow, from: sh.window.from, to: sh.window.to }, "Rebooked after failed attempt");
  assert.equal(audited("shipment.rebooked").length, 1);
  assert.notEqual(st().shipments.find((x) => x.id === sh.id)!.status, "Failed attempt");
});

test("alternate: proof-of-delivery dispute is reviewed and resolved", () => {
  const ex = st().exceptions.find((x) => x.type === "Dispute" && x.status !== "Resolved")!;
  assert.ok(ex, "an open dispute");
  as("Aisha Rahman");
  st().resolveDispute(ex.shipmentIds[0], "Rejected", "Signature and GPS match the delivery address; evidence shared with the customer.");
  assert.equal(st().exceptions.find((x) => x.id === ex.id)!.status, "Resolved");
  assert.equal(st().pods.find((p) => p.shipmentId === ex.shipmentIds[0] && p.dispute)!.dispute!.status, "Rejected");
});

test("guards: permissions and business rules are enforced and logged", () => {
  as("Dan Morris");
  const c = st().customers[0];
  assert.throws(() => st().createDraftInvoice(c.id));
  assert.ok(audited("access.denied").length >= 1);

  as("Ravi Patel");
  const bhx = st().depots.find((d) => d.code === "BHX")!;
  const r = st().routes.find((x) => x.depotId === bhx.id && x.status === "Approved");
  if (r) {
    as("Dan Morris");
    assert.throws(() => st().confirmDispatch(r.id));
    assert.ok(audited("rule.blocked").length >= 1);
  }
  as("Marek Nowak");
  assert.throws(() => st().simulateIncident("m42"));
});

test("reset returns a clean starting workspace", () => {
  st().reset();
  assert.equal(audited("route.revised").length, 0);
  assert.equal(st().incidents.filter((i) => i.active).length, 1);
  assert.ok(!st().shipments.some((x) => x.customerRef.startsWith("BL-304")), "batch orders cleared");
  assert.equal(st().exceptions.filter((x) => x.type === "Dispute" && x.status !== "Resolved").length, 1);
});
