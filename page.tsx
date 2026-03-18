"use client";

import { useEffect, useState, useRef } from "react";
import { useRouter } from "next/navigation";

const POLL_INTERVAL_MS = 6000; // check every 6 seconds

interface QueueStatus {
  admitted?: boolean;
  position?: number;
  total?: number;
  estimatedSeconds?: number;
  error?: string;
}

function formatTime(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export default function WaitingRoomPage() {
  const router = useRouter();
  const [status, setStatus] = useState<QueueStatus>({});
  const [dots, setDots] = useState(0);
  const [progress, setProgress] = useState(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const dotsRef = useRef<NodeJS.Timeout | null>(null);

  async function checkStatus() {
    try {
      const res = await fetch("/api/waiting-room/status");

      if (res.status === 410) {
        setStatus({ error: "Your session expired. Please refresh to rejoin." });
        if (intervalRef.current) clearInterval(intervalRef.current);
        return;
      }

      const data: QueueStatus = await res.json();
      setStatus(data);

      if (data.admitted) {
        if (intervalRef.current) clearInterval(intervalRef.current);
        // Small delay so the user sees the "admitted" state before redirect
        setTimeout(() => router.replace("/"), 1200);
        return;
      }

      if (data.position && data.total) {
        setProgress(Math.round(((data.total - data.position) / data.total) * 100));
      }
    } catch {
      // Network blip — keep polling
    }
  }

  useEffect(() => {
    checkStatus();
    intervalRef.current = setInterval(checkStatus, POLL_INTERVAL_MS);
    dotsRef.current = setInterval(() => setDots((d) => (d + 1) % 4), 500);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (dotsRef.current) clearInterval(dotsRef.current);
    };
  }, []);

  const admitted = status.admitted;
  const expired = !!status.error;

  return (
    <div style={styles.page}>
      {/* Background noise texture */}
      <div style={styles.noise} />

      <div style={styles.card}>
        {/* Top accent bar */}
        <div style={styles.accent} />

        {/* Icon */}
        <div style={styles.iconWrap}>
          {admitted ? (
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle cx="18" cy="18" r="18" fill="#16a34a22" />
              <path d="M10 18l6 6 10-10" stroke="#16a34a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : expired ? (
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle cx="18" cy="18" r="18" fill="#dc262622" />
              <path d="M12 12l12 12M24 12L12 24" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          ) : (
            <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
              <circle cx="18" cy="18" r="16" stroke="#6366f1" strokeWidth="2" strokeDasharray="6 3" style={{ animation: "spin 8s linear infinite" }} />
              <circle cx="18" cy="18" r="7" fill="#6366f120" />
              <circle cx="18" cy="18" r="3" fill="#6366f1" />
            </svg>
          )}
        </div>

        {/* Heading */}
        <h1 style={styles.heading}>
          {admitted
            ? "You're in!"
            : expired
            ? "Session expired"
            : `Just a moment${".".repeat(dots)}`}
        </h1>

        {/* Subtext */}
        <p style={styles.sub}>
          {admitted
            ? "Redirecting you now…"
            : expired
            ? status.error
            : "We're managing high traffic right now. Your spot is reserved — please don't close this tab."}
        </p>

        {/* Queue info */}
        {!admitted && !expired && status.position !== undefined && (
          <>
            {/* Progress bar */}
            <div style={styles.barTrack}>
              <div
                style={{
                  ...styles.barFill,
                  width: `${Math.max(progress, 4)}%`,
                  transition: "width 1s ease",
                }}
              />
            </div>

            {/* Stats row */}
            <div style={styles.stats}>
              <div style={styles.stat}>
                <span style={styles.statValue}>{status.position}</span>
                <span style={styles.statLabel}>your position</span>
              </div>
              <div style={styles.statDivider} />
              <div style={styles.stat}>
                <span style={styles.statValue}>{status.total}</span>
                <span style={styles.statLabel}>in queue</span>
              </div>
              <div style={styles.statDivider} />
              <div style={styles.stat}>
                <span style={styles.statValue}>
                  ~{formatTime(status.estimatedSeconds ?? 0)}
                </span>
                <span style={styles.statLabel}>est. wait</span>
              </div>
            </div>
          </>
        )}

        {/* Admitted success state */}
        {admitted && (
          <div style={styles.successBadge}>Entering site…</div>
        )}

        {/* Expired: refresh button */}
        {expired && (
          <button style={styles.refreshBtn} onClick={() => router.replace("/")}>
            Refresh &amp; rejoin
          </button>
        )}

        {/* Footer note */}
        {!admitted && !expired && (
          <p style={styles.footer}>
            This page refreshes automatically every {POLL_INTERVAL_MS / 1000} seconds.
          </p>
        )}
      </div>

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Sora:wght@400;500;600&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeIn { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
      `}</style>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    minHeight: "100vh",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: "#0f0f12",
    fontFamily: "'Sora', sans-serif",
    padding: "24px",
    position: "relative",
    overflow: "hidden",
  },
  noise: {
    position: "absolute",
    inset: 0,
    backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.04'/%3E%3C/svg%3E")`,
    opacity: 0.4,
    pointerEvents: "none",
  },
  card: {
    background: "#18181f",
    border: "1px solid #2a2a36",
    borderRadius: "20px",
    padding: "48px 40px 40px",
    width: "100%",
    maxWidth: "440px",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "20px",
    animation: "fadeIn .4s ease both",
    position: "relative",
    overflow: "hidden",
  },
  accent: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: "3px",
    background: "linear-gradient(90deg, #6366f1, #8b5cf6, #a855f7)",
    borderRadius: "20px 20px 0 0",
  },
  iconWrap: {
    width: "64px",
    height: "64px",
    background: "#1e1e28",
    borderRadius: "50%",
    border: "1px solid #2a2a36",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  heading: {
    fontSize: "22px",
    fontWeight: 600,
    color: "#f0f0f4",
    letterSpacing: "-0.4px",
    textAlign: "center",
  },
  sub: {
    fontSize: "14px",
    color: "#7a7a8e",
    textAlign: "center",
    lineHeight: 1.65,
    maxWidth: "320px",
  },
  barTrack: {
    width: "100%",
    height: "6px",
    background: "#26262f",
    borderRadius: "99px",
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    background: "linear-gradient(90deg, #6366f1, #a855f7)",
    borderRadius: "99px",
  },
  stats: {
    display: "flex",
    alignItems: "center",
    gap: "0",
    background: "#1e1e28",
    border: "1px solid #2a2a36",
    borderRadius: "12px",
    padding: "16px 0",
    width: "100%",
  },
  stat: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: "4px",
  },
  statValue: {
    fontSize: "22px",
    fontWeight: 600,
    color: "#e0e0ec",
    letterSpacing: "-0.5px",
  },
  statLabel: {
    fontSize: "11px",
    color: "#55556a",
    textTransform: "uppercase",
    letterSpacing: "0.08em",
  },
  statDivider: {
    width: "1px",
    height: "36px",
    background: "#2a2a36",
  },
  successBadge: {
    background: "#16a34a18",
    color: "#4ade80",
    border: "1px solid #16a34a30",
    borderRadius: "8px",
    padding: "10px 20px",
    fontSize: "14px",
    fontWeight: 500,
  },
  refreshBtn: {
    background: "#6366f1",
    color: "#fff",
    border: "none",
    borderRadius: "10px",
    padding: "12px 28px",
    fontSize: "14px",
    fontWeight: 500,
    cursor: "pointer",
    letterSpacing: "0.01em",
  },
  footer: {
    fontSize: "12px",
    color: "#3d3d50",
    textAlign: "center",
  },
};
