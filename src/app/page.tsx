"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { useStore } from "@/lib/store";
import { ROLE_HOME, ROLE_LABEL } from "@/lib/rbac";
import { PASSWORD } from "@/lib/seed";
import { liveOps } from "@/lib/metrics";
import type { Role } from "@/lib/types";
import { Avatar, Button, cx, Field, Input, useNow } from "@/components/ui";
import { Logo, LogoMark } from "@/components/providers";
import { RouteMap } from "@/components/route-map";

const ORDER: { role: Role; name: string }[] = [
  { role: "dispatcher", name: "Ravi Patel" },
  { role: "warehouse", name: "Dan Morris" },
  { role: "manager", name: "Claire Whitfield" },
  { role: "driver", name: "Marek Nowak" },
  { role: "cs", name: "Aisha Rahman" },
  { role: "customer", name: "Emma Clarke" },
  { role: "admin", name: "Nadia Brooks" },
];

export default function SignIn() {
  const state = useStore();
  const { users, signIn, settings } = state;
  const router = useRouter();
  const now = useNow();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const ops = useMemo(() => liveOps(state, now), [state, now]);

  useEffect(() => {
    document.title = `Sign in · ${settings.productName}`;
  }, [settings.productName]);

  const accounts = ORDER.map((o) => users.find((u) => u.name === o.name)).filter(Boolean) as typeof users;

  const enter = (id: string) => {
    const u = users.find((x) => x.id === id)!;
    setBusy(id);
    setTimeout(() => {
      signIn(id);
      router.push(ROLE_HOME[u.role]);
    }, 300);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const u = users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u || password !== PASSWORD) {
      setError("Incorrect email or password.");
      return;
    }
    setError(null);
    enter(u.id);
  };

  return (
    <main className="min-h-dvh lg:grid lg:grid-cols-[1.25fr_1fr]">
      <section className="relative hidden overflow-hidden border-r border-line bg-map lg:flex lg:flex-col">
        <RouteMap className="absolute inset-0 rounded-none border-0" showLegend={false} />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-map/95 via-map/10 to-map/95" />
        <div className="relative p-10 xl:p-12">
          <Logo />
          <div className="mt-10 max-w-lg">
            <p className="text-[0.72rem] font-bold tracking-[0.18em] text-brand uppercase">{settings.organisation}</p>
            <h1 className="font-display mt-3 text-[2.6rem] leading-[1.05] font-extrabold text-ink xl:text-[3rem]">
              Every route, every stop, <span className="text-brand">in one view.</span>
            </h1>
            <p className="mt-4 text-[1rem] leading-relaxed text-ink-2">Dispatch planning, live ETAs, depot operations, proof of delivery and exceptions — with AI agents that recommend from verified options while your team makes every call.</p>
          </div>
        </div>
        <div className="relative mt-auto grid grid-cols-4 gap-2.5 p-10 pt-0 xl:p-12 xl:pt-0">
          {[
            { k: "Vehicles on the road", v: ops.active.length },
            { k: "Stops completed today", v: `${ops.stopsDone}/${ops.stopsTotal}` },
            { k: "At-risk stops", v: ops.atRisk.length, warn: ops.atRisk.length > 0 },
            { k: "Open exceptions", v: ops.openExceptions },
          ].map((x) => (
            <div key={x.k} className="rounded-xl border border-line bg-nav/85 px-3.5 py-3 backdrop-blur">
              <p className={cx("text-[1.35rem] leading-none font-extrabold tabular", x.warn ? "text-accent" : "text-ink")}>{x.v}</p>
              <p className="mt-1.5 text-[0.7rem] font-semibold text-ink-3">{x.k}</p>
            </div>
          ))}
          <p className="col-span-4 mt-2 text-[0.7rem] text-ink-3">
            © {now.getFullYear()} {settings.organisation} · {settings.productName} by NEXVYRA
          </p>
        </div>
      </section>

      <section className="canvas-wash flex min-h-dvh flex-col px-5 py-8 sm:px-10">
        <div className="lg:hidden">
          <Logo />
        </div>
        <div className="mx-auto my-auto w-full max-w-md py-8">
          <div className="hidden lg:block">
            <LogoMark size={40} />
          </div>
          <h2 className="font-display mt-5 text-[1.75rem] font-extrabold text-ink">Sign in</h2>
          <p className="mt-1 text-sm text-ink-2">to {settings.shortName} operations</p>

          <div className="mt-6">
            <p className="text-[0.72rem] font-bold tracking-[0.12em] text-ink-3 uppercase">Recent accounts on this device</p>
            <ul className="mt-2 divide-y divide-line-2 overflow-hidden rounded-xl border border-line bg-card shadow-card">
              {accounts.map((u) => (
                <li key={u.id}>
                  <button onClick={() => enter(u.id)} disabled={busy !== null} className={cx("group flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition hover:bg-paper-2 disabled:opacity-60", busy === u.id && "bg-brand-tint")}>
                    <Avatar name={u.name} hue={u.hue} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.88rem] font-semibold text-ink">{u.name}</span>
                      <span className="block truncate text-[0.74rem] text-ink-3">
                        {ROLE_LABEL[u.role]}
                        {u.customerId ? ` · ${state.customers.find((c) => c.id === u.customerId)?.name}` : u.depotId ? ` · ${state.depots.find((d) => d.id === u.depotId)?.name}` : ""}
                      </span>
                    </span>
                    {busy === u.id ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" /> : <ArrowRight className="h-4 w-4 shrink-0 text-ink-3 transition group-hover:translate-x-0.5 group-hover:text-brand" />}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="my-6 flex items-center gap-3 text-[0.72rem] font-semibold text-ink-3">
            <span className="h-px flex-1 bg-line" /> or use your email <span className="h-px flex-1 bg-line" />
          </div>

          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@larkfieldlogistics.co.uk" aria-invalid={Boolean(error)} />}</Field>
            <Field label="Password" error={error}>
              {(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(error)} />}
            </Field>
            <Button type="submit" size="lg" className="w-full" icon={<Lock className="h-4 w-4" />} loading={busy !== null && !accounts.some((a) => a.id === busy)}>
              Sign in
            </Button>
          </form>

          <p className="mt-6 flex items-start gap-2 text-[0.75rem] text-ink-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint" /> Role-based access is enforced on every action, customers only ever see their own shipments, and every sign-in is recorded in the audit log.
          </p>
        </div>
      </section>
    </main>
  );
}
