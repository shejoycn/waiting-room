import { NextRequest, NextResponse } from "next/server";

// ─── CONFIG ────────────────────────────────────────────────────────────────
const MAX_ACTIVE_USERS = 100;          // how many users can be on the site at once
const SESSION_TTL_SECONDS = 300;       // how long a "seat" is held (5 min)
const QUEUE_TTL_SECONDS = 1800;        // how long someone waits before their ticket expires (30 min)
const COOKIE_NAME = "wr_token";
const WAITING_ROOM_PATH = "/waiting-room";

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL!;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN!;

// ─── HELPERS ───────────────────────────────────────────────────────────────
async function redis(command: unknown[]) {
  const res = await fetch(`${UPSTASH_URL}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${UPSTASH_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
  });
  const data = await res.json();
  return data.result;
}

function generateToken() {
  return crypto.randomUUID();
}

// ─── MIDDLEWARE ─────────────────────────────────────────────────────────────
export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Let the waiting room page and its assets through
  if (
    pathname.startsWith(WAITING_ROOM_PATH) ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/api/waiting-room")
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(COOKIE_NAME)?.value;

  // ── Case 1: User has a token — check if it's an active session ──────────
  if (token) {
    const isActive = await redis(["EXISTS", `active:${token}`]);
    if (isActive) {
      // Refresh their TTL so active browsing keeps the seat alive
      await redis(["EXPIRE", `active:${token}`, SESSION_TTL_SECONDS]);
      return NextResponse.next();
    }

    // Token exists but session expired — check if they're still queued
    const queuePos = await redis(["ZSCORE", "queue", token]);
    if (queuePos !== null) {
      // Still in the queue — send them to the waiting room
      return NextResponse.redirect(new URL(WAITING_ROOM_PATH, req.url));
    }
  }

  // ── Case 2: Check if there's capacity to let them straight in ───────────
  const activeCount = await redis(["DBSIZE"]);  // rough check; refined below
  const exactActive = await redis(["ZCARD", "active_tokens"]);

  if ((exactActive as number) < MAX_ACTIVE_USERS) {
    const newToken = token || generateToken();
    // Add to active set (sorted set with expiry timestamp as score)
    await redis(["SET", `active:${newToken}`, "1", "EX", SESSION_TTL_SECONDS]);
    await redis([
      "ZADD",
      "active_tokens",
      Date.now() + SESSION_TTL_SECONDS * 1000,
      newToken,
    ]);

    const res = NextResponse.next();
    res.cookies.set(COOKIE_NAME, newToken, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  }

  // ── Case 3: Site is full — add them to the queue ────────────────────────
  const newToken = token || generateToken();

  // ZADD NX = only add if they're not already in the queue
  await redis([
    "ZADD",
    "queue",
    "NX",
    Date.now(),          // score = join time (used for ordering)
    newToken,
  ]);
  await redis(["EXPIRE", "queue", QUEUE_TTL_SECONDS]);

  const res = NextResponse.redirect(new URL(WAITING_ROOM_PATH, req.url));
  res.cookies.set(COOKIE_NAME, newToken, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: QUEUE_TTL_SECONDS,
  });
  return res;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
