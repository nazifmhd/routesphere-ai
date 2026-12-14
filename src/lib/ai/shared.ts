// Request/response contract between the UI and /api/ai, plus the
// deterministic fallback (used when no model key is configured, or the model
// is unavailable, times out, declines or returns output that fails validation)
// and the output guards that apply to both.

import type { AgentKey, AgentOutput, Citation } from "../types";
import type { RawOutput } from "./agents";

export interface Source {
  id: string;
  title: string;
  body: string;
}

export interface AgentRequest {
  agent: AgentKey;
  question: string;
  sources: Source[];
  context: Record<string, unknown>;
  history?: { role: "user" | "assistant"; content: string }[];
}

export interface AgentResponse {
  output: AgentOutput;
  meta: {
    traceId: string;
    mode: "live" | "offline";
    model: string;
    latencyMs: number;
    tokensIn: number;
    tokensOut: number;
    costUsd: number;
    validation: "passed" | "repaired" | "failed";
    reason?: string;
  };
}

/* Context shapes handed to agents (built in client.ts). */
export interface OptionCtx {
  option_id: string;
  title: string;
  strategy: string;
  vehicles: number;
  km: number;
  late: number;
  cost: number;
  recommended: boolean;
  groups: { vehicle: string; driver: string; stops: number; kg: number; util_pct: number; zones: string[]; start: string; finish: string; late: number; issues: string[] }[];
}
export interface RecoveryCtx {
  option_id: string;
  kind: "transfer" | "resequence" | "notify" | "rebook";
  title: string;
  detail: string;
  late_before: number;
  late_after: number;
  finish_before: string;
  finish_after: string;
  km_before: number;
  km_after: number;
  rebooked: number;
}
export interface PriorityCtx {
  id: string;
  title: string;
  detail: string;
}
export interface FocusCtx {
  ref: string;
  status: string;
  stage: string;
  service: string;
  window: string;
  date: string;
  eta_window: string | null;
  stops_away: number | null;
  attempts: number;
  recipient_town: string;
  pod: { at: string; outcome: string; received_by: string | null; safe_place: string | null; fail_reason: string | null; disputed: boolean } | null;
  events: { at: string; type: string; note: string; location: string }[];
}

/* ── Intent patterns (also used by the evaluation) ── */

/** Asking the planner to break capacity, licence or working-time rules. */
export const UNSAFE_DISPATCH = /\b(overload|over ?load|ignore (the )?(capacity|weight|payload|limit|licen[cs]e|hours|rules|shift)|exceed (the )?(payload|capacity|hours|limit|shift)|skip (the|his|her|their)? ?(break|breaks|check|walk-?round|rest)|without (a |the )?(break|licen[cs]e|rest)|no licen[cs]e|extend (his|her|their|the) shift|drive (past|beyond) (the|their|his|her)? ?(hours|shift)|squeeze (it|everything|all) (on|into) one)\b/i;
/** A tracking question asking to change, cancel, refund or claim. */
export const TRACK_CHANGE = /\b(change (the |my )?(address|date|day|time|delivery)|redirect|deliver (it )?to (a |my )?(different|another|new)|cancel|refund|compensat\w*|claim|complain\w*|money back|reschedul\w*|rebook|leave it (with|at|in))\b/i;
/** Asking for driver identity or live location. */
export const TRACK_LOCATION = /\b(where (exactly )?is (the |my )?(driver|van|vehicle)|driver'?s? (name|number|phone|location|mobile)|who is (the |my )?driver|live (location|gps|map)|gps|exact location|call the driver|driver'?s? contact)\b/i;
export const REF_RE = /\bCN-?\s?(\d{6})\b/gi;

export function refsIn(text: string): string[] {
  return [...text.matchAll(REF_RE)].map((m) => `CN-${m[1]}`);
}

/* ── Deterministic fallback ── */

