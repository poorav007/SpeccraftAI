import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  Image,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import sampleCardsData from "./src/sampleCards.json";
import {
  STORAGE_KEYS,
  askMobileAiAboutChange,
  buildDemoReviewPackage,
  exportDecisionBundle,
  recordReviewDecision,
  requiresApprovalRationale,
  summarizeSessionProgress,
  validateReviewPackage,
} from "./src/cardUtils";

const MONO_FONT = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
const THEME_KEY = "speccraft_mobile_theme";

const THEMES = {
  dark: {
    canvas: "#202020",
    surface: "#272727",
    elevated: "#333333",
    border: "#404040",
    borderStrong: "#737373",
    textPrimary: "#E5E5E5",
    textSecondary: "#B3B3B3",
    textMuted: "#A0A0A0",
    accent: "#8AB4F8",
    accentSubtle: "rgba(138, 180, 248, 0.12)",
    get: "#6FCF97",
    getBg: "rgba(111, 207, 151, 0.12)",
    getBorder: "rgba(111, 207, 151, 0.34)",
    post: "#8AB4F8",
    postBg: "rgba(138, 180, 248, 0.12)",
    postBorder: "rgba(138, 180, 248, 0.34)",
    put: "#E9B96E",
    putBg: "rgba(233, 185, 110, 0.12)",
    putBorder: "rgba(233, 185, 110, 0.34)",
    breaking: "#F08A8A",
    breakingBg: "rgba(240, 138, 138, 0.12)",
    breakingBorder: "rgba(240, 138, 138, 0.34)",
    other: "#B3B3B3",
    otherBg: "rgba(179, 179, 179, 0.12)",
    otherBorder: "rgba(179, 179, 179, 0.28)",
  },
  light: {
    canvas: "#FFFFFF",
    surface: "#F6F5F4",
    elevated: "#F1EDE9",
    border: "#DEDEDE",
    borderStrong: "#767676",
    textPrimary: "#121212",
    textSecondary: "#555555",
    textMuted: "#666666",
    accent: "#0A68A5",
    accentSubtle: "rgba(10, 104, 165, 0.08)",
    get: "#167548",
    getBg: "rgba(22, 117, 72, 0.10)",
    getBorder: "rgba(22, 117, 72, 0.28)",
    post: "#1D4ED8",
    postBg: "rgba(29, 78, 216, 0.10)",
    postBorder: "rgba(29, 78, 216, 0.28)",
    put: "#925600",
    putBg: "rgba(146, 86, 0, 0.10)",
    putBorder: "rgba(146, 86, 0, 0.28)",
    breaking: "#B42339",
    breakingBg: "rgba(180, 35, 57, 0.10)",
    breakingBorder: "rgba(180, 35, 57, 0.28)",
    other: "#555555",
    otherBg: "rgba(85, 85, 85, 0.10)",
    otherBorder: "rgba(85, 85, 85, 0.25)",
  },
};

function getMethodColors(method, palette) {
  const m = String(method || "").toUpperCase();
  if (m === "GET") return { color: palette.get, bg: palette.getBg, border: palette.getBorder };
  if (m === "POST") return { color: palette.post, bg: palette.postBg, border: palette.postBorder };
  if (m === "PUT" || m === "PATCH") return { color: palette.put, bg: palette.putBg, border: palette.putBorder };
  if (m === "DELETE") return { color: palette.breaking, bg: palette.breakingBg, border: palette.breakingBorder };
  return { color: palette.other, bg: palette.otherBg, border: palette.otherBorder };
}

function formatVal(obj) {
  if (!obj || !obj.present) return "absent";
  if (obj.value === null) return "null";
  if (typeof obj.value === "string") return obj.value;
  try {
    return JSON.stringify(obj.value);
  } catch {
    return String(obj.value);
  }
}

