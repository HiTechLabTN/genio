import { AnimatePresence, motion } from "framer-motion";
import { Mic, Paperclip, Send, X, MessageCircle, Sparkles } from "lucide-react";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import GoogleAuthOnboarding, { shouldShowGoogleAuth, markAuthSkipped } from "./components/GoogleAuthOnboarding";
import { useSession } from "./hooks/useSession";
import PermissionOnboarding, { shouldShowOnboarding } from "./components/PermissionOnboarding";
import UpdateModal from "./components/UpdateModal";
import { useGenioSocket } from "./hooks/useGenioSocket";
import { useTaskProcessor } from "./hooks/useTaskProcessor";
import { checkForUpdates } from "./lib/updater";
import { hasGoogleAuth } from "./lib/googleAuth";
import type { Attachment, ServerNode } from "./lib/types";
import { ErrorBoundary } from "./components/v3";
import { useVoiceOutput } from "./components/v3/useVoiceOutput";
import { hasArabicScript, speakArabic, stopArabic } from "./lib/arabicVoice";
import IslamicPatterns from "./components/background/IslamicPatterns";
import TelemetryBar from "./components/TelemetryBar";
import { useTaskNotifications } from "./desktop/notifications";
import UnifiedShell from "./unified/UnifiedShell";
import CommandCenter from "./components/CommandCenter";
import KeyGate from "./components/KeyGate";
import { Loader2 } from "lucide-react";
import IntroCinematic from "./components/intro/IntroCinematic";
import CinematicPortalSplash from "./components/layout/CinematicPortalSplash";
import CinematicAvatar from "./components/CinematicAvatar";
import { t, useLang, mapError } from "./lib/lang";
import { isLocalPage } from "./lib/ws";
import LivingMascot, { type LivingVisual } from "./components/mascot/LivingMascot";
// MascotStage (graphe Three.js/GLB + useGLTF.preload au niveau module) en
// lazy : le chunk 3D + les .glb ne se téléchargent QUE si l'utilisateur entre
// réellement en mode mascotte. Fichiers Partie A intacts (aucune édition).
import { lazy } from "react";
const MascotStage = lazy(() => import("./components/mascot/MascotStage"));
import {
  setIntermediateTranscript,
  startVoiceRecording,
  stopVoiceRecording,
  speechRecognitionSupported,
  transcribeAudio,
} from "./lib/audio";

// Sovereign agent view — VODER voice playback for answers.
// POSTs Darija text to the local VODER service and plays the returned wav.
// CORS is enabled server-side (voder_service CORSMiddleware).
const VODER_URL =
  (typeof window !== "undefined" &&
    (window as unknown as { __GENIO_VODER_URL?: string }).__GENIO_VODER_URL) ||
  "http://127.0.0.1:5050";
let voderAudio: HTMLAudioElement | null = null;
async function speakViaVoder(text: string): Promise<void> {
  try {
    voderAudio?.pause();
    const res = await fetch(`${VODER_URL}/synthesize`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text.slice(0, 500), language: "auto" }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    voderAudio = new Audio(url);
    voderAudio.onended = () => URL.revokeObjectURL(url);
    await voderAudio.play();
  } catch {
    // voice unavailable — silent no-op, text remains the source of truth
  }
}

// Smoke seed (?smoke=1) : a synthetic turn exercising the collapsible
// thought/tool/answer rendering without a live backend.
function isSmokeSeed(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("smoke")
    );
  } catch {
    return false;
  }
}

/** Harmless loading veil while the API-key probe runs (no legacy UI flash). */
function BootVeil() {
  return (
    <div className="flex h-[100dvh] w-full flex-col items-center justify-center gap-3 bg-[#020B1E] text-slate-300" dir="rtl">
      <Loader2 size={22} className="animate-spin text-cyan-300" />
      <p className="font-mono text-xs tracking-wider text-slate-500">GENIO · جاري التحقق…</p>
    </div>
  );
}

/** True inside the Tauri/Capacitor native shells (remote daemon over tailnet). */
function isNativeShell(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as Record<string, unknown>;
  return !!(w.__TAURI__ || w.__TAURI_IPC__ || w.__TAURI_INTERNALS__ || (w.Capacitor as { isNative?: boolean } | undefined)?.isNative);
}

/** API base URL: same-origin on web (nginx/vite proxy), tn:8000 on native. */
function apiBaseUrl(): string {
  return isNativeShell() ? "http://tn:8000" : "";
}

/** Resolve the status probe URL for web (same-origin) or native shell. */
function statusProbeUrl(): string {
  return `${apiBaseUrl()}/api/v1/status`;
}