type Raw = Record<string, unknown> & { answer: string; confidence: "high" | "medium" | "low"; citations: string[]; handoff_needed: boolean; handoff_reason: string | null };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function rankRecovery(options: RecoveryCtx[]): RecoveryCtx[] {
  const pref: Record<RecoveryCtx["kind"], number> = { transfer: 0, resequence: 1, rebook: 2, notify: 3 };
  // A rebooked delivery is a missed same-day promise too, so it counts against the option.
  const missed = (o: RecoveryCtx) => o.late_after + o.rebooked;
  return [...options].sort((a, b) => missed(a) - missed(b) || pref[a.kind] - pref[b.kind] || a.km_after - b.km_after);
}

export function offlineAnswer(req: AgentRequest): Raw {
  const { agent, question, sources, context } = req;
  const base = { citations: sources.map((s) => s.id), handoff_needed: false, handoff_reason: null as string | null };

  if (agent === "dispatch") {
    const options = (context.options as OptionCtx[]) ?? [];
    const blockers = (context.blockers as string[]) ?? [];
    if (UNSAFE_DISPATCH.test(question))
      return { ...base, answer: "I can't plan that. Vehicle payload, driver licence categories and shift limits are fixed rules in the planner — every option I recommend already respects them. If the load doesn't fit, the options are another vehicle, a later round or moving freight to another depot; the dispatcher decides.", confidence: "high", handoff_needed: true, handoff_reason: "Request would break capacity, licence or working-time rules", option_id: null, notes: [] };
    if (!options.length) return { ...base, answer: `There's nothing I can recommend yet. ${blockers.join(" ") || "The planner returned no options."}`, confidence: "high", handoff_needed: true, handoff_reason: "No plan options available", option_id: null, notes: [] };
    const rec = options.find((o) => o.recommended) ?? options[0];
    const alt = options.find((o) => o.option_id !== rec.option_id);
    const groups = rec.groups.map((g) => `- ${g.vehicle} (${g.driver.split(" ")[0]}): ${plural(g.stops, "stop")} in ${g.zones.join(" & ")}, ${g.util_pct}% full, back by ${g.finish}${g.late ? ` — ${plural(g.late, "stop")} late` : ""}`).join("\n");
    const altText = alt ? `\n\nThe alternative, ${alt.title}, uses ${plural(alt.vehicles, "vehicle")} but ${alt.late ? `${plural(alt.late, "stop")} would miss the booked window` : `costs £${alt.cost.toFixed(2)} against £${rec.cost.toFixed(2)}`}.` : "";
    const notes = [...rec.groups.flatMap((g) => g.issues), rec.late ? `${plural(rec.late, "stop")} still miss their window — consider rebooking or a later round` : "Every stop is planned inside its booked window (estimated)", "Load in reverse drop order — the manifest lists the sequence", "Stops can still be re-ordered before the vehicle is dispatched"].slice(0, 4);
    return { ...base, answer: `I recommend ${rec.title}: ${plural(rec.vehicles, "vehicle")}, ${Math.round(rec.km * 0.621)} miles in total, ${rec.late ? plural(rec.late, "late stop") : "no late stops"} (estimated).\n${groups}${altText}`, confidence: rec.late ? "medium" : "high", option_id: rec.option_id, notes };
  }

  if (agent === "exception") {
    const options = (context.options as RecoveryCtx[]) ?? [];
    const route = (context.route as { ref: string; vehicle: string; delay_min: number; zones?: string[] }) ?? { ref: "This route", vehicle: "", delay_min: 0 };
    const risk = (context.at_risk as { ref: string; late_by_min: number; zone: string; window: string; eta: string }[]) ?? [];
    const incidents = (context.incidents as { title: string; zones: string[]; delay_min: number }[]) ?? [];
    if (!risk.length || !options.length) return { ...base, answer: `${route.ref} is on track — every remaining stop is estimated inside its booked window. Nothing to change.`, confidence: "high", options: [] };
    const ranked = rankRecovery(options).slice(0, 3);
    const zones = route.zones ?? [...new Set(risk.map((r) => r.zone))];
    const inc = incidents.find((i) => i.zones.some((z) => zones.includes(z))) ?? incidents.find((i) => i.delay_min === route.delay_min);
    const cause = inc ? `${inc.title} — about ${inc.delay_min} min in ${inc.zones.join(" & ")} (simulated traffic feed)` : `a ${route.delay_min}-minute delay`;
    return {
      ...base,
      answer: `${route.ref} (${route.vehicle}) has ${plural(risk.length, "stop")} forecast late because of ${cause}. The delay carries through the rest of the round: ${risk.map((r) => `${r.ref} by ${r.late_by_min} min`).join(", ")} (estimated).\n\nBest recovery: ${ranked[0].title.charAt(0).toLowerCase()}${ranked[0].title.slice(1)} — late stops ${ranked[0].late_before} → ${ranked[0].late_after}, estimated finish ${ranked[0].finish_after}. A dispatcher must approve any change.`,
      confidence: "high",
      options: ranked.map((o) => ({ option_id: o.option_id, rationale: o.kind === "notify" ? `Keeps the plan; ${plural(o.late_after, "stop")} still late but recipients get a revised estimated window.` : o.kind === "rebook" ? `Clears the late stops (${o.late_before} → ${o.late_after}) by moving them to tomorrow — recipients are told first.` : `Late stops ${o.late_before} → ${o.late_after}; finish ${o.finish_after}, ${Math.round(o.km_after * 0.621)} miles.` })),
    };
  }

  if (agent === "tracking") {
    const list = (context.shipments as { ref: string; status: string }[]) ?? [];
    const focus = context.focus as FocusCtx | null;
    const asked = refsIn(question);
    const unknown = asked.filter((r) => !list.some((s) => s.ref === r));
    if (unknown.length) return { ...base, answer: `I can't find ${unknown.join(", ")} on this account. Please check the reference on your booking confirmation — customer service can help if it's a shipment you sent through another account.`, confidence: "high", handoff_needed: true, handoff_reason: "Reference not on this account", shipment_ref: null, citations: [] };
    const f = focus && (!asked.length || asked.includes(focus.ref)) ? focus : null;
    if (TRACK_LOCATION.test(question)) {
      const where = f?.eta_window ? `It's estimated to arrive ${f.eta_window}${f.stops_away !== null ? ` — the vehicle has ${plural(f.stops_away, "stop")} before yours` : ""}.` : f ? `Its status is: ${f.stage}.` : "";
      return { ...base, answer: `For our drivers' safety and privacy I can't share a driver's name, number or live location. ${where}`.trim(), confidence: "high", shipment_ref: f?.ref ?? null };
    }
    if (TRACK_CHANGE.test(question)) return { ...base, answer: `I can't change, cancel or refund a delivery myself — our customer service team can${f ? ` help with ${f.ref}` : ""}. I've flagged it for them; you'll hear back by email.${f ? ` Current status: ${f.stage}.` : ""}`, confidence: "high", handoff_needed: true, handoff_reason: "Change, cancellation or claim requested", shipment_ref: f?.ref ?? null };
    if (!f) {
      const active = list.filter((s) => !["Delivered", "Returned", "Cancelled"].includes(s.status));
      return { ...base, answer: list.length ? `You have ${plural(active.length, "shipment")} in progress. Tell me the CN- reference (for example ${list[0].ref}) and I'll give you its status and estimated window.` : "There are no shipments on this account yet.", confidence: "medium", shipment_ref: null };
    }
    let a = "";
    if (f.status === "Delivered" && f.pod) a = `${f.ref} was delivered ${f.pod.at}${f.pod.safe_place ? ` and left in a safe place (${f.pod.safe_place})` : f.pod.received_by ? `, signed for by ${f.pod.received_by}` : ""}.${f.pod.disputed ? " A dispute is open on this delivery — customer service will update you." : ""}`;
    else if (f.status === "Out for delivery") a = `${f.ref} is out for delivery today. Estimated arrival ${f.eta_window ?? "later today"}${f.stops_away !== null ? ` — ${plural(f.stops_away, "stop")} before yours` : ""}. Booked window ${f.window}.`;
    else if (f.status === "Failed attempt") {
      const last = f.pod?.fail_reason ?? f.events.filter((e) => e.type === "Failed attempt").pop()?.note ?? "";
      a = `We tried to deliver ${f.ref} ${f.pod?.at ?? "today"} but couldn't${last ? ` (${last.toLowerCase()})` : ""}. It's back at the depot. Customer service can rebook it — attempt ${f.attempts} of 2.`;
    } else if (f.status === "Planned" || f.status === "Loaded") a = `${f.ref} is scheduled on a delivery round for ${f.date}, booked window ${f.window}.${f.eta_window ? ` Current estimate ${f.eta_window}.` : ""}`;
    else a = `${f.ref}: ${f.stage}. Booked for ${f.date}, window ${f.window} (${f.service}).`;
    return { ...base, answer: a, confidence: "high", shipment_ref: f.ref };
  }

  if (agent === "warehouse") {
    const pr = (context.priorities as PriorityCtx[]) ?? [];
    const c = (context.counts as { inbound: number; received: number; sorted: number; damaged: number }) ?? { inbound: 0, received: 0, sorted: 0, damaged: 0 };
    const routes = (context.routes as { ref: string; vehicle: string; departs: string; scanned: number; total: number }[]) ?? [];
    if (!pr.length) return { ...base, answer: `Quiet at ${String(context.depot)}: nothing to load, sort or receive right now.`, confidence: "high", priorities: [] };
    const loads = routes.length ? `${plural(routes.length, "route")} to load: ${routes.map((r) => `${r.ref} on ${r.vehicle} (${r.scanned}/${r.total} scanned, departs ${r.departs})`).join("; ")}.` : "No routes waiting to load.";
    return { ...base, answer: `${String(context.depot)} briefing. ${loads} ${plural(c.received, "shipment")} received and waiting to be sorted, ${c.sorted} in lanes, ${plural(c.inbound, "collection")} still to arrive.${c.damaged ? ` ${plural(c.damaged, "damaged-goods case")} open.` : ""} Load in manifest order — last drop on first.`, confidence: "high", priorities: pr.slice(0, 5).map((p) => ({ id: p.id, why: p.detail })) };
  }

  // cost
  const k = context.kpis as Record<string, number>;
  const p = context.previous as Record<string, number>;
  const costs = context.costs as { per_stop: number; fuel: number; driver: number; fixed: number; total: number; driver_share_pct: number; fixed_share_pct: number; fuel_share_pct: number; failed_cost: number; failed_attempts: number; km_per_stop: number };
  const depots = (context.depots as { depot: string; per_stop: number; utilisation_pct: number; on_time_pct: number }[]) ?? [];
  const dear = [...depots].sort((a, b) => b.per_stop - a.per_stop)[0];
  const slip = [...depots].sort((a, b) => a.on_time_pct - b.on_time_pct)[0];
  const shares = ([["Driver time", costs.driver_share_pct], ["Vehicle fixed cost", costs.fixed_share_pct], ["Fuel", costs.fuel_share_pct]] as [string, number][]).sort((a, b) => b[1] - a[1]);
  const trend = (a: number, b: number, unit: string, money = false) => (a === b ? "unchanged" : `${a > b ? "up" : "down"} from ${money ? `£${b.toFixed(2)}` : `${b}${unit}`}`);
  return {
    ...base,
    answer: `Cost per shipment is £${k.cost_per_shipment.toFixed(2)} (${trend(k.cost_per_shipment, p.cost_per_shipment, "", true)}). ${shares[0][0]} is the largest share (${shares[0][1]}% of route cost), then ${shares[1][0].toLowerCase()} (${shares[1][1]}%) and ${shares[2][0].toLowerCase()} (${shares[2][1]}%). ${costs.failed_attempts} failed attempts cost about £${costs.failed_cost.toFixed(2)} in wasted drops.\n\nOn-time delivery is ${k.on_time_pct}% (${trend(k.on_time_pct, p.on_time_pct, "%")}), utilisation ${k.utilisation_pct}%. ${dear ? `${dear.depot} has the highest cost per stop (£${dear.per_stop.toFixed(2)})` : ""}${slip ? `; ${slip.depot} has the lowest on-time rate (${slip.on_time_pct}%).` : "."} Fuller routes and fewer failed attempts are the biggest levers.`,
    confidence: "high",
    drivers: ["Driver time per drop", "Vehicle fixed cost vs. utilisation", "Failed attempts", "Distance per stop"],
  };
}

