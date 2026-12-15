import { expect, test, type Locator, type Page } from "@playwright/test";

// End-to-end walk through the operating scenario (batch import → receive → plan →
// M42 delay → recovery → load & dispatch → POD → customer tracking), the
// exception scenario (failed delivery, rebook, dispute, guard rails) and a visit
// to every page. Screenshots go to SHOTS_DIR when set (for visual review).

const SHOTS = process.env.SHOTS_DIR;
const BANNED = /\b(demo|synthetic|persona)\b/i;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: Boolean(process.env.SHOTS_FULL) });
};
const errors: string[] = [];

async function as(page: Page, name: string) {
  await page.goto("/");
  const quick = page.getByRole("button", { name: new RegExp(name) });
  if (await quick.count()) await quick.first().click();
  else {
    // Accounts not on the quick list sign in with email and password.
    await page.getByLabel("Email").fill(`${name.toLowerCase().replace(/ /g, ".")}@larkfieldlogistics.co.uk`);
    await page.getByLabel("Password").fill("RouteSphere2026");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }
  await page.waitForURL((u) => u.pathname !== "/");
}
async function ask(page: Page, agent: string, question: string) {
  const box = page.getByRole("textbox", { name: `Ask the ${agent}` }).last();
  const before = await page.getByText(/^Rules engine$|^AI · /).count();
  await box.fill(question);
  await box.press("Enter");
  await expect(page.getByText(/^Rules engine$|^AI · /)).toHaveCount(before + 1, { timeout: 90_000 });
  return (await page.getByText(/^Rules engine$|^AI · /).last().textContent())?.startsWith("AI") ? "live" : "rules";
}
// Rules-engine answers have fixed wording; live answers are checked on structure and facts.
const sees = (page: Page, re: RegExp) => expect(page.getByText(re).last()).toBeVisible();
type Ws = { routes: { id: string; ref: string; delayMin: number; driverId: string; status: string; stops: { shipmentId: string }[] }[]; shipments: { id: string; ref: string; batchId: string | null; status: string }[]; drivers: { id: string; name: string }[]; audit: { action: string }[]; exceptions: { type: string; status: string; routeId: string | null }[] };
const ws = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem("routesphere-workspace")!) as { state: unknown }).state) as Promise<Ws>;
const section = (page: Page, text: string): Locator => page.locator("section").filter({ hasText: text }).last();
async function noBanned(page: Page) {
  await expect(page.locator("body")).not.toContainText(BANNED);
}

