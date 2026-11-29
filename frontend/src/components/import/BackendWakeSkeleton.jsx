import React from "react";
import { Radio } from "lucide-react";

/**
 * Accessible Screen 1 shimmer skeleton displayed while the Render free-tier
 * backend wakes from cold start (up to ~50s). Intentionally offers no manual
 * skip during warm-up; falls back to Local Mode automatically if the 50s
 * retry budget expires, and unlocks the connected Screen 1 immediately on 200 OK.
 */
export default function BackendWakeSkeleton({ elapsedSeconds = 0, maxWaitSeconds = 50 }) {
  const clampedElapsed = Math.min(Math.max(0, elapsedSeconds), maxWaitSeconds);
  const progressPct = Math.min(100, Math.round((clampedElapsed / maxWaitSeconds) * 100));

  return (
    <div
      className="sc-card overflow-hidden"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-3 p-4">
        <div className="d-flex align-items-center gap-3">
          <div className="sc-brand-mark" style={{ width: "34px", height: "34px" }} aria-hidden="true">
            <Radio size={17} />
          </div>
          <div>
            <h1 className="h5 mb-1 fw-bold">Waking up SpecCraft Cloud API...</h1>
            <p className="text-secondary small mb-0">
              Connecting to <code>speccraftai.onrender.com</code> &mdash; free-tier cold starts typically take 25&ndash;45s.
            </p>
          </div>
        </div>
        <span className="sc-status-pill sc-status-waking sc-tabular-nums">
          {clampedElapsed}s / {maxWaitSeconds}s
        </span>
      </div>

      <div className="card-body p-4">
        <div
          className="progress mb-4"
          style={{ height: "6px", backgroundColor: "var(--sc-elevated)" }}
          role="progressbar"
          aria-label="Backend startup retry window"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="progress-bar progress-bar-striped progress-bar-animated bg-primary"
            style={{ width: `${Math.max(8, progressPct)}%` }}
          />
        </div>

        {/* Mode selector pills skeleton */}
        <div className="d-flex flex-wrap gap-2 mb-4" aria-hidden="true">
          <div className="skeleton-block skeleton-pill" style={{ width: "175px", height: "36px" }} />
          <div className="skeleton-block skeleton-pill" style={{ width: "210px", height: "36px" }} />
          <div className="skeleton-block skeleton-pill" style={{ width: "155px", height: "36px" }} />
        </div>

        {/* Primary ingestion form skeleton */}
        <div className="mb-3" aria-hidden="true">
          <div className="skeleton-block mb-2" style={{ width: "36%", height: "16px" }} />
          <div className="skeleton-block mb-3" style={{ width: "100%", height: "44px" }} />
          <div className="skeleton-block mb-3" style={{ width: "58%", height: "14px" }} />
          <div className="skeleton-block" style={{ width: "100%", height: "148px" }} />
        </div>

        <div className="d-flex justify-content-between align-items-center mt-4" aria-hidden="true">
          <div className="skeleton-block" style={{ width: "220px", height: "14px" }} />
          <div className="skeleton-block skeleton-pill" style={{ width: "180px", height: "40px" }} />
        </div>
      </div>
    </div>
  );
}
