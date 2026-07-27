import { createHash, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";

const EXPECTED_PASSWORD_HASH = Buffer.from(
  process.env.BCKRMS_PASSWORD_HASH ?? "",
  "hex",
);
const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
} as const;
const MAX_REQUEST_BODY_BYTES = 512;

function errorResponse(error: string, status: number) {
  return Response.json(
    { error },
    {
      status,
      headers: NO_STORE_HEADERS,
    },
  );
}

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type");

  if (!contentType?.includes("application/json")) {
    return errorResponse("Expected application/json.", 415);
  }

  const contentLength = Number(request.headers.get("content-length"));

  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    return errorResponse("Request body too large.", 413);
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON body.", 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("Invalid request body.", 400);
  }

  const password = (body as { password?: unknown }).password;

  if (typeof password !== "string" || password.length === 0 || password.length > 128) {
    return errorResponse("Incorrect password.", 401);
  }

  const suppliedHash = createHash("sha256").update(password, "utf8").digest();
  const unlocked = EXPECTED_PASSWORD_HASH.length === suppliedHash.length && timingSafeEqual(suppliedHash, EXPECTED_PASSWORD_HASH);

  if (!unlocked) {
    return errorResponse("Incorrect password.", 401);
  }

  return Response.json(
    { unlocked: true },
    {
      headers: NO_STORE_HEADERS,
    },
  );
}
