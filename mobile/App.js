import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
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
  fetchDiffCardsFromLan,
  normalizeLanBaseUrl,
  parsePrTarget,
  postDecisionsToGithubPr,
  recordSwipeDecision,
  summarizeDecisions,
} from "./src/cardUtils";

const SCREEN_WIDTH = Dimensions.get("window").width;
const SWIPE_THRESHOLD = SCREEN_WIDTH * 0.28;
const MONO_FONT = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });
const THEME_KEY = "speccraft_mobile_theme";

const THEMES = {
  dark: {
    canvas: "#0B0D10",
    surface: "#12151A",
    elevated: "#191D24",
    border: "rgba(255, 255, 255, 0.10)",
    borderStrong: "rgba(255, 255, 255, 0.18)",
    textPrimary: "#F3F4F6",
    textSecondary: "#A6B0BE",
    textMuted: "#8E97A4",
    accent: "#3B82F6",
    accentSubtle: "rgba(59, 130, 246, 0.14)",
    get: "#34D399",
    getBg: "rgba(16, 185, 129, 0.14)",
    getBorder: "rgba(16, 185, 129, 0.35)",
    post: "#60A5FA",
    postBg: "rgba(59, 130, 246, 0.14)",
    postBorder: "rgba(59, 130, 246, 0.35)",
    put: "#FBBF24",
    putBg: "rgba(245, 158, 11, 0.14)",
    putBorder: "rgba(245, 158, 11, 0.35)",
    breaking: "#FB7185",
    breakingBg: "rgba(244, 63, 94, 0.14)",
    breakingBorder: "rgba(244, 63, 94, 0.38)",
    other: "#9CA3AF",
    otherBg: "rgba(156, 163, 175, 0.14)",
    otherBorder: "rgba(156, 163, 175, 0.30)",
  },
  light: {
    canvas: "#FAFAFA",
    surface: "#FFFFFF",
    elevated: "#F3F4F6",
    border: "#E5E7EB",
    borderStrong: "#D1D5DB",
    textPrimary: "#111827",
    textSecondary: "#4B5563",
    textMuted: "#525B68",
    accent: "#2563EB",
    accentSubtle: "rgba(37, 99, 235, 0.10)",
    get: "#047857",
    getBg: "rgba(16, 185, 129, 0.12)",
    getBorder: "rgba(4, 120, 87, 0.30)",
    post: "#1D4ED8",
    postBg: "rgba(59, 130, 246, 0.12)",
    postBorder: "rgba(29, 78, 216, 0.30)",
    put: "#B45309",
    putBg: "rgba(245, 158, 11, 0.12)",
    putBorder: "rgba(180, 83, 9, 0.30)",
    breaking: "#BE123C",
    breakingBg: "rgba(244, 63, 94, 0.12)",
    breakingBorder: "rgba(190, 18, 60, 0.32)",
    other: "#4B5563",
    otherBg: "rgba(107, 114, 128, 0.12)",
    otherBorder: "rgba(75, 85, 99, 0.28)",
  },
};

function parseCardEndpoint(endpointStr = "") {
  const trimmed = String(endpointStr).trim();
  const spaceIdx = trimmed.indexOf(" ");
  if (spaceIdx === -1) {
    return { method: "", path: trimmed || "/" };
  }
  return {
    method: trimmed.slice(0, spaceIdx).toUpperCase(),
    path: trimmed.slice(spaceIdx + 1).trim() || "/",
  };
}

function getMethodColors(method, palette) {
  const m = String(method || "").toUpperCase();
  if (m === "GET") return { color: palette.get, bg: palette.getBg, border: palette.getBorder };
  if (m === "POST") return { color: palette.post, bg: palette.postBg, border: palette.postBorder };
  if (m === "PUT" || m === "PATCH") return { color: palette.put, bg: palette.putBg, border: palette.putBorder };
  if (m === "DELETE") return { color: palette.breaking, bg: palette.breakingBg, border: palette.breakingBorder };
  return { color: palette.other, bg: palette.otherBg, border: palette.otherBorder };
}

