# Architecture

```
Browser (one workspace per browser)                   Server (Vercel)
┌───────────────────────────────────────────────┐    ┌──────────────────────────────┐
│ Next.js App Router pages                      │    │ POST /api/ai                 │
│  /             sign-in                        │    │  • zod body validation       │
│  /console/*    operations console (RBAC nav   │    │  • per-IP rate limit         │
│                + route guard)                 │    │  • Claude Opus 5.5 via SDK   │
│  /driver       driver app (mobile, PWA)       │    │    structured output (zod)   │
│  /portal       customer portal                │    │    server-side fallbacks     │
│  /track/[ref]  public tracking                │    │  • rules-engine fallback     │
│                                               │    │ GET /api/ai → {live, model}  │
│ Store actions = the API layer                 │    │ GET /api/health              │
│  • authorize(permission) on every call        │    └──────────────────────────────┘
│  • deterministic rules (src/lib/rules.ts)     │               ▲
│  • audit event per change + blocked attempts  │               │ question + permitted
│  • operations clock: tick() every 15 s        │───────────────┘ sources + rule-computed
│  • persisted to localStorage (zustand)        │                 context
│                                               │
│ AI client: builds per-agent context,          │
│  records run + trace, enforces contract       │
└───────────────────────────────────────────────┘
```

## Layers

| Layer | Files | Responsibility |
|---|---|---|
| Domain model | `src/lib/types.ts` | Entities with `id`, `workspaceId`, `createdAt`, `updatedAt`, `deletedAt`. See the list below. |
| Network & geography | `src/lib/geo.ts`, `src/lib/fixtures.ts` | West Midlands towns, zones and roads; distance and a speed model for road travel; postcode geocoding for booked addresses; the sample batch file |
| Seed | `src/lib/seed.ts` | Deterministic dataset (`SEED = 20261216`): 3 depots, the fleet, drivers and shifts, customers and rate cards, a week of history plus today's routes, exceptions, invoices and daily stats. All times are relative to the operations clock. |
| Rules | `src/lib/rules.ts` | See the list below. |
| Permissions | `src/lib/rbac.ts` | Permission matrix for 7 roles; landing page per role; `PermissionError` |
| Store / API | `src/lib/store.ts` | Every mutation runs authorize → rules → write → tracking event → audit → simulated notification. Blocked permissions log `access.denied`; rule blocks log `rule.blocked`. `tick()` advances background routes on the operations clock. |
| Metrics | `src/lib/metrics.ts` | The six blueprint KPIs for any date range, live control-tower numbers, cost breakdown, depot comparison |
| AI contracts | `src/lib/ai/agents.ts` | Each agent's purpose, permitted data, tools, never-list, failure behaviour, hand-off and approval; Zod schemas; system prompts |
| AI runtime | `src/lib/ai/client.ts`, `src/lib/ai/shared.ts`, `src/app/api/ai/route.ts` | Context building, the rules-engine answerer, output guards (`toOutput`), trace recording |
| UI | `src/components/*`, `src/app/*` | Design system (dark console, light customer pages), SVG charts, the schematic route map, console shell, booking, POD components, assistant, guided tour |

The domain model covers:

- users, depots, delivery locations (address book), customers and rate cards
- shipments with items, booked windows, lanes and attempts
- vehicles, drivers and shifts with pre-trip checks
- routes with stops, planned and current ETAs, loading scans and plan revisions
- tracking events (internal and customer-visible) and proofs of delivery with disputes
- exceptions with severity, SLA, owner and notes; traffic incidents
- transfers between depots, invoices, notifications
- audit events, AI runs and daily statistics

The rules module covers:

- **Booking:** validation (postcode, items, weight limit, window length, operating hours, same-day cut-off, booking horizon) and pricing from the rate card (base by service, weight over the included kg, distance bands, discount, fuel surcharge).
- **Lifecycle:** allowed shipment status transitions and the customer-facing stage for each status.
- **Fleet:** licence categories per vehicle type, shifts, utilisation on the binding constraint (weight or volume), route cost (per-km running, driver hours, fixed daily cost).
- **Scheduling:** drive times from the speed model plus any delay in an incident zone, waiting for window starts, service time by weight, lateness per stop, and the communicated ETA window (rounded, always labelled as an estimate).
- **Dispatch planning (`planDispatch`):** shipments eligible at a depot for a date and available vehicle/driver pairs (status, licence, shift, not already on a route). It builds options by sweeping stops by bearing into 1…n groups, sequences each group by cost (distance, lateness, waiting), and checks capacity, finish time against the shift, and late stops. The recommended option has the fewest late stops, then the fewest vehicles, then the lowest cost.
- **Recovery (`recoveryOptions`):** for a delayed route, it re-schedules from the vehicle's position and offers verified options: move the stops in the delayed area (or the at-risk stops) to another route from the same depot that hasn't left; re-sequence; rebook the late stops; or keep the plan and send revised ETAs. Each option carries late stops, finish time and distance before and after. If a fresh estimate shows nothing late, there is nothing to recover.
- **Proof of delivery:** signature and recipient name, or a safe place with a photo; a reason for a failed attempt; a maximum of two attempts; disputes within the dispute window.
- **Exceptions:** severity by type, SLA due time and overdue state.
- **Warehouse:** sorting lanes by service and zone, loading order (reverse of drop order), and the prioritised work list for the Warehouse Briefing Agent.
- **Billing:** invoices from delivered, uninvoiced consignments, with fuel surcharge and VAT; overdue detection.

