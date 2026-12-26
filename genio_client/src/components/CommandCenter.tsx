import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Check,
  ChevronDown,
  Copy,
  HardDrive,
  KeyRound,
  Loader2,
  Mic,
  Paperclip,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  UserRound,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import AccountPanel from "./AccountPanel";
import { t, tt, useLang, type Lang } from "../lib/lang";
import type {
  AgentStatus,
  ApprovalRequest,
  Attachment,
  ChatEvent,
  TelemetrySnapshot,
} from "../lib/types";

interface Props {
  chat: ChatEvent[];
  connected: boolean;
  agentStatus: AgentStatus;
  telemetry: TelemetrySnapshot | null;
  pendingApproval: ApprovalRequest | null;
  onSend: (text: string, attachments?: Attachment[]) => boolean;
  onApprove: (nonce: string, approved: boolean) => boolean;
  onKill: () => void;
  onReconnect: () => void;
  onForgetKey: () => void;
  onSwitchMode: (mode: "mascot" | "unified" | "technique") => void;
  onSpeak: (text: string) => void;
  inputValue: string;
  onInputChange: (value: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onSubmit: () => void;
  onInputKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onMic: () => void;
  recording: boolean;
  recTimer: number;
  micError: string | null;
  sendError: string | null;
  attachments: Attachment[];
  onRemoveAttachment: (id: string) => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onDrop: (e: React.DragEvent) => void;
  /** Current API key for the account/subscription panel. */
  apiKey?: string;
  /** API base override for native shells ("" = same-origin web). */
  apiBase?: string;
}

const QUICK_ACTIONS: { id: string; icon: string }[] = [
  { id: "check", icon: "🩺" },
  { id: "disk", icon: "💾" },
  { id: "network", icon: "🌐" },
  { id: "services", icon: "⚙️" },
  { id: "logs", icon: "📋" },
  { id: "firewall", icon: "🛡️" },
];

function statusLabel(status: AgentStatus, connected: boolean, lang: Lang): string {
  if (!connected) return t(lang, "cc.status_disconnected");
  switch (status.kind) {
    case "thinking":
      return t(lang, "cc.status_thinking");
    case "executing":
      return tt(lang, "cc.status_executing", {
        tool: status.tool || t(lang, "cc.status_tool_fallback"),
      });
    case "awaiting_approval":
      return t(lang, "cc.status_awaiting");
    case "completed":
      return t(lang, "cc.status_completed");
    default:
      return t(lang, "cc.status_ready");
  }
}

function renderInline(text: string, keyPrefix: string) {
  const parts = text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-${i}`}
          dir="ltr"
          className="mx-1 inline-block rounded-md border border-cyan-400/20 bg-slate-950/80 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-${i}`} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={`${keyPrefix}-${i}`}>{part}</span>;
  });
}

function CodeBlock({ lang, code, uiLang }: { lang: string; code: string; uiLang: Lang }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };
  return (
    <div dir="ltr" className="my-2 overflow-hidden rounded-xl border border-white/10 bg-slate-950/85 text-left">
      <div className="flex items-center justify-between border-b border-white/5 bg-white/[0.03] px-3 py-1.5">
        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">{lang || "code"}</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] text-slate-400 transition-colors hover:bg-white/10 hover:text-cyan-200"
          title={t(uiLang, "cc.copy")}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? t(uiLang, "cc.copied") : t(uiLang, "cc.copy")}
        </button>
      </div>
      <pre className="max-h-[320px] overflow-auto p-3 font-mono text-[12px] leading-relaxed text-emerald-100/90">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function MessageBody({ text, uiLang }: { text: string; uiLang: Lang }) {
  const parts = useMemo(() => text.split(/(```[\s\S]*?```)/g), [text]);
  return (
    <div className="space-y-2">
      {parts.map((part, i) => {
        if (part.startsWith("```")) {
          const match = part.match(/^```([\w+-]*)\n?([\s\S]*?)```$/);
          const lang = match?.[1] ?? "";
          const code = (match?.[2] ?? part.slice(3, -3)).replace(/\n$/, "");
          return <CodeBlock key={i} lang={lang} code={code} uiLang={uiLang} />;
        }
        const paragraphs = part.split(/\n{2,}/).filter((p) => p.trim().length > 0);
        return paragraphs.map((para, j) => (
          <p key={`${i}-${j}`} dir="auto" className="whitespace-pre-wrap break-words text-[13.5px] leading-7 text-slate-100 sm:text-sm">
            {renderInline(para, `${i}-${j}`)}
          </p>
        ));
      })}
    </div>
  );
}

