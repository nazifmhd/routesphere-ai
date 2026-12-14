"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Camera, Check, CheckCircle2, ChevronRight, CircleSlash, ClipboardCheck, Clock, MapPin, Navigation, Package, Phone, Truck, X } from "lucide-react";
import { attempt, useMe, useStore } from "@/lib/store";
import { ROLE_HOME } from "@/lib/rbac";
import { FAIL_REASONS, windowLabel } from "@/lib/rules";
import { fmtTime, isoDate } from "@/lib/util";
import type { FailReason, Route, RouteStop } from "@/lib/types";
import { Button, cx, done, Field, Input, Modal, Select, StatusBadge, Textarea, toast, useNow } from "@/components/ui";
import { AccountSwitcher } from "@/components/console-shell";
import { LogoMark } from "@/components/providers";
import { SignaturePad } from "@/components/bits";

const CHECKS = ["Tyres & wheel nuts", "Lights & indicators", "Mirrors & windscreen", "Brakes & steering", "Load restraints", "Fuel or charge level"];
const SAFE_PLACES = ["Porch", "Rear garden", "Garage or shed", "With a neighbour", "Reception / goods-in"];
const ISSUES = ["Delay", "Vehicle issue", "Damaged item", "Access problem"] as const;

export default function DriverApp() {
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (!me) router.replace("/");
    else if (me.role !== "driver") router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  if (!me || me.role !== "driver") return null;
  return <DriverHome />;
}

function DriverHome() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(15_000);
  const today = isoDate(now);
  const driver = s.drivers.find((d) => d.id === me.driverId);
  const shift = s.shifts.find((x) => x.driverId === me.driverId && x.date === today);
  const routes = s.routes.filter((r) => r.driverId === me.driverId && r.date === today && r.status !== "Cancelled" && r.status !== "Planned");
  const route = routes.find((r) => r.status === "Dispatched") ?? routes.find((r) => r.status === "Loading" || r.status === "Approved") ?? routes.find((r) => r.status === "Completed") ?? null;
  const vehicle = route ? s.vehicles.find((v) => v.id === route.vehicleId) : null;
  const [issue, setIssue] = useState(false);

  return (
    <div className="mx-auto min-h-dvh max-w-md pb-28">
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-line bg-paper/90 px-4 py-3 backdrop-blur">
        <LogoMark size={30} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="font-display text-[0.95rem] font-extrabold text-ink">Driver</p>
          <p className="truncate text-[0.7rem] text-ink-3">
            {fmtTime(now)} · {shift ? `Shift ${hhmmOf(shift.start)}–${hhmmOf(shift.end)}` : "Not on shift today"}
          </p>
        </div>
        <AccountSwitcher />
      </header>

      <main className="space-y-4 px-4 pt-4">
        <div className="rounded-2xl border border-line bg-card p-4">
          <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Good {now.getHours() < 12 ? "morning" : "afternoon"}</p>
          <p className="font-display mt-0.5 text-[1.35rem] font-extrabold text-ink">{driver?.name ?? me.name}</p>
          {route && vehicle ? (
            <div className="mt-3 flex items-center gap-3 rounded-xl bg-paper-2 p-3">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand/15 text-brand">
                <Truck className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1 text-[0.82rem]">
                <p className="font-semibold text-ink">
                  {route.ref} · {vehicle.fleetNo}
                </p>
                <p className="text-ink-3">
                  {vehicle.reg} · {vehicle.type} · {route.stops.filter((x) => x.status !== "Removed").length} stops
                </p>
              </div>
              <StatusBadge status={route.status} />
            </div>
          ) : (
            <p className="mt-2 text-[0.86rem] text-ink-2">No route has been assigned to you yet today. The depot will dispatch one to this app.</p>
          )}
        </div>

        {shift && !shift.checkedAt && <VehicleCheck />}

        {route && route.status !== "Dispatched" && route.status !== "Completed" && (
          <div className="rounded-2xl border border-amber/30 bg-amber-soft p-4 text-[0.86rem] text-amber">
            <p className="font-semibold">Waiting for dispatch</p>
            <p className="mt-0.5 text-amber/90">The depot is loading {vehicle?.fleetNo}. Your stops unlock once dispatch is confirmed.</p>
          </div>
        )}

        {route && route.status === "Completed" && (
          <div className="rounded-2xl border border-mint/30 bg-mint-soft p-5 text-center">
            <CheckCircle2 className="mx-auto h-9 w-9 text-mint" />
            <p className="font-display mt-2 text-[1.1rem] font-extrabold text-ink">Route complete</p>
            <p className="text-[0.82rem] text-ink-2">Return {vehicle?.fleetNo} to the depot. Thanks, {me.name.split(" ")[0]}.</p>
          </div>
        )}

        {route && route.status === "Dispatched" && <RunSheet route={route} checked={Boolean(shift?.checkedAt)} />}
      </main>

      {route && route.status === "Dispatched" && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-paper/95 backdrop-blur">
          <div className="mx-auto flex max-w-md gap-2 px-4 py-3">
            <Button variant="secondary" className="h-13 flex-1 text-[0.95rem]" icon={<AlertTriangle className="h-5 w-5" />} onClick={() => setIssue(true)}>
              Report an issue
            </Button>
          </div>
        </div>
      )}
      {route && <IssueModal open={issue} onClose={() => setIssue(false)} route={route} />}
    </div>
  );
}

