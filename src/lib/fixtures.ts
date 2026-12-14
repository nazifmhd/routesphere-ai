// Import fixtures and the simulated address lookup used by bookings and
// batch imports (no external geocoding service is connected).

import { TOWNS, type Town } from "./geo";
import { hash } from "./util";

/** Resolves a UK postcode to a town in the operating region and a stable point near it. */
export function geocode(postcode: string, town?: string, line1 = ""): { town: Town; lat: number; lng: number } | null {
  const outward = postcode.trim().toUpperCase().split(/\s+/)[0];
  const t = TOWNS.find((x) => x.postcodes.includes(outward)) ?? TOWNS.find((x) => x.name.toLowerCase() === (town ?? "").trim().toLowerCase());
  if (!t) return null;
  const h = hash(`${postcode.toUpperCase()}|${line1.toLowerCase()}`);
  const ang = ((h % 3600) / 3600) * Math.PI * 2;
  const r = 0.006 + ((h >>> 12) % 1000) / 1000 * (t.size === 3 ? 0.03 : 0.018);
  return { town: t, lat: Math.round((t.lat + Math.sin(ang) * r) * 10000) / 10000, lng: Math.round((t.lng + Math.cos(ang) * r * 1.6) * 10000) / 10000 };
}

export const CSV_COLUMNS = ["customer_ref", "recipient", "contact", "phone", "address", "town", "postcode", "service", "window_from", "window_to", "description", "qty", "weight_kg", "volume_m3", "instructions"] as const;

/** Sample batch for the shipper portal: ten same-day orders for Brightleaf Home Goods. */
export const SAMPLE_BATCH_CSV = `customer_ref,recipient,contact,phone,address,town,postcode,service,window_from,window_to,description,qty,weight_kg,volume_m3,instructions
BL-30411,Fenwick Interiors,Lucy Fenwick,07700 900412,14 Mere Green Road,Sutton Coldfield,B75 5BL,Same day,11:30,12:30,Oak side table,2,64,0.9,Deliver to rear goods door
BL-30412,Mr A. Hussain,Adnan Hussain,07700 900418,22 Lichfield Road,Sutton Coldfield,B74 2NX,Same day,11:45,12:45,Ceramic lamp set,3,21,0.4,Fragile — handle with care
BL-30413,Pemberton Lettings,Sarah Pemberton,07700 900433,3 Ankerside Walk,Tamworth,B79 7LG,Same day,12:30,13:30,Bedding bundle,6,48,1.2,
BL-30414,Ms R. O'Neill,Rachel O'Neill,07700 900441,61 Wigginton Road,Tamworth,B79 8JD,Same day,13:00,14:00,Rug (rolled),1,32,0.6,Call on arrival
BL-30415,Cathedral Gifts,Owen Marsh,07700 900452,9 Dam Street,Lichfield,WS13 6AA,Same day,12:15,13:15,Glassware cartons,8,96,1.1,Shop closes 17:30
BL-30416,Hartley & Rowe Dental,Front desk,07700 900463,120 Warwick Road,Solihull,B91 3DA,Same day,11:15,12:15,Waiting room chairs,4,88,1.6,Reception on ground floor
BL-30417,Mrs J. Kaur,Jaspreet Kaur,07700 900474,47 Streetsbrook Road,Solihull,B90 3PD,Same day,11:30,12:30,Mirror (boxed),1,28,0.5,Fragile — handle with care
BL-30418,Arrow Valley Cafe,Tom Bright,07700 900485,5 Alcester Street,Redditch,B98 8AE,Same day,12:15,13:30,Tableware cartons,10,120,1.4,Side entrance
BL-30419,Mr D. Walsh,Declan Walsh,07700 900496,18 Bromsgrove Road,Redditch,B97 4RL,Same day,12:15,13:15,Bookcase (flat pack),2,74,0.8,
BL-30420,Sanders Home Studio,Mia Sanders,07700 900507,31 Worcester Road,Bromsgrove,B61 7AE,Same day,12:45,14:00,Cushion and throw set,12,36,1.0,Leave with neighbour at 33 if out
`;

export interface ParsedRow {
  line: number;
  customerRef: string;
  recipient: string;
  contact: string;
  phone: string;
  address: string;
  town: string;
  postcode: string;
  service: string;
  windowFrom: number;
  windowTo: number;
  description: string;
  qty: number;
  weightKg: number;
  volumeM3: number;
  instructions: string;
  errors: string[];
}

const toMin = (s: string) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

/** Minimal CSV parser (quoted fields supported). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function parseBatch(text: string): { rows: ParsedRow[]; headerError: string | null } {
  const all = parseCsv(text.trim());
  if (!all.length) return { rows: [], headerError: "The file is empty" };
  const header = all[0].map((h) => h.trim().toLowerCase());
  const missing = CSV_COLUMNS.filter((c) => c !== "instructions" && !header.includes(c));
  if (missing.length) return { rows: [], headerError: `Missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}` };
  const col = (r: string[], name: string) => (r[header.indexOf(name)] ?? "").trim();
  const seen = new Set<string>();
  const rows = all.slice(1).map((r, i): ParsedRow => {
    const row: ParsedRow = {
      line: i + 2,
      customerRef: col(r, "customer_ref"),
      recipient: col(r, "recipient"),
      contact: col(r, "contact"),
      phone: col(r, "phone"),
      address: col(r, "address"),
      town: col(r, "town"),
      postcode: col(r, "postcode").toUpperCase(),
      service: col(r, "service"),
      windowFrom: toMin(col(r, "window_from")),
      windowTo: toMin(col(r, "window_to")),
      description: col(r, "description"),
      qty: Number(col(r, "qty")),
      weightKg: Number(col(r, "weight_kg")),
      volumeM3: Number(col(r, "volume_m3")),
      instructions: col(r, "instructions"),
      errors: [],
    };
    if (!row.recipient) row.errors.push("recipient missing");
    if (!row.address) row.errors.push("address missing");
    if (!geocode(row.postcode, row.town, row.address)) row.errors.push(`postcode ${row.postcode || "(blank)"} is outside our delivery area`);
    if (!["Same day", "Timed", "Next day", "Economy"].includes(row.service)) row.errors.push(`unknown service "${row.service}"`);
    if (!Number.isFinite(row.windowFrom) || !Number.isFinite(row.windowTo) || row.windowTo <= row.windowFrom) row.errors.push("invalid delivery window");
    if (!(row.qty >= 1)) row.errors.push("qty must be at least 1");
    if (!(row.weightKg > 0)) row.errors.push("weight must be positive");
    if (!(row.volumeM3 > 0)) row.errors.push("volume must be positive");
    if (row.customerRef) {
      if (seen.has(row.customerRef)) row.errors.push(`duplicate reference ${row.customerRef} in this file`);
      seen.add(row.customerRef);
    }
    return row;
  });
  return { rows, headerError: null };
}
