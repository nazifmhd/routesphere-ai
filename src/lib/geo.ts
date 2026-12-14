// Operating region (West Midlands), delivery zones, a schematic road network
// for the map, and road-distance estimates. Positions are simulated: no
// live GPS or traffic provider is connected.

export interface Town {
  name: string;
  lat: number;
  lng: number;
  zone: Zone;
  postcodes: string[];
  size: 1 | 2 | 3; // label weight on the map
}

export type Zone = "Birmingham Central" | "Black Country" | "North" | "South" | "Coventry & Warwickshire" | "Shropshire";

export const ZONES: Zone[] = ["Birmingham Central", "Black Country", "North", "South", "Coventry & Warwickshire", "Shropshire"];

export const TOWNS: Town[] = [
  { name: "Birmingham", lat: 52.486, lng: -1.89, zone: "Birmingham Central", postcodes: ["B1", "B4", "B5", "B9", "B12", "B16", "B18"], size: 3 },
  { name: "Edgbaston", lat: 52.466, lng: -1.925, zone: "Birmingham Central", postcodes: ["B15", "B17"], size: 1 },
  { name: "Erdington", lat: 52.524, lng: -1.838, zone: "Birmingham Central", postcodes: ["B23", "B24"], size: 1 },
  { name: "Solihull", lat: 52.411, lng: -1.778, zone: "South", postcodes: ["B90", "B91", "B92"], size: 2 },
  { name: "Redditch", lat: 52.306, lng: -1.945, zone: "South", postcodes: ["B97", "B98"], size: 2 },
  { name: "Bromsgrove", lat: 52.336, lng: -2.057, zone: "South", postcodes: ["B60", "B61"], size: 1 },
  { name: "Kidderminster", lat: 52.388, lng: -2.25, zone: "South", postcodes: ["DY10", "DY11"], size: 1 },
  { name: "Wolverhampton", lat: 52.587, lng: -2.129, zone: "Black Country", postcodes: ["WV1", "WV2", "WV3", "WV10", "WV14"], size: 3 },
  { name: "Walsall", lat: 52.586, lng: -1.982, zone: "Black Country", postcodes: ["WS1", "WS2", "WS5"], size: 2 },
  { name: "West Bromwich", lat: 52.519, lng: -1.995, zone: "Black Country", postcodes: ["B70", "B71"], size: 1 },
  { name: "Dudley", lat: 52.512, lng: -2.081, zone: "Black Country", postcodes: ["DY1", "DY2"], size: 2 },
  { name: "Stourbridge", lat: 52.456, lng: -2.148, zone: "Black Country", postcodes: ["DY8", "DY9"], size: 1 },
  { name: "Sutton Coldfield", lat: 52.563, lng: -1.822, zone: "North", postcodes: ["B72", "B73", "B74", "B75"], size: 2 },
  { name: "Tamworth", lat: 52.634, lng: -1.695, zone: "North", postcodes: ["B77", "B78", "B79"], size: 2 },
  { name: "Lichfield", lat: 52.681, lng: -1.826, zone: "North", postcodes: ["WS13", "WS14"], size: 1 },
  { name: "Cannock", lat: 52.691, lng: -2.031, zone: "North", postcodes: ["WS11", "WS12"], size: 1 },
  { name: "Coventry", lat: 52.408, lng: -1.51, zone: "Coventry & Warwickshire", postcodes: ["CV1", "CV2", "CV3", "CV4", "CV5", "CV6"], size: 3 },
  { name: "Nuneaton", lat: 52.523, lng: -1.468, zone: "Coventry & Warwickshire", postcodes: ["CV10", "CV11"], size: 1 },
  { name: "Rugby", lat: 52.37, lng: -1.264, zone: "Coventry & Warwickshire", postcodes: ["CV21", "CV22"], size: 2 },
  { name: "Leamington Spa", lat: 52.292, lng: -1.536, zone: "Coventry & Warwickshire", postcodes: ["CV31", "CV32"], size: 2 },
  { name: "Warwick", lat: 52.282, lng: -1.585, zone: "Coventry & Warwickshire", postcodes: ["CV34"], size: 1 },
  { name: "Hinckley", lat: 52.541, lng: -1.373, zone: "Coventry & Warwickshire", postcodes: ["LE10"], size: 1 },
  { name: "Telford", lat: 52.678, lng: -2.445, zone: "Shropshire", postcodes: ["TF1", "TF3", "TF7"], size: 2 },
  { name: "Shifnal", lat: 52.665, lng: -2.373, zone: "Shropshire", postcodes: ["TF11"], size: 1 },
];

export const townByName = (name: string) => TOWNS.find((t) => t.name === name);

/** Which depot serves each zone. */
export const ZONE_DEPOT: Record<Zone, "BHX" | "COV" | "WOL"> = {
  "Birmingham Central": "BHX",
  North: "BHX",
  South: "BHX",
  "Coventry & Warwickshire": "COV",
  "Black Country": "WOL",
  Shropshire: "WOL",
};

