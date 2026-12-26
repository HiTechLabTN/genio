import { useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from "lucide-react";
import { t, tt, useLang } from "../lib/lang";

interface Props {
  onUnlock: (key: string) => Promise<boolean>;
  /** Base URL for API calls ("" on web same-origin, "http://tn:8000" native). */
  apiBase?: string;
}

interface RegisterResult {
  ok: boolean;
  email: string;
  role: "admin" | "user" | string;
  delivery: "smtp" | "outbox" | string;
  smtp_configured: boolean;
  key_prefix: string;
  message: string;
  daily_limit?: number;
}

type Tab = "key" | "register";

function errorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

/**
 * Lock screen for API-key protected Genio nodes.
 * Two flows:
 *  - key tab: existing key verified against GET /api/v1/status.
 *  - register tab: email → POST /api/v1/auth/register creates an
 *    account and emails a fresh gk_… key once (never returned over HTTP).
 */
export default function KeyGate({ onUnlock, apiBase = "" }: Props) {
  const [lang] = useLang();
  const dir = lang === "tu" ? "rtl" : "ltr";
  const htmlLang = lang === "tu" ? "ar" : lang;
  const base = apiBase.replace(/\/$/, "");
  const [tab, setTab] = useState<Tab>("key");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState("");
  const [regBusy, setRegBusy] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [registered, setRegistered] = useState<RegisterResult | null>(null);
  const keyInputRef = useRef<HTMLInputElement>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const key = draft.trim();
    if (!key) {
      setError(t(lang, "keygate.error_empty"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const ok = await onUnlock(key);
      if (!ok) setError(t(lang, "keygate.error_invalid"));
    } finally {
      setBusy(false);
    }
  }

  async function submitRegister(e: React.FormEvent) {
    e.preventDefault();
    const clean = email.trim().toLowerCase();
    if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setRegError(t(lang, "keygate.error_email"));
      return;
    }
    setRegBusy(true);
    setRegError(null);
    setRegistered(null);
    try {
      const res = await fetch(`${base}/api/v1/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email: clean }),
      });
      const doc = (await res.json().catch(() => ({}))) as Partial<RegisterResult> & { detail?: string };
      if (!res.ok) {
        setRegError(
          typeof doc.detail === "string"
            ? doc.detail
            : tt(lang, "keygate.register_error_http", { status: String(res.status) }),
        );
        return;
      }
      setRegistered(doc as RegisterResult);
    } catch (err) {
      setRegError(errorText(err, t(lang, "keygate.network_error")));
    } finally {
      setRegBusy(false);
    }
  }

  function switchToKey() {
    setTab("key");
    setError(null);
    window.setTimeout(() => keyInputRef.current?.focus(), 60);
  }

  return (
    <div
      className="relative flex min-h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#020B1E] px-4 py-8"
      dir={dir}
      lang={htmlLang}
    >
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -top-24 right-1/4 h-80 w-80 rounded-full bg-cyan-500/15 blur-[110px]" />
        <div className="absolute -bottom-24 left-1/4 h-80 w-80 rounded-full bg-blue-600/15 blur-[110px]" />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 18, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.35 }}
        className="relative w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-6 shadow-2xl backdrop-blur-xl sm:p-8"
      >
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-[0_0_30px_rgba(34,211,238,0.35)]">
            <Sparkles size={26} />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-white">
            {lang === "tu" ? "جينيو" : "Genio"} <span className="text-cyan-300">Genio</span>
          </h1>
          <p className="mt-1 max-w-xs text-sm leading-relaxed text-slate-400">
            {t(lang, "keygate.sub")}
          </p>
        </div>

        {/* Tabs */}
        <div
          className="mb-5 grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.07] bg-slate-950/50 p-1"
          role="tablist"
          aria-label={t(lang, "keygate.tablist_label")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "key"}
            onClick={() => { setTab("key"); setError(null); }}
            className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              tab === "key" ? "bg-cyan-400/15 text-cyan-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <KeyRound size={14} /> {t(lang, "keygate.tab_key")}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "register"}
            onClick={() => { setTab("register"); setRegError(null); }}
            className={`flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
              tab === "register" ? "bg-cyan-400/15 text-cyan-100" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            <UserPlus size={14} /> {t(lang, "keygate.tab_register")}
          </button>
        </div>

        {tab === "key" ? (
          <form onSubmit={submit} className="space-y-4" aria-label={t(lang, "keygate.key_form_label")}>
            <label htmlFor="genio-api-key" className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-300/80">
              <KeyRound size={13} /> API Key
            </label>
            <input
              id="genio-api-key"
              ref={keyInputRef}
              type="password"
              autoComplete="current-password"
              autoFocus
              dir="ltr"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="GENIO_API_KEY / gk_..."
              className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 font-mono text-sm text-white placeholder-white/25 outline-none transition-colors focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/15"
            />
            {error && (
              <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-cyan-400 to-blue-500 px-4 py-3 text-sm font-bold text-slate-950 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              {busy ? t(lang, "keygate.verify_busy") : t(lang, "keygate.enter")}
            </button>
          </form>
        ) : registered ? (
          <div className="space-y-4" aria-live="polite" data-testid="register-success">
            <div className={`flex items-start gap-3 rounded-2xl border p-4 ${
              registered.delivery === "smtp"
                ? "border-emerald-400/25 bg-emerald-500/10"
                : "border-amber-400/25 bg-amber-500/10"
            }`}>
              {registered.delivery === "smtp"
                ? <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-emerald-300" />
                : <Mail size={20} className="mt-0.5 shrink-0 text-amber-300" />}
              <div className="min-w-0 space-y-1.5 text-xs leading-relaxed">
                <p className="text-sm font-bold text-white">{t(lang, "keygate.success_title")}</p>
                <p className="text-slate-200">
                  {registered.delivery === "smtp"
                    ? t(lang, "keygate.success_smtp")
                    : t(lang, "keygate.success_outbox")}
                </p>
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  <span className="rounded-full bg-slate-900/70 px-2 py-0.5 text-slate-300" dir="ltr">{registered.email}</span>
                  <span className={`rounded-full px-2 py-0.5 ${
                    registered.role === "admin"
                      ? "bg-cyan-400/15 text-cyan-200"
                      : "bg-slate-900/70 text-slate-300"
                  }`}>
                    {registered.role === "admin"
                      ? t(lang, "keygate.role_admin")
                      : tt(lang, "keygate.role_member", { limit: String(registered.daily_limit ?? 10) })}
                  </span>
                  <span className="rounded-full bg-slate-900/70 px-2 py-0.5 text-slate-400" dir="ltr">{registered.key_prefix}…</span>
                </div>
                {registered.delivery !== "smtp" && (
                  <p className="text-[11px] text-amber-200/80">
                    {tt(lang, "keygate.smtp_note", {
                      state: t(lang, registered.smtp_configured ? "keygate.smtp_on" : "keygate.smtp_off"),
                    })}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={switchToKey}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-cyan-400 to-blue-500 px-4 py-3 text-sm font-bold text-slate-950 transition-all hover:brightness-110 active:scale-[0.99]"
            >
              <KeyRound size={16} /> {t(lang, "keygate.back_to_key")}
            </button>
          </div>
        ) : (
          <form onSubmit={submitRegister} className="space-y-4" aria-label={t(lang, "keygate.register_form_label")}>
            <label htmlFor="genio-register-email" className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-cyan-300/80">
              <Mail size={13} /> Email
            </label>
            <input
              id="genio-register-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 font-mono text-sm text-white placeholder-white/25 outline-none transition-colors focus:border-cyan-400/50 focus:ring-2 focus:ring-cyan-400/15"
            />
            <div className="space-y-1 text-[11px] leading-relaxed text-slate-400">
              <p>{t(lang, "keygate.register_lead")}</p>
              <p>{tt(lang, "keygate.register_free", { limit: "10" })}</p>
              <p className="text-cyan-200">{tt(lang, "keygate.register_plans", { day: "1", month: "20" })}</p>
            </div>
            {regError && (
              <p role="alert" className="rounded-lg border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs leading-relaxed text-rose-200">
                {regError}
              </p>
            )}
            <button
              type="submit"
              disabled={regBusy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-cyan-400 to-blue-500 px-4 py-3 text-sm font-bold text-slate-950 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
            >
              {regBusy ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} />}
              {regBusy ? t(lang, "keygate.register_busy") : t(lang, "keygate.register_submit")}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-[11px] leading-relaxed text-slate-500">
          {t(lang, "keygate.footer_before")} <span dir="ltr" className="font-mono text-slate-400">X-API-Key</span>{" "}
          {t(lang, "keygate.footer_after")}
        </p>
      </motion.div>
    </div>
  );
}
