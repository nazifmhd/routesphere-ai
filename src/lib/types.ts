// Domain model for the RouteSphere workspace. Every record carries a UUID,
// the workspace (tenant) id, timestamps and a soft-delete marker, mirroring
// the relational schema documented in docs/ARCHITECTURE.md.

export type Role = "admin" | "manager" | "dispatcher" | "warehouse" | "driver" | "cs" | "customer";

export interface Rec {
  id: string;
  workspaceId: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface User extends Rec {
  name: string;
  email: string;
  role: Role;
  title: string;
  hue: number;
  depotId: string | null; // home depot for operations staff
  driverId: string | null; // driver app account
  customerId: string | null; // shipper portal account
}

/* ── Network ── */

export interface Depot extends Rec {
  code: string; // BHX, COV, WOL
  name: string;
  town: string;
  address: string;
  lat: number;
  lng: number;
  lanes: string[]; // sorting lanes
  dockDoors: number;
  hue: number;
}

export interface Address {
  line1: string;
  town: string;
  postcode: string;
  lat: number;
  lng: number;
  zone: string;
}

/** Delivery location (address book entry): a recipient site. */
export interface Stop extends Rec {
  customerId: string;
  name: string; // recipient or business name
  contact: string;
  phone: string;
  email: string;
  address: Address;
  accessNotes: string;
}

/* ── Customers & pricing ── */

export interface Customer extends Rec {
  account: string; // ACC-1042
  name: string;
  sector: string;
  contactName: string;
  contactEmail: string;
  phone: string;
  pickup: Address; // collection site
  depotId: string;
  rateCardId: string;
  paymentTermsDays: number;
  status: "Active" | "On hold" | "Prospect";
  since: string;
  hue: number;
}

export type ServiceLevel = "Same day" | "Timed" | "Next day" | "Economy";

export interface RateCard extends Rec {
  name: string;
  base: Record<ServiceLevel, number>; // per consignment, GBP
  perKg: number; // above includedKg
  includedKg: number;
  distanceBands: { upToKm: number; charge: number }[];
  fuelSurchargePct: number;
  discountPct: number;
}

/* ── Shipments ── */

export type ShipmentStatus = "Booked" | "Received" | "Sorted" | "Planned" | "Loaded" | "Out for delivery" | "Delivered" | "Failed attempt" | "Returned" | "Cancelled";

export interface ShipmentItem {
  id: string;
  description: string;
  qty: number;
  weightKg: number; // total for the line
  volumeM3: number; // total for the line
  fragile: boolean;
  barcode: string;
}

export interface TimeWindow {
  date: string; // YYYY-MM-DD
  from: number; // minutes after midnight
  to: number;
}

export interface Shipment extends Rec {
  ref: string; // CN-584210
  customerId: string;
  customerRef: string;
  batchId: string | null;
  service: ServiceLevel;
  stopId: string;
  depotId: string;
  window: TimeWindow;
  items: ShipmentItem[];
  weightKg: number;
  volumeM3: number;
  status: ShipmentStatus;
  routeId: string | null;
  lane: string | null;
  attempts: number;
  charge: number; // calculated by the rate card
  invoiceId: string | null;
  instructions: string;
  deliveredAt: string | null;
  etaAtDelivery: { from: string; to: string } | null; // window last communicated
  source: "Portal" | "Batch import" | "Customer service" | "API";
}

/* ── Fleet ── */

export type VehicleType = "Van" | "E-van" | "7.5t rigid" | "18t rigid";
export type VehicleStatus = "Available" | "Loading" | "On route" | "Maintenance" | "Off road";
export type Licence = "B" | "C1" | "C";

export interface Vehicle extends Rec {
  reg: string;
  fleetNo: string; // LF-07
  type: VehicleType;
  depotId: string;
  capacityKg: number;
  capacityM3: number;
  rangeKm: number | null; // electric only
  licence: Licence;
  costPerKm: number; // fuel/energy + wear, GBP
  fixedDaily: number; // lease, insurance
  status: VehicleStatus;
  odometerKm: number;
  serviceDue: string;
  motDue: string;
  notes: string;
}

export interface Driver extends Rec {
  name: string;
  phone: string;
  depotId: string;
  licences: Licence[];
  hourlyCost: number;
  status: "Active" | "Leave" | "Inactive";
  hue: number;
}

export interface DriverShift extends Rec {
  driverId: string;
  date: string;
  start: number; // minutes
  end: number;
  depotId: string;
  status: "Scheduled" | "On shift" | "Completed" | "Absent";
  checkedAt: string | null; // pre-trip vehicle check
}

/* ── Routes ── */

export type RouteStatus = "Planned" | "Approved" | "Loading" | "Dispatched" | "Completed" | "Cancelled";
export type StopStatus = "Pending" | "Arrived" | "Delivered" | "Failed" | "Removed";
export type FailReason = "No one home" | "Access issue" | "Refused" | "Damaged on arrival" | "Address not found" | "Out of time";

export interface RouteStop {
  id: string;
  seq: number;
  shipmentId: string;
  plannedEta: string; // ISO, at plan approval
  eta: string; // current estimate
  status: StopStatus;
  arrivedAt: string | null;
  completedAt: string | null;
  /** Seeded background routes: what the simulated driver will record. */
  sim?: { outcome: "Delivered" | "Failed"; reason?: FailReason; recipient: string };
}

export interface PlanSnapshot {
  rev: number;
  at: string;
  by: string | null;
  reason: string;
  stopShipmentIds: string[];
  distanceKm: number;
  finish: string;
  lateStops: number;
}

export interface Route extends Rec {
  ref: string; // RT-0412
  date: string;
  depotId: string;
  vehicleId: string;
  driverId: string;
  status: RouteStatus;
  stops: RouteStop[];
  start: string; // planned departure ISO
  departedAt: string | null;
  completedAt: string | null;
  distanceKm: number;
  delayMin: number; // live delay from incidents
  rev: number;
  history: PlanSnapshot[];
  source: "Manual" | "AI-assisted (approved)";
  aiRunId: string | null;
  loaded: string[]; // shipment ids scanned onto the vehicle
  auto: boolean; // simulated background route
  color: string;
}

/* ── Tracking & delivery ── */

export type EventType = "Booked" | "Collected" | "Received at depot" | "Sorted" | "Planned" | "Loaded" | "Out for delivery" | "ETA updated" | "Arrived" | "Delivered" | "Failed attempt" | "Rebooked" | "Exception" | "Returned" | "Cancelled" | "Address updated" | "Transferred";

export interface TrackingEvent extends Rec {
  shipmentId: string;
  type: EventType;
  at: string;
  location: string;
  by: string | null; // user id, or null for system
  note: string;
  customerVisible: boolean;
}

export interface ProofOfDelivery extends Rec {
  shipmentId: string;
  routeId: string | null;
  outcome: "Delivered" | "Failed";
  recipientName: string;
  signature: string | null; // SVG path data
  photo: boolean; // photo captured (simulated camera)
  safePlace: string | null;
  failReason: FailReason | null;
  note: string;
  at: string;
  lat: number;
  lng: number;
  driverId: string | null;
  dispute: null | { status: "Open" | "Upheld" | "Rejected"; reason: string; raisedAt: string; raisedBy: string | null; resolution: string | null; resolvedAt: string | null };
}

export type ExceptionType = "Late risk" | "Late delivery" | "Damaged" | "Missing" | "Failed delivery" | "Capacity" | "Vehicle issue" | "Dispute";
export type Severity = "High" | "Medium" | "Low";

export interface ExceptionCase extends Rec {
  ref: string; // EX-1042
  type: ExceptionType;
  severity: Severity;
  title: string;
  detail: string;
  shipmentIds: string[];
  routeId: string | null;
  depotId: string | null;
  ownerId: string | null;
  status: "Open" | "In progress" | "Resolved";
  openedAt: string;
  slaDue: string;
  resolvedAt: string | null;
  resolution: string | null;
  notes: { at: string; by: string | null; text: string }[];
  source: "System" | "Driver" | "Warehouse" | "Customer service" | "Customer";
}

/** Simulated traffic feed (a real provider can be plugged in later). */
export interface Incident extends Rec {
  title: string;
  road: string;
  zones: string[];
  delayMin: number;
  startsAt: string;
  endsAt: string;
  active: boolean;
}

export interface Transfer extends Rec {
  ref: string;
  fromDepotId: string;
  toDepotId: string;
  shipmentIds: string[];
  status: "Requested" | "Approved" | "In transit" | "Received";
  requestedBy: string | null;
  reason: string;
}

/* ── Billing ── */

export interface InvoiceLine {
  shipmentId: string;
  ref: string;
  description: string;
  amount: number;
}

export interface Invoice extends Rec {
  number: string; // INV-2612-0312
  customerId: string;
  periodFrom: string;
  periodTo: string;
  lines: InvoiceLine[];
  subtotal: number;
  fuel: number;
  vat: number;
  total: number;
  status: "Draft" | "Issued" | "Paid" | "Overdue";
  issuedAt: string | null;
  dueDate: string | null;
  paidAt: string | null;
}

/* ── Notifications ── */

export interface Notification extends Rec {
  channel: "SMS" | "Email";
  to: string;
  audience: "Recipient" | "Customer" | "Driver" | "Staff";
  template: string;
  subject: string;
  body: string;
  shipmentId: string | null;
  customerId: string | null;
  status: "Sent" | "Delivered" | "Failed";
  by: string | null;
}

/* ── AI ── */

export type AgentKey = "dispatch" | "exception" | "tracking" | "warehouse" | "cost";
export type AiRunKind = "suggestion" | "draft" | "completed" | "awaiting-approval";

export interface Citation {
  id: string;
  title: string;
}

export interface AgentOutput {
  answer: string;
  confidence: "high" | "medium" | "low";
  citations: Citation[];
  handoff: { needed: boolean; to: string | null; reason: string | null };
  // dispatch: the chosen computed plan option
  plan?: { optionId: string; title: string; notes: string[] } | null;
  // exception: chosen verified recovery options
  options?: { optionId: string; title: string; rationale: string }[];
  // warehouse: loading priorities, from the computed list
  priorities?: { id: string; title: string; why: string }[];
  // tracking: the shipment the answer is about
  shipmentRef?: string | null;
  // cost: the drivers of cost/service named
  drivers?: string[];
}

export interface AiRun extends Rec {
  traceId: string;
  agent: AgentKey;
  actorId: string | null;
  prompt: string;
  output: AgentOutput;
  mode: "live" | "offline";
  model: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  validation: "passed" | "repaired" | "failed";
  kind: AiRunKind;
  approval: "pending" | "approved" | "dismissed" | null;
  feedback: "up" | "down" | null;
  error: string | null;
  subject?: string;
  tools: string[];
}

export interface AuditEvent extends Rec {
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  detail: string;
}

export interface DailyStat {
  date: string;
  shipments: number;
  delivered: number;
  onTimePct: number;
  failedPct: number;
  exceptions: number;
  resolutionHrs: number;
  costPerShipment: number;
  utilisationPct: number;
  etaAccuracyPct: number;
}

export interface Settings {
  organisation: string;
  shortName: string;
  productName: string;
  poweredBy: boolean;
  primary: string;
  accent: string;
  supportEmail: string;
  fuelSurchargePct: number;
  vatPct: number;
  targetUtilisation: number; // % planning target
  serviceMinutes: number; // base time at each stop
  etaBufferMin: number; // half-width of the communicated ETA window
  exceptionSla: Record<Severity, number>; // hours
  locationRetentionDays: number;
  shareDriverLocationWithCustomers: boolean;
  autoSimulation: boolean; // background routes progress on the operations clock
  tourEnabled: boolean;
}

export interface Clock {
  anchor: string; // operations time when the workspace was created
  startedAt: number; // real epoch ms at that moment
}

export interface RouteSphereState {
  version: number;
  workspaceId: string;
  seededAt: string;
  clock: Clock;
  settings: Settings;
  users: User[];
  depots: Depot[];
  customers: Customer[];
  rateCards: RateCard[];
  stops: Stop[];
  shipments: Shipment[];
  vehicles: Vehicle[];
  drivers: Driver[];
  shifts: DriverShift[];
  routes: Route[];
  events: TrackingEvent[];
  pods: ProofOfDelivery[];
  exceptions: ExceptionCase[];
  incidents: Incident[];
  transfers: Transfer[];
  invoices: Invoice[];
  notifications: Notification[];
  aiRuns: AiRun[];
  audit: AuditEvent[];
  dailyStats: DailyStat[];
}
