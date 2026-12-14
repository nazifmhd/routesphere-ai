"use client";

// Booking a single shipment (with a live rate-card quote) and importing a batch file.

import { useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Plus, Trash2, Upload } from "lucide-react";
import { attempt, useStore } from "@/lib/store";
import { geocode, parseBatch, SAMPLE_BATCH_CSV, type ParsedRow } from "@/lib/fixtures";
import { defaultWindow, itemTotals, priceShipment, SERVICE_INFO, validateBooking } from "@/lib/rules";
import { roadKm, TOWNS, ZONE_DEPOT } from "@/lib/geo";
import type { ServiceLevel } from "@/lib/types";
import { clockNow, gbp, hhmm, miles } from "@/lib/util";
import { Badge, Button, Callout, Card, cx, done, Field, Input, Select, Table, Td, Textarea, Th } from "./ui";

const toMin = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return h * 60 + (m || 0);
};

export function BookingForm({ customerId: fixedCustomer, onDone, source }: { customerId?: string; onDone?: (shipmentId: string) => void; source: "Portal" | "Customer service" }) {
  const s = useStore();
  const customers = s.customers.filter((c) => c.status !== "Prospect");
  const [customerId, setCustomerId] = useState(fixedCustomer ?? customers[0]?.id ?? "");
  const [service, setService] = useState<ServiceLevel>("Next day");
  const [win, setWin] = useState(() => defaultWindow("Next day", clockNow()));
  const [r, setR] = useState({ name: "", contact: "", phone: "", email: "", line1: "", town: "", postcode: "", accessNotes: "" });
  const [items, setItems] = useState([{ description: "", qty: 1, weightKg: 5, volumeM3: 0.05, fragile: false }]);
  const [customerRef, setCustomerRef] = useState("");
  const [instructions, setInstructions] = useState("");
  const [tried, setTried] = useState(false);

  const customer = s.customers.find((c) => c.id === customerId);
  const card = s.rateCards.find((c) => c.id === customer?.rateCardId);
  const geo = r.postcode.trim().length >= 5 ? geocode(r.postcode, r.town, r.line1) : null;
  const depot = geo ? s.depots.find((d) => d.code === ZONE_DEPOT[geo.town.zone]) : null;
  const totals = itemTotals(items);
  const quote = card && geo && depot ? priceShipment(card, service, totals.weightKg, roadKm(depot, geo)) : null;
  const errors = validateBooking({ service, window: win, items, recipient: { name: r.name, line1: r.line1, town: r.town, postcode: r.postcode } }, clockNow());
  if (r.postcode.trim().length >= 5 && !geo) errors.unshift(`${r.postcode.toUpperCase()} is outside our delivery area (West Midlands)`);

  const pickService = (v: ServiceLevel) => {
    setService(v);
    setWin(defaultWindow(v, clockNow()));
  };
  const submit = () => {
    setTried(true);
    if (errors.length) return;
    const res = attempt(() => s.createShipment({ customerId, service, window: win, customerRef, instructions, recipient: { ...r, town: r.town || geo?.town.name || "" }, items, source }));
    if (done(res, "Shipment booked")) onDone?.(res.value);
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="space-y-5">
        {!fixedCustomer && (
          <Field label="Customer account" required>
            {(id) => (
              <Select id={id} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} · {c.account}
                    {c.status === "On hold" ? " (on hold)" : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <div>
          <p className="mb-2 text-[0.8rem] font-semibold text-ink-2">Service</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(Object.keys(SERVICE_INFO) as ServiceLevel[]).map((k) => (
              <button key={k} type="button" onClick={() => pickService(k)} className={cx("rounded-xl border px-3 py-2.5 text-left transition", service === k ? "border-brand bg-brand-tint" : "border-line bg-raised hover:border-ink-3/40")}>
                <span className="block text-[0.82rem] font-bold text-ink">{SERVICE_INFO[k].label}</span>
                <span className="block text-[0.7rem] text-ink-3">{SERVICE_INFO[k].desc}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Delivery date">{(id) => <Input id={id} type="date" value={win.date} onChange={(e) => setWin({ ...win, date: e.target.value })} disabled={service === "Same day"} />}</Field>
          <Field label="Window from">{(id) => <Input id={id} type="time" value={hhmm(win.from)} onChange={(e) => setWin({ ...win, from: toMin(e.target.value) })} />}</Field>
          <Field label="Window to">{(id) => <Input id={id} type="time" value={hhmm(win.to)} onChange={(e) => setWin({ ...win, to: toMin(e.target.value) })} />}</Field>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-[0.8rem] font-bold text-ink">Recipient</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Recipient or business" required>{(id) => <Input id={id} value={r.name} onChange={(e) => setR({ ...r, name: e.target.value })} />}</Field>
            <Field label="Contact name">{(id) => <Input id={id} value={r.contact} onChange={(e) => setR({ ...r, contact: e.target.value })} />}</Field>
            <Field label="Phone" hint="Used for delivery-day text updates">{(id) => <Input id={id} value={r.phone} onChange={(e) => setR({ ...r, phone: e.target.value })} />}</Field>
            <Field label="Email">{(id) => <Input id={id} type="email" value={r.email} onChange={(e) => setR({ ...r, email: e.target.value })} />}</Field>
            <Field label="Address" required>{(id) => <Input id={id} value={r.line1} onChange={(e) => setR({ ...r, line1: e.target.value })} placeholder="14 Mere Green Road" />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Town">
                {(id) => (
                  <>
                    <Input id={id} list="rs-towns" value={r.town} onChange={(e) => setR({ ...r, town: e.target.value })} />
                    <datalist id="rs-towns">
                      {TOWNS.map((t) => (
                        <option key={t.name} value={t.name} />
                      ))}
                    </datalist>
                  </>
                )}
              </Field>
              <Field label="Postcode" required>{(id) => <Input id={id} value={r.postcode} onChange={(e) => setR({ ...r, postcode: e.target.value.toUpperCase() })} placeholder="B75 5BL" />}</Field>
            </div>
          </div>
          <Field label="Access notes">{(id) => <Input id={id} value={r.accessNotes} onChange={(e) => setR({ ...r, accessNotes: e.target.value })} placeholder="Gate code, goods door, safe place…" />}</Field>
        </fieldset>

        <fieldset>
          <legend className="text-[0.8rem] font-bold text-ink">Items</legend>
          <div className="mt-2 space-y-2">
            {items.map((it, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_4.5rem_5.5rem_5.5rem_auto] items-end gap-2">
                <Field label={i === 0 ? "Description" : ""}>{(id) => <Input id={id} value={it.description} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} placeholder="Cartons, furniture…" aria-label="Item description" />}</Field>
                <Field label={i === 0 ? "Qty" : ""}>{(id) => <Input id={id} type="number" min={1} value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)))} aria-label="Quantity" />}</Field>
                <Field label={i === 0 ? "Total kg" : ""}>{(id) => <Input id={id} type="number" min={0} step="0.1" value={it.weightKg} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, weightKg: Number(e.target.value) } : x)))} aria-label="Weight in kg" />}</Field>
                <Field label={i === 0 ? "Total m³" : ""}>{(id) => <Input id={id} type="number" min={0} step="0.01" value={it.volumeM3} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, volumeM3: Number(e.target.value) } : x)))} aria-label="Volume in cubic metres" />}</Field>
                <div className="flex h-10 items-center gap-1">
                  <label className="flex items-center gap-1 text-[0.72rem] text-ink-2">
                    <input type="checkbox" checked={it.fragile} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, fragile: e.target.checked } : x)))} /> Fragile
                  </label>
                  {items.length > 1 && (
                    <button type="button" onClick={() => setItems(items.filter((_, j) => j !== i))} className="rounded p-1 text-ink-3 hover:text-rose" aria-label="Remove item">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <Button type="button" size="sm" variant="ghost" className="mt-2" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setItems([...items, { description: "", qty: 1, weightKg: 5, volumeM3: 0.05, fragile: false }])}>
            Add item
          </Button>
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Your reference" hint="Duplicates are blocked">{(id) => <Input id={id} value={customerRef} onChange={(e) => setCustomerRef(e.target.value)} placeholder="PO-1042" />}</Field>
          <Field label="Delivery instructions">{(id) => <Textarea id={id} value={instructions} onChange={(e) => setInstructions(e.target.value)} className="min-h-10" rows={1} />}</Field>
        </div>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start">
        <Card className="p-4">
          <p className="text-[0.8rem] font-bold text-ink">Quote</p>
          {quote && depot && geo ? (
            <dl className="mt-2 space-y-1 text-[0.8rem]">
              {[
                ["Service base", gbp(quote.base)],
                ["Weight", gbp(quote.weight)],
                [`Distance (${miles(roadKm(depot, geo))})`, gbp(quote.distance)],
                ...(quote.discount ? [["Contract discount", `−${gbp(quote.discount)}`]] : []),
                [`Fuel surcharge (${card!.fuelSurchargePct}%)`, gbp(quote.fuel)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="text-ink tabular">{v}</dd>
                </div>
              ))}
              <div className="flex justify-between border-t border-line-2 pt-1.5 font-bold">
                <dt className="text-ink">Total ex VAT</dt>
                <dd className="text-ink tabular">{gbp(quote.total)}</dd>
              </div>
              <p className="pt-1 text-[0.7rem] text-ink-3">
                {card!.name} · from {depot.name} · {totals.weightKg} kg, {totals.volumeM3} m³
              </p>
            </dl>
          ) : (
            <p className="mt-2 text-[0.78rem] text-ink-3">Enter a postcode to see the price from your rate card.</p>
          )}
        </Card>
        {tried && errors.length > 0 && (
          <Callout tone="rose" title="Check the booking">
            <ul className="list-disc pl-4">
              {errors.slice(0, 5).map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Callout>
        )}
        <Button size="lg" className="w-full" onClick={submit}>
          Book shipment
        </Button>
      </aside>
    </div>
  );
}