## Blueprint scenario → implementation

| Step | Where |
|---|---|
| Shipments are created | The portal's Book tab or `/console/shipments/new`. `BatchImport` parses and validates the CSV, then calls `importBatch`. `BookingForm` uses `validateBooking` and `priceShipment`, then `createShipment`. |
| Depot receives them | `/console/depot` Inbound → `receiveShipments` (or a single `scanInbound`). Each parcel gets a sorting lane. |
| Plan across vehicles | `/console/dispatch`. `planDispatch` computes the options, the map previews them, and the Dispatch Planning Agent recommends one. `approvePlan` creates the routes with planned ETAs. |
| Route delay | `/console/routes` → `simulateIncident(preset)`. ETAs on routes through the zone recalculate and late-risk exceptions open with an SLA. |
| Revised dispatch accepted | Route detail. `recoveryOptions` lists verified options (preview on the map). The Route Exception Agent explains the cause and ranks them. `applyRecovery` writes a new plan revision, closes the late-risk exception and notifies recipients. |
| Load and dispatch | `/console/depot?tab=loading`. `scanLoad` or `loadAll` follows the manifest order. `confirmDispatch` is blocked until every parcel is scanned, then sends each recipient their estimated window. |
| Proof of delivery | `/driver`: `vehicleCheck` → `arriveAtStop` → `recordPod` (validated by `validatePod`). A failed attempt opens a failed-delivery exception. |
| Customer tracking | `/portal?tab=track` with the Customer Tracking Assistant, and the public `/track/[ref]` page |
| Alternates | Failed delivery → `rebookShipment` or `returnToSender` from the exception queue. POD dispute → `raiseDispute` (customer) → `resolveDispute` (customer service). |
| Clean reset | `reset()` reseeds the workspace and restarts the operations clock at 10:15. |

## AI request lifecycle

1. The UI calls `runAgent(agent, question, opts)`.
2. `buildRequest` collects only what that agent may see:
   - **dispatch:** the planner's options, resources and blockers for one depot and date
   - **exception:** one route, its at-risk stops, active incidents and the verified recovery options
   - **tracking:** the shipments the viewer may see (a customer sees only their own account) and one focus shipment, with customer-visible events only
   - **warehouse:** one depot's computed priorities, counts and routes loading
   - **cost:** KPIs for the last seven days and the week before, the cost breakdown and the depot comparison
3. `/api/ai` validates the body and checks the rate limit. It then calls Claude with a cached system prompt and a Zod output format, with server-side fallbacks enabled.
4. The route falls back to the rules-engine answerer if no key is set, the request is refused or times out, the output fails to parse, or a network error occurs.
5. `toOutput` enforces each contract, and any change marks the run as `repaired`:
   - **dispatch:** keeps only a calculated option, and forces a hand-off with no plan for capacity, licence or working-time requests
   - **exception:** keeps up to three verified options, de-duplicated, and inserts the best-ranked option if none survive
   - **tracking:** replaces answers that mention another account's reference, withholds phone numbers and coordinates, labels time windows as estimates, and forces a hand-off for change, cancellation or claim requests
   - **warehouse:** keeps only computed priorities, at most five
   - **all:** removes citations to unknown sources; cost, dispatch and exception answers that quote a £ or % figure not in the context are replaced with the rules-engine answer
6. The run is stored with its trace, tokens, cost and kind (*suggestion*, *hand-off* or *awaiting approval*).
7. Approving a plan or recovery calls the same permission-checked store action as the manual button, and the audit entry links the AI run.

## Safety and privacy

- **People decide.** Plans, route changes, rebookings, dispute outcomes and invoices are always made by people. AI recommendations take effect only after approval.
- **Hard rules stay hard.** Vehicle capacity, licence categories, shift limits, the vehicle check before the first stop, scanning every parcel before dispatch, and POD evidence are enforced in the store. No prompt can relax them.
- **Least privilege.**
  - Customers see only their own shipments, invoices and tracking.
  - Drivers see only their own route.
  - Warehouse staff can't see billing.
  - The public tracking page shows proof of delivery only after the delivery postcode is entered.
- **Driver privacy.** Customer tracking never shows the driver's location, name or phone number (a setting can enable live position). Location history retention is configurable.
- **Honest estimates.** ETAs are labelled as estimates everywhere. Positions and traffic are marked as simulated on the map.
- **Simulated integrations.** SMS and email are recorded in the notifications log; nothing is sent externally.
- **Security headers.** The app sets a strict CSP (`connect-src 'self'`), `frame-ancestors 'none'` and `noindex`.

## Production path

- **API.** Replace the browser store with API endpoints, keeping the action signatures:
  - auth
  - CRUD
  - workflow commands (receive, plan, approve, dispatch, POD, recover)
  - AI run and feedback
  - admin audit
  - workspace restore
  - health
- **Data and identity.** Use Postgres (with PostGIS for locations) with row-level security on `workspaceId` and customer scoping. Use SSO for staff and device sign-in for drivers.
- **Integrations.**
  - telematics for vehicle positions, replacing the simulated clock
  - a traffic and routing provider for drive times, behind the existing `schedule` interface
  - map tiles for the console
  - SMS and email providers for recipient notifications
  - handheld scanners at the depot
  - the finance system for invoices
- **Optimisation.** For larger fleets, swap the sweep-and-sequence planner for a VRP solver. The agents choose among its options in the same way.
- **Retention.** Scheduled deletion of location history and POD images according to the configured retention.
