import { NextRequest, NextResponse } from "next/server";

const MAX_ACTIVE_USERS = 100;
const SESSION_TTL_SECONDS = 300;
const BATCH_ADMIT = 5;               // how many people to let in per cycle
const COOKIE_NAME = "wr_token";

const UPSTASH_URL = process.env.UPSTASH_REDIS_REST_URL!;
const UPSTASH_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN!;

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

// ── GET /api/waiting-room/status
// Returns: { position, total, admitted, estimatedSeconds }
export async function GET(req: NextRequest) {
  const token = req.cookies.get(COOKIE_NAME)?.value;

  if (!token) {
    return NextResponse.json({ error: "No session token" }, { status: 400 });
  }

  // Clean up expired active sessions first (scores are expiry timestamps)
  await redis(["ZREMRANGEBYSCORE", "active_tokens", "-inf", Date.now()]);

  const activeCount = (await redis(["ZCARD", "active_tokens"])) as number;
  const queueLength = (await redis(["ZCARD", "queue"])) as number;

  // ── Check if this token was already let in ──────────────────────────────
  const isActive = await redis(["EXISTS", `active:${token}`]);
  if (isActive) {
    return NextResponse.json({ admitted: true });
  }

  // ── Admit next batch if there's capacity ───────────────────────────────
  const slots = MAX_ACTIVE_USERS - activeCount;
  if (slots > 0) {
    const toAdmit = await redis([
      "ZRANGE",
      "queue",
      0,
      Math.min(slots, BATCH_ADMIT) - 1,
    ]) as string[];

    for (const t of toAdmit) {
      await redis(["SET", `active:${t}`, "1", "EX", SESSION_TTL_SECONDS]);
      await redis([
        "ZADD",
        "active_tokens",
        Date.now() + SESSION_TTL_SECONDS * 1000,
        t,
      ]);
      await redis(["ZREM", "queue", t]);
    }

    // If this token was just admitted
    if (toAdmit.includes(token)) {
      return NextResponse.json({ admitted: true });
    }
  }

  // ── Return queue position ───────────────────────────────────────────────
  const rank = (await redis(["ZRANK", "queue", token])) as number | null;

  if (rank === null) {
    // Token not in queue and not active — expired or invalid
    return NextResponse.json({ error: "Session expired" }, { status: 410 });
  }

  const position = rank + 1;
  // Rough estimate: BATCH_ADMIT users every 30 seconds
  const estimatedSeconds = Math.ceil((position / BATCH_ADMIT) * 30);

  return NextResponse.json({
    admitted: false,
    position,
    total: queueLength,
    estimatedSeconds,
    activeCount,
  });
}