/** Neighbouring zones a planner may combine on one vehicle. */
export const ZONE_NEIGHBOURS: Record<Zone, Zone[]> = {
  "Birmingham Central": ["North", "South", "Black Country"],
  North: ["Birmingham Central"],
  South: ["Birmingham Central"],
  "Black Country": ["Birmingham Central", "Shropshire"],
  Shropshire: ["Black Country"],
  "Coventry & Warwickshire": [],
};

/* ── Projection: equirectangular around the region centre, kilometres ── */
const LAT0 = 52.47;
const LNG0 = -1.86;
const KX = 111.32 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110.57;
export function project(lat: number, lng: number): { x: number; y: number } {
  return { x: (lng - LNG0) * KX, y: (LAT0 - lat) * KY };
}
export function unproject(x: number, y: number): { lat: number; lng: number } {
  return { lat: LAT0 - y / KY, lng: LNG0 + x / KX };
}
/** Map bounds in projected km (x: west→east, y: north→south). */
export const BOUNDS = { minX: -46, maxX: 50, minY: -27, maxY: 25 };

/** Great-circle distance in km. */
export function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
/** Road distance estimate: straight line × circuity factor (+ a small urban add-on). */
export function roadKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const d = haversine(a, b);
  if (d < 0.05) return 0;
  return Math.round((d * 1.27 + 0.6) * 10) / 10;
}
/** Average speed for a leg: short urban hops are slow, long legs use trunk roads. */
export function legSpeedKmh(km: number): number {
  return Math.min(62, 24 + km * 1.35);
}
export function legMinutes(km: number): number {
  if (km <= 0) return 0;
  return Math.round((km / legSpeedKmh(km)) * 60);
}

/* ── Schematic road network for the map background ── */
export interface Road {
  name: string;
  kind: "motorway" | "trunk";
  path: [number, number][]; // lat/lng
}

export const ROADS: Road[] = [
  { name: "M6", kind: "motorway", path: [[52.37, -1.21], [52.42, -1.39], [52.455, -1.6], [52.505, -1.77], [52.52, -1.86], [52.55, -1.96], [52.6, -2.03], [52.66, -2.06], [52.72, -2.1]] },
  { name: "M5", kind: "motorway", path: [[52.25, -2.12], [52.33, -2.07], [52.43, -2.02], [52.49, -2.0], [52.55, -1.97]] },
  { name: "M42", kind: "motorway", path: [[52.33, -2.03], [52.37, -1.9], [52.4, -1.76], [52.45, -1.72], [52.52, -1.71], [52.6, -1.66], [52.66, -1.55]] },
  { name: "M40", kind: "motorway", path: [[52.2, -1.55], [52.27, -1.6], [52.33, -1.68], [52.37, -1.72]] },
  { name: "M54", kind: "motorway", path: [[52.65, -2.07], [52.66, -2.2], [52.67, -2.33], [52.68, -2.47]] },
  { name: "M6 Toll", kind: "motorway", path: [[52.52, -1.71], [52.6, -1.78], [52.66, -1.87], [52.68, -1.98], [52.66, -2.06]] },
  { name: "A45", kind: "trunk", path: [[52.47, -1.87], [52.44, -1.74], [52.42, -1.6], [52.4, -1.48], [52.36, -1.3]] },
  { name: "A38", kind: "trunk", path: [[52.32, -1.98], [52.4, -1.95], [52.48, -1.9], [52.55, -1.83], [52.65, -1.78], [52.72, -1.73]] },
  { name: "A449", kind: "trunk", path: [[52.37, -2.25], [52.46, -2.18], [52.53, -2.15], [52.6, -2.13]] },
  { name: "A5", kind: "trunk", path: [[52.67, -2.44], [52.68, -2.2], [52.66, -1.92], [52.63, -1.69], [52.56, -1.4]] },
  { name: "A46", kind: "trunk", path: [[52.2, -1.7], [52.28, -1.6], [52.34, -1.53], [52.4, -1.45], [52.45, -1.38]] },
  { name: "A452", kind: "trunk", path: [[52.29, -1.53], [52.35, -1.63], [52.42, -1.72], [52.5, -1.79]] },
  { name: "A456", kind: "trunk", path: [[52.47, -1.92], [52.45, -2.05], [52.42, -2.16], [52.39, -2.25]] },
];

/** Roads that cross each zone — used to attach simulated incidents to the routes they affect. */
export const ROAD_ZONES: Record<string, Zone[]> = {
  M6: ["Birmingham Central", "North", "Black Country", "Coventry & Warwickshire"],
  M5: ["Black Country", "South"],
  M42: ["South", "North"],
  M40: ["Coventry & Warwickshire", "South"],
  M54: ["Shropshire", "Black Country"],
  A45: ["Birmingham Central", "South", "Coventry & Warwickshire"],
  A38: ["Birmingham Central", "North", "South"],
};
