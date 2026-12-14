# RouteSphere AI — Logistics Control Tower

RouteSphere AI is an operations platform for parcel and pallet carriers. It covers booking and batch import, depot operations, dispatch planning, live route monitoring with ETAs, a driver app with proof of delivery, exceptions and disputes, customer tracking, billing and performance analytics. Five AI agents explain, rank and draft. People approve every plan and every change to a route.

The app ships with a complete workspace for **Larkfield Logistics Ltd**, a West Midlands carrier. It has three depots (Birmingham Hub, Coventry, Wolverhampton), a mixed fleet of vans, e-vans and rigids, and shipper customers such as Brightleaf Home Goods. The company, its customers and every person, address and record in it are fictional. Vehicle positions and the traffic feed are simulated on an operations clock. No telematics, mapping, SMS or email providers are connected.

## Quick start

```bash
npm install
npm run build
npm start            # http://localhost:3200
```

`npm run dev` starts a dev server on the same port.

### Environment

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | No | Turns on live AI (Claude Opus 5.5). Without it, the agents answer through the built-in **rules engine**. It uses the same contracts and output guards, so the app works anywhere. |
| `AI_RATE_LIMIT` | No | AI requests per visitor per 10 minutes (default 30). |

For local use, copy `.env.example` to `.env.local`. On Vercel, add the key as a **Sensitive** environment variable. Only the server route `/api/ai` reads it; it is never sent to the browser.

## Accounts

The sign-in page lists the accounts; one click signs you in. You can also type any of the emails below with the password `RouteSphere2026`. Inside the app, **Switch account** (top right) moves between roles.

Every action checks permissions, so hidden buttons are not the only safeguard. Blocked attempts are written to the audit log.

| Account | Role | Lands on |
|---|---|---|
| Nadia Brooks | Logistics administrator | Control tower, settings, audit |
| Claire Whitfield | Transport manager | Control tower |
| Ravi Patel | Dispatcher, Birmingham Hub | Dispatch planning |
| Megan Lloyd | Dispatcher, Coventry | Dispatch planning |
| Dan Morris | Warehouse supervisor, Birmingham Hub | Depot operations |
| Aisha Rahman | Customer service lead | Shipments |
| Marek Nowak, Sam Reid | Drivers, Birmingham Hub | Driver app (`/driver`, mobile) |
| Emma Clarke | Logistics coordinator, Brightleaf Home Goods (customer) | Customer portal (`/portal`) |

Staff emails follow `first.last@larkfieldlogistics.co.uk`. Emma's email is `emma.clarke@brightleaf.example.com`.

## The operations clock

Each workspace starts the working day at **10:15** and then runs in real time. Background routes progress, drivers complete stops and ETAs recalculate every 15 seconds. A workspace left for more than 20 hours starts a fresh day. **Restore starting data** (Guided tour or Settings → System) resets it at any time. Each browser holds its own workspace.

## Guided tour

Open **Guided tour** (bottom right). Each step ticks off from real records, and **Go** switches to the right account and opens the right screen.

1. **Order to doorstep** (main scenario):
   1. Emma uploads ten same-day orders for Brightleaf.
   2. Dan receives them at Birmingham Hub, and they are sorted into lanes.
   3. Ravi compares the planner's options with the Dispatch Planning Agent. One van would miss three windows, so he approves the two-van plan.
   4. An M42 closure is simulated. One route's ETAs slip, and a late-risk exception opens.
   5. The Route Exception Agent explains the cause and ranks verified recovery options. Ravi approves moving the stop in the delayed area to the other van.
   6. Dan scans both manifests in loading order and confirms dispatch. Recipients get their estimated window.
   7. Marek does his vehicle check, arrives and captures a signature and photo.
   8. Emma tracks the delivery with the Customer Tracking Assistant.
2. **Exceptions and safeguards:**
   - Sam records a failed attempt ("No one home"), and Aisha rebooks it for the next day.
   - Aisha reviews a proof-of-delivery dispute against the signature, photo and GPS, and resolves it.
   - The tracking assistant won't confirm another account's parcel.
   - The planner agent refuses to overload a van.
   - Dispatching with unscanned parcels is blocked.
   - Billing is denied to the warehouse supervisor.
3. **Manager's review.** The control tower, the Cost & Performance Analyst, the KPI export, AI governance and the audit trail.

## What's included