async function probeApiKey(key: string): Promise<boolean> {
  try {
    const res = await fetch(statusProbeUrl(), {
      headers: key ? { "X-API-Key": key } : undefined,
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return false;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("json")) return false;
    const doc = (await res.json()) as Record<string, unknown>;
    return typeof doc.node === "string" || typeof doc.cpu_percent === "number";
  } catch {
    return false;
  }
}

export default function App() {
  const [showGoogleAuth, setShowGoogleAuth] = useState(() => shouldShowGoogleAuth());
  const [showOnboarding, setShowOnboarding] = useState(() => shouldShowOnboarding());
  const [showIntro, setShowIntro] = useState(() => {
    try {
      const seen = localStorage.getItem("genio:intro:seen");
      const isAppPath = typeof window !== "undefined" && window.location.pathname.startsWith("/app");
      return !!(!seen && isAppPath);
    } catch {
      return false;
    }
  });
  const [lang] = useLang();
  // Backend-verified session (HttpOnly cookie). Login stays optional:
  // the onboarding shows when there is no session and the user never
  // skipped; a successful OAuth callback lands on /app?login=ok.
  const session = useSession();
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search);
      const outcome = q.get("login");
      if (!outcome) return;
      q.delete("login");
      q.delete("reason");
      const url = `${window.location.pathname}${q.toString() ? `?${q.toString()}` : ""}`;
      window.history.replaceState(null, "", url);
      if (outcome === "ok") {
        void session.refresh();
        setShowGoogleAuth(false);
      } else {
        // Failed login: reopen the login screen (with its own retry
        // states) instead of stranding the user.
        setShowGoogleAuth(true);
      }
    } catch {
      return undefined;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Partie A — interface mascotte primaire par défaut, bascule technique ↔ mascotte
  // Écran par défaut = Mode technique (vue agent 2D légère, sans canvas 3D
  // lourd). Choix persistant respecté si déjà enregistré.
  const [interfaceMode, setInterfaceMode] = useState<"mascot" | "technique" | "unified" | "command">(() => {
    try {
      const saved = localStorage.getItem("genio.interfaceMode");
      return saved === "mascot" || saved === "unified" || saved === "technique" ? saved : "command";
    } catch {
      return "command";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("genio.interfaceMode", interfaceMode);
    } catch { /* ignore */ }
  }, [interfaceMode]);

  const [connected, setConnected] = useState(false);
  const [target, setTarget] = useState<ServerNode | null>(null);
  const [apiKey, setApiKey] = useState<string>(() => {
    try {
      return localStorage.getItem("genio.apiKey") ?? "";
    } catch {
      return "";
    }
  });
  // null = probing, false = access granted (open backend or valid key), true = key required.
  const [needsKey, setNeedsKey] = useState<boolean | null>(null);
  const hasToken = hasGoogleAuth();
  const isGeminiCloud = !connected;

  useEffect(() => {
    let alive = true;
    setNeedsKey(null);
    void probeApiKey(apiKey).then((ok) => {
      if (!alive) return;
      setNeedsKey(!ok);
    });
    return () => {
      alive = false;
    };
  }, [apiKey]);

  const {
    status: wsStatus,
    agentStatus: wsAgentStatus,
    telemetry,
    chat: wsChat,
    addChat,
    connect,
    disconnect,
    send,
    sendPrompt: wsSendPrompt,
    kill,
    approve,
    pendingApproval,
    connectionToast,
  } = useGenioSocket();

  // Closure gate (silent-offline fix): App-level `connected` used to stay
  // true forever after the socket died (green badge, failing sends). Bind
  // it to real socket liveness — dropping to false re-arms the
  // auto-connect effect above, so recovery is automatic and honest.
  useEffect(() => {
    if (connected && (wsStatus.kind === "error" || wsStatus.kind === "idle")) {
      setConnected(false);
      setTarget(null);
    }
  }, [connected, wsStatus]);

  const [geminiChat, setGeminiChat] = useState<typeof wsChat>([]);
  const [geminiStatus, setGeminiStatus] = useState<typeof wsAgentStatus>({ kind: "idle" });
  const chat = isGeminiCloud ? geminiChat : wsChat;
  const agentStatus = isGeminiCloud ? geminiStatus : wsAgentStatus;

  // Smoke seed (?smoke=1) — injecte un tour synthétique thought/tool/answer
  // pour valider le rendu collapsible sans backend live.
  useEffect(() => {
    if (!isSmokeSeed()) return;
    const seed = [
      { type: "thought", text: "عسلامة! نثبت في الطلب متاعك ونحضر الأدوات اللازمة." },
      { type: "tool_call", command: '{"tool": "bash", "command": "pwd && ls"}' },
      {
        type: "tool_result",
        result: { stdout: "/data/ai_tools/genio\n", returncode: 0 },
      },
      { type: "answer", text: "تمّت المهمة بنجاح ✅ — تحب نكمل في حاجة أخرى؟" },
    ] as typeof wsChat;
    // Seed both lanes: the visible lane depends on connection state
    // (sovereign wsChat when connected, geminiChat cloud lane otherwise).
    addChat(seed);
    setGeminiChat(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendPrompt = isGeminiCloud
    ? (text: string, attachments?: Attachment[]) => {
        setGeminiChat((prev) => [...prev.slice(-299), { type: "user", text, timestamp: Date.now() } as const]);
        if (!hasToken) {
          setGeminiChat((prev) => [
            ...prev.slice(-299),
            { type: "answer", text: "سجّل بـ Google باش تكمّل في السحاب" } as const,
            { type: "error", message: "NEED_GOOGLE_AUTH" } as const,
          ]);
          setGeminiStatus({ kind: "idle" });
          return true;
        }
        setGeminiStatus({ kind: "thinking" });
        void (async () => {
          try {
            const { streamGemini } = await import("./lib/providers/gemini_provider");
            let acc = "";
            setGeminiStatus({ kind: "executing", tool: "gemini" });
            for await (const chunk of streamGemini(text, { attachments })) {
              if (chunk.text) {
                acc += chunk.text;
                setGeminiChat((prev) => {
                  const last = prev[prev.length - 1];
                  const lastText = (last as { text?: string })?.text;
                  if (last?.type === "thought" && lastText === acc.slice(0, -chunk.text!.length)) {
                    return [...prev.slice(0, -1), { type: "thought", text: acc }];
                  }
                  return [...prev.slice(-299), { type: "thought", text: acc }];
                });
              }
              if (chunk.toolCall) setGeminiChat((prev) => [...prev.slice(-299), { type: "tool_call", command: JSON.stringify(chunk.toolCall) }]);
              if (chunk.done) {
                setGeminiChat((prev) => {
                  const last = prev[prev.length - 1];
                  if (last?.type === "thought") return [...prev.slice(0, -1), { type: "answer", text: acc.trim() }];
                  return [...prev.slice(-299), { type: "answer", text: acc.trim() || "عسلامة! أنا جينيو، المهندس الذكي متاعك في هايتك لاب. فاش نجم نعاونك اليوم؟" }];
                });
                setGeminiStatus({ kind: "completed" });
                setTimeout(() => setGeminiStatus({ kind: "idle" }), 1200);
              }
            }
          } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            const mapped = mapError(lang, msg);
            if (msg === "NO_GOOGLE_TOKEN" || msg.includes("NO_GOOGLE_TOKEN")) {
              setGeminiChat((prev) => [...prev.slice(-299), { type: "answer", text: t(lang, "errors.cloud_auth") } as const, { type: "error", message: "NEED_GOOGLE_AUTH" } as const]);
            } else if (msg === "GEMINI_PROXY_FAIL" || msg.includes("GEMINI_PROXY_FAIL") || msg.includes("السيرفر طايح")) {
              setGeminiChat((prev) => [...prev.slice(-299), { type: "answer", text: t(lang, "errors.cloud_fail") } as const]);
            } else if (msg.includes("السيرفر طايح")) setGeminiChat((prev) => [...prev.slice(-299), { type: "answer", text: mapped.friendly }]);
            else setGeminiChat((prev) => [...prev.slice(-299), { type: "error", message: mapped.friendly }]);
            setGeminiStatus({ kind: "idle" });
          }
        })();
        return true;
      }
    : wsSendPrompt;

  const taskProcRaw = useTaskProcessor({ chat: chat ?? [], telemetry: telemetry ?? null, agentStatus });
  // G5-C task→notification pipeline (output only, status text only).
  useTaskNotifications(!!taskProcRaw?.isProcessing, taskProcRaw?.result ?? "", taskProcRaw?.error ?? null);
  const taskProc = {
    thinkingSteps: taskProcRaw?.thinkingSteps ?? [],
    toolActivity: taskProcRaw?.toolActivity ?? [],
    isProcessing: taskProcRaw?.isProcessing ?? false,
    result: taskProcRaw?.result ?? "",
    isMinimized: taskProcRaw?.isMinimized ?? false,
    setIsMinimized: taskProcRaw?.setIsMinimized ?? (() => {}),
    metrics: taskProcRaw?.metrics ?? { cpu: 0, gpu: 0, ram: { used: 0, total: 16 }, vram: { used: 0, total: 8 } },
    error: taskProcRaw?.error ?? null,
  } as ReturnType<typeof useTaskProcessor>;

  const isListening = agentStatus.kind === "thinking" || agentStatus.kind === "executing" || agentStatus.kind === "awaiting_approval";
  const voice = useVoiceOutput();
  const prevResultRef = useRef<string>("");
  useEffect(() => {
    const r = taskProc.result;
    if (r && r !== prevResultRef.current) {
      prevResultRef.current = r;
      // Arabic-script answers go to the local Arabic TTS sidecar (the
      // browser SpeechSynthesis path has no Arabic voice on most Linux
      // desktops, and Qwen3-TTS cannot do Arabic). French/English keep
      // the existing browser-synthesis path untouched. On Arabic-voice
      // failure we fall back to the browser path (best effort) — the
      // written answer always remains readable with a retry affordance.
      if (hasArabicScript(r)) {
        void speakArabic(r).then((s) => {
          if (!s.ok) voice.speak(r);
        });
      } else {
        voice.speak(r);
      }
      const t = window.setTimeout(() => taskProc.setIsMinimized(true), 700);
      return () => clearTimeout(t);
    }
    if (!r) prevResultRef.current = "";
  }, [taskProc.result, taskProc.setIsMinimized, voice]);
  useEffect(() => {
    if (taskProc.isProcessing) {
      voice.stop();
      stopArabic();
    }
  }, [taskProc.isProcessing, voice]);

  const [update, setUpdate] = useState<{ version: string; notes?: string } | null>(null);
  const lastPromptRef = useRef("");
  // Garde anti double-déclenchement micro tactile (pointerup + click émulé).
  const micTouchTsRef = useRef(0);
  const [splashReady] = useState(true);
  // Splash MUST play on every visit to /app — no sessionStorage skip
  const [showCinematic, setShowCinematic] = useState<boolean>(() => true);
  const handleCinematicComplete = useCallback(() => {
    setShowCinematic(false);
    // Seamless handoff: ensure background ready event
    window.dispatchEvent(new CustomEvent("genio:ready"));
  }, []);
  const handleIntroDone = () => {
    try {
      localStorage.setItem("genio:intro:seen", "1");
    } catch {
      // ignore
    }
    setShowIntro(false);
  };
  const [healthStatus, setHealthStatus] = useState<"checking" | "ok" | "offline">("checking");

  const isNative = (() => {
    if (typeof window === "undefined") return false;
    const w = window as unknown as Record<string, unknown>;
    const hasTauri = !!(w.__TAURI__ || w.__TAURI_IPC__ || w.__TAURI_INTERNALS__);
    const cap = w.Capacitor as { isNative?: boolean; isNativePlatform?: () => boolean } | undefined;
    const capNative = !!(cap?.isNative || cap?.isNativePlatform?.());
    const isElectron = !!(w.process as { versions?: { electron?: string } } | undefined)?.versions?.electron;
    return hasTauri || capNative || isElectron;
  })();

  useEffect(() => {
    if (!isNative) return;
    let alive = true;
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback;
    const schedule = (cb: () => void) => {
      if (ric) ric(cb, { timeout: 4000 });
      else window.setTimeout(cb, 3000);
    };
    const tid = window.setTimeout(() => {
      schedule(() => {
        if (!alive) return;
        checkForUpdates().then((u) => {
          if (alive && u) setUpdate(u);
        });
      });
    }, 3000);
    return () => {
      alive = false;
      clearTimeout(tid);
    };
  }, [isNative]);

  useEffect(() => {
    if (!splashReady) return;
    let alive = true;
    async function checkHealth() {
      try {
        const c = new AbortController();
        const to = window.setTimeout(() => c.abort(), 3000);
        const res = await fetch("/health", { signal: c.signal }).catch(() =>
          fetch("http://localhost:8000/api/v1/status", { signal: c.signal }).catch(() => null)
        );
        clearTimeout(to);
        if (!alive) return;
        if (res && (res as Response).ok) setHealthStatus("ok");
        else setHealthStatus("offline");
      } catch {
        if (alive) setHealthStatus("offline");
      }
    }
    void checkHealth();
    const id = window.setInterval(checkHealth, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [splashReady]);

  useEffect(() => {
    if (!splashReady) return;
    if (needsKey !== false) return;
    if (connected) return;
    let alive = true;
    // Local preview/dev page → default to the local daemon (reached via the
    // same-origin /ws + /api proxy, CSP-safe). Public web keeps HiTech Cloud.
    // Native shells keep their Tailscale node. No protocol change.
    const localPage = isLocalPage();
    const defaultNode: ServerNode = !isNative
      ? (localPage
        ? { id: "tn-local", label: "TN Server (local)", host: "127.0.0.1", port: 8000, key: apiKey || undefined }
        : { id: "hitech-cloud", label: "HiTech Cloud", host: "genio.hitech.tn", port: 443, key: apiKey || undefined })
      : { id: "tn", label: "TN Server", host: "tn", port: 8000, key: apiKey || undefined };
    const statusUrl = !isNative ? "/api/v1/status" : `http://${defaultNode.host}:${defaultNode.port}/api/v1/status`;
    // Closure gate (recovery): single-shot connect left the app red
    // forever if the attempt landed in a backend downtime window.
    // Retry every 10 s while disconnected (alive-guarded, effect
    // cleanup clears the timer; a successful connect flips `connected`
    // and tears this effect down).
    const attempt = () => {
      if (!alive) return;
      const ctrl = new AbortController();
      const to = window.setTimeout(() => ctrl.abort(), 2500);
      fetch(statusUrl, { signal: ctrl.signal, headers: apiKey ? { "X-API-Key": apiKey } : undefined })
      .then(async (r) => {
        clearTimeout(to);
        if (!alive) return;
        // Guard: a static host may answer 200 with index.html (SPA fallback).
        // Only treat real backend JSON as healthy, else we would connect blind.
        const ct = r.headers.get("content-type") ?? "";
        if (r.ok && ct.includes("json")) {
          try {
            const ok = await connect(defaultNode);
            if (!alive) return;
            if (ok) {
              setTarget(defaultNode);
              setConnected(true);
              setHealthStatus("ok");
              return;
            }
          } catch {
            // fallback silent
          }
          setHealthStatus("offline");
        } else setHealthStatus("offline");
      })
      .catch(() => {
        if (alive) setHealthStatus("offline");
      });
    };
    void attempt();
    const retryId = window.setInterval(attempt, 10000);
    return () => {
      alive = false;
      window.clearInterval(retryId);
    };
  }, [splashReady, connected, connect, isNative, needsKey, apiKey]);

  useEffect(() => {
    if (!splashReady) return;
    window.dispatchEvent(new CustomEvent("genio:ready"));
  }, [splashReady]);

  function handleDisconnect() {
    voice.stop();
    disconnect();
    setConnected(false);
    setTarget(null);
  }

  function handleSendPrompt(text: string, attachments?: Attachment[]): boolean {
    lastPromptRef.current = text;
    taskProc.setIsMinimized(false);
    voice.stop();
    return sendPrompt(text, attachments);
  }

  const mascotStatus = (() => {
    if (taskProc.result && agentStatus.kind === "completed") return "answering";
    if (agentStatus.kind === "thinking") return "thinking";
    if (agentStatus.kind === "awaiting_approval") return "awaiting_approval";
    if (agentStatus.kind === "executing") return "executing";
    if (isListening) return "listening";
    if (agentStatus.kind === "completed") return "completed";
    return "idle";
  })();
  // Living 2D anchor: real presence → visual state + localized status line.
  // Offline takes precedence; completed shows success; everything else mirrors.
  const livingVisual: LivingVisual =
    !connected && !target ? "offline"
    : mascotStatus === "listening" ? "listening"
    : mascotStatus === "thinking" ? "thinking"
    : mascotStatus === "awaiting_approval" ? "listening"
    : mascotStatus === "executing" ? "working"
    : mascotStatus === "answering" ? "speaking"
    : mascotStatus === "completed" ? "success"
    : "idle";
  const livingText =
    !connected && !target ? t(lang, "shell.disconnected")
    : mascotStatus === "listening" ? t(lang, "shell.listening")
    : mascotStatus === "thinking" ? t(lang, "shell.thinking")
    : mascotStatus === "awaiting_approval" ? t(lang, "shell.awaiting_approval")
    : mascotStatus === "executing" ? t(lang, "shell.executing")
    : mascotStatus === "answering" ? t(lang, "shell.explaining")
    : mascotStatus === "completed" ? t(lang, "shell.success")
    : t(lang, "shell.ready");
  const showV3Portal = (connected && target) || isGeminiCloud;
  // Audio reactivity: answering/executing + listening -> pulsing 0.38-0.63 for LiveGenio
  const [audioLevelBump, setAudioLevelBump] = useState(0);
  useEffect(() => {
    const speaking = mascotStatus === "answering" || mascotStatus === "executing" || isListening;
    if (!speaking) { setAudioLevelBump(0); return; }
    const id = window.setInterval(() => setAudioLevelBump(Math.random() * 0.22), 120);
    return () => window.clearInterval(id);
  }, [mascotStatus, isListening]);
  const baseLevel = mascotStatus === "answering" || mascotStatus === "executing" || isListening ? 0.38 : 0;
  const audioLevel = baseLevel + audioLevelBump;

  // FAB state
  const [fabOpen, setFabOpen] = useState(false);
  const [fabValue, setFabValue] = useState("");
  const [fabAttachments, setFabAttachments] = useState<Attachment[]>([]);
  const [fabRecording, setFabRecording] = useState(false);
  const [fabRecTimer, setFabRecTimer] = useState(0);
  const [fabMicError, setFabMicError] = useState<string | null>(null);
  const [fabSendError, setFabSendError] = useState<string | null>(null);
  const [fabDragOver, setFabDragOver] = useState(false);
  const fabInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!fabRecording) {
      setFabRecTimer(0);
      return;
    }
    const t = window.setInterval(() => setFabRecTimer((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [fabRecording]);

  useEffect(() => {
    if (fabOpen) window.setTimeout(() => fabInputRef.current?.focus(), 180);
  }, [fabOpen]);

  function fabHandleSubmit() {
    const text = fabValue.trim();
    if (!text && fabAttachments.length === 0) return;
    // Surface a dead socket immediately in Tunisian instead of eternal
    // "thinking": sendPrompt returns false when nothing was transmitted.
    const outgoing = text || "شوف الملفات المرفقة وعطيني الملخّص";
    const ok = handleSendPrompt(outgoing, fabAttachments.length ? fabAttachments : undefined);
    setFabSendError(ok ? null : mapError(lang, "network").friendly);
    setFabValue("");
    setFabAttachments([]);
  }
  function fabHandleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      fabHandleSubmit();
    }
  }
  async function fabToggleMic() {
    setFabMicError(null);
    if (fabRecording) {
      const audio = await stopVoiceRecording();
      setFabRecording(false);
      if (audio?.blob && connected) {
        try {
          const base =
            target && target.host !== "genio.hitech.tn" && !target.host.includes("genio.hitech.tn")
              ? `http://${target.host}:${target.port}`
              : "";
          const apiBase = base || undefined;
          const key = target?.key;
          const transcribed = await transcribeAudio(audio.blob, apiBase, key);
          const finalText = (transcribed && transcribed.trim()) || audio?.transcript?.trim() || "";
          if (finalText) {
            setFabValue(finalText);
            if (audio) audio.transcript = finalText;
            // صوت بلا كتابة: ابعث مباشرة بعد التسجيل
            window.setTimeout(() => {
              if (finalText.trim()) {
                handleSendPrompt(finalText.trim(), fabAttachments.length ? fabAttachments : undefined);
                setFabValue("");
                setFabAttachments([]);
              }
            }, 300);
          }
        } catch {
          const fb = audio?.transcript?.trim() || "";
          if (fb) {
            setFabValue(fb);
            window.setTimeout(() => {
              handleSendPrompt(fb, fabAttachments.length ? fabAttachments : undefined);
              setFabValue("");
              setFabAttachments([]);
            }, 300);
          }
        }
      } else if (audio?.transcript && !fabValue.trim()) {
        const fb2 = audio.transcript.trim();
        setFabValue(fb2);
        window.setTimeout(() => {
          handleSendPrompt(fb2, fabAttachments.length ? fabAttachments : undefined);
          setFabValue("");
          setFabAttachments([]);
        }, 300);
      }
      if (audio && audio.dataB64) send({ action: "voice_wav", data_b64: audio.dataB64, duration: audio.durationSec, final: true });
    } else {
      setIntermediateTranscript("");
      try {
        await startVoiceRecording((text: string) => {
          setFabValue(text);
        });
        setFabRecording(true);
      } catch (err: unknown) {
        setFabRecording(false);
        const mapped = mapError(lang, err instanceof Error ? err.message : String(err));
        setFabMicError(mapped.friendly);
      }
    }
  }
  function fabHandleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files) return;
    void readFabFiles(Array.from(files));
    e.target.value = "";
  }
  function fabHandleDrop(e: React.DragEvent) {
    e.preventDefault();
    setFabDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) void readFabFiles(files);
  }
  async function readFabFiles(files: File[]) {
    const newAtts = await Promise.all(files.map(readFabFile));
    setFabAttachments((prev) => [...prev, ...newAtts]);
  }
  function readFabFile(f: File): Promise<Attachment> {
    return new Promise((resolve) => {
      const id = crypto.randomUUID();
      const reader = new FileReader();
      const textual = (() => {
        if (!f.type) {
          const ext = f.name.split(".").pop()?.toLowerCase();
          return ["txt", "md", "html", "htm", "css", "js", "ts", "json", "py", "c", "cpp", "h", "java", "rs", "go", "rb", "sh", "yaml", "yml", "log", "csv", "xml", "sql", "ini", "toml"].includes(ext ?? "");
        }
        return f.type.startsWith("text/") || /json|xml|javascript|yaml/.test(f.type);
      })();
      if (textual) {
        reader.onload = () => {
          resolve({ id, name: f.name, type: f.type, dataB64: "", size: f.size, content: String(reader.result) });
        };
        reader.readAsText(f);
      } else {
        reader.onload = () => {
          const dataB64 = String(reader.result).split(",")[1] || "";
          resolve({ id, name: f.name, type: f.type, dataB64, size: f.size });
        };
        reader.readAsDataURL(f);
      }
    });
  }
  function fabRemoveAttachment(id: string) {
    setFabAttachments((prev) => prev.filter((a) => a.id !== id));
  }

  // silent telemetry keep-alive (no UI clutter) — ensures background logic runs
  useEffect(() => {
    // keep telemetry in memory silently, no render
    void telemetry;
    void healthStatus;
  }, [telemetry, healthStatus]);

  async function unlockWithKey(draft: string): Promise<boolean> {
    const key = draft.trim();
    const ok = await probeApiKey(key);
    if (!ok) return false;
    try {
      localStorage.setItem("genio.apiKey", key);
    } catch {
      /* storage unavailable — session-only key */
    }
    setApiKey(key);
    setNeedsKey(false);
    return true;
  }

  function forgetKey() {
    voice.stop();
    try {
      localStorage.removeItem("genio.apiKey");
    } catch {
      /* ignore */
    }
    disconnect();
    setConnected(false);
    setTarget(null);
    setApiKey("");
    setNeedsKey(true);
  }

  // Boot veil while the key/status probe runs — never flash a cluttered UI.
  if (needsKey === null) return <BootVeil />;
  // Locked backend: minimal mobile-first key gate before ANY mode (legacy included).
  if (needsKey) return <KeyGate onUnlock={unlockWithKey} apiBase={apiBaseUrl()} />;

  // Default experience: Command Center (derja RTL, mobile-first, live metrics).
  if (interfaceMode === "command") {
    return (
      <CommandCenter
        chat={chat ?? []}
        connected={connected}
        agentStatus={agentStatus}
        telemetry={telemetry ?? null}
        pendingApproval={pendingApproval}
        onSend={(text, attachments) => handleSendPrompt(text, attachments)}
        onApprove={approve}
        onKill={() => {
          kill();
        }}
        onReconnect={() => {
          if (target) void connect(target);
        }}
        onForgetKey={forgetKey}
        onSwitchMode={(mode) => setInterfaceMode(mode)}
        onSpeak={(text) => {
          if (hasArabicScript(text)) {
            void speakArabic(text).then((res) => {
              if (!res.ok) voice.speak(text);
            });
          } else {
            void speakViaVoder(text);
          }
        }}
        inputValue={fabValue}
        onInputChange={setFabValue}
        inputRef={fabInputRef}
        onSubmit={fabHandleSubmit}
        onInputKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            fabHandleSubmit();
          }
        }}
        onMic={() => {
          if (Date.now() - (micTouchTsRef.current || 0) < 800) return;
          void fabToggleMic();
        }}
        recording={fabRecording}
        recTimer={fabRecTimer}
        micError={fabMicError}
        sendError={fabSendError}
        attachments={fabAttachments}
        onRemoveAttachment={fabRemoveAttachment}
        onFileChange={fabHandleFile}
        onDrop={fabHandleDrop}
        apiKey={apiKey}
        apiBase={apiBaseUrl()}
      />
    );
  }

  if (showGoogleAuth) {
    return (
      <div style={{ width: "100vw", height: "100vh", position: "relative", overflow: "hidden" }} className="bg-[#020B1E]">
        <ErrorBoundary name="IslamicPatterns">
          <IslamicPatterns />
        </ErrorBoundary>
        <GoogleAuthOnboarding
          sessionUser={session.user}
          onAuthed={() => setShowGoogleAuth(false)}
          onSkip={() => {
            markAuthSkipped();
            setShowGoogleAuth(false);
          }}
        />
      </div>
    );
  }
  if (showOnboarding) {
    return (
      <div style={{ width: "100vw", height: "100vh", position: "relative", overflow: "hidden" }} className="bg-[#020B1E]">
        <ErrorBoundary name="IslamicPatterns">
          <IslamicPatterns />
        </ErrorBoundary>
        <PermissionOnboarding onComplete={() => setShowOnboarding(false)} onSkip={() => setShowOnboarding(false)} />
      </div>
    );
  }

  // Écran par défaut = mascotte plein écran (MascotStage, Partie A). Mode technique = UI v4.1 existante intacte.
  if (interfaceMode === "mascot") {
    return (
      <ErrorBoundary
        name="MascotStage-root"
        // Break the reload death-loop: a device that crashes the 3D scene
        // reopens in technique mode (chat + backend intact). In-session the
        // fallback below offers the same escape without reload.
        onCrash={() => {
          try {
            localStorage.setItem("genio.interfaceMode", "technique");
          } catch {
            /* storage unavailable — in-session buttons still work */
          }
        }}
        fallback={
          <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-[#020B1E] p-6 text-center">
            <p className="font-mono text-sm text-amber-300/90">{t(lang, "boundary.crash")}</p>
            <p className="max-w-md font-mono text-xs leading-relaxed text-white/60">{t(lang, "boundary.mascot_crash_hint")}</p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setInterfaceMode("technique")}
                className="rounded-full border border-white/20 bg-white/10 px-5 py-2.5 text-sm text-white hover:bg-white/15"
              >
                {t(lang, "app.mode_technique")}
              </button>
              <button
                type="button"
                onClick={() => setInterfaceMode("unified")}
                className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-5 py-2.5 text-sm text-cyan-100 hover:bg-cyan-400/20"
              >
                {t(lang, "app.mode_unified")}
              </button>
            </div>
          </div>
        }
      >
        <Suspense
          fallback={
            <div className="fixed inset-0 flex items-center justify-center bg-[#020B1E]">
              <p className="font-mono text-sm text-white/60">…تحميل المشهد</p>
            </div>
          }
        >
          <MascotStage
          chat={chat}
          agentStatus={agentStatus}
          sendPrompt={(text, attachments) => {
            handleSendPrompt(text, attachments);
          }}
          onSwitchToTechnicalMode={() => setInterfaceMode("technique")}
        />
        </Suspense>
      </ErrorBoundary>
    );
  }

  // Mode unifié (G4.1) : composition adaptative opt-in. Les modes
  // mascot/technique restent intacts ; aucune logique existante modifiée.
  if (interfaceMode === "unified") {
    const uniKind = (agentStatus as { kind?: string }).kind ?? "idle";
    return (
      <div className="fixed inset-0 flex h-[100dvh] w-full flex-col overflow-hidden bg-[#020B1E]">
        <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
          <span className="text-xs font-bold text-white">Genio unifié</span>
          <span className="flex-1" />
          <button
            type="button"
            onClick={() => setInterfaceMode("technique")}
            className="rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-white/60 hover:bg-black/50 hover:text-white/90"
          >
            ← {t(lang, "app.mode_technique")}
          </button>
          <button
            type="button"
            onClick={() => setInterfaceMode("mascot")}
            className="rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-white/60 hover:bg-black/50 hover:text-white/90"
          >
            {t(lang, "app.mode_mascot")}
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <UnifiedShell
            chat={chat ?? []}
            agentStatusKind={uniKind}
            socketState={connected ? "connected" : "disconnected"}
            streaming={uniKind === "executing"}
            connected={connected}
            online={typeof navigator === "undefined" ? true : navigator.onLine}
            telemetry={telemetry ?? null}
            taskActive={!!taskProcRaw.isProcessing}
            currentTool={(taskProcRaw.toolActivity ?? []).slice(-1)[0]}
            onReconnect={() => { if (target) void connect(target); }}
            onCancelTask={() => kill()}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 h-[100dvh] w-full overflow-hidden bg-[#020B1E]">
      {/* Barre télémétrie souveraine — sticky top, vitals temps réel */}
      <TelemetryBar
        status={(agentStatus as { kind?: string }).kind ?? "idle"}
        connected={connected}
      />
      {/* Bascule retour vers mascotte primaire (Partie A) — dashboard v4.1 intact */}
      <button
        onClick={() => setInterfaceMode("mascot")}
        className="absolute left-4 top-4 z-[70] flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-white/60 backdrop-blur hover:bg-black/50 hover:text-white/90"
        title={t(lang, "app.mode_mascot_title")}
      >
        ← {t(lang, "app.mode_mascot")}
      </button>
      <button
        onClick={() => setInterfaceMode("unified")}
        className="absolute left-36 top-4 z-[70] flex items-center gap-1.5 rounded-full border border-cyan-400/20 bg-black/30 px-3 py-1.5 text-[11px] text-cyan-200/80 backdrop-blur hover:bg-black/50 hover:text-cyan-100"
        title={t(lang, "app.mode_unified_title")}
      >
        {t(lang, "app.mode_unified")}
      </button>
      {/* Living 2D anchor — canonical character mapped to real presence.
          Pure DOM/CSS (never Canvas): fills the void when WebGL/3D is down,
          pointer-events-none so chat/FAB stay fully usable. */}
      <div className="pointer-events-none absolute left-1/2 top-16 z-[55] -translate-x-1/2 origin-top scale-[0.6] sm:scale-90 lg:scale-100">
        <LivingMascot visual={livingVisual} statusText={livingText} size={230} />
      </div>
      {/* z-0 IslamicPatterns — stays mounted for seamless handoff, CinematicPortalSplash reuses same void #020B1E */}
      <ErrorBoundary name="IslamicPatterns">
        <div className="absolute inset-0 z-0">
          <IslamicPatterns />
        </div>
      </ErrorBoundary>

      {/* z-1 Cinematic 2.5D — remplace le canvas Three.js/GLB lourd (perf
          mobile). MascotStage/RiggedMascot (Partie A) intacts par ailleurs. */}
      {showV3Portal ? (
        <div className="absolute inset-0 z-[1]">
          <ErrorBoundary name="CinematicAvatar">
            <CinematicAvatar audioLevel={audioLevel} status={mascotStatus} />
          </ErrorBoundary>
        </div>
      ) : (
        <div className="absolute inset-0 z-[1] flex items-center justify-center">
          <div className="rounded-2xl border border-white/10 bg-white/5 px-6 py-4 backdrop-blur-md">
            <p className="font-mono text-sm text-white/80">Connecting to Genio Cloud…</p>
          </div>
        </div>
      )}

      {/* Futuristic Chat FAB — فوق السبلاش من البداية z-60 */}
      <div className="absolute bottom-6 right-6 z-[60] flex flex-col items-end gap-3">
        <AnimatePresence>
          {fabOpen && (
            <motion.div
              key="fab-panel"
              initial={{ opacity: 0, y: 16, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.92 }}
              transition={{ type: "spring", stiffness: 420, damping: 28 }}
              className={`w-[min(92vw,360px)] overflow-hidden rounded-[1.5rem] border bg-white/10 backdrop-blur-md shadow-[0_8px_32px_rgba(0,0,0,0.4),0_0_40px_rgba(34,211,238,0.15)] ${fabDragOver ? "border-cyan-400/60 ring-2 ring-cyan-400/30" : "border-white/20"}`}
              onDragOver={(e) => {
                e.preventDefault();
                setFabDragOver(true);
              }}
              onDragLeave={() => setFabDragOver(false)}
              onDrop={fabHandleDrop}
            >
              {/* header — clean متصل badge, no raw URL/port */}
              <div className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-blue-500 text-white shadow-[0_0_12px_rgba(34,211,238,0.5)]">
                    <Sparkles size={14} />
                  </span>
                  <span className="font-mono text-xs font-bold tracking-[0.18em] text-white">{t(lang, "chat.title")}</span>
                  <span className="flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)] animate-pulse" />
                    <span className="font-mono text-[10px] font-bold tracking-[0.14em] text-emerald-200">متصل</span>
                  </span>
                </div>
                <button
                  aria-label={t(lang, "errors.close_chat")}
                  onClick={() => setFabOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/70 backdrop-blur hover:bg-white/10 hover:text-white transition-colors"
                >
                  <X size={14} />
                </button>
              </div>

              {/* transcript */}
              <div className="mx-3 max-h-[32vh] min-h-[96px] overflow-auto rounded-xl border border-white/10 bg-black/25 p-3 backdrop-blur">
                {chat.length === 0 ? (
                  <p className="text-center font-mono text-[11px] leading-relaxed text-white/40">
                    {t(lang, "chat.empty")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {chat
                      .filter((c) => {
                        const t = (c as unknown as { type?: string }).type;
                        if (t === "pong") return false;
                        if (t === "stats") return false;
                        // Sovereign agent view: sanitized Darija thoughts +
                        // tool calls/results render as collapsibles (below).
                        if (t === "thought" || t === "tool_call" || t === "tool_result") return true;
                        // string contains pong heartbeats
                        const raw = JSON.stringify(c).toLowerCase();
                        if (raw.includes("pong")) {
                          const txt = ((c as unknown as { text?: string }).text ?? (c as unknown as { message?: string }).message ?? "").toLowerCase();
                          if (txt.includes("pong") || t === "pong") return false;
                        }
                        if (t !== "user" && t !== "answer") {
                          // hide internals except allowed special answers
                          const txt = (c as unknown as { text?: string }).text ?? "";
                          // allow the two Tunisian auth/cloud messages (answer type)
                          if (txt === "سجّل بـ Google باش تكمّل في السحاب" || txt === "مشكل في الاتصال بالسحاب — عاود جرّب") return true;
                          // hide tool_call, tool_result, artifact, error, session, attached, killed etc.
                          // only user + answer should render per spec
                          return false;
                        }
                        const txt2 = (c as unknown as { text?: string }).text ?? "";
                        if (/<thought[\s>]/i.test(txt2)) return false;
                        if (/^thought\s*:/i.test(txt2.trim())) return false;
                        return true;
                      })
                      .slice(-14)
                      .map((c, i, arr) => {
                      const ctype = (c as unknown as { type?: string }).type;
                      const isLast = i === arr.length - 1;
                      // — Sovereign agent view: collapsible reasoning —
                      if (ctype === "thought") {
                        const ttxt = (c as unknown as { text?: string }).text ?? "";
                        if (!ttxt) return null;
                        return (
                          <details key={i} className="thought-container mr-6 rounded-lg border border-violet-400/25 bg-violet-500/10 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-violet-100" open={isLast || undefined}>
                            <summary className="cursor-pointer select-none text-[10px] font-bold text-violet-200">
                              🧠 تفكير جينيو (Reasoning){isLast ? <span className="ml-1 inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-violet-300" /> : null}
                            </summary>
                            <p dir="rtl" lang="ar" className="mt-1 whitespace-pre-wrap text-white/85">{ttxt}</p>
                          </details>
                        );
                      }
                      // — Collapsible tool call / result —
                      if (ctype === "tool_call" || ctype === "tool_result") {
                        const cmd = (c as unknown as { command?: string }).command ?? "";
                        const res = (c as unknown as { result?: unknown }).result;
                        let toolName = ctype === "tool_call" ? "tool" : "result";
                        try {
                          const parsed = JSON.parse(cmd) as { tool?: string };
                          if (parsed && typeof parsed.tool === "string") toolName = parsed.tool;
                        } catch { /* raw command string */ }
                        const body = ctype === "tool_call" ? cmd : JSON.stringify(res ?? "", null, 2);
                        return (
                          <details key={i} className="tool-call mr-6 rounded-lg border border-amber-400/25 bg-amber-500/10 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed">
                            <summary className="cursor-pointer select-none text-[10px] font-bold text-amber-200">⚙️ أداة: {toolName}</summary>
                            <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-amber-100/90"><code>{body}</code></pre>
                          </details>
                        );
                      }
                      const rawText = (c as unknown as { text?: string }).text;
                      const msg = (c as unknown as { message?: string }).message;
                      // sanitize thought blocks & prefixes from answer
                      const cleanText = (() => {
                        if (!rawText) return rawText;
                        let t = rawText;
                        t = t.replace(/<thought[^>]*>[\s\S]*?<\/thought>/gi, "");
                        t = t.replace(/<thought[^>]*>/gi, "");
                        t = t.replace(/<\/thought>/gi, "");
                        t = t.replace(/^thought\s*:\s*/im, "");
                        // strip leading stats JSON leakage
                        t = t.replace(/^\s*\{"type"\s*:\s*"stats"[\s\S]*?\}\s*/i, "");
                        return t.trim();
                      })();
                      if (!cleanText && !msg) return null;
                      if (cleanText === t(lang, "errors.cloud_auth")) {
                        return (
                          <div key={i} className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-3">
                            <p className="font-mono text-[12px] font-bold text-cyan-200">{cleanText}</p>
                            {session.user ? (
                              <div className="mt-2 flex items-center gap-2">
                                <span className="font-mono text-[11px] text-ok">
                                  {t(lang, "auth.account")}: {session.user.name || session.user.email} · {session.user.provider}
                                </span>
                                <button
                                  onClick={() => void session.logout()}
                                  className="rounded-full border border-slate-500/40 px-3 py-1 font-mono text-[11px] text-slate-300 hover:text-white transition-colors"
                                >
                                  {t(lang, "auth.logout")}
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => setShowGoogleAuth(true)}
                                className="mt-2 rounded-full bg-white px-4 py-1.5 font-mono text-[11px] font-bold text-slate-900 hover:bg-slate-100 transition-colors"
                              >
                                {t(lang, "errors.google_signin")}
                              </button>
                            )}
                          </div>
                        );
                      }
                      if (msg === "NEED_GOOGLE_AUTH") return null;
                      if (cleanText === t(lang, "errors.cloud_fail")) {
                        return (
                          <div key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2">
                            <p className="font-mono text-[11px] text-amber-200">{cleanText}</p>
                            <button
                              onClick={() => lastPromptRef.current && handleSendPrompt(lastPromptRef.current)}
                              className="mt-1 rounded-full border border-amber-400/30 px-3 py-1 font-mono text-[10px] text-amber-200"
                            >
                              {t(lang, "errors.cloud_retry")}
                            </button>
                          </div>
                        );
                      }
                      const isUser = c.type === "user";
                      const isAnswer = ctype === "answer";
                      return (
                        <div
                          key={i}
                          dir={isUser || !isAnswer ? undefined : "rtl"}
                          lang={isUser || !isAnswer ? undefined : "ar"}
                          className={`rounded-lg px-2.5 py-1.5 font-mono text-[11px] leading-relaxed ${
                            isUser
                              ? "ml-6 bg-cyan-500/15 text-cyan-100 border border-cyan-400/20"
                              : "mr-6 bg-white/5 text-white/85 border border-white/10"
                          }`}
                        >
                          <span className="opacity-40 text-[9px]">{isUser ? "you" : "genio"}:</span> {cleanText ?? msg ?? ""}
                          {isAnswer && cleanText ? (
                            <button
                              onClick={() => void speakViaVoder(cleanText)}
                              title="استمع للرد بالصوت (VODER)"
                              className="ml-2 inline-flex items-center rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-500/20"
                            >
                              🔊 استمع
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* attachments preview */}
              {fabAttachments.length > 0 && (
                <div className="mx-3 mt-2 flex flex-wrap gap-1.5">
                  {fabAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="flex items-center gap-1 rounded-full border border-cyan-400/20 bg-cyan-500/10 px-2 py-1 text-[10px] font-mono text-cyan-100"
                    >
                      <Paperclip size={10} />
                      <span className="max-w-[120px] truncate">{att.name}</span>
                      <button onClick={() => fabRemoveAttachment(att.id)} className="ml-0.5 text-white/50 hover:text-rose-300">
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {fabDragOver && <p className="mx-3 mt-2 text-center font-mono text-[10px] text-cyan-300">drop files to attach</p>}

              {/* input row — glassmorphic */}
              <div className="flex items-center gap-2 p-3">
                <label className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/60 backdrop-blur transition-all hover:border-cyan-400/30 hover:bg-white/10 hover:text-cyan-300" title="أضف ملف: فيديو، صورة، صوت، وثيقة">
                  <Paperclip size={16} />
                  <input type="file" multiple className="hidden" onChange={fabHandleFile} accept=".txt,.md,.py,.js,.ts,.json,.yaml,.yml,.log,.csv,.xml,.html,.css,.c,.cpp,.java,.rs,.go,.rb,.sh,.sql,.png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mov,.avi,.mkv,.mp3,.wav,.m4a,.ogg,.pdf,.zip,.xlsx,.docx" />
                </label>

                <input
                  ref={fabInputRef}
                  value={fabValue}
                  onChange={(e) => setFabValue(e.target.value)}
                  onKeyDown={fabHandleKeyDown}
                  placeholder="أكتب أو تحدث بالصوت... 🎙️"
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white placeholder-white/30 outline-none backdrop-blur transition-all focus:border-cyan-400/40 focus:bg-white/10 font-mono"
                />

                <button
                  onClick={() => {
                    // Ignore le clic émulé qui suit un relâcher tactile déjà traité.
                    if (Date.now() - (micTouchTsRef.current || 0) < 800) return;
                    void fabToggleMic();
                  }}
                  // Mobile: le tap tactile émet pointerup sans click fiable —
                  // on traite le relâcher tactile directement (garde anti
                  // double-déclenchement avec le click émulé qui suit).
                  onPointerUp={(e) => {
                    if (e.pointerType !== "touch") return;
                    e.preventDefault();
                    micTouchTsRef.current = Date.now();
                    void fabToggleMic();
                  }}
                  onTouchEnd={(e) => {
                    // Filet de sécurité si Pointer Events indisponibles.
                    if (Date.now() - (micTouchTsRef.current || 0) < 800) return;
                    e.preventDefault();
                    micTouchTsRef.current = Date.now();
                    void fabToggleMic();
                  }}
                  aria-label={fabRecording ? t(lang, "input.stop") : t(lang, "input.mic")}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border backdrop-blur transition-all ${
                    fabRecording
                      ? "border-rose-400 bg-rose-500/20 text-rose-200 shadow-[0_0_16px_rgba(244,63,94,0.4)] animate-pulse"
                      : "border-white/10 bg-white/5 text-white/60 hover:border-rose-400/30 hover:bg-white/10 hover:text-rose-300"
                  }`}
                >
                  <Mic size={16} />
                </button>

                <button
                  onClick={fabHandleSubmit}
                  aria-label={t(lang, "input.send")}
                  disabled={!fabValue.trim() && fabAttachments.length === 0}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border backdrop-blur transition-all ${
                    !fabValue.trim() && fabAttachments.length === 0
                      ? "border-white/5 bg-white/5 text-white/20"
                      : "border-cyan-400 bg-cyan-400/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.35)] hover:bg-cyan-400/20 active:scale-95"
                  } disabled:opacity-40`}
                >
                  <Send size={16} />
                </button>
              </div>

              {fabMicError && <p className="mx-3 pb-2 text-center font-mono text-[11px] text-rose-300">⚠ {fabMicError}</p>}
              {fabSendError && <p className="mx-3 pb-2 text-center font-mono text-[11px] text-amber-300">⚠ {fabSendError}</p>}
              {fabRecording && (
                <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mx-3 pb-3 text-center font-mono text-[10px] text-rose-300">
                  ● {t(lang, "errors.recording")} {fabRecTimer}s — {speechRecognitionSupported() ? t(lang, "errors.live_transcription") : t(lang, "errors.release_to_send")}
                </motion.p>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          aria-label={fabOpen ? t(lang, "errors.close_chat") : t(lang, "errors.open_chat")}
          onClick={() => setFabOpen((v) => !v)}
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.94 }}
          className="flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-white/10 backdrop-blur-md shadow-[0_8px_24px_rgba(0,0,0,0.35),0_0_32px_rgba(34,211,238,0.25)] hover:bg-white/15 hover:shadow-[0_8px_24px_rgba(0,0,0,0.4),0_0_40px_rgba(34,211,238,0.35)] transition-colors"
        >
          <AnimatePresence mode="wait" initial={false}>
            {fabOpen ? (
              <motion.span key="x" initial={{ rotate: -90, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 90, opacity: 0 }} transition={{ duration: 0.18 }}>
                <X size={22} className="text-white" />
              </motion.span>
            ) : (
              <motion.span key="msg" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ duration: 0.18 }} className="relative">
                <MessageCircle size={24} className="text-white" />
                <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)] animate-pulse" />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </div>

      {/* Agent actif → bouton d'arrêt visible (P1 : le kill n'est plus caché) */}
      {(agentStatus.kind === "thinking" || agentStatus.kind === "executing" || agentStatus.kind === "awaiting_approval") && (
        <div className="pointer-events-auto absolute bottom-24 end-4 z-30">
          <button
            onClick={() => kill()}
            aria-label={t(lang, "app.kill_agent")}
            title={t(lang, "app.kill_agent")}
            className="rounded-full bg-red-600/90 px-4 py-2 text-sm font-semibold text-white shadow-lg hover:bg-red-600 focus:outline-none focus:ring-2 focus:ring-red-300"
          >
            {t(lang, "app.kill_agent")}
          </button>
        </div>
      )}
      {/* Safety gate : dialogue de confirmation explicite (jamais d'exécution silencieuse) */}
      {pendingApproval && !isGeminiCloud && (
        <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" role="alertdialog" aria-modal="true" aria-label={t(lang, "approval.title")}>
          <div className="w-full max-w-md rounded-2xl bg-zinc-900 p-5 text-white shadow-2xl ring-1 ring-red-500/40">
            <h2 className="text-lg font-bold text-red-300">{t(lang, "approval.title")}</h2>
            <p className="mt-1 text-sm text-zinc-300">{t(lang, "approval.body")}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-zinc-700 px-2 py-1 font-mono">{pendingApproval.tool}</span>
              {pendingApproval.capability && (
                <span className="rounded-full bg-zinc-700 px-2 py-1 font-mono">{pendingApproval.capability}</span>
              )}
              {pendingApproval.risk && (
                <span className="rounded-full bg-red-700 px-2 py-1 font-semibold">{pendingApproval.risk}</span>
              )}
            </div>
            <p className="mt-3 text-xs font-semibold text-zinc-400">{t(lang, "approval.command_label")}</p>
            <pre dir="ltr" className="mt-1 max-h-40 overflow-auto rounded-lg bg-black/70 p-3 text-left font-mono text-sm text-amber-200">{pendingApproval.command}</pre>
            {pendingApproval.cwd && (
              <>
                <p className="mt-2 text-xs font-semibold text-zinc-400">{t(lang, "approval.cwd_label")}</p>
                <pre dir="ltr" className="mt-1 max-h-16 overflow-auto rounded-lg bg-black/70 p-2 text-left font-mono text-xs text-zinc-300">{pendingApproval.cwd}</pre>
              </>
            )}
            {pendingApproval.decided ? (
              <p className="mt-4 text-sm text-zinc-300">
                {pendingApproval.decided === "approved" ? t(lang, "approval.sent") : t(lang, "approval.denied_note")}
              </p>
            ) : (
              <div className="mt-4 flex gap-3">
                <button
                  autoFocus
                  onClick={() => approve(pendingApproval.nonce, false)}
                  className="flex-1 rounded-xl bg-zinc-700 px-4 py-2 text-sm font-semibold hover:bg-zinc-600 focus:outline-none focus:ring-2 focus:ring-zinc-400"
                >
                  {t(lang, "approval.deny")}
                </button>
                <button
                  onClick={() => approve(pendingApproval.nonce, true)}
                  className="flex-1 rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold hover:bg-red-500 focus:outline-none focus:ring-2 focus:ring-red-300"
                >
                  {t(lang, "approval.approve")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="pointer-events-none absolute inset-0 z-10">
        {/* Disconnect gardé accessible clavier */}
        <button onClick={handleDisconnect} aria-label={t(lang, "app.disconnect")} className="sr-only" tabIndex={-1}>
          {t(lang, "app.disconnect")}
        </button>
      </div>

      {update && isNative && <UpdateModal version={update.version} notes={update.notes} onClose={() => setUpdate(null)} />}
      {connectionToast && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full border border-amber-400/30 bg-amber-500/15 px-4 py-2 font-mono text-[11px] text-amber-200 backdrop-blur-md shadow-lg"
        >
          {connectionToast}
        </motion.div>
      )}
      {/* Cinematic Portal Splash — first load only, 3.4s timeline, seamless handoff to StateLoopAvatar */}
      {showCinematic && <CinematicPortalSplash onComplete={handleCinematicComplete} />}
      {showIntro && !showCinematic && <IntroCinematic onComplete={handleIntroDone} onSkip={handleIntroDone} />}
    </div>
  );
}
