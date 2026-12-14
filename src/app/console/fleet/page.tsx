"use client";

import Link from "next/link";
import { useState } from "react";
import { attempt, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { activeRouteFor, shiftOn } from "@/lib/rules";
import { daysBetween, fmtDate, fmtTime, gbp, hhmm, isoDate } from "@/lib/util";
import type { Vehicle } from "@/lib/types";
import { Avatar, Badge, Card, done, PageHeader, Select, StatusBadge, Table, Tabs, Td, Th, useNow } from "@/components/ui";
import { Guard } from "@/components/console-shell";

export default function Fleet() {
  return (
    <Guard perm="fleet.view" what="fleet and drivers">
      <FleetView />
    </Guard>
  );
}

function FleetView() {
  const s = useStore();
  const me = useMe()!;
  const now = useNow(60_000);
  const [tab, setTab] = useState<"vehicles" | "drivers">("vehicles");
  const [depotId, setDepotId] = useState(me.depotId ?? "");
  const today = isoDate(now);
  const vehicles = s.vehicles.filter((v) => !depotId || v.depotId === depotId).sort((a, b) => a.fleetNo.localeCompare(b.fleetNo));
  const drivers = s.drivers.filter((d) => !depotId || d.depotId === depotId).sort((a, b) => a.name.localeCompare(b.name));
  const counts = (st: Vehicle["status"]) => vehicles.filter((v) => v.status === st).length;

  return (
    <>
      <PageHeader
        eyebrow="Fleet"
        title="Fleet & drivers"
        description="Vehicle availability, capacity and compliance dates; driver licences, shifts and pre-trip checks."
        actions={
          <Select value={depotId} onChange={(e) => setDepotId(e.target.value)} className="w-48" aria-label="Depot">
            <option value="">All depots</option>
            {s.depots.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {(["Available", "Loading", "On route", "Maintenance", "Off road"] as const).map((st) => (
          <Card key={st} className="flex items-center gap-2 px-3.5 py-2">
            <StatusBadge status={st} />
            <span className="text-[1.05rem] font-extrabold text-ink tabular">{counts(st)}</span>
          </Card>
        ))}
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ value: "vehicles", label: "Vehicles", count: vehicles.length }, { value: "drivers", label: "Drivers", count: drivers.length }]} className="mb-3 w-fit" />
      <Card>
        {tab === "vehicles" ? (
          <Table>
            <thead>
              <tr>
                <Th>Vehicle</Th>
                <Th>Type</Th>
                <Th>Payload</Th>
                <Th>Licence</Th>
                <Th>Cost</Th>
                <Th>Service / MOT</Th>
                <Th>Today</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {vehicles.map((v) => {
                const r = activeRouteFor(s.routes, "vehicleId", v.id, today);
                const svc = daysBetween(today, v.serviceDue);
                return (
                  <tr key={v.id}>
                    <Td>
                      <span className="font-semibold text-ink">{v.fleetNo}</span>
                      <span className="block font-mono text-[0.7rem] text-ink-3">
                        {v.reg} · {s.depots.find((d) => d.id === v.depotId)?.code}
                      </span>
                    </Td>
                    <Td>
                      {v.type}
                      {v.rangeKm && <span className="block text-[0.7rem] text-ink-3">{Math.round(v.rangeKm * 0.621)} mi range</span>}
                    </Td>
                    <Td className="tabular">
                      {v.capacityKg} kg · {v.capacityM3} m³
                    </Td>
                    <Td>{v.licence}</Td>
                    <Td className="tabular text-[0.78rem]">
                      {gbp(v.costPerKm / 0.621371)}/mi · {gbp(v.fixedDaily, 0)}/day
                    </Td>
                    <Td className="text-[0.78rem]">
                      <span className={svc < 7 ? "font-semibold text-amber" : undefined}>{fmtDate(v.serviceDue, { day: "numeric", month: "short" })}</span> · {fmtDate(v.motDue, { day: "numeric", month: "short", year: "2-digit" })}
                    </Td>
                    <Td>
                      {r ? (
                        <Link href={`/console/routes/${r.id}`} className="text-[0.78rem] font-semibold text-brand hover:underline">
                          {r.ref}
                        </Link>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </Td>
                    <Td>
                      {can(me, "fleet.manage") && !["On route", "Loading"].includes(v.status) ? (
                        <Select value={v.status} onChange={(e) => done(attempt(() => s.setVehicleStatus(v.id, e.target.value as Vehicle["status"], "Updated from fleet list")), `${v.fleetNo} is now ${e.target.value.toLowerCase()}`)} className="h-8 w-36 text-[0.78rem]" aria-label={`${v.fleetNo} status`}>
                          {(["Available", "Maintenance", "Off road"] as const).map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </Select>
                      ) : (
                        <StatusBadge status={v.status} />
                      )}
                      {v.notes && <span className="mt-0.5 block max-w-44 truncate text-[0.68rem] text-ink-3">{v.notes}</span>}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Driver</Th>
                <Th>Depot</Th>
                <Th>Licences</Th>
                <Th>Today's shift</Th>
                <Th>Vehicle check</Th>
                <Th>Route</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {drivers.map((d) => {
                const sh = shiftOn(s.shifts, d.id, today) ?? s.shifts.find((x) => x.driverId === d.id && x.date === today);
                const r = activeRouteFor(s.routes, "driverId", d.id, today);
                return (
                  <tr key={d.id}>
                    <Td>
                      <span className="flex items-center gap-2.5">
                        <Avatar name={d.name} hue={d.hue} size={30} />
                        <span className="font-semibold text-ink">{d.name}</span>
                      </span>
                    </Td>
                    <Td>{s.depots.find((x) => x.id === d.depotId)?.code}</Td>
                    <Td>
                      {d.licences.map((l) => (
                        <Badge key={l} tone="slate" className="mr-1">
                          {l}
                        </Badge>
                      ))}
                    </Td>
                    <Td className="tabular">{sh ? `${hhmm(sh.start)}–${hhmm(sh.end)}` : <span className="text-ink-3">Not rostered</span>}</Td>
                    <Td>{sh?.checkedAt ? <Badge tone="mint">Done {fmtTime(sh.checkedAt)}</Badge> : sh ? <Badge tone="amber">Pending</Badge> : "—"}</Td>
                    <Td>
                      {r ? (
                        <Link href={`/console/routes/${r.id}`} className="text-[0.78rem] font-semibold text-brand hover:underline">
                          {r.ref}
                        </Link>
                      ) : (
                        <span className="text-ink-3">—</span>
                      )}
                    </Td>
                    <Td>
                      <StatusBadge status={sh?.status === "Absent" ? "Absent" : d.status} />
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      <p className="mt-3 text-[0.75rem] text-ink-3">The planner only offers a vehicle with a driver who holds the right licence category (B for vans, C1 for 7.5t, C for 18t) and is on shift.</p>
    </>
  );
}
