"use client";

// Schematic operations map: the West Midlands network drawn from projected
// coordinates (no external map tiles), with depots, live routes, vehicles,
// stops, incidents from the simulated traffic feed and plan comparisons.

import { useMemo, useState } from "react";
import { Crosshair, Maximize2 } from "lucide-react";
import { BOUNDS, project, ROADS, TOWNS, type Zone, ZONES } from "@/lib/geo";
import { stopFor, stopLateBy } from "@/lib/rules";
import type { Route, RouteSphereState } from "@/lib/types";
import { useStore } from "@/lib/store";
import { isoDate } from "@/lib/util";
import { cx, useNow } from "./ui";

type Pt = { lat: number; lng: number };
const S = 10; // px per km in the SVG coordinate space
const P = (p: Pt) => {
  const q = project(p.lat, p.lng);
  return { x: q.x * S, y: q.y * S };
};
const path = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${P(p).x.toFixed(1)} ${P(p).y.toFixed(1)}`).join(" ");

const ZONE_TINT: Record<Zone, string> = {
  "Birmingham Central": "#22d3ee",
  "Black Country": "#a78bfa",
  North: "#34d399",
  South: "#fbbf24",
  "Coventry & Warwickshire": "#60a5fa",
  Shropshire: "#f472b6",
};

/** Simulated vehicle position: interpolated between the last completed stop and the next one by time. */
export function vehiclePoint(state: Pick<RouteSphereState, "stops" | "shipments" | "depots">, route: Route, now: Date): Pt {
  const depot = state.depots.find((d) => d.id === route.depotId)!;
  if (route.status !== "Dispatched") return depot;
  const live = route.stops.filter((s) => s.status !== "Removed").sort((a, b) => a.seq - b.seq);
  const done = live.filter((s) => s.status === "Delivered" || s.status === "Failed");
  const next = live.find((s) => s.status === "Pending" || s.status === "Arrived");
  const last = done[done.length - 1];
  const from: Pt = last ? stopFor(state, state.shipments.find((x) => x.id === last.shipmentId)!).address : depot;
  if (!next) return from;
  const to = stopFor(state, state.shipments.find((x) => x.id === next.shipmentId)!).address;
  if (next.status === "Arrived") return to;
  const t0 = new Date(last?.completedAt ?? route.departedAt ?? route.start).getTime();
  const t1 = new Date(next.eta).getTime();
  const f = t1 > t0 ? Math.max(0, Math.min(0.92, (now.getTime() - t0) / (t1 - t0))) : 0;
  return { lat: from.lat + (to.lat - from.lat) * f, lng: from.lng + (to.lng - from.lng) * f };
}

export interface MapPoint extends Pt {
  id: string;
  color?: string;
  label?: string;
}
export interface Ghost {
  id: string;
  color: string;
  points: Pt[];
  label?: string;
}

export function RouteMap({
  routeIds,
  selectedId = null,
  onSelect,
  points = [],
  ghosts = [],
  depotId = null,
  className,
  showLegend = true,
  showVehicles = true,
  light = false,
  focus,
}: {
  routeIds?: string[];
  selectedId?: string | null;
  onSelect?: (routeId: string) => void;
  points?: MapPoint[];
  ghosts?: Ghost[];
  depotId?: string | null;
  className?: string;
  showLegend?: boolean;
  showVehicles?: boolean;
  light?: boolean;
  focus?: Pt[];
}) {
  const s = useStore();
  const now = useNow(10_000);
  const [zoom, setZoom] = useState<"auto" | "region">("auto");
  const today = isoDate(now);

  const routes = useMemo(() => {
    const list = routeIds ? s.routes.filter((r) => routeIds.includes(r.id)) : s.routes.filter((r) => r.date === today && r.status !== "Cancelled" && (!depotId || r.depotId === depotId));
    return list;
  }, [s.routes, routeIds, today, depotId]);

  const drawn = routes.map((r) => {
    const depot = s.depots.find((d) => d.id === r.depotId)!;
    const stops = r.stops
      .filter((x) => x.status !== "Removed")
      .sort((a, b) => a.seq - b.seq)
      .map((x) => {
        const sh = s.shipments.find((y) => y.id === x.shipmentId)!;
        return { rs: x, sh, at: stopFor(s, sh).address, late: (x.status === "Pending" || x.status === "Arrived") && stopLateBy(s, x) > 0 };
      });
    const doneIdx = stops.reduce((a, x, i) => (x.rs.status === "Delivered" || x.rs.status === "Failed" ? i : a), -1);
    const veh = s.vehicles.find((v) => v.id === r.vehicleId);
    const pos = vehiclePoint(s, r, now);
    return { r, depot, stops, doneIdx, veh, pos, late: stops.some((x) => x.late) };
  });

  // Viewport: fit the selection (or focus points), else the whole region
  const view = useMemo(() => {
    const full = { x: BOUNDS.minX * S, y: BOUNDS.minY * S, w: (BOUNDS.maxX - BOUNDS.minX) * S, h: (BOUNDS.maxY - BOUNDS.minY) * S };
    if (zoom === "region") return full;
    const sel = drawn.find((d) => d.r.id === selectedId);
    const pts: Pt[] = focus?.length ? focus : sel ? [sel.depot, ...sel.stops.map((x) => x.at), ...ghosts.flatMap((g) => g.points)] : ghosts.length ? ghosts.flatMap((g) => g.points) : [];
    if (pts.length < 2) return full;
    const xs = pts.map((p) => P(p).x);
    const ys = pts.map((p) => P(p).y);
    const pad = 60;
    let x = Math.min(...xs) - pad;
    let y = Math.min(...ys) - pad;
    let w = Math.max(...xs) - x + pad;
    let h = Math.max(...ys) - y + pad;
    const ratio = full.w / full.h;
    if (w / h > ratio) {
      const nh = w / ratio;
      y -= (nh - h) / 2;
      h = nh;
    } else {
      const nw = h * ratio;
      x -= (nw - w) / 2;
      w = nw;
    }
    if (w < 220) {
      const k = 220 / w;
      x -= (w * (k - 1)) / 2;
      y -= (h * (k - 1)) / 2;
      w *= k;
      h *= k;
    }
    return { x, y, w, h };
  }, [zoom, drawn, selectedId, ghosts, focus]);

  const k = view.w / ((BOUNDS.maxX - BOUNDS.minX) * S); // label scale when zoomed
  const incidents = s.incidents.filter((i) => i.active);
  const zoneCentre = (z: string) => {
    const ts = TOWNS.filter((t) => t.zone === z);
    return { lat: ts.reduce((a, t) => a + t.lat, 0) / ts.length, lng: ts.reduce((a, t) => a + t.lng, 0) / ts.length };
  };
  const anySel = Boolean(selectedId);
  const pal = light ? { bg: "#eaf1f8", grid: "rgba(15,40,70,0.05)", mw: "#c7d5e6", tr: "#d6e1ee", town: "#5b6b82", label: "#40506a", depot: "#0b1526" } : { bg: "var(--color-map)", grid: "rgba(148,163,184,0.05)", mw: "#1d3557", tr: "#142a45", town: "#53627d", label: "#7f8fa9", depot: "#e7eef9" };

  return (
    <div className={cx("relative overflow-hidden rounded-2xl border border-line", className)} style={{ background: pal.bg }}>
      <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="block h-full w-full" role="img" aria-label="Operations map">
        <defs>
          <pattern id="rs-grid" width={40} height={40} patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" stroke={pal.grid} strokeWidth={1} />
          </pattern>
          <filter id="rs-glow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect x={BOUNDS.minX * S - 400} y={BOUNDS.minY * S - 400} width={(BOUNDS.maxX - BOUNDS.minX) * S + 800} height={(BOUNDS.maxY - BOUNDS.minY) * S + 800} fill="url(#rs-grid)" />

        {/* zones */}
        {ZONES.map((z) => {
          const c = P(zoneCentre(z));
          return (
            <g key={z}>
              <circle cx={c.x} cy={c.y} r={z === "Birmingham Central" ? 70 : 120} fill={ZONE_TINT[z]} opacity={light ? 0.07 : 0.045} />
              <text x={c.x} y={c.y + (z === "Birmingham Central" ? 52 : 96)} textAnchor="middle" fontSize={9 * k} fontWeight={700} letterSpacing={1.4 * k} fill={ZONE_TINT[z]} opacity={0.55}>
                {z.toUpperCase()}
              </text>
            </g>
          );
        })}

        {/* roads */}
        {ROADS.map((r) => (
          <path key={r.name} d={path(r.path.map(([lat, lng]) => ({ lat, lng })))} fill="none" stroke={r.kind === "motorway" ? pal.mw : pal.tr} strokeWidth={(r.kind === "motorway" ? 4 : 2.2) * Math.max(0.5, k)} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {ROADS.filter((r) => r.kind === "motorway").map((r) => {
          const m = r.path[Math.floor(r.path.length / 2)];
          const c = P({ lat: m[0], lng: m[1] });
          return (
            <g key={`l-${r.name}`} transform={`translate(${c.x} ${c.y}) scale(${k})`}>
              <rect x={-14} y={-7} width={28} height={14} rx={3} fill={light ? "#1d4ed8" : "#1e40af"} opacity={0.85} />
              <text textAnchor="middle" y={3.5} fontSize={9} fontWeight={800} fill="#fff">
                {r.name.replace(" Toll", "T")}
              </text>
            </g>
          );
        })}

        {/* towns */}
        {TOWNS.map((t) => {
          const c = P(t);
          return (
            <g key={t.name}>
              <circle cx={c.x} cy={c.y} r={(t.size + 1.2) * k} fill={pal.town} />
              <text x={c.x + 6 * k} y={c.y - 5 * k} fontSize={(t.size === 3 ? 11 : t.size === 2 ? 9.5 : 8.5) * k} fontWeight={t.size === 3 ? 700 : 500} fill={pal.label}>
                {t.name}
              </text>
            </g>
          );
        })}

        {/* incidents (simulated feed) */}
        {incidents.map((i) => {
          const road = ROADS.find((r) => r.name === i.road);
          const zc = zoneCentre(i.zones[0]);
          const near = road ? road.path.map(([lat, lng]) => ({ lat, lng })).sort((a, b) => Math.hypot(a.lat - zc.lat, a.lng - zc.lng) - Math.hypot(b.lat - zc.lat, b.lng - zc.lng)) : [zc];
          const c = P(near[0]);
          const seg = road ? road.path.map(([lat, lng]) => ({ lat, lng })).filter((p) => Math.hypot(p.lat - near[0].lat, p.lng - near[0].lng) < 0.09) : [];
          return (
            <g key={i.id}>
              {seg.length > 1 && <path d={path(seg)} fill="none" stroke="#fb923c" strokeWidth={6 * Math.max(0.5, k)} strokeLinecap="round" opacity={0.8} className="route-live" />}
              <circle cx={c.x} cy={c.y} r={10} fill="#fb923c" className="ping" />
              <g transform={`translate(${c.x} ${c.y}) scale(${Math.max(0.6, k)})`}>
                <circle r={9} fill="#fb923c" stroke="#2a1203" strokeWidth={2} />
                <text textAnchor="middle" y={4} fontSize={11} fontWeight={900} fill="#2a1203">
                  !
                </text>
                <text x={13} y={4} fontSize={9.5} fontWeight={700} fill="#fdba74">
                  {i.road} +{i.delayMin}m
                </text>
              </g>
            </g>
          );
        })}

        {/* ghost (comparison) routes */}
        {ghosts.map((g) => (
          <g key={g.id}>
            <path d={path(g.points)} fill="none" stroke={g.color} strokeWidth={3 * Math.max(0.5, k)} strokeDasharray={`${8 * k} ${6 * k}`} strokeLinejoin="round" opacity={0.9} />
            {g.points.slice(1, -1).map((p, idx) => {
              const c = P(p);
              return <circle key={idx} cx={c.x} cy={c.y} r={4.5 * Math.max(0.6, k)} fill={pal.bg} stroke={g.color} strokeWidth={2 * Math.max(0.6, k)} />;
            })}
          </g>
        ))}

        {/* routes */}
        {drawn.map((d) => {
          const isSel = d.r.id === selectedId;
          const dim = anySel && !isSel;
          const all = [d.depot as Pt, ...d.stops.map((x) => x.at), d.depot as Pt];
          const donePts = d.doneIdx >= 0 ? all.slice(0, d.doneIdx + 2) : [];
          const restPts = d.r.status === "Dispatched" ? [d.pos, ...all.slice(d.doneIdx + 2)] : all;
          const w = (isSel ? 3.6 : 2.4) * Math.max(0.5, k);
          return (
            <g key={d.r.id} opacity={dim ? 0.18 : 1} onClick={() => onSelect?.(d.r.id)} style={{ cursor: onSelect ? "pointer" : undefined }}>
              {donePts.length > 1 && <path d={path(donePts)} fill="none" stroke={d.r.color} strokeWidth={w} opacity={0.35} strokeLinejoin="round" />}
              <path d={path(restPts)} fill="none" stroke={d.r.color} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" className={d.r.status === "Dispatched" ? "route-live" : undefined} filter={isSel ? "url(#rs-glow)" : undefined} strokeDasharray={d.r.status === "Completed" ? undefined : d.r.status === "Dispatched" ? undefined : `${2 * k} ${5 * k}`} />
              <path d={path(all)} fill="none" stroke="transparent" strokeWidth={14 * k} />
              {d.stops.map((x, idx) => {
                const c = P(x.at);
                const r = (isSel ? 5.5 : 3.6) * Math.max(0.6, k);
                const st = x.rs.status;
                return (
                  <g key={x.rs.id}>
                    {st === "Delivered" ? (
                      <circle cx={c.x} cy={c.y} r={r * 0.8} fill={d.r.color} opacity={0.55} />
                    ) : st === "Failed" ? (
                      <g transform={`translate(${c.x} ${c.y})`} stroke="#fb7185" strokeWidth={2 * Math.max(0.6, k)}>
                        <line x1={-r} y1={-r} x2={r} y2={r} />
                        <line x1={-r} y1={r} x2={r} y2={-r} />
                      </g>
                    ) : (
                      <circle cx={c.x} cy={c.y} r={r} fill={pal.bg} stroke={x.late ? "#fb923c" : d.r.color} strokeWidth={(x.late ? 2.6 : 2) * Math.max(0.6, k)} />
                    )}
                    {isSel && st !== "Delivered" && st !== "Failed" && (
                      <text x={c.x} y={c.y + 3 * Math.max(0.6, k)} textAnchor="middle" fontSize={7.5 * Math.max(0.6, k)} fontWeight={800} fill={x.late ? "#fdba74" : pal.depot}>
                        {idx + 1}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* extra points (unplanned shipments, a single destination…) */}
        {points.map((p) => {
          const c = P(p);
          const r = 5 * Math.max(0.6, k);
          return (
            <g key={p.id}>
              <rect x={c.x - r} y={c.y - r} width={r * 2} height={r * 2} transform={`rotate(45 ${c.x} ${c.y})`} fill={p.color ?? "#e7eef9"} stroke={pal.bg} strokeWidth={1.5 * k} />
              {p.label && (
                <text x={c.x + 8 * k} y={c.y + 3 * k} fontSize={8.5 * Math.max(0.6, k)} fontWeight={700} fill={pal.depot}>
                  {p.label}
                </text>
              )}
            </g>
          );
        })}

        {/* depots */}
        {s.depots.map((dp) => {
          const c = P(dp);
          const on = !depotId || depotId === dp.id;
          return (
            <g key={dp.id} transform={`translate(${c.x} ${c.y}) scale(${Math.max(0.55, k)})`} opacity={on ? 1 : 0.4}>
              <rect x={-11} y={-11} width={22} height={22} rx={5} fill={light ? "#0b1526" : "#e7eef9"} />
              <path d="M-6 3v-6l6-4 6 4v6z" fill={light ? "#22d3ee" : "#060c18"} />
              <text y={25} textAnchor="middle" fontSize={9.5} fontWeight={800} fill={pal.depot}>
                {dp.code}
              </text>
            </g>
          );
        })}

        {/* vehicles */}
        {showVehicles &&
          drawn
            .filter((d) => d.r.status === "Dispatched")
            .map((d) => {
              const c = P(d.pos);
              const isSel = d.r.id === selectedId;
              const dim = anySel && !isSel;
              return (
                <g key={`v-${d.r.id}`} transform={`translate(${c.x} ${c.y}) scale(${Math.max(0.6, k) * (isSel ? 1.15 : 1)})`} opacity={dim ? 0.3 : 1} onClick={() => onSelect?.(d.r.id)} style={{ cursor: onSelect ? "pointer" : undefined }}>
                  <rect x={-17} y={-9} width={34} height={18} rx={9} fill={d.late || d.r.delayMin ? "#fb923c" : d.r.color} stroke="#04101d" strokeWidth={2} />
                  <text textAnchor="middle" y={3.6} fontSize={9} fontWeight={800} fill="#04101d">
                    {d.veh?.fleetNo.replace("LF-", "")}
                  </text>
                </g>
              );
            })}
      </svg>

      <div className="absolute top-3 right-3 flex gap-1.5">
        <button onClick={() => setZoom(zoom === "auto" ? "region" : "auto")} className={cx("inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[0.72rem] font-semibold ring-1 backdrop-blur", light ? "bg-white/90 text-ink-2 ring-line" : "bg-nav/80 text-ink-2 ring-line hover:text-ink")} aria-label={zoom === "auto" ? "Show whole region" : "Fit to selection"}>
          {zoom === "auto" ? <Maximize2 className="h-3.5 w-3.5" /> : <Crosshair className="h-3.5 w-3.5" />}
          {zoom === "auto" ? "Region" : "Fit"}
        </button>
      </div>

      {showLegend && (
        <div className={cx("absolute bottom-3 left-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2.5 py-1.5 text-[0.66rem] font-semibold ring-1 backdrop-blur", light ? "bg-white/90 text-ink-2 ring-line" : "bg-nav/80 text-ink-3 ring-line")}>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-ink" /> Depot
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-4 rounded-full bg-brand" /> Vehicle
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-accent" /> Late risk
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-accent" /> Incident
          </span>
          <span className="text-ink-3/80">Positions and traffic are simulated</span>
        </div>
      )}
    </div>
  );
}