| Area | Highlights |
|---|---|
| Control tower | Map-first view of every depot: live routes and vehicles, incidents, at-risk stops, six KPI tiles, the exception queue, depot workload and a live event feed |
| Shipments | List with filters and CSV export. Single booking with a live quote from the rate card. Batch CSV import with row validation. Detail page with stage tracker, timeline (internal or customer view), proof of delivery, address change, rebook, return, cancel and notify |
| Dispatch planning | Shipments waiting at the depot, available vehicles and drivers, and plan options from the planner (grouped by geography and window; capacity, licence and shift checked). Plans can be previewed on the map. Dispatch Planning Agent. Dispatcher approval |
| Routes & ETAs | Route list and map, traffic incidents (simulated feed with presets), and route detail with stop sequence, reordering, loading order, plan history, verified recovery options with before/after preview, and the Route Exception Agent |
| Depot operations | Inbound receiving by customer, sorting lanes, loading manifests in reverse-drop order with scan checks, dispatch confirmation, inter-depot transfers, Warehouse Briefing Agent |
| Fleet & drivers | Vehicles with capacity, service and MOT dates and status. Drivers with licence categories, shifts and pre-trip checks |
| Driver app | Mobile, large buttons: walk-round check, run sheet, navigate, arrive, deliver (signature, or safe place with a photo), failed attempt with reason, report an issue |
| Exceptions | Queue ordered by SLA and severity, owner, notes, failed-delivery rebook/return, dispute review with POD evidence |
| Customer portal | Batch upload or single booking, tracking with estimated windows, the Customer Tracking Assistant, disputes, invoices |
| Public tracking | `/track/CN-xxxxxx`: stage, estimated window, history. Proof of delivery only after the delivery postcode is entered. Never shows the driver's location or phone number |
| Billing | Invoices drafted from delivered consignments at each customer's rate card (fuel surcharge, VAT), issued and marked paid; rate card editing with limits |
| Analytics | The six blueprint KPIs, each compared with the previous week, plus depot comparison, cost breakdown, failure reasons, daily volume, the Cost & Performance Analyst and CSV export |
| Governance | AI agent contracts and run traces, audit log with blocked attempts, role matrix, operations rules and privacy settings |

### KPIs

| KPI | How it's calculated |
|---|---|
| On-time delivery | Deliveries completed inside the booked window ÷ deliveries |
| Cost per shipment | Route cost (fuel and running per km, driver hours, vehicle fixed daily cost) ÷ delivery attempts |
| Vehicle utilisation | Load against the binding constraint (weight or volume) per route |
| Failed delivery rate | Failed attempts ÷ all attempts |
| Exception resolution time | Opened to resolved, average hours |
| ETA accuracy | Deliveries made inside the estimated window last sent to the recipient |

## AI agents

| Agent | Users | What it does | What it never does |
|---|---|---|---|
| Dispatch Planning Agent | Dispatchers, transport manager | Recommends one of the planner's calculated options and explains the trade-offs | Invent a plan, overload a vehicle, ignore a licence or shift limit, create routes without approval |
| Route Exception Agent | Dispatchers | Explains a delay cluster and ranks the verified recovery options (move stops to another van, re-sequence, rebook, send revised ETAs) | Change a route without approval, propose an option the rules engine didn't verify |
| Customer Tracking Assistant | Customers, customer service | Status, estimated window, stops away, proof of delivery, in plain words | Confirm another account's shipment, share the driver's name, phone or location, change or cancel a delivery |
| Warehouse Briefing Agent | Warehouse supervisor | Briefs the depot: which vans to load first, what's waiting to be sorted, damaged goods, transfers | Reorder a manifest or confirm dispatch |
| Cost & Performance Analyst | Transport manager | Explains cost per shipment and service trends by depot | Quote a figure that isn't in the calculated metrics |

Every answer passes through output guards, both live and fallback. The guards remove invented option ids, priorities, citations and shipment references, and withhold phone numbers and coordinates. They label time windows as estimates, force a hand-off for change requests and unsafe plans, and replace answers that quote figures not in the metrics. Every run is logged with a trace id, engine, latency, cost and validation result (AI governance page).

The evaluation suite runs at least 25 cases per agent; see [docs/EVALUATION.md](docs/EVALUATION.md).

## Tests

```bash
npm test            # rules, end-to-end workflow on the service layer, agent evaluation (writes docs/EVALUATION.md)
npm run typecheck
npm run build && npm run test:e2e   # Playwright: full scenario in the browser + every page per role
```

The e2e suite uses Microsoft Edge by default (`PW_CHANNEL=chrome` to change). Set `E2E_BASE_URL` to test a deployed URL. Set `SHOTS_DIR` to save screenshots.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Limits

- Each browser holds its own workspace in local storage. There is no shared server database, so two people do not see each other's changes.
- Maps are a schematic of the West Midlands drawn in SVG, not map tiles. Road travel times come from a simple speed model with simulated traffic.
- Notifications (SMS, email) are recorded in the app but not sent.
- Camera, GPS and signature capture on the driver app are simulated in the browser.
