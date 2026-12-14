import { test } from "node:test";
import assert from "node:assert/strict";
import { canDispute, canTransition, driverCanDrive, isOverdue, laneFor, priceShipment, utilisation, validateBooking, validatePod, slaDue, buildInvoice } from "../src/lib/rules";
import { can } from "../src/lib/rbac";
import type { Customer, RateCard, Shipment } from "../src/lib/types";

const now = new Date("2026-12-14T10:15:00");
const card = { base: { "Same day": 24, Timed: 14, "Next day": 9.5, Economy: 7 }, perKg: 0.4, includedKg: 10, distanceBands: [{ upToKm: 25, charge: 0 }, { upToKm: 60, charge: 3 }, { upToKm: 9999, charge: 8 }], fuelSurchargePct: 10, discountPct: 5 } as unknown as RateCard;
const booking = { service: "Next day" as const, window: { date: "2026-12-15", from: 9 * 60, to: 12 * 60 }, items: [{ description: "Carton", qty: 2, weightKg: 12, volumeM3: 0.1 }], recipient: { name: "A Shop", line1: "1 High St", town: "Solihull", postcode: "B91 3QB" } };

test("valid booking passes", () => assert.deepEqual(validateBooking(booking, now), []));
test("booking: bad postcode, empty items, short window", () => {
  const e = validateBooking({ ...booking, recipient: { ...booking.recipient, postcode: "12345" }, items: [], window: { ...booking.window, to: booking.window.from + 30 } }, now);
  assert.ok(e.includes("Enter a valid UK postcode"));
  assert.ok(e.includes("Add at least one item"));
  assert.ok(e.includes("The delivery window must be at least one hour"));
});
test("booking: only Same day can be delivered today", () => {
  const e = validateBooking({ ...booking, window: { date: "2026-12-14", from: 13 * 60, to: 15 * 60 } }, now);
  assert.ok(e.includes("Only Same day service can be delivered today"));
  assert.deepEqual(validateBooking({ ...booking, service: "Same day", window: { date: "2026-12-14", from: 13 * 60, to: 15 * 60 } }, now), []);
});
test("booking: past date and overweight blocked", () => {
  assert.ok(validateBooking({ ...booking, window: { ...booking.window, date: "2026-12-10" } }, now).includes("The delivery date can't be in the past"));
  assert.ok(validateBooking({ ...booking, items: [{ description: "Steel", qty: 1, weightKg: 2600, volumeM3: 1 }] }, now).some((x) => x.includes("2,400 kg")));
});

test("price: base + weight + distance − discount + fuel", () => {
  const p = priceShipment(card, "Next day", 20, 40);
  assert.equal(p.base, 9.5);
  assert.equal(p.weight, 4);
  assert.equal(p.distance, 3);
  assert.equal(p.discount, 0.83);
  assert.equal(p.net, 15.67);
  assert.equal(p.fuel, 1.57);
  assert.equal(p.total, 17.24);
});

test("shipment lifecycle transitions", () => {
  assert.ok(canTransition("Booked", "Received"));
  assert.ok(canTransition("Out for delivery", "Failed attempt"));
  assert.ok(canTransition("Failed attempt", "Returned"));
  assert.ok(!canTransition("Delivered", "Out for delivery"));
  assert.ok(!canTransition("Booked", "Delivered"));
});

test("licences: C1 covers vans, B does not cover 7.5t", () => {
  assert.ok(driverCanDrive({ licences: ["C1"] }, { licence: "B" }));
  assert.ok(!driverCanDrive({ licences: ["B"] }, { licence: "C1" }));
});

test("utilisation uses the binding constraint", () => {
  assert.equal(utilisation(500, 5, { capacityKg: 1000, capacityM3: 10 }), 50);
  assert.equal(utilisation(200, 9, { capacityKg: 1000, capacityM3: 10 }), 90);
});

test("POD rules", () => {
  assert.deepEqual(validatePod({ outcome: "Delivered", recipientName: "Jo", signature: "M0 0", photo: false, safePlace: null, failReason: null }), []);
  assert.ok(validatePod({ outcome: "Delivered", recipientName: "", signature: null, photo: false, safePlace: null, failReason: null }).length === 2);
  assert.deepEqual(validatePod({ outcome: "Delivered", recipientName: "", signature: null, photo: false, safePlace: "Porch", failReason: null }), ["A photo is required when leaving in a safe place"]);
  assert.deepEqual(validatePod({ outcome: "Failed", recipientName: "", signature: null, photo: false, safePlace: null, failReason: null }), ["Choose why the delivery couldn't be made"]);
});

test("disputes only on delivered PODs within the window", () => {
  assert.equal(canDispute({ outcome: "Delivered", at: "2026-12-13T12:00:00", dispute: null }, now), null);
  assert.ok(canDispute({ outcome: "Failed", at: "2026-12-13T12:00:00", dispute: null }, now));
  assert.ok(canDispute({ outcome: "Delivered", at: "2026-11-01T12:00:00", dispute: null }, now));
  assert.ok(canDispute({ outcome: "Delivered", at: "2026-12-13T12:00:00", dispute: { status: "Open" } }, now));
});

test("exception SLA", () => {
  const due = slaDue("High", { High: 4, Medium: 8, Low: 24 }, now);
  assert.equal(new Date(due).getTime() - now.getTime(), 4 * 3_600_000);
  assert.ok(isOverdue({ status: "Open", slaDue: "2026-12-14T09:00:00" }, now));
  assert.ok(!isOverdue({ status: "Resolved", slaDue: "2026-12-14T09:00:00" }, now));
});

test("sorting lanes", () => {
  assert.equal(laneFor({ service: "Same day", status: "Received" }, "North"), "L6 Same day");
  assert.equal(laneFor({ service: "Next day", status: "Failed attempt" }, "North"), "L7 Returns");
  assert.equal(laneFor({ service: "Next day", status: "Received" }, "South"), "L3 South");
});

test("invoice totals: subtotal + fuel + VAT", () => {
  const ships = [{ id: "a", ref: "CN-1", service: "Next day", weightKg: 5, charge: 10 }, { id: "b", ref: "CN-2", service: "Timed", weightKg: 5, charge: 20 }] as unknown as Shipment[];
  const inv = buildInvoice({ paymentTermsDays: 30 } as Customer, card, ships, 20);
  assert.equal(inv.subtotal, 30);
  assert.equal(inv.fuel, 3);
  assert.equal(inv.vat, 6.6);
  assert.equal(inv.total, 39.6);
});

test("role boundaries", () => {
  assert.ok(!can({ role: "warehouse" }, "billing.view"));
  assert.ok(!can({ role: "driver" }, "tower.view"));
  assert.ok(!can({ role: "customer" }, "exceptions.view"));
  assert.ok(can({ role: "dispatcher" }, "dispatch.approve"));
  assert.ok(!can({ role: "cs" }, "dispatch.approve"));
  assert.ok(can({ role: "cs" }, "disputes.resolve"));
});
