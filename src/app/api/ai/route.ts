import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { MODEL, PRICE, SCHEMAS, SYSTEM } from "@/lib/ai/agents";
import { offlineAnswer, toOutput, type AgentRequest, type AgentResponse } from "@/lib/ai/shared";
import type { AgentKey } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bodySchema = z
  .object({
    agent: z.enum(["dispatch", "exception", "tracking", "warehouse", "cost"]),
    question: z.string().trim().min(1).max(1200),
    sources: z.array(z.object({ id: z.string().max(120), title: z.string().max(200), body: z.string().max(6000) })).max(8),
    context: z.record(z.string(), z.unknown()),
    history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2400) })).max(8).optional(),
  })
  .strict();

/* Per-visitor rate limit (in-memory, per server instance). */
const hits = new Map<string, number[]>();
const LIMIT = Number(process.env.AI_RATE_LIMIT ?? 30);
function limited(ip: string) {
  const nowMs = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => nowMs - t < 10 * 60_000);
  recent.push(nowMs);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > LIMIT;
}

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic({ timeout: 45_000, maxRetries: 1 }));

const traceId = () => `tr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function offline(req: AgentRequest, started: number, reason: string): AgentResponse {
  const raw = offlineAnswer(req);
  const { output } = toOutput(req.agent, raw, req.sources, req.context, req.question);
  return { output, meta: { traceId: traceId(), mode: "offline", model: "rules-fallback", latencyMs: Date.now() - started, tokensIn: 0, tokensOut: 0, costUsd: 0, validation: "passed", reason } };
}

export async function POST(request: Request) {
  const started = Date.now();
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > 64_000) return Response.json({ message: "Request too large" }, { status: 413 });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) return Response.json({ message: "Too many AI requests — please wait a few minutes." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ message: "Invalid JSON" }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return Response.json({ message: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
  const req = parsed.data as AgentRequest;

  if (!process.env.ANTHROPIC_API_KEY) return Response.json(offline(req, started, "AI service not configured — answered by rules engine"));

  const agent: AgentKey = req.agent;
  const userContent = `<context>\n${JSON.stringify(req.context)}\n</context>\n\n<sources>\n${req.sources.map((s) => `<source id="${s.id}" title="${s.title.replace(/"/g, "'")}">\n${s.body}\n</source>`).join("\n")}\n</sources>\n\n<question>\n${req.question}\n</question>`;
  const messages: Anthropic.Beta.BetaMessageParam[] = [...(req.history ?? []).map((h) => ({ role: h.role, content: h.content })), { role: "user", content: userContent }];
  if (messages[0].role !== "user") messages.shift();

  try {
    const response = await getClient().beta.messages.parse({
      model: MODEL,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: SYSTEM[agent], cache_control: { type: "ephemeral" } }],
      output_config: { effort: "low", format: betaZodOutputFormat(SCHEMAS[agent]) },
      messages,
    });

    if (response.stop_reason === "refusal") return Response.json(offline(req, started, "Model declined — answered by rules engine"));
    const raw = response.parsed_output as Record<string, unknown> | null;
    if (!raw) return Response.json(offline(req, started, "Model output failed schema validation — answered by rules engine"));

    const { output, repaired } = toOutput(agent, raw, req.sources, req.context, req.question);
    const tokensIn = response.usage.input_tokens + (response.usage.cache_read_input_tokens ?? 0) + (response.usage.cache_creation_input_tokens ?? 0);
    const tokensOut = response.usage.output_tokens;
    const result: AgentResponse = {
      output,
      meta: {
        traceId: traceId(),
        mode: "live",
        model: response.model,
        latencyMs: Date.now() - started,
        tokensIn,
        tokensOut,
        costUsd: Math.round(((tokensIn * PRICE.in + tokensOut * PRICE.out) / 1_000_000) * 10000) / 10000,
        validation: repaired ? "repaired" : "passed",
      },
    };
    console.info("[ai]", agent, result.meta.mode, result.meta.latencyMs, "ms", tokensOut, "out", result.meta.validation);
    return Response.json(result);
  } catch (err) {
    let reason = "Model unavailable — answered by rules engine";
    if (err instanceof Anthropic.RateLimitError) reason = "Model rate-limited — answered by rules engine";
    else if (err instanceof Anthropic.APIConnectionTimeoutError) reason = "Model timed out — answered by rules engine";
    else if (err instanceof Anthropic.AuthenticationError) reason = "AI service credentials rejected — answered by rules engine";
    else if (err instanceof Anthropic.APIError) reason = `Model error ${err.status} — answered by rules engine`;
    console.error("[ai] fallback:", reason);
    return Response.json(offline(req, started, reason));
  }
}

export function GET() {
  return Response.json({ live: Boolean(process.env.ANTHROPIC_API_KEY), model: MODEL });
}
