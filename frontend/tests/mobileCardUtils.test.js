import { describe, expect, it } from "vitest";
import sampleCards from "../../mobile/src/sampleCards.json";
import {
  buildDemoReviewPackage,
  exportDecisionBundle,
  normalizeLanBaseUrl,
  parsePrTarget,
  recordReviewDecision,
  recordSwipeDecision,
  summarizeDecisions,
  summarizeSessionProgress,
  validateReviewPackage,
} from "../../mobile/src/cardUtils.js";
import {
  buildMobileReviewPackage,
  reconcileDesktopDecisions,
} from "../src/utils/mobileReviewContract.js";

describe("Expo Go mobile swipe reviewer utilities", () => {
  it("normalizes laptop LAN IPs with :8000 while keeping HTTPS cloud URLs intact", () => {
    expect(normalizeLanBaseUrl("192.168.1.42")).toBe("http://192.168.1.42:8000");
    expect(normalizeLanBaseUrl("192.168.1.42:9000/")).toBe("http://192.168.1.42:9000");
    expect(normalizeLanBaseUrl("http://10.0.0.5:8000")).toBe("http://10.0.0.5:8000");
    expect(normalizeLanBaseUrl("https://speccraftai.onrender.com")).toBe(
      "https://speccraftai.onrender.com"
    );
    expect(normalizeLanBaseUrl("https://speccraftai.onrender.com/")).toBe(
      "https://speccraftai.onrender.com"
    );
    expect(normalizeLanBaseUrl("")).toBe("");
  });

  it("persists Approve and Block swipe decisions and summarizes counts", () => {
    const [cardA, cardB] = sampleCards.cards;
    let state = recordSwipeDecision({}, cardA, "blocked", "2026-11-28T00:00:00Z");
    state = recordSwipeDecision(state, cardB, "approved", "2026-11-28T00:01:00Z");

    const summary = summarizeDecisions(state);
    expect(summary).toEqual({ total: 2, approved: 1, blocked: 1 });
    expect(state[cardA.endpoint].decision).toBe("blocked");
    expect(state[cardB.endpoint].decision).toBe("approved");
  });

  it("ships valid offline sampleCards.json matching /api/ai/summarize-diff cards schema", () => {
    expect(sampleCards.cards.length).toBeGreaterThan(0);
    for (const card of sampleCards.cards) {
      expect(card).toHaveProperty("endpoint");
      expect(card).toHaveProperty("severity");
      expect(card).toHaveProperty("one_line_impact");
      expect(card).toHaveProperty("before");
      expect(card).toHaveProperty("after");
    }
  });

  it("parses GitHub PR targets cleanly for mobile PR comment loop", () => {
    expect(parsePrTarget("poorav007/SpeccraftAI#42")).toEqual({
      owner: "poorav007",
      repo: "SpeccraftAI",
      prNumber: 42,
    });
    expect(parsePrTarget("invalid-string")).toBeNull();
  });

  it("completes desktop-to-mobile-to-desktop review round trip with distinct change IDs and stale/demo guards", () => {
    const pkg = buildMobileReviewPackage({
      diffReport: {
        baselineId: "v1",
        targetId: "v2",
        changes: [
          {
            method: "POST",
            path: "/orders",
            field: "shipping_tier",
            change_type: "required_property_added",
            severity: "breaking",
            old_value: false,
            new_value: true,
            description: "Required shipping_tier added",
          },
          {
            method: "POST",
            path: "/orders",
            field: "coupon_code",
            change_type: "property_removed",
            severity: "non_breaking",
            old_value: "string",
            new_value: null,
            description: "Removed unused coupon_code",
          },
        ],
      },
      project: { projectId: "proj-1", workspaceTitle: "Checkout API", specRevision: 4 },
    });

    expect(pkg.changes).toHaveLength(2);
    expect(pkg.changes[0].change_id).not.toBe(pkg.changes[1].change_id);

    const validatedPkg = validateReviewPackage(pkg);
    expect(validatedPkg.ok).toBe(true);

    // Breaking approval requires acknowledgement + written rationale
    expect(
      recordReviewDecision({}, pkg, pkg.changes[0], { status: "approved", reason: "", riskAcknowledged: false }).ok
    ).toBe(false);

    let decisions = {};
    const r1 = recordReviewDecision(decisions, pkg, pkg.changes[0], {
      status: "changes_requested",
      reason: "Keep shipping_tier optional for v1 callers",
    });
    expect(r1.ok).toBe(true);
    decisions = r1.decisionsByChangeId;

    const r2 = recordReviewDecision(decisions, pkg, pkg.changes[1], {
      status: "deferred",
      reason: "Check analytics",
    });
    expect(r2.ok).toBe(true);
    decisions = r2.decisionsByChangeId;

    expect(summarizeSessionProgress(pkg, decisions)).toEqual({
      total: 2,
      approved: 0,
      changes_requested: 1,
      deferred: 1,
      decided: 2,
      pending: 0,
    });

    const bundle = exportDecisionBundle(pkg, decisions);
    const session = { id: pkg.session_id, package: pkg, importedDecisions: [], decisionsByChangeId: {} };

    // Demo decisions cannot enter a real project session
    const demoPkg = buildDemoReviewPackage(sampleCards);
    const demoBundle = exportDecisionBundle(demoPkg, {});
    expect(reconcileDesktopDecisions({ session, bundleRaw: demoBundle }).ok).toBe(false);

    // Real reconciliation succeeds and repeat import is idempotent
    const firstImport = reconcileDesktopDecisions({
      session,
      bundleRaw: bundle,
      currentComparisonFingerprint: pkg.comparison_fingerprint,
    });
    expect(firstImport.ok).toBe(true);
    expect(firstImport.newCount).toBe(2);
    expect(firstImport.isStale).toBe(false);

    const secondImport = reconcileDesktopDecisions({
      session: { ...session, importedDecisions: firstImport.importedDecisions, decisionsByChangeId: firstImport.decisionsByChangeId },
      bundleRaw: bundle,
      currentComparisonFingerprint: "cmp-different-target",
    });
    expect(secondImport.ok).toBe(true);
    expect(secondImport.newCount).toBe(0);
    expect(secondImport.isStale).toBe(true);
  });
});

