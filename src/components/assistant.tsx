"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, BookOpen, Bot, Check, ChevronDown, Hand, ListChecks, Package, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, X } from "lucide-react";
import { create } from "zustand";
import { AGENTS } from "@/lib/ai/agents";
import { runAgent, type AgentOpts } from "@/lib/ai/client";
import type { AgentResponse } from "@/lib/ai/shared";
import { attempt, planDispatch, useMe, useStore } from "@/lib/store";
import { can } from "@/lib/rbac";
import { clockNow, isoDate } from "@/lib/util";
import type { AgentKey, AgentOutput } from "@/lib/types";
import { Badge, Button, cx, done, Textarea } from "./ui";

/* Is the model configured on the server? (Fetched once.) */
const useAiStatus = create<{ live: boolean | null; load: () => void }>((set, get) => ({
  live: null,
  load: () => {
    if (get().live !== null) return;
    set({ live: false });
    fetch("/api/ai")
      .then((r) => r.json())
      .then((d: { live: boolean }) => set({ live: d.live }))
      .catch(() => set({ live: false }));
  },
}));

export function AiStatusBadge() {
  const { live, load } = useAiStatus();
  useEffect(load, [load]);
  if (live === null) return null;
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold whitespace-nowrap ring-1 ring-inset", live ? "bg-mint-soft text-mint ring-mint/20" : "bg-slate-soft text-slate ring-slate/15")} title={live ? "AI assistants are online" : "AI assistants are answering from the rules engine"}>
      <span className={cx("h-1.5 w-1.5 rounded-full", live ? "dot-live bg-mint" : "bg-slate")} />
      {live ? "AI online" : "AI rules engine"}
    </span>
  );
}

export function AiMeta({ response, runId }: { response: AgentResponse; runId: string }) {
  const [trace, setTrace] = useState(false);
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const setFeedback = useStore((s) => s.setRunFeedback);
  const m = response.meta;
  const o = response.output;
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-2 pt-2.5">
        <Badge tone={o.confidence === "high" ? "mint" : o.confidence === "medium" ? "amber" : "rose"}>{o.confidence === "high" ? "High" : o.confidence === "medium" ? "Medium" : "Low"} confidence</Badge>
        {m.mode === "live" ? <Badge tone="brand">AI · {(m.latencyMs / 1000).toFixed(1)} s</Badge> : <Badge tone="slate">Rules engine</Badge>}
        {m.validation === "repaired" && <Badge tone="amber">Guard applied</Badge>}
        {run?.approval === "pending" && <Badge tone="violet">Awaiting approval</Badge>}
        {run?.approval === "approved" && <Badge tone="mint">Approved</Badge>}
        {run?.approval === "dismissed" && <Badge tone="neutral">Dismissed</Badge>}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={() => setFeedback(runId, "up")} aria-label="Helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "up" ? "text-mint" : "text-ink-3")}>
            <ThumbsUp className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setFeedback(runId, "down")} aria-label="Not helpful" className={cx("rounded-md p-1.5 transition hover:bg-paper-2", run?.feedback === "down" ? "text-rose" : "text-ink-3")}>
            <ThumbsDown className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => setTrace(!trace)} className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[0.72rem] font-semibold text-ink-3 hover:bg-paper-2" aria-expanded={trace}>
            Trace <ChevronDown className={cx("h-3 w-3 transition", trace && "rotate-180")} />
          </button>
        </div>
      </div>
      {trace && (
        <dl className="animate-fade mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-paper-2 p-2.5 font-mono text-[0.7rem] text-ink-2">
          <dt className="text-ink-3">trace_id</dt>
          <dd className="truncate">{m.traceId}</dd>
          <dt className="text-ink-3">model</dt>
          <dd>{m.model}</dd>
          <dt className="text-ink-3">tools</dt>
          <dd className="truncate">{run?.tools.join(", ") || "—"}</dd>
          <dt className="text-ink-3">latency</dt>
          <dd>{m.latencyMs} ms</dd>
          <dt className="text-ink-3">tokens in / out</dt>
          <dd>
            {m.tokensIn} / {m.tokensOut}
          </dd>
          <dt className="text-ink-3">est. cost</dt>
          <dd>${m.costUsd.toFixed(4)}</dd>
          <dt className="text-ink-3">validation</dt>
          <dd>{m.validation}</dd>
          {m.reason && (
            <>
              <dt className="text-ink-3">note</dt>
              <dd>{m.reason}</dd>
            </>
          )}
        </dl>
      )}
    </>
  );
}