function hhmmOf(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function VehicleCheck() {
  const s = useStore();
  const [ticked, setTicked] = useState<string[]>([]);
  const all = ticked.length === CHECKS.length;
  return (
    <div className="rounded-2xl border border-brand/30 bg-card p-4">
      <p className="flex items-center gap-2 font-semibold text-ink">
        <ClipboardCheck className="h-5 w-5 text-brand" /> Walk-round vehicle check
      </p>
      <p className="mt-0.5 text-[0.8rem] text-ink-3">Required before your first delivery.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {CHECKS.map((c) => {
          const on = ticked.includes(c);
          return (
            <button key={c} onClick={() => setTicked(on ? ticked.filter((x) => x !== c) : [...ticked, c])} className={cx("flex min-h-14 items-center gap-2 rounded-xl border px-3 text-left text-[0.82rem] font-medium transition", on ? "border-mint/40 bg-mint-soft text-ink" : "border-line bg-paper-2 text-ink-2")} aria-pressed={on}>
              <span className={cx("grid h-6 w-6 shrink-0 place-items-center rounded-full border", on ? "border-mint bg-mint text-paper" : "border-line")}>{on && <Check className="h-4 w-4" />}</span>
              {c}
            </button>
          );
        })}
      </div>
      <Button className="mt-3 h-13 w-full text-[0.95rem]" disabled={!all} onClick={() => done(attempt(() => s.vehicleCheck()), "Vehicle check recorded — safe to drive")}>
        {all ? "Confirm vehicle is safe" : `Check all ${CHECKS.length} items`}
      </Button>
    </div>
  );
}

function RunSheet({ route, checked }: { route: Route; checked: boolean }) {
  const s = useStore();
  const live = route.stops.filter((x) => x.status !== "Removed").sort((a, b) => a.seq - b.seq);
  const current = live.find((x) => x.status === "Arrived") ?? live.find((x) => x.status === "Pending") ?? null;
  const doneCount = live.filter((x) => x.status === "Delivered" || x.status === "Failed").length;
  const [open, setOpen] = useState<string | null>(null);
  const focus = live.find((x) => x.id === open) ?? current;

  return (
    <>
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[0.78rem]">
          <span className="font-semibold text-ink">
            {doneCount} of {live.length} stops done
          </span>
          <span className="text-ink-3">{Math.round((doneCount / Math.max(1, live.length)) * 100)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line-2">
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${(doneCount / Math.max(1, live.length)) * 100}%` }} />
        </div>
      </div>

      {focus && <StopCard key={focus.id} route={route} stop={focus} checked={checked} isNext={focus.id === current?.id} onBack={open ? () => setOpen(null) : undefined} />}

      <div>
        <p className="mb-2 text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">All stops</p>
        <ul className="space-y-2">
          {live.map((st) => {
            const sh = s.shipments.find((x) => x.id === st.shipmentId)!;
            const loc = s.stops.find((x) => x.id === sh.stopId)!;
            const finished = st.status === "Delivered" || st.status === "Failed";
            return (
              <li key={st.id}>
                <button onClick={() => setOpen(st.id)} className={cx("flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition", focus?.id === st.id ? "border-brand/50 bg-brand-tint" : "border-line bg-card", finished && "opacity-60")}>
                  <span className={cx("grid h-8 w-8 shrink-0 place-items-center rounded-full text-[0.8rem] font-bold", st.status === "Delivered" ? "bg-mint text-paper" : st.status === "Failed" ? "bg-rose text-paper" : "bg-paper-2 text-ink")}>{st.status === "Delivered" ? <Check className="h-4 w-4" /> : st.status === "Failed" ? <X className="h-4 w-4" /> : st.seq}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[0.86rem] font-semibold text-ink">{loc.name}</span>
                    <span className="block truncate text-[0.74rem] text-ink-3">
                      {loc.address.line1}, {loc.address.town} · {windowLabel(sh.window)}
                    </span>
                  </span>
                  <span className="text-right text-[0.74rem]">{finished ? <span className="text-ink-3">{fmtTime(st.completedAt)}</span> : <span className="font-semibold text-ink">{fmtTime(st.eta)}</span>}</span>
                  <ChevronRight className="h-4 w-4 text-ink-3" />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

function StopCard({ route, stop, checked, isNext, onBack }: { route: Route; stop: RouteStop; checked: boolean; isNext: boolean; onBack?: () => void }) {
  const s = useStore();
  const sh = s.shipments.find((x) => x.id === stop.shipmentId)!;
  const loc = s.stops.find((x) => x.id === sh.stopId)!;
  const late = new Date(stop.eta).getTime() > new Date(`${sh.window.date}T00:00:00`).getTime() + sh.window.to * 60_000;
  const finished = stop.status === "Delivered" || stop.status === "Failed";
  const pod = useMemo(() => s.pods.filter((p) => p.shipmentId === sh.id).sort((a, b) => b.at.localeCompare(a.at))[0], [s.pods, sh.id]);
  const items = sh.items.reduce((a, i) => a + i.qty, 0);

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="border-b border-line-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[0.72rem] font-bold tracking-[0.12em] text-brand uppercase">
            {isNext ? (stop.status === "Arrived" ? "At this stop" : "Next stop") : `Stop ${stop.seq}`} · {sh.ref}
          </span>
          {onBack && (
            <button onClick={onBack} className="text-[0.75rem] font-semibold text-ink-3 hover:text-ink">
              Back to next stop
            </button>
          )}
        </div>
        <p className="font-display mt-1 text-[1.3rem] leading-tight font-extrabold text-ink">{loc.name}</p>
        <p className="mt-1 flex items-start gap-1.5 text-[0.88rem] text-ink-2">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" />
          {loc.address.line1}, {loc.address.town} {loc.address.postcode}
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <Chip label="Window" value={windowLabel(sh.window)} />
          <Chip label="ETA" value={fmtTime(stop.eta)} tone={late ? "rose" : undefined} />
          <Chip label="Items" value={`${items} · ${sh.weightKg} kg`} />
        </div>
        {(loc.accessNotes || sh.instructions) && (
          <p className="mt-3 rounded-xl bg-amber-soft px-3 py-2 text-[0.8rem] text-amber">
            <span className="font-semibold">Note: </span>
            {[loc.accessNotes, sh.instructions].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>

      {finished ? (
        <div className="p-4 text-[0.86rem]">
          <p className={cx("font-semibold", stop.status === "Delivered" ? "text-mint" : "text-rose")}>
            {stop.status === "Delivered" ? `Delivered ${fmtTime(stop.completedAt)}` : `Not delivered — ${pod?.failReason ?? "attempt recorded"}`}
          </p>
          {pod && stop.status === "Delivered" && <p className="mt-0.5 text-ink-3">{pod.safePlace ? `Left in a safe place: ${pod.safePlace}` : `Signed for by ${pod.recipientName}`}</p>}
        </div>
      ) : (
        <StopActions route={route} stop={stop} checked={checked} loc={loc} />
      )}
    </div>
  );
}

function StopActions({ route, stop, checked, loc }: { route: Route; stop: RouteStop; checked: boolean; loc: { name: string; contact: string; address: { lat: number; lng: number } } }) {
  const s = useStore();
  const [mode, setMode] = useState<"none" | "deliver" | "fail">("none");
  const [recipient, setRecipient] = useState(loc.contact);
  const [sig, setSig] = useState<string | null>(null);
  const [safe, setSafe] = useState<string>("");
  const [photo, setPhoto] = useState(false);
  const [reason, setReason] = useState<FailReason | null>(null);
  const [note, setNote] = useState("");
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${loc.address.lat},${loc.address.lng}`;

  const submit = (outcome: "Delivered" | "Failed") =>
    done(
      attempt(() => s.recordPod(route.id, stop.id, { outcome, recipientName: outcome === "Delivered" && !safe ? recipient : "", signature: outcome === "Delivered" && !safe ? sig : null, photo, safePlace: outcome === "Delivered" && safe ? safe : null, failReason: outcome === "Failed" ? reason : null, note })),
      outcome === "Delivered" ? "Delivered — the customer has been notified" : "Attempt recorded — the depot has been told",
    );

  if (mode === "none")
    return (
      <div className="grid gap-2 p-4">
        {!checked && <p className="rounded-xl bg-paper-2 px-3 py-2 text-[0.8rem] text-ink-2">Complete the vehicle check above before your first delivery.</p>}
        <div className="grid grid-cols-2 gap-2">
          <a href={nav} target="_blank" rel="noopener noreferrer" className="inline-flex h-14 items-center justify-center gap-2 rounded-xl border border-line bg-raised text-[0.95rem] font-semibold text-ink transition hover:border-ink-3/40">
            <Navigation className="h-5 w-5 text-brand" /> Navigate
          </a>
          <button onClick={() => toast.info("Calls go through the depot's masked number — the recipient never sees your phone number.")} className="inline-flex h-14 items-center justify-center gap-2 rounded-xl border border-line bg-raised text-[0.95rem] font-semibold text-ink transition hover:border-ink-3/40">
            <Phone className="h-5 w-5 text-brand" /> Call recipient
          </button>
        </div>
        {stop.status === "Pending" ? (
          <Button className="h-14 text-[1rem]" icon={<MapPin className="h-5 w-5" />} onClick={() => done(attempt(() => s.arriveAtStop(route.id, stop.id)), "Arrival recorded")}>
            I&apos;ve arrived
          </Button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <Button className="h-14 text-[1rem]" icon={<Package className="h-5 w-5" />} onClick={() => setMode("deliver")}>
              Deliver
            </Button>
            <Button variant="secondary" className="h-14 text-[1rem]" icon={<CircleSlash className="h-5 w-5" />} onClick={() => setMode("fail")}>
              Couldn&apos;t deliver
            </Button>
          </div>
        )}
      </div>
    );

  if (mode === "deliver")
    return (
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-2">
          <Toggle on={!safe} onClick={() => setSafe("")} label="Hand to someone" />
          <Toggle on={Boolean(safe)} onClick={() => setSafe(SAFE_PLACES[0])} label="Safe place" />
        </div>
        {!safe ? (
          <>
            <Field label="Received by">{(id) => <Input id={id} value={recipient} onChange={(e) => setRecipient(e.target.value)} className="h-12 text-[1rem]" />}</Field>
            <div>
              <p className="mb-1.5 text-[0.8rem] font-semibold text-ink-2">Signature</p>
              <SignaturePad value={sig} onChange={setSig} />
            </div>
          </>
        ) : (
          <Field label="Where was it left?">
            {(id) => (
              <Select id={id} value={safe} onChange={(e) => setSafe(e.target.value)} className="h-12 text-[1rem]">
                {SAFE_PLACES.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <PhotoButton taken={photo} onTake={() => setPhoto(!photo)} required={Boolean(safe)} />
        <div className="grid grid-cols-[auto_1fr] gap-2 pt-1">
          <Button variant="ghost" className="h-14" onClick={() => setMode("none")}>
            Back
          </Button>
          <Button className="h-14 text-[1rem]" icon={<CheckCircle2 className="h-5 w-5" />} onClick={() => submit("Delivered")}>
            Confirm delivery
          </Button>
        </div>
      </div>
    );

  return (
    <div className="space-y-3 p-4">
      <p className="text-[0.86rem] font-semibold text-ink">Why couldn&apos;t it be delivered?</p>
      <div className="grid grid-cols-2 gap-2">
        {FAIL_REASONS.map((r) => (
          <Toggle key={r} on={reason === r} onClick={() => setReason(r)} label={r} />
        ))}
      </div>
      <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Anything the depot should know (optional)" aria-label="Note" />
      <PhotoButton taken={photo} onTake={() => setPhoto(!photo)} />
      <div className="grid grid-cols-[auto_1fr] gap-2 pt-1">
        <Button variant="ghost" className="h-14" onClick={() => setMode("none")}>
          Back
        </Button>
        <Button variant="danger" className="h-14 text-[1rem]" onClick={() => submit("Failed")}>
          Record failed attempt
        </Button>
      </div>
    </div>
  );
}

function PhotoButton({ taken, onTake, required }: { taken: boolean; onTake: () => void; required?: boolean }) {
  return (
    <button onClick={onTake} className={cx("flex h-14 w-full items-center gap-3 rounded-xl border px-4 text-left text-[0.9rem] font-semibold transition", taken ? "border-mint/40 bg-mint-soft text-ink" : "border-dashed border-line bg-paper-2 text-ink-2")}>
      <Camera className={cx("h-5 w-5", taken ? "text-mint" : "text-ink-3")} />
      <span className="flex-1">{taken ? "Photo captured" : required ? "Take a photo (required)" : "Take a photo"}</span>
      {taken && <Check className="h-5 w-5 text-mint" />}
    </button>
  );
}

function Toggle({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={cx("min-h-13 rounded-xl border px-3 py-2 text-[0.86rem] font-semibold transition", on ? "border-brand bg-brand-tint text-ink" : "border-line bg-paper-2 text-ink-2")}>
      {label}
    </button>
  );
}

function Chip({ label, value, tone }: { label: string; value: string; tone?: "rose" }) {
  return (
    <div className="rounded-xl bg-paper-2 px-2 py-2">
      <p className="text-[0.62rem] font-bold tracking-[0.1em] text-ink-3 uppercase">{label}</p>
      <p className={cx("mt-0.5 text-[0.84rem] font-semibold", tone === "rose" ? "text-rose" : "text-ink")}>
        {tone === "rose" && <Clock className="mr-1 inline h-3.5 w-3.5" />}
        {value}
      </p>
    </div>
  );
}

function IssueModal({ open, onClose, route }: { open: boolean; onClose: () => void; route: Route }) {
  const s = useStore();
  const [kind, setKind] = useState<(typeof ISSUES)[number]>("Delay");
  const [note, setNote] = useState("");
  const [shipmentId, setShipmentId] = useState("");
  const pending = route.stops.filter((x) => x.status === "Pending" || x.status === "Arrived");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Report an issue"
      description="Goes straight to your dispatcher as an exception."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (done(attempt(() => s.reportIssue(route.id, kind, note, shipmentId || null)), "Dispatcher notified")) {
                setNote("");
                onClose();
              }
            }}
          >
            Send to dispatcher
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {ISSUES.map((k) => (
            <Toggle key={k} on={kind === k} onClick={() => setKind(k)} label={k} />
          ))}
        </div>
        <Field label="Which stop? (optional)">
          {(id) => (
            <Select id={id} value={shipmentId} onChange={(e) => setShipmentId(e.target.value)}>
              <option value="">Whole route</option>
              {pending.map((st) => {
                const sh = s.shipments.find((x) => x.id === st.shipmentId)!;
                return (
                  <option key={st.id} value={sh.id}>
                    Stop {st.seq} · {sh.ref}
                  </option>
                );
              })}
            </Select>
          )}
        </Field>
        <Field label="What's happening?">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Stuck in queue at M6 J6, about 20 minutes behind" />}</Field>
      </div>
    </Modal>
  );
}