type ActivityItem = Extract<ChatEvent, { type: "thought" } | { type: "tool_call" } | { type: "tool_result" }>;

export default function CommandCenter(props: Props) {
  const {
    chat,
    connected,
    agentStatus,
    telemetry,
    pendingApproval,
    onSend,
    onApprove,
    onKill,
    onReconnect,
    onForgetKey,
    onSwitchMode,
    onSpeak,
    inputValue,
    onInputChange,
    inputRef,
    onSubmit,
    onInputKeyDown,
    onMic,
    recording,
    recTimer,
    micError,
    sendError,
    attachments,
    onRemoveAttachment,
    onFileChange,
    onDrop,
    apiKey = "",
    apiBase = "",
  } = props;

  const [lang] = useLang();
  const dir = lang === "tu" ? "rtl" : "ltr";
  const htmlLang = lang === "tu" ? "ar" : lang;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const busy = agentStatus.kind === "thinking" || agentStatus.kind === "executing";

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [chat.length, agentStatus.kind, pendingApproval]);

  type Block =
    | { kind: "user"; text: string; attachments?: { name: string; content?: string }[] }
    | { kind: "answer"; text: string }
    | { kind: "error"; message: string }
    | { kind: "activity"; items: ActivityItem[] };

  const blocks = useMemo(() => {
    const out: Block[] = [];
    let activity: ActivityItem[] = [];
    const flush = () => {
      if (activity.length) {
        out.push({ kind: "activity", items: activity });
        activity = [];
      }
    };
    for (const ev of chat) {
      const raw = ev as unknown as Record<string, unknown>;
      if (raw.type === "thought" || raw.type === "tool_call" || raw.type === "tool_result") {
        activity.push(ev as ActivityItem);
        continue;
      }
      if (ev.type === "user") {
        flush();
        out.push({ kind: "user", text: ev.text, attachments: ev.attachments });
      } else if (ev.type === "answer") {
        flush();
        if (ev.text.trim()) out.push({ kind: "answer", text: ev.text });
      } else if (ev.type === "error") {
        flush();
        out.push({ kind: "error", message: ev.message || t(lang, "cc.unexpected_error") });
      }
    }
    flush();
    return out;
  }, [chat, lang]);

  const copyAnswer = async (idx: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIndex(idx);
      window.setTimeout(() => setCopiedIndex((cur) => (cur === idx ? null : cur)), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  const sendQuick = (prompt: string) => {
    if (!connected || busy) return;
    onInputChange("");
    onSend(prompt);
  };

  const metrics = [
    { label: "CPU", value: telemetry?.cpu_percent != null ? `${Math.round(telemetry.cpu_percent)}%` : "—", icon: <Activity size={12} /> },
    { label: "RAM", value: telemetry?.ram_percent != null ? `${Math.round(telemetry.ram_percent)}%` : "—", icon: <HardDrive size={12} /> },
    { label: "GPU", value: telemetry?.gpu?.vram_pct != null ? `${Math.round(telemetry.gpu.vram_pct)}%` : "—", icon: <Sparkles size={12} /> },
    {
      label: "tok/s",
      value: telemetry?.last_tok_per_s != null ? `${Math.round(telemetry.last_tok_per_s)}` : "—",
      icon: <Send size={12} />,
    },
  ];

  return (
    <div
      className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#020B1E] text-slate-100"
      dir={dir}
      lang={htmlLang}
    >
      {/* Soft ambient background */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute -top-32 left-1/2 h-80 w-[680px] -translate-x-1/2 rounded-full bg-cyan-500/[0.08] blur-[120px]" />
        <div className="absolute bottom-0 right-0 h-72 w-72 rounded-full bg-blue-600/[0.07] blur-[100px]" />
      </div>

      {/* Header */}
      <header className="relative z-10 shrink-0 border-b border-white/[0.06] bg-[#020B1E]/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-4xl items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
          <button
            type="button"
            onClick={() => onSwitchMode("mascot")}
            title={t(lang, "cc.switch_mascot")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-[0_0_20px_rgba(34,211,238,0.3)] transition-transform hover:scale-105"
          >
            <Sparkles size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold leading-none text-white sm:text-lg">{t(lang, "cc.brand")}</h1>
              <span className="hidden font-mono text-[10px] uppercase tracking-wider text-slate-500 sm:inline">Genio · Command Center</span>
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  !connected
                    ? "bg-rose-400"
                    : busy
                      ? "animate-pulse bg-amber-300"
                      : "bg-emerald-400 shadow-[0_0_7px_rgba(52,211,153,0.9)]"
                }`}
              />
              {statusLabel(agentStatus, connected, lang)}
              {telemetry?.model ? (
                <span className="hidden truncate font-mono text-[10px] text-slate-500 sm:inline" dir="ltr">
                  · {telemetry.model}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex-1" />
          {connected && busy ? (
            <button
              type="button"
              onClick={onKill}
              className="flex items-center gap-1 rounded-full border border-rose-400/30 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/25"
            >
              <Square size={11} fill="currentColor" /> {t(lang, "cc.stop")}
            </button>
          ) : null}
          {apiKey ? (
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              title={t(lang, "account.title")}
              aria-label={t(lang, "account.title")}
              data-testid="open-account"
              className="flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 text-[11px] font-semibold text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <UserRound size={14} />
              <span className="hidden sm:inline">{t(lang, "cc.account")}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onForgetKey}
            title={t(lang, "cc.forget_key")}
            aria-label={t(lang, "cc.forget_key")}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <KeyRound size={14} />
          </button>
        </div>
        <div className="mx-auto flex w-full max-w-4xl items-center gap-1.5 overflow-x-auto px-3 pb-2.5 sm:gap-2 sm:px-5">
          {metrics.map((m) => (
            <span
              key={m.label}
              className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/[0.06] bg-white/[0.03] px-2.5 py-1 font-mono text-[10px] text-slate-300"
            >
              <span className="text-cyan-400/80">{m.icon}</span>
              <span className="text-slate-500">{m.label}</span>
              <span className="font-semibold text-slate-100" dir="ltr">{m.value}</span>
            </span>
          ))}
        </div>
      </header>

      {/* Offline banner */}
      {!connected && (
        <div className="relative z-10 mx-auto mt-2 flex w-[calc(100%-1.5rem)] max-w-4xl items-center gap-2 rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <WifiOff size={14} />
          <span className="flex-1">{t(lang, "cc.offline_banner")}</span>
          <button
            type="button"
            onClick={onReconnect}
            className="flex items-center gap-1 rounded-full border border-amber-300/30 px-2.5 py-1 font-semibold hover:bg-amber-400/15"
          >
            <Wifi size={11} /> {t(lang, "cc.retry")}
          </button>
        </div>
      )}

      {/* Conversation */}
      <main ref={scrollRef} className="relative z-10 min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-3 px-3 py-4 sm:px-5 sm:py-6">
          {blocks.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-6 text-center sm:py-12">
              <motion.div
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex h-16 w-16 items-center justify-center rounded-3xl border border-cyan-400/20 bg-gradient-to-br from-cyan-400/15 to-blue-600/10 text-cyan-300"
              >
                <Sparkles size={28} />
              </motion.div>
              <h2 className="mt-4 text-xl font-bold text-white sm:text-2xl">{t(lang, "cc.greeting_title")}</h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-slate-400">
                {t(lang, "cc.greeting_sub")}
              </p>
              <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
                {QUICK_ACTIONS.map((action, i) => {
                  const label = t(lang, `cc.quick_${action.id}_label`);
                  const prompt = t(lang, `cc.quick_${action.id}_prompt`);
                  return (
                    <motion.button
                      key={action.id}
                      type="button"
                      disabled={!connected || busy}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.04 * i }}
                      whileTap={{ scale: 0.985 }}
                      onClick={() => sendQuick(prompt)}
                      className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3 text-start transition-all hover:border-cyan-400/30 hover:bg-cyan-400/[0.06] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-base transition-colors group-hover:bg-cyan-400/10">
                        {action.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] font-semibold text-slate-100">{label}</span>
                        <span className="mt-0.5 block truncate text-[11px] text-slate-500">{prompt}</span>
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {blocks.map((block, i) => {
            if (block.kind === "user") {
              return (
                <div key={i} className="flex justify-start" dir="ltr">
                  <div className="ms-0 max-w-[88%] rounded-2xl rounded-bl-md border border-cyan-400/20 bg-cyan-500/[0.12] px-3.5 py-2.5 sm:max-w-[78%]">
                    <p dir="auto" className="whitespace-pre-wrap break-words text-[13.5px] leading-6 text-cyan-50">
                      {block.text}
                    </p>
                    {block.attachments?.length ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {block.attachments.map((a, ai) => (
                          <span key={ai} className="rounded-md border border-cyan-400/20 bg-slate-950/40 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                            📎 {a.name}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            }
            if (block.kind === "answer") {
              const copied = copiedIndex === i;
              return (
                <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end" dir="ltr">
                  <div className="max-w-[92%] rounded-2xl rounded-br-md border border-white/[0.08] bg-white/[0.045] px-3.5 py-3 sm:max-w-[82%]">
                    <MessageBody text={block.text} uiLang={lang} />
                    <div className="mt-2.5 flex items-center gap-1.5 border-t border-white/[0.05] pt-2" dir={dir}>
                      <button
                        type="button"
                        onClick={() => void copyAnswer(i, block.text)}
                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-400 transition-colors hover:bg-white/10 hover:text-cyan-200"
                      >
                        {copied ? <Check size={12} /> : <Copy size={12} />}
                        {copied ? t(lang, "cc.copied") : t(lang, "cc.copy")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onSpeak(block.text)}
                        className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-slate-400 transition-colors hover:bg-white/10 hover:text-emerald-200"
                      >
                        <Volume2 size={12} /> {t(lang, "cc.speak")}
                      </button>
                    </div>
                  </div>
                </motion.div>
              );
            }
            if (block.kind === "error") {
              return (
                <div key={i} className="flex justify-end" dir="ltr">
                  <div className="max-w-[92%] rounded-2xl border border-rose-400/25 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-200" dir="rtl">
                    ⚠ {block.message}
                  </div>
                </div>
              );
            }
            // Activity group: thoughts + tool calls/results, collapsible.
            const toolCount = block.items.filter((it) => it.type === "tool_call").length;
            return (
              <details key={i} className="group overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02]" dir="rtl">
                <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2 text-[11px] font-semibold text-slate-400 transition-colors hover:text-slate-200">
                  <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
                  <Activity size={12} className="text-violet-300/80" />
                  {t(lang, "cc.steps")}
                  {toolCount > 0 ? (
                    <span className="rounded-full bg-cyan-400/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">{toolCount} tool</span>
                  ) : null}
                </summary>
                <div className="space-y-2 border-t border-white/[0.05] px-3.5 py-3">
                  {block.items.map((it, ii) => {
                    if (it.type === "thought") {
                      return (
                        <p key={ii} dir="auto" className="whitespace-pre-wrap text-[12px] leading-6 text-slate-400">
                          🧠 {it.text}
                        </p>
                      );
                    }
                    if (it.type === "tool_call") {
                      return (
                        <div key={ii} dir="ltr" className="rounded-lg border border-amber-400/15 bg-amber-500/[0.06] px-2.5 py-2 text-left">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-amber-300/80">tool call</span>
                          <pre className="mt-1 whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-amber-100/90">{it.command}</pre>
                        </div>
                      );
                    }
                    const res = it.result ?? {};
                    const body = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
                    return (
                      <div key={ii} dir="ltr" className="rounded-lg border border-white/[0.06] bg-slate-950/60 px-2.5 py-2 text-left">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
                          result {typeof res.returncode === "number" ? `· exit ${res.returncode}` : ""}
                        </span>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-300">
                          {body || res.error || "(no output)"}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          })}

          {/* Live activity indicator */}
          <AnimatePresence>
            {busy && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-2 self-start rounded-full border border-cyan-400/15 bg-cyan-400/[0.06] px-3 py-1.5 text-[11px] text-cyan-200"
              >
                <Loader2 size={12} className="animate-spin" />
                {agentStatus.kind === "executing"
                  ? tt(lang, "cc.executing_tool", { tool: agentStatus.tool || t(lang, "cc.status_tool_fallback") })
                  : t(lang, "cc.planning")}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* Approvals */}
      {pendingApproval && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" dir={dir}>
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="w-full max-w-lg rounded-2xl border border-rose-400/25 bg-[#0b1220] p-5 shadow-2xl"
            role="alertdialog"
            aria-modal="true"
          >
            <div className="flex items-center gap-2 text-rose-300">
              <ShieldAlert size={18} />
              <h2 className="text-base font-bold">{t(lang, "cc.approval_title")}</h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              {t(lang, "cc.approval_body")}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[11px]">
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-slate-200">{pendingApproval.tool}</span>
              {pendingApproval.capability ? (
                <span className="rounded-full bg-slate-800 px-2 py-0.5 text-slate-300">{pendingApproval.capability}</span>
              ) : null}
              {pendingApproval.risk ? (
                <span className="rounded-full bg-rose-600/30 px-2 py-0.5 font-semibold text-rose-200">{pendingApproval.risk}</span>
              ) : null}
            </div>
            <pre dir="ltr" className="mt-3 max-h-44 overflow-auto rounded-xl border border-white/[0.06] bg-black/60 p-3 text-left font-mono text-xs leading-relaxed text-amber-200">
              {pendingApproval.command}
            </pre>
            {pendingApproval.decided ? (
              <p className="mt-4 text-sm text-slate-300">
                {pendingApproval.decided === "approved" ? t(lang, "cc.approval_sent") : t(lang, "cc.approval_denied")}
              </p>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onApprove(pendingApproval.nonce, false)}
                  className="rounded-xl border border-white/10 bg-slate-800/70 px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-slate-700"
                >
                  {t(lang, "cc.deny")}
                </button>
                <button
                  type="button"
                  onClick={() => onApprove(pendingApproval.nonce, true)}
                  className="rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-rose-500"
                >
                  {t(lang, "cc.approve")}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}

      {/* Composer */}
      <footer className="relative z-10 shrink-0 border-t border-white/[0.06] bg-[#020B1E]/90 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 backdrop-blur-xl sm:px-5 sm:pb-4">
        <div
          className={`mx-auto w-full max-w-4xl rounded-2xl border bg-white/[0.04] p-2 transition-colors ${
            dragOver ? "border-cyan-400/60 bg-cyan-400/[0.06]" : "border-white/[0.08]"
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            setDragOver(false);
            onDrop(e);
          }}
        >
          {attachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="flex items-center gap-1 rounded-lg border border-cyan-400/20 bg-cyan-500/10 px-2 py-1 font-mono text-[10px] text-cyan-100"
                >
                  <Paperclip size={10} />
                  <span className="max-w-[140px] truncate">{att.name}</span>
                  <button type="button" onClick={() => onRemoveAttachment(att.id)} className="text-white/50 hover:text-rose-300">
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <label
              title={t(lang, "cc.attach_file")}
              className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/[0.07] bg-white/[0.03] text-slate-400 transition-colors hover:border-cyan-400/30 hover:text-cyan-200"
            >
              <Paperclip size={16} />
              <input
                type="file"
                multiple
                className="hidden"
                onChange={onFileChange}
                accept=".txt,.md,.py,.js,.ts,.json,.yaml,.yml,.log,.csv,.xml,.html,.css,.c,.cpp,.java,.rs,.go,.rb,.sh,.sql,.png,.jpg,.jpeg,.gif,.webp,.mp4,.webm,.mov,.avi,.mkv,.mp3,.wav,.m4a,.ogg,.pdf,.zip,.xlsx,.docx"
              />
            </label>
            <input
              ref={inputRef}
              dir="auto"
              value={inputValue}
              onChange={(e) => onInputChange(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={t(lang, "cc.input_placeholder")}
              className="min-w-0 flex-1 rounded-xl border border-white/[0.07] bg-slate-950/50 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none transition-colors focus:border-cyan-400/40 focus:bg-slate-950/70"
            />
            <button
              type="button"
              onClick={onMic}
              aria-label={recording ? t(lang, "cc.rec_stop") : t(lang, "cc.rec_start")}
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all ${
                recording
                  ? "animate-pulse border-rose-400 bg-rose-500/20 text-rose-200"
                  : "border-white/[0.07] bg-white/[0.03] text-slate-400 hover:border-cyan-400/30 hover:text-cyan-200"
              }`}
            >
              <Mic size={16} />
            </button>
            <button
              type="button"
              onClick={onSubmit}
              disabled={!inputValue.trim() && attachments.length === 0}
              aria-label={t(lang, "cc.send")}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-l from-cyan-400 to-blue-500 text-slate-950 shadow-[0_0_20px_rgba(34,211,238,0.25)] transition-all hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-35 disabled:shadow-none"
            >
              <Send size={16} />
            </button>
          </div>
          {recording && (
            <p className="mt-2 text-center font-mono text-[10px] text-rose-300">● {tt(lang, "cc.recording_hint", { seconds: String(recTimer) })}</p>
          )}
          {micError && <p className="mt-2 text-center text-[11px] text-rose-300">⚠ {micError}</p>}
          {sendError && <p className="mt-2 text-center text-[11px] text-amber-300">⚠ {sendError}</p>}
        </div>
        <p className="mx-auto mt-1.5 hidden max-w-4xl text-center text-[10px] text-slate-600 sm:block" dir={dir}>
          {t(lang, "cc.composer_hint")}
        </p>
      </footer>
      {accountOpen && apiKey ? (
        <AccountPanel apiKey={apiKey} apiBase={apiBase} onClose={() => setAccountOpen(false)} />
      ) : null}
    </div>
  );
}