export default function App() {
  const [theme, setTheme] = useState("dark");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [lanIp, setLanIp] = useState("https://speccraftai.onrender.com");
  const [prTarget, setPrTarget] = useState("poorav007/SpeccraftAI#1");
  const [showSettings, setShowSettings] = useState(false);
  const [cardsPayload, setCardsPayload] = useState(sampleCardsData);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [decisions, setDecisions] = useState({});
  const [sourceMode, setSourceMode] = useState("Offline sample cards.json");
  const [statusMsg, setStatusMsg] = useState("");

  const pan = useRef(new Animated.ValueXY()).current;
  const palette = THEMES[theme] || THEMES.dark;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", setReduceMotion);

    async function hydrateStorage() {
      try {
        const [savedUrl, savedDecisions, savedTheme] = await Promise.all([
          AsyncStorage.getItem(STORAGE_KEYS.LAN_URL),
          AsyncStorage.getItem(STORAGE_KEYS.DECISIONS),
          AsyncStorage.getItem(THEME_KEY),
        ]);
        if (savedUrl) setLanIp(savedUrl);
        if (savedDecisions) setDecisions(JSON.parse(savedDecisions));
        if (savedTheme === "light" || savedTheme === "dark") setTheme(savedTheme);
      } catch {
        // Ignore storage read errors in fresh Expo Go sandboxes
      }
    }
    hydrateStorage();
    return () => sub?.remove?.();
  }, []);

  async function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      await AsyncStorage.setItem(THEME_KEY, next);
    } catch {
      // Safe fallback
    }
  }

  const cards = cardsPayload.cards || [];
  const activeCard = cards[currentIndex] || null;
  const stats = useMemo(() => summarizeDecisions(decisions), [decisions]);

  async function persistDecisions(nextMap) {
    setDecisions(nextMap);
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.DECISIONS, JSON.stringify(nextMap));
    } catch {
      // Safe fallback
    }
  }

  async function commitDecision(direction) {
    if (!activeCard) return;
    const nextMap = recordSwipeDecision(decisions, activeCard, direction);
    await persistDecisions(nextMap);
    pan.setValue({ x: 0, y: 0 });
    setCurrentIndex((i) => i + 1);
  }

  function completeCardSwipe(direction) {
    if (!activeCard) return;
    if (reduceMotion) {
      commitDecision(direction);
      return;
    }
    const toX = direction === "approved" ? SCREEN_WIDTH + 80 : -SCREEN_WIDTH - 80;
    Animated.timing(pan, {
      toValue: { x: toX, y: 0 },
      duration: 180,
      useNativeDriver: false,
    }).start(() => {
      commitDecision(direction);
    });
  }

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => Boolean(activeCard),
        onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 8,
        onPanResponderMove: Animated.event([null, { dx: pan.x }], {
          useNativeDriver: false,
        }),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dx > SWIPE_THRESHOLD || gesture.vx > 0.65) {
            completeCardSwipe("approved");
          } else if (gesture.dx < -SWIPE_THRESHOLD || gesture.vx < -0.65) {
            completeCardSwipe("blocked");
          } else {
            Animated.spring(pan, {
              toValue: { x: 0, y: 0 },
              friction: 7,
              useNativeDriver: false,
            }).start();
          }
        },
      }),
    [activeCard, decisions, reduceMotion]
  );

  async function handleFetchFromLan() {
    const normalized = normalizeLanBaseUrl(lanIp);
    if (!normalized) {
      setStatusMsg("Enter a valid Backend URL or LAN IP (e.g. 192.168.1.42:8000)");
      return;
    }
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.LAN_URL, lanIp);
    } catch {
      // Ignore storage error
    }

    setStatusMsg(`Connecting to ${normalized}...`);
    const sampleDiffInput = {
      summary: { total_changes: sampleCardsData.cards.length, breaking_changes: 2 },
      changes: sampleCardsData.cards.map((c) => {
        const [method = "get", path = "/"] = c.endpoint.split(" ");
        return {
          path,
          method: method.toLowerCase(),
          is_breaking: c.severity === "breaking",
          description: c.one_line_impact,
          old_value: c.before,
          new_value: c.after,
        };
      }),
    };

    const res = await fetchDiffCardsFromLan(lanIp, sampleDiffInput);
    if (res.ok && res.data?.cards) {
      setCardsPayload(res.data);
      setCurrentIndex(0);
      setSourceMode(`Cloud/LAN (${normalized})`);
      setStatusMsg(`Loaded ${res.data.cards.length} card(s) via ${res.data.provider}`);
    } else {
      setCardsPayload(sampleCardsData);
      setSourceMode("Offline sample cards.json (fallback)");
      setStatusMsg(`Unreachable (${res.error}); using offline sample.`);
    }
  }

  async function handleResetSession() {
    setCurrentIndex(0);
    await persistDecisions({});
    setStatusMsg("Cleared review decisions.");
  }

  async function handlePostToGithubPr() {
    const parsed = parsePrTarget(prTarget);
    if (!parsed) {
      setStatusMsg("Enter PR target as owner/repo#number (e.g. poorav007/SpeccraftAI#12)");
      return;
    }
    setStatusMsg(`Posting review to ${parsed.owner}/${parsed.repo}#${parsed.prNumber}...`);
    const res = await postDecisionsToGithubPr(lanIp, {
      ...parsed,
      decisions,
    });
    if (res.ok && res.data?.posted) {
      setStatusMsg(`Posted PR comment: ${res.data.comment_url}`);
    } else if (res.ok) {
      setStatusMsg(`Generated PR review preview (${res.data?.reason || "token unset"}).`);
    } else {
      setStatusMsg(res.error);
    }
  }

  const cardRotate = reduceMotion
    ? "0deg"
    : pan.x.interpolate({
        inputRange: [-SCREEN_WIDTH / 2, 0, SCREEN_WIDTH / 2],
        outputRange: ["-7deg", "0deg", "7deg"],
        extrapolate: "clamp",
      });

  const activeParsed = activeCard ? parseCardEndpoint(activeCard.endpoint) : null;
  const activeMethodColors = activeParsed
    ? getMethodColors(activeParsed.method, palette)
    : null;
  const isBreakingCard = activeCard?.severity === "breaking";

  return (
    <SafeAreaProvider>
      <SafeAreaView style={[styles.root, { backgroundColor: palette.canvas }]}>
        <StatusBar style={theme === "dark" ? "light" : "dark"} />

        {/* Studio Top Header */}
        <View style={[styles.header, { borderBottomColor: palette.border }]}>
          <View style={styles.brandGroup}>
            <View style={[styles.brandMark, { backgroundColor: palette.accentSubtle, borderColor: palette.postBorder }]}>
              <Text style={[styles.brandMarkText, { color: palette.post }]}>SC</Text>
            </View>
            <View>
              <Text style={[styles.title, { color: palette.textPrimary }]}>SpecCraft Swipe Review</Text>
              <Text style={[styles.subtitle, { color: palette.textMuted }]}>{sourceMode}</Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              style={[styles.iconBtn, { backgroundColor: palette.elevated, borderColor: palette.border }]}
              onPress={toggleTheme}
              accessibilityLabel={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              <Text style={[styles.settingsBtnText, { color: palette.textSecondary }]}>
                {theme === "dark" ? "Light" : "Dark"}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.settingsBtn,
                {
                  backgroundColor: showSettings ? palette.accentSubtle : palette.elevated,
                  borderColor: showSettings ? palette.accent : palette.border,
                },
              ]}
              onPress={() => setShowSettings((v) => !v)}
            >
              <Text style={[styles.settingsBtnText, { color: palette.textPrimary }]}>
                {showSettings ? "Hide Settings" : "Backend / PR"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Backend / PR Settings Panel */}
        {showSettings && (
          <View
            style={[
              styles.settingsBox,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.label, { color: palette.textSecondary }]}>
              SpecCraft Backend URL (Cloud Render or Laptop LAN IP)
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: palette.elevated,
                  borderColor: palette.borderStrong,
                  color: palette.textPrimary,
                },
              ]}
              placeholderTextColor={palette.textMuted}
              value={lanIp}
              onChangeText={setLanIp}
              placeholder="https://speccraftai.onrender.com or 192.168.1.42:8000"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={[styles.label, { color: palette.textSecondary }]}>
              GitHub PR Target (owner/repo#number)
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: palette.elevated,
                  borderColor: palette.borderStrong,
                  color: palette.textPrimary,
                },
              ]}
              placeholderTextColor={palette.textMuted}
              value={prTarget}
              onChangeText={setPrTarget}
              placeholder="poorav007/SpeccraftAI#12"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: palette.accent }]}
                onPress={handleFetchFromLan}
              >
                <Text style={styles.btnTextWhite}>Fetch Live Diff</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: palette.elevated, borderColor: palette.borderStrong },
                ]}
                onPress={() => {
                  setCardsPayload(sampleCardsData);
                  setCurrentIndex(0);
                  setSourceMode("Offline sample cards.json");
                  setStatusMsg("Switched to bundled offline cards.json.");
                }}
              >
                <Text style={[styles.btnTextSecondary, { color: palette.textPrimary }]}>
                  Offline Sample
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {Boolean(statusMsg) && (
          <Text style={[styles.status, { color: palette.post }]}>{statusMsg}</Text>
        )}

        {/* Tabular Counters Row */}
        <View style={styles.counterRow}>
          <View
            style={[
              styles.counterPill,
              { backgroundColor: palette.getBg, borderColor: palette.getBorder },
            ]}
          >
            <Text style={[styles.counterPillText, { color: palette.get }]}>
              Approved: {stats.approved}
            </Text>
          </View>
          <View
            style={[
              styles.counterPill,
              { backgroundColor: palette.breakingBg, borderColor: palette.breakingBorder },
            ]}
          >
            <Text style={[styles.counterPillText, { color: palette.breaking }]}>
              Blocked: {stats.blocked}
            </Text>
          </View>
          <View
            style={[
              styles.counterPill,
              { backgroundColor: palette.elevated, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.counterPillText, { color: palette.textSecondary }]}>
              Card {Math.min(currentIndex + 1, cards.length)} / {cards.length}
            </Text>
          </View>
        </View>

        {activeCard ? (
          <View style={styles.deckArea}>
            <Animated.View
              {...panResponder.panHandlers}
              style={[
                styles.card,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.borderStrong,
                  borderLeftWidth: 3,
                  borderLeftColor: isBreakingCard ? palette.breaking : palette.get,
                  transform: [{ translateX: pan.x }, { rotate: cardRotate }],
                },
              ]}
            >
              {/* Card Header: Scalar Method Pill + Monospace Path + Severity Pill */}
              <View style={styles.cardTop}>
                <View style={styles.endpointWrap}>
                  {Boolean(activeParsed?.method) && (
                    <View
                      style={[
                        styles.methodPill,
                        {
                          backgroundColor: activeMethodColors.bg,
                          borderColor: activeMethodColors.border,
                        },
                      ]}
                    >
                      <Text style={[styles.methodPillText, { color: activeMethodColors.color }]}>
                        {activeParsed.method}
                      </Text>
                    </View>
                  )}
                  <Text style={[styles.endpointPath, { color: palette.textPrimary }]}>
                    {activeParsed?.path || activeCard.endpoint}
                  </Text>
                </View>

                <View
                  style={[
                    styles.sevBadge,
                    {
                      backgroundColor: isBreakingCard ? palette.breakingBg : palette.getBg,
                      borderColor: isBreakingCard ? palette.breakingBorder : palette.getBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.sevText,
                      { color: isBreakingCard ? palette.breaking : palette.get },
                    ]}
                  >
                    {isBreakingCard ? "BREAKING" : "SAFE"}
                  </Text>
                </View>
              </View>

              <Text style={[styles.impact, { color: palette.textSecondary }]}>
                {activeCard.one_line_impact}
              </Text>

              {/* Red / Green Before -> After Diff Strips */}
              <View style={styles.diffGroup}>
                <View
                  style={[
                    styles.diffStrip,
                    { backgroundColor: palette.breakingBg, borderColor: palette.breakingBorder },
                  ]}
                >
                  <Text style={[styles.diffLabel, { color: palette.breaking }]}>BEFORE (S1)</Text>
                  <Text style={[styles.diffCode, { color: palette.breaking }]}>
                    - {activeCard.before}
                  </Text>
                </View>

                <View
                  style={[
                    styles.diffStrip,
                    { backgroundColor: palette.getBg, borderColor: palette.getBorder },
                  ]}
                >
                  <Text style={[styles.diffLabel, { color: palette.get }]}>AFTER (S2)</Text>
                  <Text style={[styles.diffCode, { color: palette.get }]}>
                    + {activeCard.after}
                  </Text>
                </View>
              </View>

              <Text style={[styles.swipeHint, { color: palette.textMuted }]}>
                Swipe Left to Block · Swipe Right to Approve
              </Text>
            </Animated.View>

            {/* Touch Action Buttons */}
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  { backgroundColor: palette.breakingBg, borderColor: palette.breakingBorder },
                ]}
                onPress={() => completeCardSwipe("blocked")}
              >
                <Text style={[styles.actionBtnText, { color: palette.breaking }]}>Block Change</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  { backgroundColor: palette.getBg, borderColor: palette.getBorder },
                ]}
                onPress={() => completeCardSwipe("approved")}
              >
                <Text style={[styles.actionBtnText, { color: palette.get }]}>Approve Change</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <ScrollView style={styles.summaryList}>
            <Text style={[styles.doneTitle, { color: palette.textPrimary }]}>Review Complete</Text>
            <Text style={[styles.doneSub, { color: palette.textSecondary }]}>
              Saved {stats.total} persisted decision(s) ({stats.approved} approved, {stats.blocked} blocked).
            </Text>

            {Object.values(decisions).map((d) => {
              const parsed = parseCardEndpoint(d.endpoint);
              const mColors = getMethodColors(parsed.method, palette);
              const approved = d.decision === "approved";
              return (
                <View
                  key={d.endpoint}
                  style={[
                    styles.decisionRow,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <View style={styles.endpointWrap}>
                    {Boolean(parsed.method) && (
                      <View
                        style={[
                          styles.methodPill,
                          { backgroundColor: mColors.bg, borderColor: mColors.border },
                        ]}
                      >
                        <Text style={[styles.methodPillText, { color: mColors.color }]}>
                          {parsed.method}
                        </Text>
                      </View>
                    )}
                    <Text style={[styles.decisionEp, { color: palette.textPrimary }]}>
                      {parsed.path}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.decisionBadge,
                      {
                        backgroundColor: approved ? palette.getBg : palette.breakingBg,
                        borderColor: approved ? palette.getBorder : palette.breakingBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.decisionTagText,
                        { color: approved ? palette.get : palette.breaking },
                      ]}
                    >
                      {d.decision.toUpperCase()}
                    </Text>
                  </View>
                </View>
              );
            })}

            <TouchableOpacity
              style={[styles.primaryBtn, { backgroundColor: palette.accent, marginTop: 8 }]}
              onPress={handlePostToGithubPr}
            >
              <Text style={styles.btnTextWhite}>Post Decisions to GitHub PR</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.resetBtn,
                { backgroundColor: palette.elevated, borderColor: palette.borderStrong },
              ]}
              onPress={handleResetSession}
            >
              <Text style={[styles.btnTextSecondary, { color: palette.textPrimary }]}>
                Restart Review
              </Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 16 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 12,
    marginBottom: 10,
    borderBottomWidth: 1,
    gap: 8,
  },
  brandGroup: { flexDirection: "row", alignItems: "center", gap: 10, flexShrink: 1 },
  brandMark: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  brandMarkText: { fontFamily: MONO_FONT, fontSize: 12, fontWeight: "700" },
  title: { fontSize: 16, fontWeight: "700", letterSpacing: -0.3 },
  subtitle: { fontSize: 11, fontFamily: MONO_FONT, marginTop: 1 },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 34,
    justifyContent: "center",
  },
  settingsBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    minHeight: 34,
    justifyContent: "center",
  },
  settingsBtnText: { fontSize: 12, fontWeight: "600" },
  settingsBox: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  label: { fontSize: 11.5, marginBottom: 6, fontWeight: "600" },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    fontSize: 15,
    fontFamily: MONO_FONT,
    marginBottom: 10,
  },
  row: { flexDirection: "row", gap: 8 },
  primaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  status: { fontSize: 12, fontFamily: MONO_FONT, marginBottom: 10 },
  counterRow: { flexDirection: "row", justifyContent: "space-between", gap: 6, marginBottom: 14 },
  counterPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  counterPillText: {
    fontSize: 11.5,
    fontWeight: "600",
    fontFamily: MONO_FONT,
    fontVariant: ["tabular-nums"],
  },
  deckArea: { flex: 1, justifyContent: "center" },
  card: {
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 16,
    elevation: 4,
  },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    gap: 8,
  },
  endpointWrap: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 },
  methodPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  methodPillText: {
    fontFamily: MONO_FONT,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  endpointPath: { fontFamily: MONO_FONT, fontSize: 14, fontWeight: "700", flexShrink: 1 },
  sevBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  sevText: { fontFamily: MONO_FONT, fontSize: 10.5, fontWeight: "700" },
  impact: { fontSize: 14, lineHeight: 21, marginBottom: 14 },
  diffGroup: { gap: 8 },
  diffStrip: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
  },
  diffLabel: { fontFamily: MONO_FONT, fontSize: 10, fontWeight: "700", letterSpacing: 0.5 },
  diffCode: { fontFamily: MONO_FONT, fontSize: 12, marginTop: 3 },
  swipeHint: { textAlign: "center", fontSize: 11, fontFamily: MONO_FONT, marginTop: 14 },
  actionRow: { flexDirection: "row", gap: 12, marginTop: 18 },
  actionBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
  },
  actionBtnText: { fontWeight: "700", fontSize: 14.5 },
  btnTextWhite: { color: "#FFFFFF", fontWeight: "700", fontSize: 14 },
  btnTextSecondary: { fontWeight: "600", fontSize: 14 },
  summaryList: { flex: 1, paddingTop: 8 },
  doneTitle: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  doneSub: { fontSize: 13, marginBottom: 14, marginTop: 4 },
  decisionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 8,
    gap: 8,
  },
  decisionEp: { fontFamily: MONO_FONT, fontWeight: "600", fontSize: 13, flexShrink: 1 },
  decisionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  decisionTagText: { fontFamily: MONO_FONT, fontSize: 10.5, fontWeight: "700" },
  resetBtn: {
    paddingVertical: 13,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    marginTop: 10,
    marginBottom: 24,
  },
});