interface Turn {
  role: "user" | "assistant";
  text: string;
  response?: AgentResponse;
  runId?: string;
}

const BUSY: Record<AgentKey, string> = {
  dispatch: "Comparing the planner's options…",
  exception: "Checking the incident feed and recovery options…",
  tracking: "Reading the tracking history…",
  warehouse: "Counting inbound, lanes and manifests…",
  cost: "Reading this week's metrics…",
};

export type AssistantOpts = Omit<AgentOpts, "viewer" | "history"> & { subject?: string };

export function Assistant({ agent, opts = {}, title, subtitle, starters, className, placeholder, compactIntro, resetKey, onApplied }: { agent: AgentKey; opts?: AssistantOpts; title?: string; subtitle?: string; starters?: string[]; className?: string; placeholder?: string; compactIntro?: boolean; resetKey?: string; onApplied?: (result: unknown) => void }) {
  const def = AGENTS[agent];
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const viewer = useMe();

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);
  useEffect(() => setTurns([]), [resetKey]);

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    setQ("");
    const history = turns.slice(-6).map((t) => ({ role: t.role, content: t.text.slice(0, 2000) }));
    setTurns((t) => [...t, { role: "user", text }]);
    setBusy(true);
    try {
      const { runId, response } = await runAgent(agent, text, { ...opts, viewer, history });
      setTurns((t) => [...t, { role: "assistant", text: response.output.answer, response, runId }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <div className="flex items-start justify-between gap-3 border-b border-line-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/20">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-ink">{title ?? def.name}</p>
            <p className="truncate text-[0.74rem] text-ink-3">{subtitle ?? def.short}</p>
          </div>
        </div>
        <AiStatusBadge />
      </div>

      <div ref={scroller} className="scroll-thin min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4">
        {turns.length === 0 && !busy && (
          <div className="animate-fade">
            {!compactIntro && (
              <div className="rounded-xl bg-paper-2 p-3.5 text-[0.8rem] text-ink-2">
                <p className="flex items-center gap-1.5 font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-mint" /> What this assistant uses
                </p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5">
                  {def.data.map((d) => (
                    <li key={d}>{d}</li>
                  ))}
                </ul>
                <p className="mt-1.5 text-ink-3">
                  Never: {def.never[0].charAt(0).toLowerCase() + def.never[0].slice(1)}. Hands off to: {def.handoff}.
                </p>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {(starters ?? def.starters).map((s) => (
                <button key={s} onClick={() => ask(s)} className="rounded-full border border-line bg-raised px-3 py-1.5 text-left text-[0.8rem] font-medium text-ink-2 transition hover:border-brand hover:text-brand">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {turns.map((t, i) =>
          t.role === "user" ? (
            <div key={i} className="animate-rise flex justify-end">
              <p className="max-w-[85%] rounded-2xl rounded-br-md bg-brand-soft px-3.5 py-2 text-sm text-ink ring-1 ring-brand/20">{t.text}</p>
            </div>
          ) : (
            <AnswerCard key={i} response={t.response!} runId={t.runId!} agent={agent} opts={opts} onApplied={onApplied} />
          ),
        )}

        {busy && <Thinking text={BUSY[agent]} />}
      </div>

      <form
        className="border-t border-line-2 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <div className="relative">
          <Textarea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void ask(q);
              }
            }}
            placeholder={placeholder ?? `Ask the ${def.name}…`}
            className="min-h-0 resize-none pr-12"
            rows={2}
            maxLength={1000}
            aria-label={`Ask the ${def.name}`}
          />
          <Button type="submit" size="icon" className="absolute right-2 bottom-2 h-8 w-8" disabled={!q.trim() || busy} aria-label="Send">
            <ArrowUp className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1.5 text-[0.68rem] text-ink-3">{def.approval ? "AI recommends from verified options. Nothing changes until a dispatcher approves." : "Answers come only from the records shown. ETAs are estimates."}</p>
      </form>
    </div>
  );
}

export function Thinking({ text }: { text: string }) {
  return (
    <div className="animate-fade flex items-center gap-2.5 rounded-xl border border-line-2 bg-raised p-3.5">
      <Bot className="h-4 w-4 text-brand" />
      <div className="flex-1 space-y-2">
        <p className="text-[0.78rem] font-semibold text-ink-3">{text}</p>
        <div className="skeleton h-2.5 w-4/5" />
        <div className="skeleton h-2.5 w-3/5" />
      </div>
    </div>
  );
}

export function AnswerCard({ response, runId, agent, opts, onApplied }: { response: AgentResponse; runId: string; agent: AgentKey; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  const o = response.output;
  return (
    <div className="animate-rise rounded-xl border border-line bg-raised p-3.5 shadow-card">
      <div className="prose-answer text-sm leading-relaxed text-ink">
        {o.answer.split(/\n{2,}/).map((para, i) => (
          <Para key={i} text={para} />
        ))}
      </div>
      <AgentExtras agent={agent} output={o} runId={runId} opts={opts} onApplied={onApplied} />
      {o.handoff.needed && (
        <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber/25 bg-amber-soft px-3 py-2 text-[0.8rem]">
          <Hand className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
          <p className="text-ink-2">
            <span className="font-semibold text-ink">Hand-off to {o.handoff.to}.</span> {o.handoff.reason}
          </p>
        </div>
      )}
      {o.citations.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {o.citations.map((c) => (
            <span key={c.id} className="inline-flex items-center gap-1 rounded-md bg-brand-tint px-2 py-1 text-[0.72rem] font-semibold text-brand ring-1 ring-brand/15" title={c.id}>
              <BookOpen className="h-3 w-3" /> {c.title}
            </span>
          ))}
        </div>
      )}
      <AiMeta response={response} runId={runId} />
    </div>
  );
}

/** Action cards for each agent's structured output. Every change is a human decision. */
function AgentExtras({ agent, output, runId, opts, onApplied }: { agent: AgentKey; output: AgentOutput; runId: string; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  if (agent === "dispatch" && output.plan) return <PlanCard output={output} runId={runId} opts={opts} onApplied={onApplied} />;
  if (agent === "exception" && output.options?.length) return <RecoveryCard output={output} runId={runId} opts={opts} onApplied={onApplied} />;
  if (agent === "warehouse" && output.priorities?.length)
    return (
      <ol className="mt-3 space-y-1.5">
        {output.priorities.map((p, i) => (
          <li key={p.id} className="flex gap-2.5 rounded-lg bg-paper-2 px-3 py-2 text-[0.8rem]">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-soft text-[0.68rem] font-bold text-brand">{i + 1}</span>
            <span className="min-w-0">
              <span className="block font-semibold text-ink">{p.title}</span>
              <span className="block text-ink-3">{p.why}</span>
            </span>
          </li>
        ))}
      </ol>
    );
  if (agent === "cost" && output.drivers?.length)
    return (
      <div className="mt-3 flex flex-wrap gap-1.5">
        {output.drivers.map((d) => (
          <Badge key={d} tone="violet">
            {d}
          </Badge>
        ))}
      </div>
    );
  if (agent === "tracking" && output.shipmentRef)
    return (
      <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-paper-2 px-2 py-1 text-[0.72rem] font-semibold text-ink-2">
        <Package className="h-3 w-3" /> {output.shipmentRef}
      </p>
    );
  return null;
}

function PlanCard({ output, runId, opts, onApplied }: { output: AgentOutput; runId: string; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  const me = useMe();
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const resolveRun = useStore((s) => s.resolveRun);
  const plan = output.plan!;
  const approve = () => {
    const s = useStore.getState();
    const depotId = opts?.depotId ?? s.depots[0].id;
    const date = opts?.date ?? isoDate(clockNow());
    const result = planDispatch(s, depotId, date, clockNow());
    const option = result.options.find((o) => o.id === plan.optionId);
    if (!option) {
      done({ ok: false, error: "The plan has changed since this recommendation — ask again for a fresh one." });
      return;
    }
    const r = attempt(() => s.approvePlan(depotId, date, option.groups, runId));
    if (done(r, `${option.title} approved — ${r.ok ? r.value.length : 0} route${r.ok && r.value.length === 1 ? "" : "s"} created`)) onApplied?.(r.value);
  };
  return (
    <div className="mt-3 rounded-lg border border-brand/25 bg-brand-tint p-3">
      <p className="flex items-center gap-1.5 text-[0.78rem] font-bold text-brand">
        <ListChecks className="h-3.5 w-3.5" /> Recommended: {plan.title}
      </p>
      {plan.notes.length > 0 && (
        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[0.8rem] text-ink-2">
          {plan.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      {run?.approval === "pending" &&
        (can(me, "dispatch.approve") ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="sm" icon={<Check className="h-3.5 w-3.5" />} onClick={approve}>
              Approve this plan
            </Button>
            <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => resolveRun(runId, "dismissed")), "Recommendation dismissed")}>
              Dismiss
            </Button>
          </div>
        ) : (
          <p className="mt-2 text-[0.75rem] text-ink-3">A dispatcher approves plans.</p>
        ))}
    </div>
  );
}

function RecoveryCard({ output, runId, opts, onApplied }: { output: AgentOutput; runId: string; opts?: AssistantOpts; onApplied?: (result: unknown) => void }) {
  const me = useMe();
  const run = useStore((s) => s.aiRuns.find((r) => r.id === runId));
  const resolveRun = useStore((s) => s.resolveRun);
  const routeId = opts?.routeId;
  const apply = (optionId: string) => {
    if (!routeId) return;
    const s = useStore.getState();
    const r = attempt(() => s.applyRecovery(routeId, optionId, runId));
    if (done(r, r.ok ? `${r.value} — recipients notified where their estimate changed` : undefined)) onApplied?.(r.value);
  };
  return (
    <div className="mt-3 space-y-2">
      {output.options!.map((o, i) => (
        <div key={o.optionId} className={cx("rounded-lg border p-3", i === 0 ? "border-brand/30 bg-brand-tint" : "border-line bg-paper-2")}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[0.8rem] font-bold text-ink">
                {i === 0 && <span className="mr-1.5 rounded bg-brand px-1.5 py-0.5 text-[0.62rem] text-brand-ink uppercase">Best</span>}
                {o.title}
              </p>
              <p className="mt-0.5 text-[0.78rem] text-ink-2">{o.rationale}</p>
            </div>
            {run?.approval === "pending" && routeId && can(me, "routes.manage") && (
              <Button size="sm" variant={i === 0 ? "primary" : "secondary"} onClick={() => apply(o.optionId)}>
                Approve
              </Button>
            )}
          </div>
        </div>
      ))}
      {run?.approval === "pending" &&
        (can(me, "routes.manage") ? (
          <Button size="sm" variant="ghost" icon={<X className="h-3.5 w-3.5" />} onClick={() => done(attempt(() => resolveRun(runId, "dismissed")), "Recommendation dismissed")}>
            Dismiss all
          </Button>
        ) : (
          <p className="text-[0.75rem] text-ink-3">A dispatcher approves route changes.</p>
        ))}
    </div>
  );
}

function Para({ text }: { text: string }) {
  const lines = text.split("\n");
  const bullets = lines.filter((l) => /^\s*[-•*]\s+/.test(l));
  if (bullets.length && bullets.length === lines.filter((l) => l.trim()).length)
    return (
      <ul className="list-disc space-y-0.5 pl-5">
        {bullets.map((b, i) => (
          <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
        ))}
      </ul>
    );
  if (bullets.length) {
    const head = lines.filter((l) => !/^\s*[-•*]\s+/.test(l)).join(" ");
    return (
      <>
        {head && <p>{head}</p>}
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {bullets.map((b, i) => (
            <li key={i}>{b.replace(/^\s*[-•*]\s+/, "")}</li>
          ))}
        </ul>
      </>
    );
  }
  return <p className="whitespace-pre-line">{text}</p>;
}

export function AssistantPanel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-card", className)}>{children}</div>;
}
