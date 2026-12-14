"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Activity, BarChart3, Bot, Building2, ChevronDown, FileClock, LogOut, Menu, MessageSquare, Package, Radar, Receipt, Route as RouteIcon, Search, Settings, Siren, Sparkles, TriangleAlert, Truck, UserRound, Warehouse, Waypoints, X } from "lucide-react";
import { useMe, useStore } from "@/lib/store";
import { can, ROLE_HOME, ROLE_LABEL, type Permission } from "@/lib/rbac";
import { AGENTS } from "@/lib/ai/agents";
import { fmtTime, isoDate, relTime } from "@/lib/util";
import type { RouteSphereState, User } from "@/lib/types";
import { Avatar, Badge, cx, Drawer, EmptyState, Kbd, PermissionDenied, StatusBadge, toast, useNow } from "./ui";
import { LogoMark } from "./providers";
import { AiStatusBadge } from "./assistant";

interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: typeof Radar;
  perm: Permission;
  badge?: (s: RouteSphereState, me: User, today: string) => number;
}
const NAV: NavItem[] = [
  { href: "/console", label: "Control tower", short: "Tower", icon: Radar, perm: "tower.view" },
  { href: "/console/shipments", label: "Shipments", short: "Orders", icon: Package, perm: "shipments.view" },
  { href: "/console/dispatch", label: "Dispatch planning", short: "Dispatch", icon: Waypoints, perm: "dispatch.plan", badge: (s, me, today) => s.shipments.filter((x) => (x.status === "Received" || x.status === "Sorted") && !x.routeId && (!me.depotId || x.depotId === me.depotId) && x.window.date === today).length },
  { href: "/console/routes", label: "Routes & ETAs", short: "Routes", icon: RouteIcon, perm: "routes.view" },
  { href: "/console/depot", label: "Depot operations", short: "Depot", icon: Warehouse, perm: "depot.operate" },
  { href: "/console/fleet", label: "Fleet & drivers", short: "Fleet", icon: Truck, perm: "fleet.view" },
  { href: "/console/exceptions", label: "Exceptions", short: "Issues", icon: TriangleAlert, perm: "exceptions.view", badge: (s) => s.exceptions.filter((x) => x.status !== "Resolved").length },
  { href: "/console/billing", label: "Billing", short: "Billing", icon: Receipt, perm: "billing.view" },
  { href: "/console/analytics", label: "Performance", short: "KPIs", icon: BarChart3, perm: "analytics.view" },
  { href: "/console/customers", label: "Customers", short: "Accounts", icon: Building2, perm: "customers.view" },
];
const MORE: NavItem[] = [
  { href: "/console/messages", label: "Notifications", short: "Messages", icon: MessageSquare, perm: "notifications.view" },
  { href: "/console/ai", label: "AI agents", short: "AI", icon: Bot, perm: "ai.runs.view" },
  { href: "/console/audit", label: "Audit log", short: "Audit", icon: FileClock, perm: "audit.view" },
  { href: "/console/settings", label: "Settings", short: "Settings", icon: Settings, perm: "settings.manage" },
];

const isActive = (pathname: string, href: string) => (href === "/console" ? pathname === "/console" : pathname.startsWith(href));