export function BatchImport({ customerId: fixedCustomer, onDone }: { customerId?: string; onDone?: (ids: string[]) => void }) {
  const s = useStore();
  const [customerId, setCustomerId] = useState(fixedCustomer ?? s.customers.find((c) => c.name === "Brightleaf Home Goods")?.id ?? s.customers[0].id);
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<{ created: string[]; skipped: { line: number; reason: string }[] } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const parsed = useMemo(() => (text.trim() ? parseBatch(text) : null), [text]);
  const valid = parsed?.rows.filter((r) => !r.errors.length) ?? [];

  const load = (t: string, name: string) => {
    setText(t);
    setFileName(name);
    setResult(null);
  };
  const run = () => {
    if (!parsed) return;
    const res = attempt(() => s.importBatch(customerId, parsed.rows, fileName || "pasted.csv"));
    if (done(res, res.ok ? `${res.value.created.length} shipments booked${res.value.skipped.length ? `, ${res.value.skipped.length} skipped` : ""}` : undefined)) {
      setResult(res.value);
      onDone?.(res.value.created);
    }
  };

  return (
    <div className="space-y-4">
      {!fixedCustomer && (
        <Field label="Customer account">
          {(id) => (
            <Select id={id} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              {s.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.account}
                </option>
              ))}
            </Select>
          )}
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
          Choose CSV file
        </Button>
        <Button variant="soft" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => load(SAMPLE_BATCH_CSV, "brightleaf-same-day.csv")}>
          Load sample file
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) load(await f.text(), f.name);
            e.target.value = "";
          }}
        />
      </div>
      {parsed?.headerError && <Callout tone="rose" title="The file can't be read">{parsed.headerError}</Callout>}
      {parsed && !parsed.headerError && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-2 px-4 py-3">
            <p className="text-[0.85rem] font-bold text-ink">
              {fileName || "Pasted rows"} · {parsed.rows.length} rows
            </p>
            <div className="flex items-center gap-2">
              <Badge tone="mint">{valid.length} ready</Badge>
              {parsed.rows.length - valid.length > 0 && <Badge tone="rose">{parsed.rows.length - valid.length} with errors</Badge>}
            </div>
          </div>
          <Table>
            <thead>
              <tr>
                <Th>Line</Th>
                <Th>Reference</Th>
                <Th>Recipient</Th>
                <Th>Town</Th>
                <Th>Service · window</Th>
                <Th>Weight</Th>
                <Th>Check</Th>
              </tr>
            </thead>
            <tbody>
              {parsed.rows.map((row: ParsedRow) => (
                <tr key={row.line}>
                  <Td className="tabular">{row.line}</Td>
                  <Td className="font-semibold text-ink">{row.customerRef}</Td>
                  <Td>{row.recipient}</Td>
                  <Td>
                    {row.town} <span className="text-ink-3">{row.postcode}</span>
                  </Td>
                  <Td>
                    {row.service} · {Number.isFinite(row.windowFrom) ? `${hhmm(row.windowFrom)}–${hhmm(row.windowTo)}` : "—"}
                  </Td>
                  <Td className="tabular">{row.weightKg} kg</Td>
                  <Td>{row.errors.length ? <span className="text-[0.75rem] font-semibold text-rose">{row.errors[0]}</span> : <Badge tone="mint">OK</Badge>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <div className="flex items-center justify-between gap-3 border-t border-line-2 px-4 py-3">
            <p className="text-[0.75rem] text-ink-3">Rows with errors are skipped. Each booking is validated and priced from the account's rate card.</p>
            <Button onClick={run} disabled={!valid.length || Boolean(result)}>
              Import {valid.length} shipment{valid.length === 1 ? "" : "s"}
            </Button>
          </div>
        </Card>
      )}
      {result && (
        <Callout tone="mint" title={`${result.created.length} shipments booked`}>
          {result.skipped.length > 0 ? `Skipped: ${result.skipped.map((x) => `line ${x.line} (${x.reason})`).join("; ")}` : "Every row was accepted. The depot will receive them when they're collected."}
        </Callout>
      )}
      {!parsed && (
        <p className="text-[0.78rem] text-ink-3">
          Columns: customer_ref, recipient, contact, phone, address, town, postcode, service, window_from, window_to, description, qty, weight_kg, volume_m3, instructions.
        </p>
      )}
    </div>
  );
}
