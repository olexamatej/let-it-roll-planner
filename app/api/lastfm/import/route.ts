import {
  importLastFmProfileForFestival,
  isValidLastFmUsername,
} from "@/lib/lastfm/import";
import { loadFestival } from "@/lib/planner/load-festival";

export const runtime = "nodejs";
export const maxDuration = 10;

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;
const MAX_REQUEST_BODY_BYTES = 1_024;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 10;

type RateLimitEntry = {
  count: number;
  resetAt: number;
};

declare global {
  var __lastFmImportRateLimit: Map<string, RateLimitEntry> | undefined;
}

const rateLimitStore = globalThis.__lastFmImportRateLimit ?? new Map<string, RateLimitEntry>();
globalThis.__lastFmImportRateLimit = rateLimitStore;

class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function jsonError(message: string, status: number, headers?: HeadersInit) {
  return Response.json(
    { error: message },
    {
      status,
      headers: {
        ...NO_STORE_HEADERS,
        ...headers,
      },
    },
  );
}

function cleanupRateLimitStore(now: number) {
  for (const [key, entry] of rateLimitStore.entries()) {
    if (entry.resetAt <= now) {
      rateLimitStore.delete(key);
    }
  }
}

function getClientKey(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();

  return forwardedFor || realIp || "anonymous";
}

function consumeRateLimit(request: Request) {
  const now = Date.now();
  cleanupRateLimitStore(now);

  const key = getClientKey(request);
  const current = rateLimitStore.get(key);

  if (!current || current.resetAt <= now) {
    rateLimitStore.set(key, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });

    return {
      allowed: true as const,
    };
  }

  if (current.count >= MAX_REQUESTS_PER_WINDOW) {
    return {
      allowed: false as const,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1_000)),
    };
  }

  current.count += 1;
  rateLimitStore.set(key, current);

  return {
    allowed: true as const,
  };
}

async function parseBody(request: Request) {
  const contentType = request.headers.get("content-type");

  if (!contentType?.includes("application/json")) {
    throw new HttpError(415, "Expected application/json.");
  }

  const contentLengthHeader = request.headers.get("content-length");
  const contentLength = contentLengthHeader ? Number(contentLengthHeader) : Number.NaN;

  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    throw new HttpError(413, "Request body too large.");
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, "Invalid JSON body.");
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "Invalid request body.");
  }

  const { festivalId, username } = body as {
    festivalId?: unknown;
    username?: unknown;
  };

  if (typeof festivalId !== "string" || !festivalId.trim()) {
    throw new HttpError(400, "Missing festivalId.");
  }

  const trimmedFestivalId = festivalId.trim();

  if (trimmedFestivalId.length > 64) {
    throw new HttpError(400, "Invalid festivalId.");
  }

  if (typeof username !== "string" || !username.trim()) {
    throw new HttpError(400, "Missing username.");
  }

  const trimmedUsername = username.trim();

  if (!isValidLastFmUsername(trimmedUsername)) {
    throw new HttpError(400, "Invalid Last.fm username.");
  }

  return {
    festivalId: trimmedFestivalId,
    username: trimmedUsername,
  };
}

export async function POST(request: Request) {
  const rateLimit = consumeRateLimit(request);

  if (!rateLimit.allowed) {
    return jsonError(
      "Too many import requests. Please try again in a minute.",
      429,
      {
        "Retry-After": String(rateLimit.retryAfterSeconds),
      },
    );
  }

  try {
    const { festivalId, username } = await parseBody(request);
    const festival = await loadFestival(festivalId);

    if (!festival) {
      return jsonError("Festival not found.", 404);
    }

    const result = await importLastFmProfileForFestival(username, festival.acts);

    return Response.json(result, {
      headers: NO_STORE_HEADERS,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return jsonError(error.message, error.status);
    }

    if (error instanceof Error) {
      if (/Last\.fm request timed out/i.test(error.message)) {
        return jsonError("Last.fm timed out. Please try again.", 504);
      }

      if (/not found/i.test(error.message)) {
        return jsonError("Last.fm user not found.", 404);
      }

      if (/Missing LASTFM_API_KEY/i.test(error.message)) {
        return jsonError("Last.fm import is not configured on the server.", 503);
      }

      if (/Invalid Last\.fm username|Missing Last\.fm username/i.test(error.message)) {
        return jsonError(error.message, 400);
      }
    }

    console.error("[/api/lastfm/import]", error);

    return jsonError("Last.fm import failed.", 500);
  }
}
