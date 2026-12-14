import { MODEL } from "@/lib/ai/agents";

export const dynamic = "force-dynamic";

const started = Date.now();

/** Liveness/readiness probe for the load balancer and uptime monitoring. */
export function GET() {
  return Response.json(
    {
      status: "ok",
      service: "routesphere-ai",
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
      uptimeSeconds: Math.round((Date.now() - started) / 1000),
      ai: { configured: Boolean(process.env.ANTHROPIC_API_KEY), model: MODEL },
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
