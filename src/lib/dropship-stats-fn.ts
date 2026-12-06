import { createServerFn } from "@tanstack/react-start";

export type DropshipStats = {
  totalDropships: number | null;
  totalPoints: number | null;
  totalMembers: number | null;
  ok: boolean;
  source: "live" | "unconfigured" | "error";
};

/** Legacy AAR bot stats fallback. Prefer the configured local Tech Support tunnel. */
const DEFAULT_DROPSHIP_STATS_URL =
  "https://1st-mi-aar-production-1522.up.railway.app/stats";

/**
 * Proxy the Discord AAR bot stats API so the browser never needs CORS
 * and the bot URL stays server-side.
 *
 * Optional override on Vercel / host:
 *   DROPSHIP_STATS_URL=https://your-bot-host.example.com/stats
 *
 * Bot GET /stats → { totalDropships, totalPoints, totalMembers }
 */
function localBotStatsUrl(): string | undefined {
  const configured = process.env.BOT_CONTROL_BOT_URL?.trim();
  if (!configured) return undefined;
  try {
    const endpoint = new URL(/^https?:\/\//i.test(configured) ? configured : `https://${configured}`);
    if (endpoint.origin === "https://bot.1stmid.com" && !endpoint.username && !endpoint.password) {
      return "https://bot.1stmid.com/stats";
    }
  } catch {
    // Keep legacy stats configuration if the control URL is invalid.
  }
  return undefined;
}

export const fetchDropshipStats = createServerFn({ method: "GET" }).handler(
  async (): Promise<DropshipStats> => {
    const url =
      process.env.DROPSHIP_STATS_URL?.trim() ||
      localBotStatsUrl() ||
      process.env.VITE_DROPSHIP_STATS_URL?.trim() ||
      DEFAULT_DROPSHIP_STATS_URL;

    if (!url) {
      return {
        totalDropships: null,
        totalPoints: null,
        totalMembers: null,
        ok: false,
        source: "unconfigured",
      };
    }

    try {
      const endpoint = new URL(url);
      const headers: Record<string, string> = { accept: "application/json" };
      // These credentials are server-only and are never sent to other origins.
      if (endpoint.hostname === "bot.1stmid.com") {
        if (endpoint.origin !== "https://bot.1stmid.com" || endpoint.username ||
            endpoint.password || endpoint.pathname !== "/stats" || endpoint.search || endpoint.hash) {
          throw new Error("Invalid local bot statistics URL.");
        }
        const clientId = process.env.CF_ACCESS_CLIENT_ID?.trim();
        const clientSecret = process.env.CF_ACCESS_CLIENT_SECRET?.trim();
        if (!clientId || !clientSecret) {
          throw new Error("Cloudflare Access service credentials are missing.");
        }
        headers["CF-Access-Client-Id"] = clientId;
        headers["CF-Access-Client-Secret"] = clientSecret;
      }
      const res = await fetch(endpoint, {
        headers,
        redirect: "error",
        signal: AbortSignal.timeout(6_000),
        cache: "no-store",
      });
      if (!res.ok) {
        return {
          totalDropships: null,
          totalPoints: null,
          totalMembers: null,
          ok: false,
          source: "error",
        };
      }
      const data = (await res.json()) as {
        totalDropships?: number;
        totalPoints?: number;
        totalMembers?: number;
        totalTroopers?: number;
        totalOperations?: number;
      };
      const totalDropships = Number(
        data.totalDropships ?? data.totalOperations ?? NaN,
      );
      const totalPoints = Number(data.totalPoints ?? NaN);
      const totalMembers = Number(
        data.totalMembers ?? data.totalTroopers ?? NaN,
      );
      return {
        totalDropships: Number.isFinite(totalDropships) ? totalDropships : null,
        totalPoints: Number.isFinite(totalPoints) ? totalPoints : null,
        totalMembers: Number.isFinite(totalMembers) ? totalMembers : null,
        ok:
          Number.isFinite(totalDropships) || Number.isFinite(totalMembers),
        source: "live",
      };
    } catch {
      return {
        totalDropships: null,
        totalPoints: null,
        totalMembers: null,
        ok: false,
        source: "error",
      };
    }
  },
);