export default function App() {
  const [theme, setTheme] = useState("dark");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [screenWidth, setScreenWidth] = useState(() => Dimensions.get("window").width);
  const [view, setView] = useState("inbox"); // "inbox" | "review" | "history"
  const [reviewSubview, setReviewSubview] = useState("deck"); // "deck" | "summary"
  const [lanIp, setLanIp] = useState("");
  const [showSettings, setShowSettings] = useState(false);

  const [sessions, setSessions] = useState({});
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [storageWarning, setStorageWarning] = useState("");
  const [statusMsg, setStatusMsg] = useState("");

  // Import modal/box state
  const [showImportBox, setShowImportBox] = useState(false);
  const [importText, setImportText] = useState("");

  // Action modals: reason/ack, detail, AI
  const [pendingAction, setPendingAction] = useState(null); // { status, change }
  const [actionReason, setActionReason] = useState("");
  const [riskAck, setRiskAck] = useState(false);
  const [detailChange, setDetailChange] = useState(null);
  const [aiResponse, setAiResponse] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [undoSnapshot, setUndoSnapshot] = useState(null);
  const [exportedBundleText, setExportedBundleText] = useState("");

  const pan = useRef(new Animated.ValueXY()).current;
  const isTransitioningRef = useRef(false);
  const palette = THEMES[theme] || THEMES.dark;
  const swipeThreshold = Math.max(85, screenWidth * 0.28);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const subMotion = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduceMotion);
    const subDim = Dimensions.addEventListener?.("change", ({ window }) => {
      if (window?.width) setScreenWidth(window.width);
    });

    async function hydrate() {
      try {
        const [savedUrl, savedTheme, savedStore] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.LAN_URL),
          AsyncStorage.getItem(THEME_KEY),
          AsyncStorage.getItem(STORAGE_KEYS.SESSIONS),
        ]);
        if (savedUrl) setLanIp(savedUrl);
        if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
        if (savedStore) {
          const parsed = JSON.parse(savedStore);
          if (parsed && typeof parsed === "object") {
            setSessions(parsed.sessions || {});
            if (parsed.activeSessionId && parsed.sessions?.[parsed.activeSessionId]) {
              setActiveSessionId(parsed.activeSessionId);
            }
          }
        }
      } catch {
        setStorageWarning("Storage unavailable — changes remain in memory until exported.");
      }
    }
    hydrate();
    return () => {
      subMotion?.remove?.();
      subDim?.remove?.();
    };
  }, []);

  async function persistStore(nextSessions, nextActiveId) {
    setSessions(nextSessions);
    setActiveSessionId(nextActiveId);
    try {
      await AsyncStorage.setItem(
        STORAGE_KEYS.SESSIONS,
        JSON.stringify({ sessions: nextSessions, activeSessionId: nextActiveId })
      );
      setStorageWarning("");
    } catch {
      setStorageWarning("Unable to save to device storage — export decisions manually.");
    }
  }

  async function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      await AsyncStorage.setItem(THEME_KEY, next);
    } catch {
      // Ignore theme storage errors
    }
  }

  const activeSession = activeSessionId ? sessions[activeSessionId] || null : null;
  const activePkg = activeSession?.pkg || null;
  const changes = activePkg?.changes || [];
  const decisionsByChangeId = activeSession?.decisionsByChangeId || {};
  const progress = useMemo(
    () => (activePkg ? summarizeSessionProgress(activePkg, decisionsByChangeId) : null),
    [activePkg, decisionsByChangeId]
  );

  const activeChange = useMemo(() => {
    if (!changes.length) return null;
    if (activeSession?.currentChangeId) {
      const exact = changes.find((c) => c.change_id === activeSession.currentChangeId);
      if (exact) return exact;
    }
    return changes.find((c) => !decisionsByChangeId[c.change_id]) || null;
  }, [changes, activeSession?.currentChangeId, decisionsByChangeId]);

  function openSession(sessionId) {
    setActiveSessionId(sessionId);
    setReviewSubview("deck");
    setExportedBundleText("");
    setUndoSnapshot(null);
    setView("review");
    void persistStore(sessions, sessionId);
  }

  async function handleImportPackageText() {
    let parsed;
    try {
      parsed = JSON.parse(importText);
    } catch {
      setStatusMsg("Invalid JSON. Paste the full Review Package JSON from desktop.");
      return;
    }
    const check = validateReviewPackage(parsed);
    if (!check.ok) {
      setStatusMsg(check.error);
      return;
    }
    const pkg = check.pkg;
    const nextSession = {
      id: pkg.session_id,
      pkg,
      decisionsByChangeId: sessions[pkg.session_id]?.decisionsByChangeId || {},
      currentChangeId: pkg.changes[0]?.change_id || null,
      exportedAt: null,
      updatedAt: new Date().toISOString(),
    };
    const nextSessions = { ...sessions, [pkg.session_id]: nextSession };
    await persistStore(nextSessions, pkg.session_id);
    setImportText("");
    setShowImportBox(false);
    setReviewSubview("deck");
    setView("review");
    setStatusMsg(`Imported ${pkg.project_name} (${pkg.changes.length} changes).`);
  }

  async function handleStartDemo() {
    const demoPkg = buildDemoReviewPackage(sampleCardsData);
    const nextSession = {
      id: demoPkg.session_id,
      pkg: demoPkg,
      decisionsByChangeId: {},
      currentChangeId: demoPkg.changes[0]?.change_id || null,
      exportedAt: null,
      updatedAt: new Date().toISOString(),
    };
    const nextSessions = { ...sessions, [demoPkg.session_id]: nextSession };
    await persistStore(nextSessions, demoPkg.session_id);
    setReviewSubview("deck");
    setView("review");
    setStatusMsg("Loaded isolated Demo sample session (cannot be attached to real PRs).");
  }

  async function commitDecision(change, { status, reason = "", riskAcknowledged = false }) {
    if (!activeSession || !activePkg || isTransitioningRef.current) return;
    isTransitioningRef.current = true;
    try {
      const prevDecisions = activeSession.decisionsByChangeId || {};
      const res = recordReviewDecision(prevDecisions, activePkg, change, {
        status,
        reason,
        riskAcknowledged,
      });
      if (!res.ok) {
        setStatusMsg(res.error);
        return;
      }

      setUndoSnapshot({
        sessionId: activeSession.id,
        prevDecisions,
        prevChangeId: activeSession.currentChangeId,
      });

      const nextPending =
        changes.find((c) => c.change_id !== change.change_id && !res.decisionsByChangeId[c.change_id]) || null;
      const nextSession = {
        ...activeSession,
        decisionsByChangeId: res.decisionsByChangeId,
        currentChangeId: nextPending?.change_id || null,
        updatedAt: new Date().toISOString(),
      };
      const nextSessions = { ...sessions, [activeSession.id]: nextSession };
      await persistStore(nextSessions, activeSession.id);
      pan.setValue({ x: 0, y: 0 });
      setStatusMsg("");
    } finally {
      isTransitioningRef.current = false;
    }
  }

  async function handleUndoLast() {
    if (!undoSnapshot || undoSnapshot.sessionId !== activeSession?.id) return;
    const nextSession = {
      ...activeSession,
      decisionsByChangeId: undoSnapshot.prevDecisions,
      currentChangeId: undoSnapshot.prevChangeId,
      updatedAt: new Date().toISOString(),
    };
    await persistStore({ ...sessions, [activeSession.id]: nextSession }, activeSession.id);
    setUndoSnapshot(null);
  }

  function triggerDecisionFlow(status, change = activeChange) {
    if (!change || isTransitioningRef.current) return;
    if (status === "deferred") {
      void commitDecision(change, { status: "deferred", reason: "Deferred for later review" });
      return;
    }
    if (status === "changes_requested" || requiresApprovalRationale(change)) {
      setPendingAction({ status, change });
      setActionReason(decisionsByChangeId[change.change_id]?.reason || "");
      setRiskAck(false);
      return;
    }
    void commitDecision(change, { status: "approved", reason: "Non-breaking change approved" });
  }

  function completeSwipe(direction) {
    if (!activeChange || isTransitioningRef.current) return;
    if (reduceMotion) {
      triggerDecisionFlow(direction === "approved" ? "approved" : "changes_requested", activeChange);
      return;
    }
    const toX = direction === "approved" ? screenWidth + 60 : -screenWidth - 60;
    Animated.timing(pan, {
      toValue: { x: toX, y: 0 },
      duration: 150,
      useNativeDriver: false,
    }).start(() => {
      pan.setValue({ x: 0, y: 0 });
      triggerDecisionFlow(direction === "approved" ? "approved" : "changes_requested", activeChange);
    });
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          Boolean(activeChange) && Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: Animated.event([null, { dx: pan.x }], { useNativeDriver: false }),
        onPanResponderRelease: (_, g) => {
          if (g.dx > swipeThreshold) completeSwipe("approved");
          else if (g.dx < -swipeThreshold) completeSwipe("changes_requested");
          else {
            Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 7, useNativeDriver: false }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 7, useNativeDriver: false }).start();
        },
      }),
    [activeChange, swipeThreshold, reduceMotion]
  );

  async function handleExportBundle() {
    if (!activePkg || !activeSession) return;
    const bundle = exportDecisionBundle(activePkg, decisionsByChangeId);
    setExportedBundleText(JSON.stringify(bundle, null, 2));
    const nextSession = { ...activeSession, exportedAt: new Date().toISOString() };
    await persistStore({ ...sessions, [activeSession.id]: nextSession }, activeSession.id);
  }

  async function handleAskAi(change, question) {
    setAiLoading(true);
    const res = await askMobileAiAboutChange(lanIp, change, question);
    setAiLoading(false);
    setAiResponse(res);
  }

  const sessionList = Object.values(sessions).sort((a, b) =>
    String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""))
  );

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.safe, { backgroundColor: palette.canvas }]} edges={["top", "bottom"]}>
        <StatusBar style={theme === "dark" ? "light" : "dark"} />

        {/* Header */}
        <View style={[styles.header, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
          <View style={styles.brandRow}>
            <Image source={require("./assets/speccraft-logo.webp")} style={styles.logo} accessible={false} />
            <View>
              <Text style={[styles.brandTitle, { color: palette.textPrimary }]}>SpecCraft AI</Text>
              <Text style={[styles.brandSub, { color: palette.textMuted }]}>API Swipe Reviewer</Text>
            </View>
          </View>
          <View style={styles.headerTabs}>
            {["inbox", "review", "history"].map((tab) => (
              <TouchableOpacity
                key={tab}
                accessibilityRole="tab"
                accessibilityState={{ selected: view === tab }}
                onPress={() => setView(tab)}
                style={[
                  styles.tabBtn,
                  {
                    backgroundColor: view === tab ? palette.accentSubtle : "transparent",
                    borderColor: view === tab ? palette.accent : palette.border,
                  },
                ]}
              >
                <Text style={{ color: view === tab ? palette.accent : palette.textSecondary, fontSize: 12, fontWeight: "600" }}>
                  {tab === "inbox" ? "Inbox" : tab === "review" ? "Review" : "History"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {Boolean(storageWarning || statusMsg) && (
          <View style={[styles.banner, { backgroundColor: palette.elevated, borderBottomColor: palette.border }]}>
            <Text style={{ color: palette.textPrimary, fontSize: 12 }}>{storageWarning || statusMsg}</Text>
          </View>
        )}

        {/* INBOX VIEW */}
        {view === "inbox" && (
          <ScrollView contentContainerStyle={styles.scrollBody}>
            <View style={styles.actionRow}>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={() => setShowImportBox((v) => !v)}
                style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
              >
                <Text style={styles.primaryBtnText}>
                  {showImportBox ? "Close Import" : "Import Review Package"}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                onPress={handleStartDemo}
                style={[styles.secondaryBtn, { borderColor: palette.borderStrong, backgroundColor: palette.surface }]}
              >
                <Text style={{ color: palette.textPrimary, fontWeight: "600", fontSize: 13 }}>Try Demo</Text>
              </TouchableOpacity>
            </View>

            {showImportBox && (
              <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Paste Desktop Review Package JSON</Text>
                <Text style={{ color: palette.textMuted, fontSize: 12, marginBottom: 8 }}>
                  Copy JSON from Change Review → Review on mobile on your desktop.
                </Text>
                <TextInput
                  multiline
                  value={importText}
                  onChangeText={setImportText}
                  placeholder='{"schema_version": 1, "kind": "speccraft.review_package", ...}'
                  placeholderTextColor={palette.textMuted}
                  style={[styles.textArea, { color: palette.textPrimary, borderColor: palette.border, backgroundColor: palette.canvas }]}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={handleImportPackageText}
                  style={[styles.primaryBtn, { backgroundColor: palette.accent, marginTop: 8 }]}
                >
                  <Text style={styles.primaryBtnText}>Load Review Session</Text>
                </TouchableOpacity>
              </View>
            )}

            <Text style={[styles.sectionTitle, { color: palette.textPrimary, marginTop: 8 }]}>
              Local Review Sessions ({sessionList.length})
            </Text>
            {sessionList.length === 0 ? (
              <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                <Text style={{ color: palette.textSecondary, fontSize: 13 }}>
                  No local review packages yet. Import a review package from desktop Change Review or try the isolated Demo deck.
                </Text>
              </View>
            ) : (
              sessionList.map((sess) => {
                const prog = summarizeSessionProgress(sess.pkg, sess.decisionsByChangeId);
                return (
                  <TouchableOpacity
                    key={sess.id}
                    accessibilityRole="button"
                    onPress={() => openSession(sess.id)}
                    style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
                  >
                    <View style={styles.rowBetween}>
                      <Text style={{ color: palette.textPrimary, fontWeight: "700", fontSize: 14 }}>
                        {sess.pkg.project_name}
                      </Text>
                      <Text style={{ color: sess.pkg.source_mode === "demo" ? palette.put : palette.accent, fontSize: 11, fontWeight: "600" }}>
                        {sess.pkg.source_mode === "demo" ? "DEMO" : "LOCAL PACKAGE"}
                      </Text>
                    </View>
                    <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>
                      {sess.pkg.baseline?.revision} → {sess.pkg.target?.revision} · {prog.decided}/{prog.total} decided · {prog.deferred} deferred
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}

            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => setShowSettings((v) => !v)}
              style={[styles.secondaryBtn, { borderColor: palette.border, marginTop: 12 }]}
            >
              <Text style={{ color: palette.textSecondary, fontSize: 12 }}>
                {showSettings ? "Hide Settings" : "Settings (Theme & Optional AI Backend URL)"}
              </Text>
            </TouchableOpacity>

            {showSettings && (
              <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                <TouchableOpacity onPress={toggleTheme} style={[styles.secondaryBtn, { borderColor: palette.borderStrong, marginBottom: 10 }]}>
                  <Text style={{ color: palette.textPrimary, fontSize: 13 }}>
                    Switch to {theme === "dark" ? "Light" : "Dark"} Theme
                  </Text>
                </TouchableOpacity>
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginBottom: 4 }}>
                  Optional Backend URL (for Ask AI Assistant only):
                </Text>
                <TextInput
                  value={lanIp}
                  onChangeText={async (txt) => {
                    setLanIp(txt);
                    try { await AsyncStorage.setItem(STORAGE_KEYS.LAN_URL, txt); } catch {}
                  }}
                  placeholder="http://192.168.1.42:8000"
                  placeholderTextColor={palette.textMuted}
                  style={[styles.input, { color: palette.textPrimary, borderColor: palette.border, backgroundColor: palette.canvas }]}
                />
              </View>
            )}
          </ScrollView>
        )}

        {/* ACTIVE REVIEW VIEW */}
        {view === "review" && (
          <View style={{ flex: 1 }}>
            {!activePkg ? (
              <View style={styles.centerEmpty}>
                <Text style={{ color: palette.textSecondary, marginBottom: 12 }}>Select or import a review package from Inbox.</Text>
                <TouchableOpacity onPress={() => setView("inbox")} style={[styles.primaryBtn, { backgroundColor: palette.accent }]}>
                  <Text style={styles.primaryBtnText}>Go to Inbox</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={[styles.subHeader, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
                  <View>
                    <Text style={{ color: palette.textPrimary, fontWeight: "700", fontSize: 14 }}>
                      {activePkg.project_name} {activePkg.source_mode === "demo" ? "(Demo)" : ""}
                    </Text>
                    <Text style={{ color: palette.textMuted, fontSize: 11 }}>
                      {activePkg.baseline?.revision} → {activePkg.target?.revision} · {progress.decided}/{progress.total} decided · {progress.deferred} deferred
                    </Text>
                  </View>
                  <TouchableOpacity
                    accessibilityRole="button"
                    onPress={() => setReviewSubview((s) => (s === "deck" ? "summary" : "deck"))}
                    style={[styles.tabBtn, { borderColor: palette.borderStrong }]}
                  >
                    <Text style={{ color: palette.accent, fontSize: 12, fontWeight: "600" }}>
                      {reviewSubview === "deck" ? "Summary" : "Back to Deck"}
                    </Text>
                  </TouchableOpacity>
                </View>

                {reviewSubview === "deck" ? (
                  activeChange ? (
                    <ScrollView contentContainerStyle={styles.scrollBody}>
                      <Animated.View
                        {...panResponder.panHandlers}
                        style={[
                          styles.card,
                          {
                            backgroundColor: palette.surface,
                            borderColor: palette.borderStrong,
                            transform: [{ translateX: pan.x }],
                          },
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <View style={[styles.methodBadge, { backgroundColor: getMethodColors(activeChange.method, palette).bg, borderColor: getMethodColors(activeChange.method, palette).border }]}>
                            <Text style={{ color: getMethodColors(activeChange.method, palette).color, fontWeight: "700", fontSize: 12 }}>
                              {activeChange.method}
                            </Text>
                          </View>
                          <Text style={{ color: activeChange.severity === "breaking" ? palette.breaking : palette.put, fontWeight: "700", fontSize: 11 }}>
                            {String(activeChange.severity || "unknown").replace(/_/g, " ").toUpperCase()}
                          </Text>
                        </View>

                        <Text style={[styles.pathText, { color: palette.textPrimary }]}>{activeChange.path}</Text>
                        <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 8 }}>{activeChange.rule_reason}</Text>
                        <Text style={[styles.pointerText, { color: palette.textMuted }]}>{activeChange.pointer}</Text>

                        <View style={[styles.diffBox, { backgroundColor: palette.elevated, borderColor: palette.border }]}>
                          <Text style={{ color: palette.breaking, fontFamily: MONO_FONT, fontSize: 12 }}>
                            BEFORE: {formatVal(activeChange.before)}
                          </Text>
                          <Text style={{ color: palette.get, fontFamily: MONO_FONT, fontSize: 12, marginTop: 4 }}>
                            AFTER: {formatVal(activeChange.after)}
                          </Text>
                        </View>

                        <View style={[styles.actionRow, { marginTop: 10 }]}>
                          <TouchableOpacity
                            accessibilityRole="button"
                            onPress={() => { setAiResponse(null); setDetailChange(activeChange); }}
                            style={[styles.secondaryBtn, { borderColor: palette.borderStrong }]}
                          >
                            <Text style={{ color: palette.textPrimary, fontSize: 12, fontWeight: "600" }}>View Evidence &amp; AI</Text>
                          </TouchableOpacity>
                        </View>
                      </Animated.View>

                      <View style={styles.decisionRow}>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="Request changes"
                          onPress={() => triggerDecisionFlow("changes_requested")}
                          style={[styles.decisionBtn, { borderColor: palette.breakingBorder, backgroundColor: palette.breakingBg }]}
                        >
                          <Text style={{ color: palette.breaking, fontWeight: "700", fontSize: 13 }}>Request changes</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="Defer change"
                          onPress={() => triggerDecisionFlow("deferred")}
                          style={[styles.decisionBtn, { borderColor: palette.putBorder, backgroundColor: palette.putBg }]}
                        >
                          <Text style={{ color: palette.put, fontWeight: "700", fontSize: 13 }}>Defer</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel="Approve change"
                          onPress={() => triggerDecisionFlow("approved")}
                          style={[styles.decisionBtn, { borderColor: palette.getBorder, backgroundColor: palette.getBg }]}
                        >
                          <Text style={{ color: palette.get, fontWeight: "700", fontSize: 13 }}>Approve</Text>
                        </TouchableOpacity>
                      </View>

                      <View style={styles.rowBetween}>
                        <TouchableOpacity
                          disabled={!undoSnapshot}
                          onPress={handleUndoLast}
                          style={[styles.secondaryBtn, { borderColor: palette.border, opacity: undoSnapshot ? 1 : 0.45 }]}
                        >
                          <Text style={{ color: palette.textPrimary, fontSize: 12 }}>Undo</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setReviewSubview("summary")}
                          style={[styles.secondaryBtn, { borderColor: palette.border }]}
                        >
                          <Text style={{ color: palette.textPrimary, fontSize: 12 }}>View all ({changes.length})</Text>
                        </TouchableOpacity>
                      </View>
                    </ScrollView>
                  ) : (
                    <View style={styles.centerEmpty}>
                      <Text style={{ color: palette.textPrimary, fontWeight: "700", fontSize: 16, marginBottom: 6 }}>
                        All changes reviewed
                      </Text>
                      <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 14 }}>
                        Approved: {progress.approved} · Changes requested: {progress.changes_requested} · Deferred: {progress.deferred}
                      </Text>
                      <TouchableOpacity
                        onPress={() => setReviewSubview("summary")}
                        style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                      >
                        <Text style={styles.primaryBtnText}>Open Summary &amp; Export Decisions</Text>
                      </TouchableOpacity>
                    </View>
                  )
                ) : (
                  /* SUMMARY SUBVIEW */
                  <ScrollView contentContainerStyle={styles.scrollBody}>
                    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                      <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Review Summary</Text>
                      <Text style={{ color: palette.textSecondary, fontSize: 12 }}>
                        Approved: {progress.approved} · Changes Requested: {progress.changes_requested} · Deferred: {progress.deferred} · Pending: {progress.pending}
                      </Text>
                      <TouchableOpacity
                        onPress={handleExportBundle}
                        style={[styles.primaryBtn, { backgroundColor: palette.accent, marginTop: 10 }]}
                      >
                        <Text style={styles.primaryBtnText}>Export Decisions JSON</Text>
                      </TouchableOpacity>
                      {Boolean(exportedBundleText) && (
                        <TextInput
                          multiline
                          editable={false}
                          selectTextOnFocus
                          value={exportedBundleText}
                          style={[styles.textArea, { marginTop: 10, color: palette.textPrimary, borderColor: palette.border, backgroundColor: palette.canvas }]}
                        />
                      )}
                    </View>

                    {changes.map((ch) => {
                      const dec = decisionsByChangeId[ch.change_id];
                      return (
                        <View key={ch.change_id} style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                          <View style={styles.rowBetween}>
                            <Text style={{ color: palette.textPrimary, fontWeight: "700", fontSize: 13 }}>
                              {ch.method} {ch.path}
                            </Text>
                            <Text style={{ color: palette.accent, fontSize: 11, fontWeight: "600" }}>
                              {dec?.status || "pending"}
                            </Text>
                          </View>
                          {Boolean(dec?.reason) && (
                            <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 4 }}>Reason: {dec.reason}</Text>
                          )}
                          <TouchableOpacity
                            onPress={() => triggerDecisionFlow("changes_requested", ch)}
                            style={[styles.secondaryBtn, { borderColor: palette.border, marginTop: 8, alignSelf: "flex-start" }]}
                          >
                            <Text style={{ color: palette.textPrimary, fontSize: 12 }}>Edit Decision</Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}
              </>
            )}
          </View>
        )}

        {/* HISTORY VIEW */}
        {view === "history" && (
          <ScrollView contentContainerStyle={styles.scrollBody}>
            <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>Exported &amp; Recent Sessions</Text>
            {sessionList.map((sess) => (
              <TouchableOpacity
                key={sess.id}
                onPress={() => openSession(sess.id)}
                style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
              >
                <Text style={{ color: palette.textPrimary, fontWeight: "700" }}>{sess.pkg.project_name}</Text>
                <Text style={{ color: palette.textSecondary, fontSize: 12 }}>
                  {sess.exportedAt ? `Exported ${new Date(sess.exportedAt).toLocaleString()}` : "Draft in progress"}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* REASON / HIGH-RISK ACKNOWLEDGEMENT MODAL */}
        <Modal visible={Boolean(pendingAction)} transparent animationType="fade" onRequestClose={() => setPendingAction(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: palette.surface, borderColor: palette.borderStrong }]}>
              <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
                {pendingAction?.status === "changes_requested" ? "Request Changes (Reason Required)" : "Confirm Risky Change Approval"}
              </Text>
              <Text style={{ color: palette.textSecondary, fontSize: 12, marginBottom: 8 }}>
                {pendingAction?.change?.method} {pendingAction?.change?.path} ({pendingAction?.change?.severity})
              </Text>
              {pendingAction?.status === "approved" && (
                <TouchableOpacity
                  onPress={() => setRiskAck((v) => !v)}
                  style={[styles.secondaryBtn, { borderColor: riskAck ? palette.get : palette.borderStrong, marginBottom: 8 }]}
                >
                  <Text style={{ color: palette.textPrimary, fontSize: 12 }}>
                    {riskAck ? "[x] I acknowledge this breaking/unknown risk" : "[ ] Acknowledge breaking/unknown risk"}
                  </Text>
                </TouchableOpacity>
              )}
              <TextInput
                multiline
                value={actionReason}
                onChangeText={setActionReason}
                placeholder="Write clear rationale..."
                placeholderTextColor={palette.textMuted}
                style={[styles.textArea, { minHeight: 80, color: palette.textPrimary, borderColor: palette.border, backgroundColor: palette.canvas }]}
              />
              <View style={[styles.actionRow, { marginTop: 10 }]}>
                <TouchableOpacity
                  onPress={() => setPendingAction(null)}
                  style={[styles.secondaryBtn, { borderColor: palette.border }]}
                >
                  <Text style={{ color: palette.textPrimary }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const target = pendingAction;
                    setPendingAction(null);
                    void commitDecision(target.change, {
                      status: target.status,
                      reason: actionReason,
                      riskAcknowledged: riskAck,
                    });
                  }}
                  style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                >
                  <Text style={styles.primaryBtnText}>Confirm</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* DETAIL & BOUNDED AI MODAL */}
        <Modal visible={Boolean(detailChange)} transparent animationType="slide" onRequestClose={() => setDetailChange(null)}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: palette.surface, borderColor: palette.borderStrong, maxHeight: "85%" }]}>
              <ScrollView>
                <Text style={[styles.sectionTitle, { color: palette.textPrimary }]}>
                  {detailChange?.method} {detailChange?.path}
                </Text>
                <Text style={{ color: palette.textMuted, fontFamily: MONO_FONT, fontSize: 11, marginBottom: 8 }}>
                  {detailChange?.pointer}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 13, marginBottom: 8 }}>{detailChange?.rule_reason}</Text>
                <Text style={{ color: palette.textPrimary, fontWeight: "600", fontSize: 12, marginBottom: 4 }}>Ask AI Assistant (Bounded Context)</Text>
                <View style={styles.actionRow}>
                  {[
                    "Why is this breaking?",
                    "How should callers migrate?",
                  ].map((q) => (
                    <TouchableOpacity
                      key={q}
                      disabled={aiLoading}
                      onPress={() => handleAskAi(detailChange, q)}
                      style={[styles.secondaryBtn, { borderColor: palette.borderStrong }]}
                    >
                      <Text style={{ color: palette.accent, fontSize: 12 }}>{q}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {aiLoading && <Text style={{ color: palette.textMuted, marginTop: 8 }}>Asking AI Assistant...</Text>}
                {aiResponse && (
                  <View style={[styles.diffBox, { marginTop: 8, backgroundColor: palette.elevated, borderColor: palette.border }]}>
                    <Text style={{ color: palette.textMuted, fontSize: 10, marginBottom: 4 }}>
                      {aiResponse.usedFallback ? "Deterministic Offline Explanation" : "AI Assistant"}
                    </Text>
                    <Text style={{ color: palette.textPrimary, fontSize: 12 }}>{aiResponse.text}</Text>
                  </View>
                )}
              </ScrollView>
              <TouchableOpacity
                onPress={() => setDetailChange(null)}
                style={[styles.primaryBtn, { backgroundColor: palette.accent, marginTop: 10 }]}
              >
                <Text style={styles.primaryBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  logo: { width: 28, height: 28, borderRadius: 6 },
  brandTitle: { fontSize: 14, fontWeight: "700" },
  brandSub: { fontSize: 11 },
  headerTabs: { flexDirection: "row", gap: 6 },
  tabBtn: { minHeight: 36, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, justifyContent: "center" },
  banner: { paddingHorizontal: 14, paddingVertical: 8, borderBottomWidth: 1 },
  scrollBody: { padding: 14, gap: 12 },
  subHeader: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  card: { padding: 14, borderRadius: 8, borderWidth: 1 },
  sectionTitle: { fontSize: 14, fontWeight: "700", marginBottom: 6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  actionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  primaryBtn: { minHeight: 48, paddingHorizontal: 14, borderRadius: 6, justifyContent: "center", alignItems: "center" },
  primaryBtnText: { color: "#202020", fontWeight: "700", fontSize: 13 },
  secondaryBtn: { minHeight: 44, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1, justifyContent: "center", alignItems: "center" },
  textArea: { minHeight: 110, borderWidth: 1, borderRadius: 6, padding: 10, fontFamily: MONO_FONT, fontSize: 12, textAlignVertical: "top" },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, fontFamily: MONO_FONT, fontSize: 12 },
  methodBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4, borderWidth: 1 },
  pathText: { fontFamily: MONO_FONT, fontSize: 15, fontWeight: "700", marginVertical: 8 },
  pointerText: { fontFamily: MONO_FONT, fontSize: 11, marginBottom: 8 },
  diffBox: { padding: 10, borderRadius: 6, borderWidth: 1 },
  decisionRow: { flexDirection: "row", gap: 8 },
  decisionBtn: { flex: 1, minHeight: 48, borderRadius: 6, borderWidth: 1, justifyContent: "center", alignItems: "center", paddingHorizontal: 6 },
  centerEmpty: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "center", padding: 16 },
  modalCard: { borderRadius: 8, borderWidth: 1, padding: 16 },
});