export function ConsoleShell({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const [mobileNav, setMobileNav] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [search, setSearch] = useState(false);

  useEffect(() => {
    if (!me) router.replace("/");
    else if (me.role === "driver" || me.role === "customer") router.replace(ROLE_HOME[me.role]);
  }, [me, router]);
  useEffect(() => setMobileNav(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch(true);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  if (!me || me.role === "driver" || me.role === "customer") return null;

  return (
    <div className="min-h-dvh lg:pl-[76px]">
      <Rail />
      <TopBar onMenu={() => setMobileNav(true)} onAi={() => setAiOpen(true)} onSearch={() => setSearch(true)} />
      {mobileNav && <MobileNav onClose={() => setMobileNav(false)} />}
      <main className="canvas-wash min-w-0 px-4 pt-5 pb-24 sm:px-6 lg:px-7">{children}</main>
      <AiActivityDrawer open={aiOpen} onClose={() => setAiOpen(false)} />
      <QuickSearch open={search} onClose={() => setSearch(false)} />
    </div>
  );
}

function useNav() {
  const me = useMe()!;
  const state = useStore();
  const today = isoDate(useNow(60_000));
  return { items: NAV.filter((i) => can(me, i.perm)).map((i) => ({ ...i, n: i.badge?.(state, me, today) ?? 0 })), more: MORE.filter((i) => can(me, i.perm)) };
}

function Rail() {
  const pathname = usePathname();
  const { items, more } = useNav();
  return (
    <aside className="fixed inset-y-0 left-0 z-50 hidden w-[76px] flex-col items-center border-r border-line bg-nav py-3 lg:flex" aria-label="Main">
      <Link href="/console" aria-label="Home" className="mb-3">
        <LogoMark size={36} />
      </Link>
      <nav className="nav-scroll flex w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-2">
        {items.map((i) => (
          <RailLink key={i.href} item={i} n={i.n} active={isActive(pathname, i.href)} />
        ))}
        {more.length > 0 && <div className="my-2 h-px w-8 bg-line" />}
        {more.map((i) => (
          <RailLink key={i.href} item={i} n={0} active={isActive(pathname, i.href)} />
        ))}
      </nav>
    </aside>
  );
}

function RailLink({ item, n, active }: { item: NavItem; n: number; active: boolean }) {
  return (
    <Link href={item.href} title={item.label} aria-label={item.label} aria-current={active ? "page" : undefined} className={cx("group relative flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 transition", active ? "bg-brand-soft text-brand" : "text-ink-3 hover:bg-white/5 hover:text-ink")}>
      {active && <span className="absolute top-2 bottom-2 -left-2 w-[3px] rounded-r bg-brand" />}
      <item.icon className="h-[1.15rem] w-[1.15rem]" />
      <span className="text-[0.6rem] leading-none font-semibold">{item.short}</span>
      {n > 0 && <span className="absolute top-1 right-2 min-w-4 rounded-full bg-accent px-1 text-center text-[0.58rem] leading-4 font-bold text-accent-ink tabular">{n > 99 ? "99+" : n}</span>}
    </Link>
  );
}

function TopBar({ onMenu, onAi, onSearch }: { onMenu: () => void; onAi: () => void; onSearch: () => void }) {
  const pathname = usePathname();
  const pending = useStore((s) => s.aiRuns.filter((r) => r.approval === "pending").length);
  const incidents = useStore((s) => s.incidents).filter((i) => i.active);
  const now = useNow();
  const title = [...NAV, ...MORE].filter((i) => isActive(pathname, i.href)).sort((a, b) => b.href.length - a.href.length)[0]?.label ?? "Operations";
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/85 backdrop-blur-md">
      <div className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:px-7">
        <button className="rounded-lg p-2 text-ink-2 hover:bg-white/5 lg:hidden" onClick={onMenu} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <Link href="/console" className="flex items-center gap-2 lg:hidden" aria-label="Home">
          <LogoMark size={28} />
        </Link>
        <div className="hidden min-w-0 items-center gap-2 sm:flex">
          <span className="font-display text-[0.95rem] font-extrabold text-ink">
            RouteSphere<span className="text-brand"> AI</span>
          </span>
          <span className="text-ink-3">/</span>
          <span className="truncate text-[0.85rem] font-semibold text-ink-2">{title}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div className="hidden items-center gap-2 rounded-lg border border-line bg-card px-2.5 py-1 md:flex" title="Operations time">
            <span className="dot-live h-1.5 w-1.5 rounded-full bg-mint" />
            <span className="text-[0.75rem] font-semibold text-ink tabular">{fmtTime(now)}</span>
            <span className="text-[0.7rem] text-ink-3">{now.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })}</span>
          </div>
          {incidents.length > 0 && (
            <Link href="/console/routes" className="hidden items-center gap-1.5 rounded-lg bg-accent-soft px-2.5 py-1 text-[0.75rem] font-semibold text-accent ring-1 ring-accent/25 sm:inline-flex" title={incidents.map((i) => i.title).join("\n")}>
              <Siren className="h-3.5 w-3.5" /> {incidents.length} incident{incidents.length === 1 ? "" : "s"}
            </Link>
          )}
          <button onClick={onSearch} className="hidden h-8 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-[0.78rem] text-ink-3 transition hover:text-ink md:flex" aria-label="Search">
            <Search className="h-3.5 w-3.5" /> Search
            <span className="rounded bg-white/5 px-1 text-[0.65rem] font-semibold">Ctrl K</span>
          </button>
          <button onClick={onSearch} className="rounded-lg p-2 text-ink-2 hover:bg-white/5 md:hidden" aria-label="Search">
            <Search className="h-4 w-4" />
          </button>
          <div className="hidden 2xl:block">
            <AiStatusBadge />
          </div>
          <button onClick={onAi} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-[0.78rem] font-semibold text-ink-2 hover:text-ink">
            <Activity className="h-3.5 w-3.5 text-brand" />
            <span className="hidden sm:inline">AI activity</span>
            {pending > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink tabular">{pending}</span>}
          </button>
          <AccountSwitcher />
        </div>
      </div>
    </header>
  );
}

function MobileNav({ onClose }: { onClose: () => void }) {
  const { items, more } = useNav();
  const pathname = usePathname();
  return (
    <div className="fixed inset-0 z-[70] lg:hidden">
      <div className="animate-fade absolute inset-0 bg-black/60" onClick={onClose} />
      <aside className="animate-rise absolute inset-y-0 left-0 flex w-[17rem] flex-col border-r border-line bg-nav p-3 shadow-pop">
        <div className="flex items-center justify-between px-2 py-2">
          <span className="font-display font-extrabold text-ink">Menu</span>
          <button className="rounded-lg p-1.5 text-ink-3 hover:bg-white/5" onClick={onClose} aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="scroll-thin mt-2 space-y-0.5 overflow-y-auto">
          {[...items, ...more.map((m) => ({ ...m, n: 0 }))].map((i) => (
            <Link key={i.href} href={i.href} className={cx("flex items-center gap-2.5 rounded-lg px-3 py-2 text-[0.85rem] font-semibold", isActive(pathname, i.href) ? "bg-brand-soft text-brand" : "text-ink-2")}>
              <i.icon className="h-4 w-4" /> <span className="flex-1">{i.label}</span>
              {i.n > 0 && <span className="rounded-full bg-accent px-1.5 text-[0.65rem] font-bold text-accent-ink">{i.n}</span>}
            </Link>
          ))}
        </nav>
      </aside>
    </div>
  );
}

/* ───────── Search ───────── */

function QuickSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const s = useStore();
  const me = useMe();
  const router = useRouter();
  useEffect(() => {
    if (open) setQ("");
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (t.length < 2 || !me) return [];
    const stopOf = (id: string) => s.stops.find((y) => y.id === id);
    const ships = can(me, "shipments.view")
      ? s.shipments
          .filter((x) => !x.deletedAt)
          .filter((x) => {
            const st = stopOf(x.stopId);
            return `${x.ref} ${x.customerRef} ${st?.name} ${st?.address.postcode} ${st?.address.town} ${s.customers.find((c) => c.id === x.customerId)?.name}`.toLowerCase().includes(t);
          })
          .slice(0, 6)
          .map((x) => ({ id: x.id, kind: "Shipment", title: x.ref, sub: `${x.customerRef} · ${stopOf(x.stopId)?.name} · ${stopOf(x.stopId)?.address.town}`, href: `/console/shipments/${x.id}`, status: x.status as string }))
      : [];
    const routes = can(me, "routes.view")
      ? s.routes
          .filter((r) => `${r.ref} ${s.vehicles.find((v) => v.id === r.vehicleId)?.fleetNo} ${s.drivers.find((d) => d.id === r.driverId)?.name}`.toLowerCase().includes(t))
          .slice(0, 4)
          .map((r) => ({ id: r.id, kind: "Route", title: r.ref, sub: `${s.vehicles.find((v) => v.id === r.vehicleId)?.fleetNo} · ${s.drivers.find((d) => d.id === r.driverId)?.name} · ${r.date}`, href: `/console/routes/${r.id}`, status: r.status as string }))
      : [];
    const customers = can(me, "customers.view")
      ? s.customers
          .filter((c) => `${c.name} ${c.account}`.toLowerCase().includes(t))
          .slice(0, 3)
          .map((c) => ({ id: c.id, kind: "Customer", title: c.name, sub: `${c.account} · ${c.sector}`, href: `/console/customers?c=${c.id}`, status: c.status as string }))
      : [];
    return [...ships, ...routes, ...customers];
  }, [q, s, me]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-start justify-center p-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="animate-fade absolute inset-0 bg-black/60" onClick={onClose} />
      <div className="animate-rise relative w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-card shadow-pop">
        <div className="flex items-center gap-2 border-b border-line-2 px-4">
          <Search className="h-4 w-4 text-ink-3" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search references, postcodes, routes, vehicles or customers…" className="h-13 flex-1 bg-transparent py-4 text-[0.95rem] text-ink outline-none placeholder:text-ink-3" />
          <Kbd>Esc</Kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {q.trim().length >= 2 && results.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">No matches</li>}
          {results.map((r) => (
            <li key={r.kind + r.id}>
              <button
                onClick={() => {
                  router.push(r.href);
                  onClose();
                }}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition hover:bg-paper-2"
              >
                <span className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-brand-soft text-brand">{r.kind === "Shipment" ? <Package className="h-4 w-4" /> : r.kind === "Route" ? <RouteIcon className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{r.title}</span>
                  <span className="block truncate text-[0.75rem] text-ink-3">{r.sub}</span>
                </span>
                <StatusBadge status={r.status} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/* ───────── Account switcher ───────── */

export function AccountSwitcher({ light }: { light?: boolean }) {
  const me = useMe();
  const users = useStore((s) => s.users);
  const signIn = useStore((s) => s.signIn);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const groups = useMemo(
    () => [
      { label: "Operations", users: users.filter((u) => ["admin", "manager", "dispatcher", "warehouse", "cs"].includes(u.role)) },
      { label: "Driver app", users: users.filter((u) => u.role === "driver") },
      { label: "Customer portal", users: users.filter((u) => u.role === "customer") },
    ],
    [users],
  );
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={cx("flex items-center gap-2 rounded-lg py-1 pr-2 pl-1 transition", light ? "border border-line bg-card shadow-card hover:border-ink-3/30" : "hover:bg-white/5")} aria-expanded={open} aria-haspopup="menu">
        {me ? <Avatar name={me.name} hue={me.hue} size={28} /> : <UserRound className="h-7 w-7 p-1 text-ink-3" />}
        <span className="hidden max-w-36 truncate text-[0.8rem] font-semibold text-ink md:inline">{me?.name ?? "Guest"}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div role="menu" className="animate-rise absolute top-11 right-0 z-50 w-80 rounded-2xl border border-line bg-card p-2 text-ink shadow-pop">
            <p className="px-2.5 pt-1.5 pb-2 text-[0.7rem] font-semibold text-ink-3">Switch account</p>
            <div className="scroll-thin max-h-[62vh] overflow-y-auto">
              {groups.map((g) => (
                <div key={g.label} className="mb-1">
                  <p className="px-2.5 py-1 text-[0.62rem] font-bold tracking-[0.12em] text-ink-3 uppercase">{g.label}</p>
                  {g.users.map((u) => (
                    <button
                      key={u.id}
                      role="menuitem"
                      onClick={() => {
                        signIn(u.id);
                        setOpen(false);
                        router.push(ROLE_HOME[u.role]);
                        toast.info(`Signed in as ${u.name} · ${ROLE_LABEL[u.role]}`);
                      }}
                      className={cx("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-paper-2", me?.id === u.id && "bg-brand-tint")}
                    >
                      <Avatar name={u.name} hue={u.hue} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate text-[0.8rem] font-semibold text-ink">{u.name}</span>
                        <span className="block truncate text-[0.7rem] text-ink-3">{u.title}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="mt-1 border-t border-line-2 pt-1">
              <button
                onClick={() => {
                  signIn(null);
                  setOpen(false);
                  router.push("/");
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[0.8rem] font-semibold text-ink-2 hover:bg-paper-2"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────── AI activity ───────── */

export const KIND_LABEL = { suggestion: { t: "Suggestion", tone: "sky" }, draft: { t: "Hand-off", tone: "amber" }, completed: { t: "Completed action", tone: "mint" }, "awaiting-approval": { t: "Awaiting approval", tone: "violet" } } as const;

export function AiActivityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const runs = useStore((s) => s.aiRuns);
  const users = useStore((s) => s.users);
  const me = useMe();
  const [filter, setFilter] = useState<"mine" | "all" | "pending">("mine");
  const scoped = can(me, "ai.runs.view") ? runs : runs.filter((r) => r.actorId === me?.id);
  const list = scoped.filter((r) => (filter === "pending" ? r.approval === "pending" : filter === "mine" ? r.actorId === me?.id : true));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <div>
          <p className="flex items-center gap-1.5 font-bold text-ink">
            <Sparkles className="h-4 w-4 text-brand" /> AI activity
          </p>
          <p className="text-[0.75rem] text-ink-3">Suggestions, hand-offs and approvals — each with its trace.</p>
        </div>
      }
    >
      <div className="flex gap-1.5 border-b border-line-2 px-5 py-2.5">
        {(["mine", ...(can(me, "ai.runs.view") ? (["all"] as const) : []), "pending"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cx("rounded-md px-2.5 py-1 text-[0.75rem] font-semibold", filter === f ? "bg-brand-soft text-brand" : "text-ink-3 hover:bg-paper-2")}>
            {f === "mine" ? "My runs" : f === "all" ? "Everyone" : `Awaiting approval (${scoped.filter((r) => r.approval === "pending").length})`}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <EmptyState icon={<Bot className="h-5 w-5" />} title={filter === "pending" ? "Nothing awaiting approval" : "No AI runs yet"} body="Ask any assistant a question and it will appear here with its trace, sources and status." />
      ) : (
        <ul className="divide-y divide-line-2">
          {list.slice(0, 60).map((r) => {
            const k = KIND_LABEL[r.kind];
            const actor = users.find((u) => u.id === r.actorId);
            return (
              <li key={r.id} className="px-5 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[0.8rem] font-bold text-ink">{AGENTS[r.agent].name}</p>
                  <span className="text-[0.7rem] text-ink-3">{relTime(r.createdAt)}</span>
                </div>
                <p className="mt-1 line-clamp-2 text-[0.8rem] text-ink-2">“{r.prompt}”</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge tone={k.tone}>{k.t}</Badge>
                  <Badge tone={r.mode === "live" ? "brand" : "slate"}>{r.mode === "live" ? "AI" : "Rules engine"}</Badge>
                  {r.validation === "repaired" && <Badge tone="amber">Guard applied</Badge>}
                  {r.approval === "approved" && <Badge tone="mint">Approved</Badge>}
                  {r.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
                  <span className="text-[0.7rem] text-ink-3">{actor?.name ?? "—"}</span>
                </div>
                {r.approval === "pending" && <p className="mt-2 text-[0.72rem] text-ink-3">Review and approve it where it was created — nothing has changed yet.</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Drawer>
  );
}

/** Page-level permission gate (the service layer enforces the same rules again). */
export function Guard({ perm, what, children }: { perm: Permission; what: string; children: ReactNode }) {
  const me = useMe();
  const log = useStore((s) => s.log);
  const allowed = can(me, perm);
  useEffect(() => {
    if (me && !allowed) log("access.denied", "page", `${me.name} was blocked from ${what} (${perm})`);
  }, [me, allowed, log, perm, what]);
  if (!allowed) return <PermissionDenied what={what} />;
  return <>{children}</>;
}