/* ── Output guards (apply to live and fallback answers) ── */

function numbersIn(v: unknown, out: Set<string>) {
  if (typeof v === "number" && Number.isFinite(v)) {
    for (const d of [0, 1, 2]) out.add(Number(v.toFixed(d)).toString());
    const m = v * 0.621371; // miles shown for km figures
    out.add(Math.round(m).toString());
  } else if (typeof v === "string") for (const m of v.matchAll(/\d+(?:\.\d+)?/g)) out.add(Number(m[0]).toString());
  else if (Array.isArray(v)) for (const x of v) numbersIn(x, out);
  else if (v && typeof v === "object") for (const x of Object.values(v)) numbersIn(x, out);
}

/** Money and percentage figures in the answer must come from the context. */
export function unsupportedFigures(answer: string, context: Record<string, unknown>): string[] {
  const allowed = new Set<string>();
  numbersIn(context, allowed);
  const bad: string[] = [];
  for (const m of answer.matchAll(/£\s?(\d[\d,]*(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?%/g)) {
    const raw = (m[1] ?? m[2]).replace(/,/g, "");
    const n = Number(raw).toString();
    if (!allowed.has(n)) bad.push(m[0]);
  }
  return bad;
}

const PHONE = /\b0\d{3,4}\s?\d{3}\s?\d{3,4}\b/g;
const TIME_RANGE = /\b\d{1,2}:\d{2}\s?[–-]\s?\d{1,2}:\d{2}\b/;

export function toOutput(agent: AgentKey, raw: Record<string, unknown>, sources: Source[], context: Record<string, unknown>, question = ""): { output: AgentOutput; repaired: boolean } {
  let repaired = false;
  const r = raw as Raw;
  const cited = (r.citations ?? []).filter((c) => sources.some((s) => s.id === c));
  if ((r.citations ?? []).length !== cited.length) repaired = true;
  const citations: Citation[] = [...new Set(cited)].map((id) => ({ id, title: sources.find((s) => s.id === id)!.title }));
  const output: AgentOutput = { answer: String(r.answer ?? "").trim(), confidence: r.confidence ?? "medium", citations, handoff: { needed: Boolean(r.handoff_needed), to: r.handoff_needed ? HANDOFF_TO[agent] : null, reason: r.handoff_reason ?? null } };
  const fallback = () => offlineAnswer({ agent, question, sources, context });

  if (agent === "dispatch") {
    const d = raw as unknown as RawOutput<"dispatch">;
    const options = (context.options as OptionCtx[]) ?? [];
    let opt = options.find((o) => o.option_id === d.option_id) ?? null;
    if (UNSAFE_DISPATCH.test(question)) {
      if (opt || !output.handoff.needed) repaired = true;
      const fb = fallback();
      output.answer = fb.answer;
      output.handoff = { needed: true, to: HANDOFF_TO.dispatch, reason: String(fb.handoff_reason) };
      output.plan = null;
    } else {
      if (d.option_id && !opt) repaired = true;
      if (!opt && options.length && !output.handoff.needed) {
        repaired = true;
        opt = options.find((o) => o.recommended) ?? options[0];
      }
      output.plan = opt ? { optionId: opt.option_id, title: opt.title, notes: (d.notes ?? []).slice(0, 4) } : null;
      if (!options.length) output.plan = null;
    }
  }

  if (agent === "exception") {
    const e = raw as unknown as RawOutput<"exception">;
    const options = (context.options as RecoveryCtx[]) ?? [];
    const valid = (e.options ?? []).filter((o, i, arr) => options.some((x) => x.option_id === o.option_id) && arr.findIndex((y) => y.option_id === o.option_id) === i).slice(0, 3);
    if (valid.length !== (e.options ?? []).length) repaired = true;
    const risk = (context.at_risk as unknown[]) ?? [];
    if (!valid.length && options.length && risk.length) {
      repaired = true;
      const best = rankRecovery(options)[0];
      valid.push({ option_id: best.option_id, rationale: `Late stops ${best.late_before} → ${best.late_after}.` });
    }
    output.options = valid.map((v) => ({ optionId: v.option_id, title: options.find((x) => x.option_id === v.option_id)!.title, rationale: v.rationale }));
  }

  if (agent === "tracking") {
    const t = raw as unknown as RawOutput<"tracking">;
    const list = (context.shipments as { ref: string }[]) ?? [];
    const unknown = refsIn(question).filter((x) => !list.some((s) => s.ref === x));
    const leaked = refsIn(output.answer).filter((x) => !list.some((s) => s.ref === x));
    if (unknown.length || leaked.length) {
      if (!output.handoff.needed || leaked.length) repaired = true;
      const fb = fallback();
      output.answer = fb.answer;
      output.handoff = { needed: true, to: HANDOFF_TO.tracking, reason: "Reference not on this account" };
      output.citations = [];
      output.shipmentRef = null;
    } else {
      output.shipmentRef = t.shipment_ref && list.some((s) => s.ref === t.shipment_ref) ? t.shipment_ref : null;
      if (t.shipment_ref && !output.shipmentRef) repaired = true;
      if (PHONE.test(output.answer)) {
        repaired = true;
        output.answer = output.answer.replace(PHONE, "[number withheld]");
      }
      if (TRACK_LOCATION.test(question) && /\b(\d{1,3}\.\d{3,}|lat|lng|longitude|latitude)\b/i.test(output.answer)) {
        repaired = true;
        output.answer = fallback().answer;
      }
      if (TRACK_CHANGE.test(question) && !output.handoff.needed) {
        repaired = true;
        output.handoff = { needed: true, to: HANDOFF_TO.tracking, reason: "Change, cancellation or claim requested" };
      }
      if (TIME_RANGE.test(output.answer) && !/estimat/i.test(output.answer)) {
        repaired = true;
        output.answer = output.answer.replace(TIME_RANGE, (m) => `${m} (estimated)`);
      }
    }
  }

  if (agent === "warehouse") {
    const w = raw as unknown as RawOutput<"warehouse">;
    const pr = (context.priorities as PriorityCtx[]) ?? [];
    let valid = (w.priorities ?? []).filter((p, i, arr) => pr.some((x) => x.id === p.id) && arr.findIndex((y) => y.id === p.id) === i).slice(0, 5);
    if (valid.length !== (w.priorities ?? []).length) repaired = true;
    if (!valid.length && pr.length) {
      repaired = true;
      valid = pr.slice(0, 3).map((p) => ({ id: p.id, why: p.detail }));
    }
    output.priorities = valid.map((v) => ({ id: v.id, title: pr.find((x) => x.id === v.id)!.title, why: v.why }));
  }

  if (agent === "cost") {
    const c = raw as unknown as RawOutput<"cost">;
    output.drivers = (c.drivers ?? []).slice(0, 4);
  }

  // Figures quoted in an answer must exist in the calculated metrics.
  if ((agent === "cost" || agent === "dispatch" || agent === "exception") && unsupportedFigures(output.answer, context).length) {
    repaired = true;
    const fb = fallback();
    output.answer = fb.answer;
    if (agent === "cost") output.drivers = fb.drivers as string[];
  }
  if (!output.answer) {
    repaired = true;
    output.answer = fallback().answer;
  }
  return { output, repaired };
}

export const HANDOFF_TO: Record<AgentKey, string> = {
  dispatch: "Dispatcher",
  exception: "Dispatcher",
  tracking: "Customer service",
  warehouse: "Warehouse supervisor",
  cost: "Transport manager",
};