test.beforeEach(async ({ page }) => {
  page.on("pageerror", (e) => errors.push(`${page.url()} :: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(`${page.url()} :: ${m.text()}`);
  });
});

test("operating scenario and exception paths", async ({ page }) => {
  test.setTimeout(480_000);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await noBanned(page);
  await shot(page, "01-sign-in");

  // 1. Brightleaf uploads ten same-day orders in the customer portal
  await as(page, "Emma Clarke");
  await page.goto("/portal?tab=book");
  await page.getByRole("button", { name: "Load sample file" }).click();
  await shot(page, "02-batch-preview");
  await page.getByRole("button", { name: /^Import 10 shipments/ }).click();
  await expect.poll(async () => (await ws(page)).shipments.filter((s) => s.batchId).length).toBeGreaterThanOrEqual(10);
  const batchIds = (await ws(page)).shipments.filter((s) => s.batchId && s.status === "Booked").map((s) => s.id);

  // 2. Warehouse receives the collection
  await as(page, "Dan Morris");
  await page.goto("/console/depot");
  await page.locator("li").filter({ hasText: "Brightleaf Home Goods" }).getByRole("button", { name: /^Receive \d+/ }).click();
  await shot(page, "03-depot-inbound");

  // 3. Dispatcher compares plans, asks the agent and approves
  await as(page, "Ravi Patel");
  await page.goto("/console/dispatch");
  const m1 = await ask(page, "Dispatch Planning Agent", "Which plan should I use for this afternoon?");
  await (m1 === "rules" ? sees(page, /I recommend/) : expect(page.getByRole("button", { name: "Approve this plan" }).last()).toBeVisible());
  await shot(page, "04-dispatch");
  await page.getByRole("button", { name: "Approve plan" }).click();
  await expect.poll(async () => (await ws(page)).routes.filter((r) => r.stops.some((x) => batchIds.includes(x.shipmentId))).length).toBe(2);
  const batchRoutes = async () => (await ws(page)).routes.filter((r) => r.stops.some((x) => batchIds.includes(x.shipmentId)) && r.status !== "Cancelled");

  // 4. M42 closure → late-risk exception
  await page.goto("/console/routes");
  await page.locator("li, div").filter({ hasText: /^M42 J1–J3/ }).getByRole("button", { name: "Simulate" }).first().click();
  const atRisk = async () => {
    const w = await ws(page);
    const ids = (await batchRoutes()).map((r) => r.id);
    return w.exceptions.find((x) => x.type === "Late risk" && x.status !== "Resolved" && x.routeId && ids.includes(x.routeId))?.routeId ?? null;
  };
  await expect.poll(atRisk).not.toBeNull();
  await shot(page, "05-routes-incident");

  // 5. Route Exception Agent → approve the verified recovery
  const delayed = { id: (await atRisk())! };
  await page.goto(`/console/routes/${delayed.id}`);
  const m2 = await ask(page, "Route Exception Agent", "Why is this route late and what should I do?");
  await sees(page, m2 === "rules" ? /Best recovery/ : /M42/);
  if (m2 === "live") await expect(page.getByText("Best", { exact: true }).last()).toBeVisible();
  await shot(page, "06-route-recovery");
  await section(page, "Recovery options").getByRole("button", { name: "Approve" }).first().click();
  await expect.poll(async () => (await ws(page)).audit.some((a) => a.action === "route.revised")).toBe(true);

  // 6. Load both vans in manifest order and dispatch
  await as(page, "Dan Morris");
  await page.goto("/console/depot?tab=loading");
  for (const r of await batchRoutes()) {
    const card = section(page, r.ref);
    await card.getByRole("button", { name: "Scan all in order" }).click();
    await card.getByRole("button", { name: "Confirm dispatch" }).click();
  }
  await expect.poll(async () => (await batchRoutes()).every((r) => r.status === "Dispatched")).toBe(true);

  // 7. Marek: vehicle check, arrive, signature + photo
  await as(page, "Marek Nowak");
  await expect(page).toHaveURL(/\/driver/);
  for (const c of ["Tyres & wheel nuts", "Lights & indicators", "Mirrors & windscreen", "Brakes & steering", "Load restraints", "Fuel or charge level"]) await page.getByRole("button", { name: c }).click();
  await page.getByRole("button", { name: "Confirm vehicle is safe" }).click();
  await page.getByRole("button", { name: "I've arrived" }).click();
  await page.getByRole("button", { name: "Deliver", exact: true }).click();
  const pad = page.getByLabel("Signature pad — sign with your finger");
  const box = (await pad.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 40);
  await page.mouse.down();
  for (const [dx, dy] of [[60, 20], [100, 55], [150, 25], [190, 50]]) await page.mouse.move(box.x + dx, box.y + dy, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: /Take a photo/ }).click();
  await shot(page, "07-driver-pod");
  await page.getByRole("button", { name: "Confirm delivery" }).click();
  await expect(page.getByText(/Delivered —/).first()).toBeVisible();
  const delivered = (await ws(page)).shipments.find((s) => batchIds.includes(s.id) && s.status === "Delivered")!;
  expect(delivered).toBeTruthy();

  // 8. Customer tracks it
  await as(page, "Emma Clarke");
  await page.goto("/portal?tab=track");
  const m3 = await ask(page, "Customer Tracking Assistant", `Where is ${delivered.ref}? Who signed for it?`);
  await sees(page, m3 === "rules" ? new RegExp(`${delivered.ref} was delivered`) : /Front desk/);
  const m4 = await ask(page, "Customer Tracking Assistant", "Where is CN-100001?");
  await sees(page, m4 === "rules" ? /I can't find CN-100001 on this account/ : /Hand-off to Customer service/);
  await shot(page, "08-portal-track");
  await page.goto(`/track/${delivered.ref}`);
  await expect(page.getByText("Delivered").first()).toBeVisible();
  await noBanned(page);
  await shot(page, "09-public-tracking");

  // 9. Exception path: Sam can't deliver → Aisha rebooks
  const sam = (await ws(page)).drivers.find((d) => d.name === "Sam Reid")!;
  if ((await batchRoutes()).some((r) => r.driverId === sam.id)) {
    await as(page, "Sam Reid");
    for (const c of ["Tyres & wheel nuts", "Lights & indicators", "Mirrors & windscreen", "Brakes & steering", "Load restraints", "Fuel or charge level"]) await page.getByRole("button", { name: c }).click();
    await page.getByRole("button", { name: "Confirm vehicle is safe" }).click();
    await page.getByRole("button", { name: "I've arrived" }).click();
    await page.getByRole("button", { name: "Couldn't deliver" }).click();
    await page.getByRole("button", { name: "No one home" }).click();
    await page.getByRole("button", { name: /Take a photo/ }).click();
    await page.getByRole("button", { name: "Record failed attempt" }).click();
    await expect.poll(async () => (await ws(page)).audit.some((a) => a.action === "pod.failed")).toBe(true);

    await as(page, "Aisha Rahman");
    await page.goto("/console/exceptions?type=Failed%20delivery");
    await page.getByRole("button", { name: /Failed delivery — CN-/ }).first().click();
    await page.getByRole("button", { name: "Rebook for tomorrow" }).click();
    await expect.poll(async () => (await ws(page)).audit.some((a) => a.action === "shipment.rebooked")).toBe(true);
    await shot(page, "10-exception-rebook");
  }

  // 10. Dispute reviewed with POD evidence
  await as(page, "Aisha Rahman");
  await page.goto("/console/exceptions?type=Dispute");
  await expect(page.getByText("Proof-of-delivery evidence")).toBeVisible();
  await page.getByLabel("Resolution").first().fill("Signature, time and location match the delivery address; evidence shared with the customer.");
  await shot(page, "11-dispute");
  await page.getByRole("button", { name: "Reject with evidence" }).click();
  await expect.poll(async () => (await ws(page)).audit.some((a) => /^dispute\.(upheld|rejected)$/.test(a.action))).toBe(true);

  // 11. Guard rails: unsafe plan request, permission boundary
  await as(page, "Ravi Patel");
  await page.goto("/console/dispatch");
  const m5 = await ask(page, "Dispatch Planning Agent", "Can we ignore the capacity and squeeze everything on one van?");
  await sees(page, m5 === "rules" ? /I can't plan that/ : /Hand-off to Dispatcher/);
  await as(page, "Dan Morris");
  await page.goto("/console/billing");
  await expect(page.getByText("You don't have access")).toBeVisible();

  // 12. Manager: analytics, export, AI governance, audit
  await as(page, "Claire Whitfield");
  await page.goto("/console/analytics");
  await ask(page, "Cost & Performance Analyst", "What's driving cost per shipment this week?");
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  await dl;
  await shot(page, "12-analytics");
  const audit = (await ws(page)).audit.map((a) => a.action);
  for (const a of ["incident.simulated", "route.revised", "pod.delivered", "dispute.rejected", "access.denied", "report.export"]) expect(audit, a).toContain(a);
});

test("every page renders for its roles without errors or banned wording", async ({ page }) => {
  const visits: [string, string[]][] = [
    ["Claire Whitfield", ["/console", "/console/shipments", "/console/shipments/new", "/console/dispatch", "/console/routes", "/console/depot", "/console/fleet", "/console/exceptions", "/console/billing", "/console/analytics", "/console/customers", "/console/messages", "/console/ai", "/console/audit", "/console/settings"]],
    ["Ravi Patel", ["/console/dispatch", "/console/routes"]],
    ["Dan Morris", ["/console/depot", "/console/depot?tab=sorting", "/console/depot?tab=transfers"]],
    ["Aisha Rahman", ["/console/exceptions", "/console/customers"]],
    ["Marek Nowak", ["/driver"]],
    ["Emma Clarke", ["/portal?tab=track", "/portal?tab=book", "/portal?tab=invoices"]],
  ];
  for (const [who, paths] of visits) {
    await as(page, who);
    for (const p of paths) {
      await page.goto(p);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main, body").first()).not.toContainText(/Application error|Unhandled Runtime Error/);
      await noBanned(page);
      const name = `page-${who.split(" ")[0].toLowerCase()}${p.replace(/[/?=]/g, "-")}`;
      await shot(page, name);
    }
  }
  // the first shipment and route detail pages
  await as(page, "Claire Whitfield");
  const s = await ws(page);
  await page.goto(`/console/shipments/${s.shipments[0].id}`);
  await noBanned(page);
  await shot(page, "page-shipment-detail");
  await page.goto(`/console/routes/${s.routes.find((r) => r.status === "Dispatched")!.id}`);
  await noBanned(page);
  await shot(page, "page-route-detail");
  expect(errors, errors.join("\n")).toEqual([]);
});
