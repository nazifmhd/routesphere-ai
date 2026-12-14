// Deterministic starting data for Larkfield Logistics. Fictional company,
// customers, people and addresses. Operations time starts at 10:15 on the
// current day; seven days of completed history sit behind it and today's
// morning rounds are already on the road.

import type { Customer, DailyStat, Depot, Driver, DriverShift, EventType, ExceptionCase, FailReason, Incident, Invoice, Notification, ProofOfDelivery, RateCard, Route, RouteSphereState, RouteStop, ServiceLevel, Settings, Shipment, ShipmentItem, Stop, TrackingEvent, Transfer, User, Vehicle, VehicleType } from "./types";
import { roadKm, TOWNS, type Zone } from "./geo";
import { geocode } from "./fixtures";
import { etaWindow, laneFor, LANES, priceShipment, routeCost, schedule, sequence, serviceMinutes, slaDue, utilisation, type SchedStop } from "./rules";
import { atMinutes, isoDate, minutesOf, rng, round2, uuid, type Rng } from "./util";

export const SEED = 20261216;
export const STATE_VERSION = 1;
export const WORKSPACE_ID = "ws-larkfield-logistics";
export const OPS_START = 10 * 60 + 15;
export const PASSWORD = "RouteSphere2026";
export const ROUTE_COLORS = ["#22d3ee", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#60a5fa", "#fb7185", "#a3e635", "#f97316", "#2dd4bf", "#e879f9", "#facc15", "#38bdf8", "#c084fc"];

export const DEFAULT_SETTINGS: Settings = {
  organisation: "Larkfield Logistics Ltd",
  shortName: "Larkfield",
  productName: "RouteSphere AI",
  poweredBy: true,
  primary: "#22d3ee",
  accent: "#fb923c",
  supportEmail: "support@larkfieldlogistics.co.uk",
  fuelSurchargePct: 11.5,
  vatPct: 20,
  targetUtilisation: 85,
  serviceMinutes: 6,
  etaBufferMin: 30,
  exceptionSla: { High: 2, Medium: 8, Low: 24 },
  locationRetentionDays: 30,
  shareDriverLocationWithCustomers: false,
  autoSimulation: true,
  tourEnabled: true,
};

const FIRST = ["Oliver", "Amelia", "Harry", "Isla", "Jack", "Ava", "Noah", "Mia", "Leo", "Freya", "Arjun", "Zara", "Ethan", "Chloe", "Kwame", "Hannah", "Mohammed", "Grace", "Lewis", "Sofia", "Callum", "Niamh", "Tariq", "Ellie", "Ryan", "Priya", "Jamal", "Holly", "Connor", "Leah", "Tomasz", "Aaliyah", "Owen", "Ruby", "Kieran", "Imogen"];
const LAST = ["Walker", "Patel", "Hughes", "Khan", "Edwards", "Thompson", "Begum", "Roberts", "Morgan", "Ali", "Clarke", "Jenkins", "Shah", "Evans", "Price", "Ahmed", "Turner", "Lewis", "Bennett", "Hussain", "Wood", "Collins", "Singh", "Murphy", "Cooper", "Mensah", "Richards", "Kowalski", "Gill", "Foster", "Doherty", "Baker"];
const STREETS = ["High Street", "Station Road", "Church Lane", "Victoria Road", "Mill Lane", "Park Avenue", "Queen Street", "Birmingham Road", "School Lane", "Green Lane", "King Street", "Manor Road", "Chapel Street", "New Road", "The Parade", "Grange Road", "Moor Lane", "Bridge Street", "Coventry Road", "Warwick Road", "Hall Lane", "Springfield Road", "Orchard Close", "Elm Grove", "Canal Side", "Foundry Way"];
const BIZ = ["Interiors", "& Sons", "Studio", "Cafe", "Builders", "Garage", "Florist", "Bakery", "Barbers", "Accountants", "Lettings", "Hardware", "Dental", "Workshop", "Gallery", "Kitchens"];
const INWARD = "ABDEFGHJLNPQRSTUWXYZ";

type Cat = [string, number, number, boolean]; // description, kg per unit, m3 per unit, fragile
const CATALOGUE: Record<string, Cat[]> = {
  Homeware: [["Table lamp", 4, 0.05, true], ["Cushion set", 2, 0.06, false], ["Dinner set", 9, 0.05, true], ["Rug (rolled)", 14, 0.25, false], ["Side table", 18, 0.3, false], ["Mirror (boxed)", 12, 0.2, true]],
  "Office supplies": [["Paper cartons", 12.5, 0.03, false], ["Toner pack", 3, 0.02, false], ["Desk chair", 16, 0.35, false], ["Filing cabinet", 32, 0.4, false]],
  Food: [["Coffee beans 6×1 kg", 6.5, 0.02, false], ["Espresso cups", 3, 0.02, true], ["Dry goods case", 11, 0.04, false]],
  Furniture: [["Armchair", 28, 0.9, false], ["Bookcase (flat pack)", 37, 0.4, false], ["Dining chairs (pair)", 19, 0.45, false]],
  Garden: [["Compost bags", 25, 0.05, false], ["Planters", 8, 0.12, true], ["Garden tool set", 7, 0.05, false]],
  Building: [["Timber lengths", 30, 0.15, false], ["Fixings boxes", 9, 0.01, false], ["Tile adhesive", 20, 0.02, false]],
  Automotive: [["Brake discs", 9, 0.02, false], ["Batteries", 18, 0.02, false], ["Oil cases", 21, 0.03, false]],
  Electrical: [["Cable drums", 24, 0.06, false], ["Light fittings", 4, 0.04, true], ["LED panels", 6, 0.05, false]],
  Retail: [["Toy cartons", 6, 0.12, false], ["Board games", 5, 0.05, false], ["Wine cases", 9, 0.02, true], ["Printed leaflets", 14, 0.02, false]],
  Textiles: [["Fabric rolls", 15, 0.12, false], ["Curtain sets", 4, 0.04, false]],
};

const CUSTOMERS: [string, keyof typeof CATALOGUE, string, "BHX" | "COV" | "WOL", string][] = [
  ["Brightleaf Home Goods", "Homeware", "Birmingham", "BHX", "Brightleaf Home Goods contract"],
  ["Pennine Office Supplies", "Office supplies", "Birmingham", "BHX", "Contract Silver"],
  ["Copperkettle Coffee Roasters", "Food", "Solihull", "BHX", "Standard"],
  ["Marlow & Finch Furniture", "Furniture", "Sutton Coldfield", "BHX", "Contract Gold"],
  ["Greenway Garden Centres", "Garden", "Redditch", "BHX", "Contract Silver"],
  ["Oakridge Building Supplies", "Building", "Birmingham", "BHX", "Contract Gold"],
  ["Ironbridge Auto Parts", "Automotive", "Erdington", "BHX", "Standard"],
  ["Wrenfield Electricals", "Electrical", "Tamworth", "BHX", "Contract Silver"],
  ["Silverbirch Print Co.", "Retail", "Edgbaston", "BHX", "Standard"],
  ["Mapleton Toys", "Retail", "Solihull", "BHX", "Standard"],
  ["Quayside Wines", "Retail", "Birmingham", "BHX", "Contract Silver"],
  ["Ashgrove Interiors", "Homeware", "Lichfield", "BHX", "Standard"],
  ["Hollybrook Textiles", "Textiles", "Bromsgrove", "BHX", "Standard"],
  ["Pinewood Kitchens", "Building", "Sutton Coldfield", "BHX", "Contract Gold"],
  ["Kingsley Cycles", "Retail", "Coventry", "COV", "Standard"],
  ["Redstone Tiles", "Building", "Nuneaton", "COV", "Contract Silver"],
  ["Lumen Lighting", "Electrical", "Coventry", "COV", "Contract Gold"],
  ["Orchard Lane Organics", "Food", "Leamington Spa", "COV", "Standard"],
  ["Beacon Sports", "Retail", "Rugby", "COV", "Standard"],
  ["Thistledown Crafts", "Textiles", "Warwick", "COV", "Standard"],
  ["Riverside Paper", "Office supplies", "Coventry", "COV", "Contract Silver"],
  ["Foxglove Florist Supplies", "Garden", "Hinckley", "COV", "Standard"],
  ["Stonebridge Hardware", "Building", "Wolverhampton", "WOL", "Contract Silver"],
  ["Clearwater Filters", "Electrical", "Walsall", "WOL", "Standard"],
  ["Fernhill Pet Supplies", "Food", "Dudley", "WOL", "Contract Silver"],
  ["Tidewell Bathrooms", "Building", "Telford", "WOL", "Contract Gold"],
  ["Granite & Grain Homeware", "Homeware", "Stourbridge", "WOL", "Standard"],
  ["Bluebell Bakery Wholesale", "Food", "West Bromwich", "WOL", "Standard"],
  ["Copperfield Auto Factors", "Automotive", "Wolverhampton", "WOL", "Standard"],
  ["Halesowen Paper & Packaging", "Office supplies", "Dudley", "WOL", "Contract Silver"],
];

const DEPOT_ZONES: Record<"BHX" | "COV" | "WOL", Zone[]> = { BHX: ["Birmingham Central", "North", "South"], COV: ["Coventry & Warwickshire"], WOL: ["Black Country", "Shropshire"] };

export function signaturePath(r: Rng): string {
  let x = 12 + r.int(0, 10);
  let y = 40 + r.int(-8, 8);
  let d = `M${x} ${y}`;
  for (let i = 0; i < 5; i++) {
    const nx = x + r.int(18, 34);
    const ny = 40 + r.int(-24, 24);
    d += ` Q${x + r.int(4, 16)} ${40 + r.int(-30, 30)} ${nx} ${ny}`;
    x = nx;
    y = ny;
  }
  return d;
}

export function createSeed(real: Date = new Date()): RouteSphereState {
  const r = rng(SEED);
  const anchor = new Date(real.getFullYear(), real.getMonth(), real.getDate(), Math.floor(OPS_START / 60), OPS_START % 60, 0, 0);
  const NOW = anchor.getTime();
  const today = isoDate(anchor);
  const dayOf = (n: number) => isoDate(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + n));
  const iso = (ms: number) => new Date(ms).toISOString();
  const rec = (atMs = NOW) => ({ id: uuid(r), workspaceId: WORKSPACE_ID, createdAt: iso(atMs), updatedAt: iso(atMs), deletedAt: null });
  const settings: Settings = { ...DEFAULT_SETTINGS, exceptionSla: { ...DEFAULT_SETTINGS.exceptionSla } };

  /* ── Depots ── */
  const depotDefs: [string, string, string, string, number, number, number, number][] = [
    ["BHX", "Birmingham Hub", "Birmingham", "Unit 4, Heartlands Trade Park, Birmingham B7 4AA", 52.492, -1.858, 12, 190],
    ["COV", "Coventry Depot", "Coventry", "Ryton Fields Estate, Coventry CV8 3LF", 52.376, -1.445, 8, 30],
    ["WOL", "Wolverhampton Depot", "Wolverhampton", "Bilston Road Estate, Wolverhampton WV2 2HJ", 52.574, -2.098, 8, 330],
  ];
  const depots: Depot[] = depotDefs.map(([code, name, town, address, lat, lng, doors, hue]) => ({ ...rec(NOW - 400 * 86_400_000), code, name, town, address, lat, lng, lanes: LANES, dockDoors: doors, hue }));
  const depotByCode = (c: string) => depots.find((d) => d.code === c)!;

  /* ── Rate cards ── */
  const baseRates: Record<ServiceLevel, number> = { "Same day": 24.5, Timed: 16.9, "Next day": 9.4, Economy: 7.2 };
  const bands = [
    { upToKm: 15, charge: 0 },
    { upToKm: 30, charge: 2.4 },
    { upToKm: 50, charge: 4.8 },
    { upToKm: 999, charge: 7.5 },
  ];
  const rateCards: RateCard[] = (
    [
      ["Standard", 0],
      ["Contract Silver", 8],
      ["Contract Gold", 15],
      ["Brightleaf Home Goods contract", 12],
    ] as const
  ).map(([name, discountPct]) => ({ ...rec(NOW - 200 * 86_400_000), name, base: { ...baseRates }, perKg: 0.16, includedKg: 15, distanceBands: bands, fuelSurchargePct: settings.fuelSurchargePct, discountPct }));
  const cardByName = (n: string) => rateCards.find((c) => c.name === n)!;

  /* ── Addresses ── */
  const towns = (z: Zone) => TOWNS.filter((t) => t.zone === z);
  const mkAddress = (town: (typeof TOWNS)[number]) => {
    const line1 = `${r.int(1, 220)} ${r.pick(STREETS)}`;
    const postcode = `${r.pick(town.postcodes)} ${r.int(1, 9)}${INWARD[r.int(0, INWARD.length - 1)]}${INWARD[r.int(0, INWARD.length - 1)]}`;
    const g = geocode(postcode, town.name, line1)!;
    return { line1, town: town.name, postcode, lat: g.lat, lng: g.lng, zone: town.zone };
  };

  /* ── Customers ── */
  const customers: Customer[] = CUSTOMERS.map(([name, sector, townName, depotCode, card], i) => {
    const town = TOWNS.find((t) => t.name === townName)!;
    const first = r.pick(FIRST);
    const last = r.pick(LAST);
    const slug = name.toLowerCase().replace(/&/g, "and").replace(/[^a-z]+/g, "");
    return {
      ...rec(NOW - r.int(120, 1400) * 86_400_000),
      account: `ACC-${1040 + i}`,
      name,
      sector,
      contactName: i === 0 ? "Emma Clarke" : `${first} ${last}`,
      contactEmail: i === 0 ? "emma.clarke@brightleaf.example.com" : `${first.toLowerCase()}.${last.toLowerCase()}@${slug.slice(0, 14)}.example.com`,
      phone: `0121 496 0${String(100 + i * 7).padStart(3, "0")}`,
      pickup: mkAddress(town),
      depotId: depotByCode(depotCode).id,
      rateCardId: cardByName(card).id,
      paymentTermsDays: card.startsWith("Contract") || i === 0 ? 30 : 14,
      status: i === 27 ? "On hold" : "Active",
      since: dayOf(-r.int(120, 1400)),
      hue: (i * 47) % 360,
    };
  });
  const brightleaf = customers[0];

  /* ── Recipient address book (reused across days) ── */
  const stops: Stop[] = [];
  const pool = new Map<string, Stop[]>();
  for (const c of customers) {
    const code = depots.find((d) => d.id === c.depotId)!.code as "BHX" | "COV" | "WOL";
    const list: Stop[] = [];
    for (let k = 0; k < 7; k++) {
      const zone = r.pick(DEPOT_ZONES[code]);
      const town = r.pick(towns(zone));
      const biz = r.chance(0.45);
      const first = r.pick(FIRST);
      const last = r.pick(LAST);
      const name = biz ? `${last} ${r.pick(BIZ)}` : `${r.pick(["Mr", "Ms", "Mrs", "Mx"])} ${first[0]}. ${last}`;
      const s: Stop = { ...rec(NOW - 30 * 86_400_000), customerId: c.id, name, contact: `${first} ${last}`, phone: `07700 9${String(r.int(10000, 99999))}`, email: `${first.toLowerCase()}.${last.toLowerCase()}@mail.example.com`, address: mkAddress(town), accessNotes: r.chance(0.25) ? r.pick(["Rear entrance", "Ring bell twice", "Loading bay closes 16:00", "Leave with reception", "Gate code 4512"]) : "" };
      list.push(s);
      stops.push(s);
    }
    pool.set(c.id, list);
  }

  /* ── Users ── */
  const users: User[] = [];
  const mkUser = (name: string, role: User["role"], title: string, hue: number, extra: Partial<User> = {}) => {
    const u: User = { ...rec(NOW - 300 * 86_400_000), name, email: `${name.toLowerCase().replace(/[^a-z ]/g, "").replace(/ /g, ".")}@larkfieldlogistics.co.uk`, role, title, hue, depotId: null, driverId: null, customerId: null, ...extra };
    users.push(u);
    return u;
  };
  const bhx = depotByCode("BHX");
  const cov = depotByCode("COV");
  const wol = depotByCode("WOL");
  mkUser("Nadia Brooks", "admin", "Logistics systems administrator", 280);
  const claire = mkUser("Claire Whitfield", "manager", "Transport manager", 200);
  const ravi = mkUser("Ravi Patel", "dispatcher", "Dispatcher · Birmingham Hub", 30, { depotId: bhx.id });
  const megan = mkUser("Megan Lloyd", "dispatcher", "Dispatcher · Coventry Depot", 330, { depotId: cov.id });
  const dan = mkUser("Dan Morris", "warehouse", "Warehouse supervisor · Birmingham Hub", 150, { depotId: bhx.id });
  const aisha = mkUser("Aisha Rahman", "cs", "Customer service lead", 260);
  mkUser("Emma Clarke", "customer", "Logistics coordinator · Brightleaf Home Goods", 100, { email: brightleaf.contactEmail, customerId: brightleaf.id });

  /* ── Fleet ── */
  const spec: Record<VehicleType, { kg: number; m3: number; perKm: number; fixed: number; range: number | null }> = {
    Van: { kg: 1100, m3: 12, perKm: 0.21, fixed: 38, range: null },
    "E-van": { kg: 900, m3: 11, perKm: 0.09, fixed: 52, range: 190 },
    "7.5t rigid": { kg: 2400, m3: 28, perKm: 0.38, fixed: 74, range: null },
    "18t rigid": { kg: 7500, m3: 42, perKm: 0.62, fixed: 118, range: null },
  };
  const LIC: Record<VehicleType, "B" | "C1" | "C"> = { Van: "B", "E-van": "B", "7.5t rigid": "C1", "18t rigid": "C" };
  const plate = () => `${r.pick(["LK", "LF", "MA", "YR", "BK", "WM", "DY", "BN"])}${r.pick([72, 73, 22, 23, 24, 74])} ${INWARD[r.int(0, 19)]}${INWARD[r.int(0, 19)]}${INWARD[r.int(0, 19)]}`;
  const vehicleDefs: [string, VehicleType, string, Vehicle["status"], string][] = [
    ["LF-01", "Van", "BHX", "On route", ""],
    ["LF-02", "Van", "BHX", "On route", ""],
    ["LF-03", "Van", "BHX", "On route", ""],
    ["LF-04", "Van", "BHX", "On route", ""],
    ["LF-05", "Van", "BHX", "Off road", "Bodywork repair after a reversing incident — back Thursday"],
    ["LF-06", "7.5t rigid", "BHX", "On route", ""],
    ["LF-07", "Van", "BHX", "Available", ""],
    ["LF-08", "E-van", "BHX", "Maintenance", "Scheduled service and charge-port inspection"],
    ["LF-09", "Van", "BHX", "Available", ""],
    ["LF-12", "7.5t rigid", "BHX", "Available", "Tail-lift fitted"],
    ["LF-14", "18t rigid", "BHX", "Available", "Pallet network trunking"],
    ["LF-15", "18t rigid", "BHX", "Off road", "MOT due — booked at the test centre"],
    ["LF-20", "Van", "COV", "On route", ""],
    ["LF-21", "Van", "COV", "On route", ""],
    ["LF-22", "7.5t rigid", "COV", "On route", ""],
    ["LF-23", "Van", "COV", "Available", ""],
    ["LF-24", "E-van", "COV", "Available", ""],
    ["LF-25", "7.5t rigid", "COV", "Available", ""],
    ["LF-26", "Van", "COV", "Maintenance", "Brake pads — workshop until 14:00"],
    ["LF-30", "Van", "WOL", "On route", ""],
    ["LF-31", "Van", "WOL", "On route", ""],
    ["LF-32", "7.5t rigid", "WOL", "On route", ""],
    ["LF-33", "Van", "WOL", "Available", ""],
    ["LF-34", "Van", "WOL", "Off road", "Awaiting replacement windscreen"],
    ["LF-35", "18t rigid", "WOL", "Available", ""],
    ["LF-36", "E-van", "WOL", "Available", ""],
    ["LF-37", "Van", "WOL", "Available", ""],
    ["LF-38", "Van", "COV", "Available", ""],
  ];
  const vehicles: Vehicle[] = vehicleDefs.map(([fleetNo, type, code, status, notes]) => {
    const s = spec[type];
    return { ...rec(NOW - r.int(200, 1500) * 86_400_000), reg: plate(), fleetNo, type, depotId: depotByCode(code).id, capacityKg: s.kg, capacityM3: s.m3, rangeKm: s.range, licence: LIC[type], costPerKm: s.perKm, fixedDaily: s.fixed, status, odometerKm: r.int(18000, 190000), serviceDue: dayOf(fleetNo === "LF-08" ? 0 : r.int(4, 120)), motDue: dayOf(fleetNo === "LF-15" ? 0 : r.int(20, 300)), notes };
  });
  const veh = (no: string) => vehicles.find((v) => v.fleetNo === no)!;

  /* ── Drivers & shifts ── */
  const drivers: Driver[] = [];
  const shifts: DriverShift[] = [];
  const driverDefs: [string, string, ("B" | "C1" | "C")[], "early" | "late" | "off", Driver["status"]][] = [
    ["Gary Whitehouse", "BHX", ["B"], "early", "Active"],
    ["Fatima Iqbal", "BHX", ["B"], "early", "Active"],
    ["Stuart Lane", "BHX", ["B"], "early", "Active"],
    ["Chantelle Moore", "BHX", ["B"], "early", "Active"],
    ["Pete Crawford", "BHX", ["B", "C1"], "early", "Active"],
    ["Marek Nowak", "BHX", ["B"], "late", "Active"],
    ["Sam Reid", "BHX", ["B"], "late", "Active"],
    ["Kofi Asante", "BHX", ["B", "C1"], "late", "Active"],
    ["Grace Chen", "BHX", ["B"], "early", "Active"],
    ["Liam Doyle", "BHX", ["B", "C1", "C"], "off", "Active"],
    ["Priya Sharma", "BHX", ["B"], "off", "Leave"],
    ["Dariusz Zielinski", "BHX", ["B", "C1", "C"], "off", "Active"],
    ["Hannah Price", "COV", ["B"], "early", "Active"],
    ["Wes Gordon", "COV", ["B"], "early", "Active"],
    ["Rob Fletcher", "COV", ["B", "C1"], "early", "Active"],
    ["Ana Silva", "COV", ["B"], "late", "Active"],
    ["Joel Ward", "COV", ["B", "C1"], "late", "Active"],
    ["Kerry Mason", "COV", ["B"], "late", "Active"],
    ["Imran Akhtar", "COV", ["B", "C1", "C"], "off", "Active"],
    ["Bethany Cole", "WOL", ["B"], "early", "Active"],
    ["Dean Pritchard", "WOL", ["B"], "early", "Active"],
    ["Sunil Mehta", "WOL", ["B", "C1"], "early", "Active"],
    ["Jade Holloway", "WOL", ["B"], "late", "Active"],
    ["Craig Bates", "WOL", ["B", "C1", "C"], "late", "Active"],
    ["Ola Adeyemi", "WOL", ["B"], "late", "Active"],
    ["Ffion Rees", "WOL", ["B"], "off", "Active"],
  ];
  for (const [i, [name, code, lic, pattern, status]] of driverDefs.entries()) {
    const d: Driver = { ...rec(NOW - r.int(90, 2000) * 86_400_000), name, phone: `07700 9${String(20000 + i * 377)}`, depotId: depotByCode(code).id, licences: lic, hourlyCost: lic.includes("C") ? 17.8 : lic.includes("C1") ? 16.2 : 14.6, status, hue: (i * 53) % 360 };
    drivers.push(d);
    for (let k = -7; k <= 3; k++) {
      const date = dayOf(k);
      const p = k === 0 ? pattern : status === "Leave" ? "off" : r.chance(0.82) ? (pattern === "off" ? r.pick(["early", "late"] as const) : pattern) : "off";
      if (p === "off" && !(k === 0 && name === "Liam Doyle")) continue;
      const [start, end] = p === "late" ? [10 * 60 + 30, 19 * 60] : [7 * 60, 15 * 60 + 30];
      shifts.push({ ...rec(NOW + k * 86_400_000 - 3 * 86_400_000), driverId: d.id, date, start, end, depotId: d.depotId, status: k < 0 ? "Completed" : k === 0 ? (name === "Liam Doyle" ? "Absent" : p === "early" ? "On shift" : "Scheduled") : "Scheduled", checkedAt: k < 0 || (k === 0 && p === "early") ? iso(new Date(atMinutes(date, start + 10)).getTime()) : null });
    }
  }
  const drv = (name: string) => drivers.find((d) => d.name === name)!;
  users.push({ ...rec(NOW - 200 * 86_400_000), name: "Marek Nowak", email: "marek.nowak@larkfieldlogistics.co.uk", role: "driver", title: "Driver · Birmingham Hub", hue: drv("Marek Nowak").hue, depotId: bhx.id, driverId: drv("Marek Nowak").id, customerId: null });
  users.push({ ...rec(NOW - 200 * 86_400_000), name: "Sam Reid", email: "sam.reid@larkfieldlogistics.co.uk", role: "driver", title: "Driver · Birmingham Hub", hue: drv("Sam Reid").hue, depotId: bhx.id, driverId: drv("Sam Reid").id, customerId: null });

  /* ── Shipments, routes, events, PODs ── */
  const shipments: Shipment[] = [];
  const routes: Route[] = [];
  const events: TrackingEvent[] = [];
  const pods: ProofOfDelivery[] = [];
  const notifications: Notification[] = [];
  let cn = 482_116;
  let rtNo = 3100;
  let colorIdx = 0;

  const ev = (shipmentId: string, type: EventType, atMs: number, location: string, note = "", customerVisible = true, by: string | null = null) => {
    events.push({ ...rec(atMs), shipmentId, type, at: iso(atMs), location, by, note, customerVisible });
  };
  const mkItems = (sector: keyof typeof CATALOGUE, heavy = false): ShipmentItem[] => {
    const lines = r.int(1, heavy ? 3 : 2);
    return Array.from({ length: lines }, () => {
      const [description, kg, m3, fragile] = r.pick(CATALOGUE[sector]);
      const qty = r.int(1, heavy ? 8 : 4);
      return { id: uuid(r), description, qty, weightKg: round2(kg * qty), volumeM3: round2(m3 * qty), fragile, barcode: `LFL${r.int(10_000_000, 99_999_999)}` };
    });
  };
  const winFor = (etaMin: number, lateChance: number): [number, number, ServiceLevel] => {
    if (r.chance(lateChance)) {
      const to = Math.max(9 * 60, Math.floor((etaMin - r.int(10, 45)) / 30) * 30);
      return [Math.max(8 * 60, to - 120), to, to <= 10 * 60 + 30 ? "Timed" : "Next day"];
    }
    if (etaMin <= 10 * 60 + 10 && r.chance(0.35)) return [8 * 60, 10 * 60 + 30, "Timed"];
    const opts: [number, number][] = [[8 * 60, 18 * 60], [8 * 60, 18 * 60], [8 * 60, 12 * 60], [12 * 60, 17 * 60], [Math.floor((etaMin - 60) / 60) * 60, Math.floor((etaMin - 60) / 60) * 60 + 180]];
    const fit = opts.filter(([a, b]) => a <= etaMin - 5 && etaMin <= b - 10);
    const [a, b] = fit.length ? r.pick(fit) : [8 * 60, 18 * 60];
    return [a, b, r.chance(0.12) ? "Economy" : "Next day"];
  };
  const lastNames = (s: Stop) => s.contact;

  /** Builds one delivery round. mode history = finished; today = progressed to the operations clock. */
  const makeRound = (date: string, depot: Depot, vehicle: Vehicle, driver: Driver, startMin: number, nStops: number, mode: "history" | "today", lateChance: number) => {
    const code = depot.code as "BHX" | "COV" | "WOL";
    const custs = customers.filter((c) => c.depotId === depot.id && c.status === "Active");
    const chosen: { st: Stop; c: Customer }[] = [];
    const zone = r.pick(DEPOT_ZONES[code]);
    let guard = 0;
    while (chosen.length < nStops && guard++ < 400) {
      const c = r.pick(custs);
      const cand = (pool.get(c.id) ?? []).filter((s) => (code !== "BHX" || s.address.zone === zone || r.chance(0.15)) && !chosen.some((x) => x.st.id === s.id));
      if (cand.length) chosen.push({ st: r.pick(cand), c });
    }
    const startMs = new Date(atMinutes(date, startMin)).getTime();
    const wide = chosen.map(({ st }) => ({ shipmentId: st.id, lat: st.address.lat, lng: st.address.lng, window: { date, from: 7 * 60, to: 20 * 60 }, weightKg: 30, zone: st.address.zone }));
    const order = sequence(depot, startMs, wide, { serviceMin: settings.serviceMinutes, returnTo: depot });
    const first = schedule(depot, startMs, order, { serviceMin: settings.serviceMinutes, returnTo: depot });
    const route: Route = { ...rec(startMs - 3 * 3_600_000), ref: `RT-${rtNo++}`, date, depotId: depot.id, vehicleId: vehicle.id, driverId: driver.id, status: "Dispatched", stops: [], start: iso(startMs), departedAt: iso(startMs + r.int(0, 9) * 60_000), completedAt: null, distanceKm: 0, delayMin: 0, rev: 1, history: [], source: r.chance(0.6) ? "AI-assisted (approved)" : "Manual", aiRunId: null, loaded: [], auto: mode === "today", color: ROUTE_COLORS[colorIdx++ % ROUTE_COLORS.length] };
    const ships: Shipment[] = [];
    for (const [i, leg] of first.legs.entries()) {
      const { st, c } = chosen.find((x) => x.st.id === order[i].shipmentId)!;
      const etaMin = minutesOf(new Date(leg.start));
      const [from, to, service] = winFor(etaMin, lateChance);
      const items = mkItems(c.sector as keyof typeof CATALOGUE);
      const weightKg = round2(items.reduce((a, x) => a + x.weightKg, 0));
      const volumeM3 = round2(items.reduce((a, x) => a + x.volumeM3, 0));
      const card = rateCards.find((x) => x.id === c.rateCardId)!;
      const km = roadKm(depot, st.address);
      const sh: Shipment = { ...rec(startMs - r.int(18, 40) * 3_600_000), ref: `CN-${cn++}`, customerId: c.id, customerRef: `${c.name.split(" ")[0].slice(0, 3).toUpperCase()}-${r.int(10000, 99999)}`, batchId: null, service, stopId: st.id, depotId: depot.id, window: { date, from, to }, items, weightKg, volumeM3, status: "Out for delivery", routeId: route.id, lane: laneFor({ service, status: "Sorted" }, st.address.zone), attempts: 0, charge: priceShipment(card, service, weightKg, km).net, invoiceId: null, instructions: st.accessNotes, deliveredAt: null, etaAtDelivery: null, source: r.pick(["Portal", "Portal", "API", "Batch import", "Customer service"]) };
      ships.push(sh);
    }
    shipments.push(...ships);
    // final schedule with real windows and weights
    const real = schedule(depot, startMs, ships.map((s) => ({ shipmentId: s.id, lat: stops.find((x) => x.id === s.stopId)!.address.lat, lng: stops.find((x) => x.id === s.stopId)!.address.lng, window: s.window, weightKg: s.weightKg, zone: stops.find((x) => x.id === s.stopId)!.address.zone } as SchedStop)), { serviceMin: settings.serviceMinutes, returnTo: depot });
    route.distanceKm = real.km;
    route.history = [{ rev: 1, at: iso(startMs - 2 * 3_600_000), by: null, reason: "Plan approved", stopShipmentIds: ships.map((s) => s.id), distanceKm: real.km, finish: iso(real.finish), lateStops: real.late }];
    let lastDone = startMs;
    for (const [i, leg] of real.legs.entries()) {
      const sh = ships[i];
      const st = stops.find((x) => x.id === sh.stopId)!;
      const loc = `${st.address.town} ${st.address.postcode.split(" ")[0]}`;
      const etaIso = iso(leg.start);
      const comm = etaWindow(etaIso, settings.etaBufferMin);
      const fail = r.chance(0.045);
      const reason: FailReason = r.pick(["No one home", "No one home", "Access issue", "Refused", "Address not found"]);
      const recipient = st.name.startsWith("M") && /^M(r|s|rs|x) /.test(st.name) ? lastNames(st) : `${r.pick(FIRST)} ${st.name.split(" ")[0]}`;
      const rs: RouteStop = { id: uuid(r), seq: i + 1, shipmentId: sh.id, plannedEta: etaIso, eta: etaIso, status: "Pending", arrivedAt: null, completedAt: null, sim: { outcome: fail ? "Failed" : "Delivered", reason: fail ? reason : undefined, recipient } };
      // received at depot (early morning or the evening before), sorted, out for delivery
      ev(sh.id, "Booked", new Date(sh.createdAt).getTime(), "Online booking", "", true);
      ev(sh.id, "Received at depot", startMs - r.int(80, 600) * 60_000, depot.name, "", true);
      ev(sh.id, "Out for delivery", new Date(route.departedAt!).getTime(), depot.name, `Estimated ${comm.label}`, true);
      if (mode === "today") notifications.push({ ...rec(new Date(route.departedAt!).getTime()), channel: "SMS", to: st.phone, audience: "Recipient", template: "out-for-delivery", subject: "Out for delivery", body: `Your delivery from ${customers.find((c) => c.id === sh.customerId)!.name} (${sh.ref}) is out today. Estimated arrival ${comm.label}. Track: /track/${sh.ref}`, shipmentId: sh.id, customerId: sh.customerId, status: "Delivered", by: null });
      const doneAt = leg.start + (r.chance(0.12) ? r.int(-25, 50) : r.int(-8, 14)) * 60_000;
      const finished = mode === "history" || doneAt + serviceMinutes(sh.weightKg, settings.serviceMinutes) * 60_000 <= NOW;
      if (finished) {
        const at = Math.max(lastDone + 60_000, doneAt);
        lastDone = at;
        rs.status = fail ? "Failed" : "Delivered";
        rs.arrivedAt = iso(at - 4 * 60_000);
        rs.completedAt = iso(at);
        sh.etaAtDelivery = { from: comm.from, to: comm.to };
        if (fail) {
          sh.status = mode === "history" ? (date < dayOf(-2) ? "Returned" : "Delivered") : "Failed attempt";
          sh.attempts = 1;
          ev(sh.id, "Failed attempt", at, loc, reason, true);
          pods.push({ ...rec(at), shipmentId: sh.id, routeId: route.id, outcome: "Failed", recipientName: "", signature: null, photo: true, safePlace: null, failReason: reason, note: reason === "No one home" ? "Card left through the door" : "", at: iso(at), lat: st.address.lat, lng: st.address.lng, driverId: driver.id, dispute: null });
          if (mode === "history") {
            if (sh.status === "Returned") ev(sh.id, "Returned", at + 26 * 3_600_000, depot.name, "Returned to sender after failed attempt", true);
            else {
              const second = at + r.int(20, 26) * 3_600_000;
              sh.attempts = 2;
              sh.deliveredAt = iso(second);
              ev(sh.id, "Rebooked", at + 2 * 3_600_000, depot.name, "Rebooked for the next day", true);
              ev(sh.id, "Delivered", second, loc, "Second attempt", true);
              pods.push({ ...rec(second), shipmentId: sh.id, routeId: null, outcome: "Delivered", recipientName: recipient, signature: signaturePath(r), photo: false, safePlace: null, failReason: null, note: "", at: iso(second), lat: st.address.lat, lng: st.address.lng, driverId: driver.id, dispute: null });
            }
          } else if (mode === "today") notifications.push({ ...rec(at), channel: "SMS", to: st.phone, audience: "Recipient", template: "failed-attempt", subject: "We missed you", body: `We tried to deliver ${sh.ref} but couldn't (${reason.toLowerCase()}). Choose a new day: /track/${sh.ref}`, shipmentId: sh.id, customerId: sh.customerId, status: "Delivered", by: null });
        } else {
          sh.status = "Delivered";
          sh.deliveredAt = iso(at);
          sh.attempts = 1;
          const safe = r.chance(0.12) ? r.pick(["Porch", "Behind side gate", "With neighbour at no. 12", "Reception"]) : null;
          ev(sh.id, "Delivered", at, loc, safe ? `Left in safe place: ${safe}` : `Signed for by ${recipient}`, true);
          pods.push({ ...rec(at), shipmentId: sh.id, routeId: route.id, outcome: "Delivered", recipientName: safe ? "" : recipient, signature: safe ? null : signaturePath(r), photo: Boolean(safe) || r.chance(0.3), safePlace: safe, failReason: null, note: "", at: iso(at), lat: st.address.lat, lng: st.address.lng, driverId: driver.id, dispute: null });
          if (mode === "today") notifications.push({ ...rec(at), channel: "SMS", to: st.phone, audience: "Recipient", template: "delivered", subject: "Delivered", body: `${sh.ref} was delivered at ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}.`, shipmentId: sh.id, customerId: sh.customerId, status: "Delivered", by: null });
        }
      }
      route.stops.push(rs);
    }
    route.loaded = ships.map((s) => s.id);
    if (route.stops.every((s) => s.status !== "Pending")) {
      route.status = "Completed";
      route.completedAt = iso(Math.max(lastDone, real.finish - 20 * 60_000));
    }
    if (mode === "history") for (const s of route.stops) delete s.sim;
    routes.push(route);
    return route;
  };

  // History: seven days, two or three rounds per depot
  for (let d = -7; d <= -1; d++) {
    const date = dayOf(d);
    const plan: [string, string, string, number][] = [
      ["BHX", "LF-01", "Gary Whitehouse", 450],
      ["BHX", "LF-02", "Fatima Iqbal", 465],
      ["BHX", d % 2 ? "LF-06" : "LF-03", d % 2 ? "Pete Crawford" : "Stuart Lane", 480],
      ["COV", "LF-20", "Hannah Price", 450],
      ["COV", "LF-21", "Wes Gordon", 470],
      ["WOL", "LF-30", "Bethany Cole", 455],
      ["WOL", "LF-31", "Dean Pritchard", 475],
    ];
    for (const [code, no, name, start] of plan) makeRound(date, depotByCode(code), veh(no), drv(name), start + r.int(-10, 10), r.int(7, 10), "history", 0.06);
  }

  // Today: morning rounds already on the road
  const todayPlan: [string, string, string, number, number][] = [
    ["BHX", "LF-01", "Gary Whitehouse", 445, 10],
    ["BHX", "LF-02", "Fatima Iqbal", 455, 9],
    ["BHX", "LF-03", "Stuart Lane", 470, 10],
    ["BHX", "LF-04", "Chantelle Moore", 480, 9],
    ["BHX", "LF-06", "Pete Crawford", 460, 11],
    ["COV", "LF-20", "Hannah Price", 450, 10],
    ["COV", "LF-21", "Wes Gordon", 465, 9],
    ["COV", "LF-22", "Rob Fletcher", 480, 10],
    ["WOL", "LF-30", "Bethany Cole", 455, 10],
    ["WOL", "LF-31", "Dean Pritchard", 470, 9],
    ["WOL", "LF-32", "Sunil Mehta", 485, 10],
  ];
  const todayRoutes = todayPlan.map(([code, no, name, start, n]) => makeRound(today, depotByCode(code), veh(no), drv(name), start, n, "today", 0.05));

  // A simulated incident on the A449 is delaying one Wolverhampton round
  const incidents: Incident[] = [{ ...rec(NOW - 50 * 60_000), title: "Roadworks — A449 Stafford Road, lane closure", road: "A449", zones: ["Black Country"], delayMin: 25, startsAt: iso(NOW - 50 * 60_000), endsAt: iso(NOW + 3 * 3_600_000), active: true }];
  const delayed = todayRoutes.find((x) => x.depotId === wol.id && x.status === "Dispatched")!;
  delayed.delayMin = 25;
  {
    // push the remaining ETAs back by the delay
    let bump = 25 * 60_000;
    for (const s of delayed.stops.filter((x) => x.status === "Pending")) {
      s.eta = iso(new Date(s.eta).getTime() + bump);
      bump += 2 * 60_000;
    }
  }

  /* ── Work waiting today ── */
  const mkLoose = (c: Customer, date: string, status: Shipment["status"], service: ServiceLevel, from: number, to: number, createdMs: number, depot: Depot) => {
    const st = r.pick(pool.get(c.id)!);
    const items = mkItems(c.sector as keyof typeof CATALOGUE);
    const weightKg = round2(items.reduce((a, x) => a + x.weightKg, 0));
    const card = rateCards.find((x) => x.id === c.rateCardId)!;
    const sh: Shipment = { ...rec(createdMs), ref: `CN-${cn++}`, customerId: c.id, customerRef: `${c.name.split(" ")[0].slice(0, 3).toUpperCase()}-${r.int(10000, 99999)}`, batchId: null, service, stopId: st.id, depotId: depot.id, window: { date, from, to }, items, weightKg, volumeM3: round2(items.reduce((a, x) => a + x.volumeM3, 0)), status, routeId: null, lane: status === "Sorted" ? laneFor({ service, status }, st.address.zone) : null, attempts: 0, charge: priceShipment(card, service, weightKg, roadKm(depot, st.address)).net, invoiceId: null, instructions: st.accessNotes, deliveredAt: null, etaAtDelivery: null, source: r.pick(["Portal", "API", "Customer service"]) };
    shipments.push(sh);
    ev(sh.id, "Booked", createdMs, "Online booking");
    if (status !== "Booked") ev(sh.id, "Received at depot", createdMs + r.int(6, 14) * 3_600_000, depot.name);
    if (status === "Sorted") ev(sh.id, "Sorted", createdMs + 15 * 3_600_000, depot.name, sh.lane ?? "", false);
    return sh;
  };
  // Coventry: next-day orders from yesterday, received and waiting for the afternoon round
  for (let k = 0; k < 7; k++) {
    const c = r.pick(customers.filter((x) => x.depotId === cov.id));
    mkLoose(c, today, k < 4 ? "Sorted" : "Received", "Next day", r.pick([12 * 60, 13 * 60]), r.pick([17 * 60, 18 * 60]), NOW - r.int(17, 22) * 3_600_000, cov);
  }
  // Collections expected today and tomorrow's work (all depots)
  for (let k = 0; k < 16; k++) {
    const c = r.pick(customers.filter((x) => x.id !== brightleaf.id && x.status === "Active"));
    const depot = depots.find((d) => d.id === c.depotId)!;
    mkLoose(c, dayOf(1), k < 9 ? "Booked" : k < 13 ? "Received" : "Sorted", r.pick(["Next day", "Next day", "Timed", "Economy"]), 8 * 60, r.pick([10 * 60 + 30, 12 * 60, 18 * 60]), NOW - r.int(1, 20) * 3_600_000, depot);
  }

  /* ── Exceptions ── */
  const exceptions: ExceptionCase[] = [];
  let exNo = 2201;
  const mkEx = (x: Omit<ExceptionCase, keyof ReturnType<typeof rec> | "ref" | "slaDue" | "notes"> & { notes?: ExceptionCase["notes"] }) => {
    const e: ExceptionCase = { ...rec(new Date(x.openedAt).getTime()), ref: `EX-${exNo++}`, slaDue: slaDue(x.severity, settings.exceptionSla, new Date(x.openedAt)), notes: x.notes ?? [], ...x };
    exceptions.push(e);
    return e;
  };
  // resolved history
  const histDone = shipments.filter((s) => s.window.date < today && s.deliveredAt);
  const types: [ExceptionCase["type"], string, ExceptionCase["source"]][] = [
    ["Late delivery", "Delivered after the booked window", "System"],
    ["Failed delivery", "No one home — rebooked", "Driver"],
    ["Damaged", "Outer carton crushed — contents checked", "Warehouse"],
    ["Missing", "Item short-shipped from the customer — found at collection point", "Customer service"],
    ["Vehicle issue", "Puncture — round finished by a relief van", "Driver"],
    ["Late risk", "Congestion on the M6 J6–J7", "System"],
  ];
  for (let k = 0; k < 26; k++) {
    const sh = r.pick(histDone);
    const [type, resolution, source] = r.pick(types);
    const opened = new Date(sh.deliveredAt!).getTime() - r.int(30, 240) * 60_000;
    const sev = type === "Damaged" || type === "Missing" || type === "Vehicle issue" ? "High" : "Medium";
    const hrs = sev === "High" ? r.int(1, 5) + r.next() : r.int(2, 14) + r.next();
    mkEx({ type, severity: sev, title: `${type} — ${sh.ref}`, detail: resolution, shipmentIds: [sh.id], routeId: sh.routeId, depotId: sh.depotId, ownerId: r.pick([claire.id, aisha.id, ravi.id, megan.id]), status: "Resolved", openedAt: iso(opened), resolvedAt: iso(opened + hrs * 3_600_000), resolution, source });
  }
  // open now
  const failedToday = shipments.filter((s) => s.status === "Failed attempt");
  for (const f of failedToday) {
    const pod = pods.find((p) => p.shipmentId === f.id)!;
    mkEx({ type: "Failed delivery", severity: "Medium", title: `Failed delivery — ${f.ref} (${pod.failReason})`, detail: `Driver recorded "${pod.failReason}". Recipient has been sent a rebooking link.`, shipmentIds: [f.id], routeId: f.routeId, depotId: f.depotId, ownerId: aisha.id, status: "Open", openedAt: pod.at, resolvedAt: null, resolution: null, source: "Driver" });
  }
  const lateRisk = delayed.stops.filter((s) => s.status === "Pending" && new Date(s.eta).getTime() > new Date(atMinutes(today, shipments.find((x) => x.id === s.shipmentId)!.window.to)).getTime());
  mkEx({ type: "Late risk", severity: "Medium", title: `${delayed.ref} running ${delayed.delayMin} min late — A449 roadworks`, detail: `${lateRisk.length || "No"} stop${lateRisk.length === 1 ? "" : "s"} now forecast outside the booked window. Simulated traffic feed.`, shipmentIds: lateRisk.map((s) => s.shipmentId), routeId: delayed.id, depotId: wol.id, ownerId: claire.id, status: "In progress", openedAt: iso(NOW - 40 * 60_000), resolvedAt: null, resolution: null, source: "System", notes: [{ at: iso(NOW - 35 * 60_000), by: claire.id, text: "Driver aware. Watching the A449 — will rebook if it gets worse." }] });
  const dmg = shipments.find((s) => s.depotId === bhx.id && s.status === "Received" && s.window.date > today) ?? shipments.find((s) => s.status === "Received")!;
  mkEx({ type: "Damaged", severity: "High", title: `Damaged on arrival at Birmingham Hub — ${dmg.ref}`, detail: "Inbound scan flagged a crushed carton (1 of the consignment). Photo taken at the dock. Customer to confirm whether to send or return.", shipmentIds: [dmg.id], routeId: null, depotId: bhx.id, ownerId: dan.id, status: "Open", openedAt: iso(NOW - 75 * 60_000), resolvedAt: null, resolution: null, source: "Warehouse" });
  mkEx({ type: "Capacity", severity: "Low", title: "Tomorrow's Coventry volume is above planned capacity", detail: "41 shipments (3.1 t) booked against two vans and one 7.5t on shift. Consider a relief driver or moving work to Birmingham Hub.", shipmentIds: [], routeId: null, depotId: cov.id, ownerId: claire.id, status: "Open", openedAt: iso(NOW - 2 * 3_600_000), resolvedAt: null, resolution: null, source: "System" });

  // Brightleaf: a delivery from yesterday the recipient says never arrived
  const blDelivered = shipments.filter((s) => s.customerId === brightleaf.id && s.status === "Delivered" && s.window.date === dayOf(-1));
  const disputed = blDelivered[0] ?? shipments.find((s) => s.status === "Delivered" && s.window.date === dayOf(-1))!;
  const dPod = pods.find((p) => p.shipmentId === disputed.id && p.outcome === "Delivered")!;
  dPod.dispute = { status: "Open", reason: "Recipient says the parcel never arrived.", raisedAt: iso(NOW - 3 * 3_600_000), raisedBy: users.find((u) => u.role === "customer")!.id, resolution: null, resolvedAt: null };
  mkEx({ type: "Dispute", severity: "Medium", title: `Proof-of-delivery dispute — ${disputed.ref}`, detail: "Customer reports the recipient did not receive the delivery. Review the POD (signature, time and location) before responding.", shipmentIds: [disputed.id], routeId: disputed.routeId, depotId: disputed.depotId, ownerId: aisha.id, status: "Open", openedAt: iso(NOW - 3 * 3_600_000), resolvedAt: null, resolution: null, source: "Customer" });

  /* ── Transfers ── */
  const transfers: Transfer[] = [];
  const tShips = (depotId: string, n: number) => shipments.filter((s) => s.depotId === depotId && s.window.date === dayOf(1)).slice(0, n).map((s) => s.id);
  transfers.push({ ...rec(NOW - 90 * 60_000), ref: "TR-0412", fromDepotId: cov.id, toDepotId: bhx.id, shipmentIds: tShips(cov.id, 3), status: "Requested", requestedBy: megan.id, reason: "Coventry over capacity tomorrow — move Solihull-bound freight to Birmingham Hub" });
  transfers.push({ ...rec(NOW - 5 * 3_600_000), ref: "TR-0411", fromDepotId: wol.id, toDepotId: bhx.id, shipmentIds: tShips(wol.id, 2), status: "In transit", requestedBy: claire.id, reason: "Mis-sorted at Wolverhampton — Birmingham postcodes" });
  transfers.push({ ...rec(NOW - 26 * 3_600_000), ref: "TR-0410", fromDepotId: bhx.id, toDepotId: cov.id, shipmentIds: [], status: "Received", requestedBy: ravi.id, reason: "Trunk of Rugby pallets" });

  /* ── Invoices ── */
  const invoices: Invoice[] = [];
  const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  const thisMonday = isoDate(monday(anchor));
  let invNo = 301;
  for (const c of customers.slice(0, 16)) {
    const card = rateCards.find((x) => x.id === c.rateCardId)!;
    for (let w = 3; w >= 1; w--) {
      const from = isoDate(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7) - 7 * w));
      const to = isoDate(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7) - 7 * w + 6));
      const real = shipments.filter((s) => s.customerId === c.id && s.deliveredAt && s.window.date >= from && s.window.date <= to);
      const lines = real.length ? real.map((s) => ({ shipmentId: s.id, ref: s.ref, description: `${s.service} · ${s.weightKg} kg`, amount: s.charge })) : Array.from({ length: r.int(5, 18) }, () => ({ shipmentId: "", ref: `CN-${r.int(470000, 481999)}`, description: "Next day · consolidated", amount: round2(9 + r.next() * 14) }));
      if (!lines.length) continue;
      const subtotal = round2(lines.reduce((a, l) => a + l.amount, 0));
      const fuel = round2((subtotal * card.fuelSurchargePct) / 100);
      const vat = round2(((subtotal + fuel) * settings.vatPct) / 100);
      const issued = new Date(to + "T09:00:00").getTime() + 86_400_000;
      const due = isoDate(new Date(issued + c.paymentTermsDays * 86_400_000));
      const status: Invoice["status"] = w === 1 ? "Issued" : due < today ? (r.chance(0.8) ? "Paid" : "Overdue") : r.chance(0.5) ? "Paid" : "Issued";
      const inv: Invoice = { ...rec(issued), number: `INV-${today.slice(2, 4)}${today.slice(5, 7)}-${String(invNo++).padStart(4, "0")}`, customerId: c.id, periodFrom: from, periodTo: to, lines, subtotal, fuel, vat, total: round2(subtotal + fuel + vat), status, issuedAt: iso(issued), dueDate: due, paidAt: status === "Paid" ? iso(issued + r.int(5, 20) * 86_400_000) : null };
      invoices.push(inv);
      for (const s of real) s.invoiceId = inv.id;
    }
  }
  void thisMonday;

  /* ── Daily stats (30 days; the last seven match the records) ── */
  const dailyStats: DailyStat[] = [];
  for (let d = -30; d <= -1; d++) {
    const date = dayOf(d);
    const dayShips = shipments.filter((s) => s.window.date === date);
    if (d >= -7 && dayShips.length) {
      const dayPods = pods.filter((p) => dayShips.some((s) => s.id === p.shipmentId) && p.at.slice(0, 10) <= date + "T99");
      const first = dayShips.map((s) => events.find((e) => e.shipmentId === s.id && (e.type === "Delivered" || e.type === "Failed attempt")));
      const delivered = first.filter((e) => e?.type === "Delivered");
      const onTime = delivered.filter((e) => {
        const s = dayShips.find((x) => x.id === e!.shipmentId)!;
        return new Date(e!.at).getTime() <= new Date(atMinutes(s.window.date, s.window.to)).getTime();
      }).length;
      const failed = first.filter((e) => e?.type === "Failed attempt").length;
      const dayRoutes = routes.filter((x) => x.date === date);
      const costs = dayRoutes.reduce((a, x) => a + routeCost(x, vehicles.find((v) => v.id === x.vehicleId)!, drivers.find((v) => v.id === x.driverId)!).total, 0);
      const util = dayRoutes.reduce((a, x) => {
        const v = vehicles.find((vv) => vv.id === x.vehicleId)!;
        const ss = x.stops.map((st) => shipments.find((s) => s.id === st.shipmentId)!);
        return a + utilisation(ss.reduce((q, s) => q + s.weightKg, 0), ss.reduce((q, s) => q + s.volumeM3, 0), v);
      }, 0) / Math.max(1, dayRoutes.length);
      const accurate = dayShips.filter((s) => s.etaAtDelivery && s.deliveredAt && s.deliveredAt >= s.etaAtDelivery.from && s.deliveredAt <= s.etaAtDelivery.to).length;
      const withEta = dayShips.filter((s) => s.etaAtDelivery && s.deliveredAt).length;
      const ex = exceptions.filter((e) => e.openedAt.slice(0, 10) === date);
      dailyStats.push({ date, shipments: dayShips.length, delivered: delivered.length, onTimePct: round2((onTime / Math.max(1, delivered.length)) * 100), failedPct: round2((failed / Math.max(1, first.length)) * 100), exceptions: ex.length, resolutionHrs: round2(ex.filter((e) => e.resolvedAt).reduce((a, e) => a + (new Date(e.resolvedAt!).getTime() - new Date(e.openedAt).getTime()) / 3_600_000, 0) / Math.max(1, ex.filter((e) => e.resolvedAt).length)), costPerShipment: round2(costs / Math.max(1, dayShips.length)), utilisationPct: Math.round(util), etaAccuracyPct: round2((accurate / Math.max(1, withEta)) * 100) });
      void dayPods;
    } else {
      const n = r.int(44, 66);
      dailyStats.push({ date, shipments: n, delivered: n - r.int(1, 4), onTimePct: round2(93 + r.next() * 4.5), failedPct: round2(2.8 + r.next() * 2.4), exceptions: r.int(2, 7), resolutionHrs: round2(3 + r.next() * 6), costPerShipment: round2(14.2 + r.next() * 1.6), utilisationPct: r.int(36, 44), etaAccuracyPct: round2(89 + r.next() * 6) });
    }
  }

  // Sorted/received shipments sit in their lanes; today's background rounds keep moving with the clock.
  for (const s of shipments) if (s.status === "Received" && !s.lane) s.lane = null;
  notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  events.sort((a, b) => a.at.localeCompare(b.at));

  return {
    version: STATE_VERSION,
    workspaceId: WORKSPACE_ID,
    seededAt: real.toISOString(),
    clock: { anchor: anchor.toISOString(), startedAt: real.getTime() },
    settings,
    users,
    depots,
    customers,
    rateCards,
    stops,
    shipments,
    vehicles,
    drivers,
    shifts,
    routes,
    events,
    pods,
    exceptions,
    incidents,
    transfers,
    invoices,
    notifications: notifications.slice(0, 400),
    aiRuns: [],
    audit: [],
    dailyStats,
  };
}
