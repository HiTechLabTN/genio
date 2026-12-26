import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Ban,
  CalendarDays,
  CalendarRange,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  UserRound,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { getLang, t, tt, useLang, type Lang } from "../lib/lang";

interface Props {
  /** Current member/master API key (sent as X-API-Key, never in URL). */
  apiKey: string;
  /** Base URL for API calls ("" = same-origin web, "http://tn:8000" native). */
  apiBase?: string;
  onClose: () => void;
}

interface Quota {
  unlimited: boolean;
  plan: string;
  used: number;
  limit: number | null;
  remaining: number | null;
  day?: string;
  resets_at?: number | null;
  plan_expires_at?: number | null;
}

interface PlanInfo {
  price_tnd: number;
  hours?: number;
  days?: number;
  unlimited?: boolean;
  label_ar?: string;
  label?: string;
  daily_messages?: number;
}

interface MeDoc {
  ok: boolean;
  account: AccountRow | null;
  principal: {
    kind: string;
    role: string;
    email?: string | null;
    capabilities?: string[];
  };
  quota: Quota;
  capabilities: string[];
  plans: Record<string, PlanInfo>;
  smtp_configured: boolean;
}

interface AccountRow {
  id: number;
  email: string;
  role: string;
  blocked?: boolean;
  plan?: string;
  plan_expires_at?: number | null;
  active_keys?: number;
  quota?: Quota;
}

interface OrderRow {
  id?: number;
  ref: string;
  plan: string;
  amount_tnd: number;
  status: string;
  payment_method?: string | null;
  payment_ref?: string | null;
  note?: string | null;
  created_at?: number;
  activated_at?: number | null;
  expires_at?: number | null;
  account_email?: string;
}

type Tab = "account" | "plans" | "admin";

function planLabel(lang: Lang, plan: string): string {
  const key = `account.plan_${plan}`;
  const label = t(lang, key);
  return label === key ? plan : label;
}

function statusLabel(lang: Lang, status: string): string {
  const key = `account.status_${status}`;
  const label = t(lang, key);
  return label === key ? status : label;
}

function methodLabel(lang: Lang, method: string): string {
  const key = `account.method_${method}`;
  const label = t(lang, key);
  return label === key ? method : label;
}

function fmtDate(ts?: number | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts * 1000).toLocaleString("fr-TN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "—";
  }
}

function errText(doc: unknown, fallback: string): string {
  if (doc && typeof doc === "object" && "detail" in doc) {
    const d = (doc as { detail?: unknown }).detail;
    if (typeof d === "string" && d.trim()) return d;
  }
  return fallback;
}

/**
 * Account / quota / subscription panel (derja RTL).
 * - Every authenticated member sees role, daily quota and plan status.
 * - Members can request the day (1 TND / 24h) or month (20 TND / 30d) plan;
 *   activation is validated manually by an admin.
 * - Admins also get pending orders (approve/reject), account list
 *   (plan/block/issue key).
 */
export default function AccountPanel({ apiKey, apiBase = "", onClose }: Props) {
  const [lang] = useLang();
  const dir = lang === "tu" ? "rtl" : "ltr";
  const htmlLang = lang === "tu" ? "ar" : lang;
  const base = apiBase.replace(/\/$/, "");
  const [tab, setTab] = useState<Tab>("account");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [me, setMe] = useState<MeDoc | null>(null);
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Subscription request form
  const [plan, setPlan] = useState<"day" | "month">("day");
  const [method, setMethod] = useState("d17");
  const [note, setNote] = useState("");
  const [placed, setPlaced] = useState<{ ref: string; message: string } | null>(null);

  // Admin data
  const [adminOrders, setAdminOrders] = useState<OrderRow[]>([]);
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [acctQuery, setAcctQuery] = useState("");
  const [issued, setIssued] = useState<{ email: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const isAdmin = !!me && (me.principal.role === "admin" || me.capabilities.includes("*"));

  async function req<T>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; doc: T }> {
    const res = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        "X-API-Key": apiKey,
        ...(init?.headers ?? {}),
      },
    });
    const doc = (await res.json().catch(() => ({}))) as T;
    return { ok: res.ok, status: res.status, doc };
  }

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const L = () => getLang();
    try {
      const r = await req<MeDoc & { detail?: string }>("/api/v1/account/me");
      if (!r.ok) {
        setErr(errText(r.doc, tt(L(), "account.err_load_http", { status: String(r.status) })));
        return;
      }
      setMe(r.doc);
      const ro = await req<{ orders?: OrderRow[] }>("/api/v1/billing/orders");
      if (ro.ok) setOrders(ro.doc.orders ?? []);
      const admin = r.doc.principal.role === "admin" || r.doc.capabilities.includes("*");
      if (admin) {
        const [ra, rq] = await Promise.all([
          req<{ accounts?: AccountRow[] }>("/api/v1/admin/accounts"),
          req<{ orders?: OrderRow[] }>("/api/v1/admin/orders?status=pending"),
        ]);
        if (ra.ok) setAccounts(ra.doc.accounts ?? []);
        if (rq.ok) setAdminOrders(rq.doc.orders ?? []);
      }
    } catch {
      setErr(t(L(), "account.err_network"));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, base]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function refreshAdmin() {
    const [ra, rq, rm] = await Promise.all([
      req<{ accounts?: AccountRow[] }>("/api/v1/admin/accounts"),
      req<{ orders?: OrderRow[] }>("/api/v1/admin/orders?status=pending"),
      req<MeDoc>("/api/v1/account/me"),
    ]);
    if (ra.ok) setAccounts(ra.doc.accounts ?? []);
    if (rq.ok) setAdminOrders(rq.doc.orders ?? []);
    if (rm.ok) setMe(rm.doc);
  }

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    setBusy("order");
    setFlash(null);
    setPlaced(null);
    try {
      const r = await req<{
        order?: OrderRow;
        instructions?: { message?: string };
        detail?: string;
      }>("/api/v1/billing/orders", {
        method: "POST",
        body: JSON.stringify({ plan, payment_method: method, note: note.trim() || undefined }),
      });
      const l = getLang();
      if (!r.ok || !r.doc.order) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_order_http", { status: String(r.status) })) });
        return;
      }
      setPlaced({
        ref: r.doc.order.ref,
        message: r.doc.instructions?.message ?? tt(l, "account.order_registered", { ref: r.doc.order.ref }),
      });
      setNote("");
      const ro = await req<{ orders?: OrderRow[] }>("/api/v1/billing/orders");
      if (ro.ok) setOrders(ro.doc.orders ?? []);
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_network") });
    } finally {
      setBusy(null);
    }
  }

  async function approveOrder(ref: string, paymentRef: string) {
    setBusy(`approve:${ref}`);
    setFlash(null);
    try {
      const r = await req<{ order?: OrderRow; detail?: string }>(
        `/api/v1/admin/orders/${encodeURIComponent(ref)}/approve`,
        { method: "POST", body: JSON.stringify(paymentRef.trim() ? { payment_ref: paymentRef.trim() } : {}) },
      );
      const l = getLang();
      if (!r.ok) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_approve_http", { status: String(r.status) })) });
        return;
      }
      setFlash({ kind: "ok", text: tt(l, "account.approved", { ref }) });
      await refreshAdmin();
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_server") });
    } finally {
      setBusy(null);
    }
  }

  async function rejectOrder(ref: string, noteText: string) {
    setBusy(`reject:${ref}`);
    setFlash(null);
    try {
      const r = await req<{ order?: OrderRow; detail?: string }>(
        `/api/v1/admin/orders/${encodeURIComponent(ref)}/reject`,
        { method: "POST", body: JSON.stringify(noteText.trim() ? { note: noteText.trim() } : {}) },
      );
      const l = getLang();
      if (!r.ok) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_reject_http", { status: String(r.status) })) });
        return;
      }
      setFlash({ kind: "ok", text: tt(l, "account.rejected", { ref }) });
      await refreshAdmin();
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_server") });
    } finally {
      setBusy(null);
    }
  }

  async function setAccountPlan(id: number, nextPlan: string) {
    setBusy(`plan:${id}:${nextPlan}`);
    setFlash(null);
    try {
      const r = await req<{ detail?: string }>(`/api/v1/admin/accounts/${id}/plan`, {
        method: "POST",
        body: JSON.stringify({ plan: nextPlan }),
      });
      const l = getLang();
      if (!r.ok) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_plan_http", { status: String(r.status) })) });
        return;
      }
      setFlash({ kind: "ok", text: tt(l, "account.plan_changed", { plan: planLabel(l, nextPlan) }) });
      await refreshAdmin();
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_server") });
    } finally {
      setBusy(null);
    }
  }

  async function toggleBlock(acc: AccountRow) {
    setBusy(`block:${acc.id}`);
    setFlash(null);
    try {
      const r = await req<{ detail?: string }>(`/api/v1/admin/accounts/${acc.id}/block`, {
        method: "POST",
        body: JSON.stringify({ blocked: !acc.blocked }),
      });
      const l = getLang();
      if (!r.ok) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_block_http", { status: String(r.status) })) });
        return;
      }
      setFlash({ kind: "ok", text: t(l, acc.blocked ? "account.unblocked" : "account.blocked") });
      await refreshAdmin();
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_server") });
    } finally {
      setBusy(null);
    }
  }

  async function issueKey(acc: AccountRow) {
    setBusy(`key:${acc.id}`);
    setFlash(null);
    setIssued(null);
    setCopied(false);
    try {
      const r = await req<{
        delivery?: string;
        api_key?: string;
        warning?: string;
        detail?: string;
      }>(`/api/v1/admin/accounts/${acc.id}/keys`, { method: "POST", body: "{}" });
      const l = getLang();
      if (!r.ok) {
        setFlash({ kind: "err", text: errText(r.doc, tt(l, "account.err_key_http", { status: String(r.status) })) });
        return;
      }
      if (r.doc.api_key) {
        setIssued({ email: acc.email, key: r.doc.api_key });
        setFlash({ kind: "ok", text: r.doc.warning ?? t(l, "account.key_issued") });
      } else {
        setFlash({ kind: "ok", text: tt(l, "account.key_sent", { email: acc.email }) });
      }
      await refreshAdmin();
    } catch {
      setFlash({ kind: "err", text: t(getLang(), "account.err_server") });
    } finally {
      setBusy(null);
    }
  }

  async function copyIssued() {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* clipboard unavailable — key remains visible for manual copy */
    }
  }

  const q = me?.quota;
  const quotaPct = q && !q.unlimited && q.limit ? Math.min(100, Math.round((q.used / q.limit) * 100)) : 0;
  const dayPlan = me?.plans?.day;
  const monthPlan = me?.plans?.month;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      dir={dir}
      lang={htmlLang}
      role="dialog"
      aria-modal="true"
      aria-label={t(lang, "account.title")}
      data-testid="account-panel"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22 }}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#06122A] shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-4 py-3 sm:px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <UserRound size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-white">{t(lang, "account.title")}</h2>
            <p className="truncate text-[11px] text-slate-400" dir="ltr">
              {me?.account?.email ?? me?.principal?.email ?? t(lang, "account.master_key")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            title={t(lang, "account.refresh")}
            aria-label={t(lang, "account.refresh")}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={onClose}
            title={t(lang, "account.close")}
            aria-label={t(lang, "account.close")}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.07] bg-white/[0.03] text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X size={15} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-white/[0.06] px-4 py-2 sm:px-5">
          {(
            [
              ["account", t(lang, "account.tab_account")],
              ["plans", t(lang, "account.tab_plans")],
              ...(isAdmin ? ([["admin", t(lang, "account.tab_admin")]] as [Tab, string][]) : []),
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === id ? "bg-cyan-400/15 text-cyan-100" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {label}
              {id === "admin" && adminOrders.length > 0 ? (
                <span className="ms-1.5 rounded-full bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                  {adminOrders.length}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {err && (
            <p role="alert" className="mb-3 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {err}
            </p>
          )}
          {flash && (
            <p
              role="status"
              className={`mb-3 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                flash.kind === "ok"
                  ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-400/25 bg-rose-500/10 text-rose-200"
              }`}
            >
              {flash.text}
            </p>
          )}

          {loading && !me ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
              <Loader2 size={16} className="animate-spin text-cyan-300" /> {t(lang, "account.loading")}
            </div>
          ) : null}

          {/* ------------------------------------------------ Account tab */}
          {me && tab === "account" ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      isAdmin
                        ? "bg-amber-400/15 text-amber-200"
                        : "bg-cyan-400/15 text-cyan-200"
                    }`}
                  >
                    {isAdmin ? <Crown size={12} /> : <UserRound size={12} />}
                    {t(lang, isAdmin ? "account.role_admin_badge" : "account.role_member_badge")}
                  </span>
                  <span className="rounded-full bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300">
                    {t(lang, "account.plan_label")} <strong className="text-white">{planLabel(lang, q?.plan ?? "free")}</strong>
                  </span>
                  {q?.plan_expires_at ? (
                    <span className="rounded-full bg-slate-900/70 px-2.5 py-1 font-mono text-[10px] text-slate-400">
                      {tt(lang, "account.valid_until", { date: fmtDate(q.plan_expires_at) })}
                    </span>
                  ) : null}
                </div>

                {q?.unlimited ? (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-200">
                    <CheckCircle2 size={16} />
                    <span className="font-semibold">{t(lang, "account.unlimited")}</span>
                    {q.plan === "day" || q.plan === "month" ? (
                      <span className="text-emerald-200/70">
                        {tt(lang, "account.plan_active_suffix", { plan: planLabel(lang, q.plan) })}
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <div>
                    <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-200">
                        {t(lang, "account.quota_today")} <span className="font-mono text-cyan-200">{q?.used ?? 0} / {q?.limit ?? 10}</span>
                      </span>
                      <span className="text-slate-400">{tt(lang, "account.quota_remaining", { remaining: String(q?.remaining ?? 0) })}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-900">
                      <div
                        className={`h-full rounded-full transition-all ${
                          quotaPct >= 100
                            ? "bg-rose-400"
                            : quotaPct >= 70
                              ? "bg-amber-400"
                              : "bg-gradient-to-l from-cyan-400 to-blue-500"
                        }`}
                        style={{ width: `${quotaPct}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      {tt(lang, "account.quota_resets", {
                        suffix: q?.resets_at
                          ? tt(lang, "account.quota_resets_next", { date: fmtDate(q.resets_at) })
                          : "",
                      })}
                    </p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-200">
                    <ShieldCheck size={14} className="text-cyan-300" /> {t(lang, "account.permissions_title")}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {t(lang, isAdmin ? "account.permissions_admin" : "account.permissions_member")}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {(me.capabilities ?? []).map((c) => (
                      <span key={c} className="rounded-full bg-slate-900/70 px-2 py-0.5 font-mono text-[10px] text-slate-300" dir="ltr">
                        {c === "*" ? "all" : c}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                  <div className="mb-1.5 flex items-center gap-2 text-xs font-bold text-slate-200">
                    <KeyRound size={14} className="text-cyan-300" /> {t(lang, "account.current_key_title")}
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    {me.account
                      ? tt(lang, "account.current_key_account", { n: String(me.account.active_keys ?? 1) })
                      : t(lang, "account.current_key_master")}
                  </p>
                  <p className="mt-2 text-[11px] text-slate-500">
                    {tt(lang, "account.smtp_label", {
                      state: t(lang, me.smtp_configured ? "account.smtp_ok" : "account.smtp_fallback"),
                    })}
                  </p>
                </div>
              </div>

              {orders.length > 0 ? (
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-300">
                    <ReceiptText size={13} /> {t(lang, "account.my_orders")}
                  </h3>
                  <div className="space-y-2">
                    {orders.map((o) => (
                      <OrderCard key={o.ref} order={o} lang={lang} />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* -------------------------------------------------- Plans tab */}
          {me && tab === "plans" ? (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-400">
                {tt(lang, "account.plans_intro", { limit: "10" })}
              </p>

              {!me.account ? (
                <p className="rounded-xl border border-amber-400/20 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  {t(lang, "account.master_no_plan")}
                </p>
              ) : (
                <form onSubmit={submitOrder} className="space-y-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t(lang, "account.choose_plan")}>
                    <PlanChoice
                      active={plan === "day"}
                      onClick={() => setPlan("day")}
                      icon={<CalendarDays size={16} />}
                      title={t(lang, "account.plan_day")}
                      price={dayPlan?.price_tnd ?? 1}
                      sub={tt(lang, "account.plan_sub_day", { hours: String(dayPlan?.hours ?? 24) })}
                    />
                    <PlanChoice
                      active={plan === "month"}
                      onClick={() => setPlan("month")}
                      icon={<CalendarRange size={16} />}
                      title={t(lang, "account.plan_month")}
                      price={monthPlan?.price_tnd ?? 20}
                      sub={tt(lang, "account.plan_sub_month", { days: String(monthPlan?.days ?? 30) })}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block text-[11px] text-slate-400">
                      {t(lang, "account.payment_method")}
                      <select
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400/50"
                      >
                        <option value="d17">{t(lang, "account.method_d17")}</option>
                        <option value="bank_transfer">{t(lang, "account.method_bank_transfer")}</option>
                        <option value="cash">{t(lang, "account.method_cash")}</option>
                        <option value="other">{t(lang, "account.method_other")}</option>
                      </select>
                    </label>
                    <label className="block text-[11px] text-slate-400">
                      {t(lang, "account.note_optional")}
                      <input
                        type="text"
                        value={note}
                        maxLength={200}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={t(lang, "account.note_placeholder")}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400/50"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={busy === "order"}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-l from-cyan-400 to-blue-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-60"
                  >
                    {busy === "order" ? <Loader2 size={16} className="animate-spin" /> : <ReceiptText size={16} />}
                    {busy === "order"
                      ? t(lang, "account.order_busy")
                      : tt(lang, "account.order_button", {
                          plan: planLabel(lang, plan),
                          price: String(plan === "day" ? (dayPlan?.price_tnd ?? 1) : (monthPlan?.price_tnd ?? 20)),
                        })}
                  </button>
                </form>
              )}

              {placed ? (
                <div
                  className="rounded-2xl border border-cyan-400/25 bg-cyan-500/10 p-4 text-xs leading-relaxed text-cyan-100"
                  data-testid="order-placed"
                >
                  <p className="mb-1 flex items-center gap-1.5 font-bold">
                    <CheckCircle2 size={15} /> {t(lang, "account.order_placed_title")}
                  </p>
                  <p>{placed.message}</p>
                  <p className="mt-2 font-mono text-[11px] text-cyan-200" dir="ltr">
                    REF: {placed.ref}
                  </p>
                </div>
              ) : null}

              {orders.length > 0 ? (
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-300">
                    <ReceiptText size={13} /> {t(lang, "account.recent_orders")}
                  </h3>
                  <div className="space-y-2">
                    {orders.map((o) => (
                      <OrderCard key={o.ref} order={o} lang={lang} />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* -------------------------------------------------- Admin tab */}
          {me && tab === "admin" && isAdmin ? (
            <div className="space-y-5">
              {issued ? (
                <div className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4" data-testid="issued-key">
                  <p className="mb-1 text-xs font-bold text-amber-100">
                    {tt(lang, "account.issued_key_title", { email: issued.email })}
                  </p>
                  <p className="mb-2 text-[11px] text-amber-200/80">
                    {t(lang, "account.issued_key_warning")}
                  </p>
                  <div className="flex items-center gap-2">
                    <code
                      className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-white/10 bg-slate-950/80 px-2.5 py-1.5 font-mono text-[11px] text-amber-100"
                      dir="ltr"
                    >
                      {issued.key}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyIssued()}
                      className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-300/30 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-400/15"
                    >
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                      {copied ? t(lang, "account.copied") : t(lang, "account.copy")}
                    </button>
                  </div>
                </div>
              ) : null}

              <section>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-300">
                  <ReceiptText size={13} /> {tt(lang, "account.pending_orders", { n: String(adminOrders.length) })}
                </h3>
                {adminOrders.length === 0 ? (
                  <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">
                    {t(lang, "account.no_pending_orders")}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {adminOrders.map((o) => (
                      <AdminOrderCard
                        key={o.ref}
                        order={o}
                        lang={lang}
                        busy={busy}
                        onApprove={(ref, paymentRef) => void approveOrder(ref, paymentRef)}
                        onReject={(ref, noteText) => void rejectOrder(ref, noteText)}
                      />
                    ))}
                  </div>
                )}
              </section>

              <section>
                <div className="mb-2 flex items-center gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-300">
                    <Users size={13} /> {tt(lang, "account.accounts_title", { n: String(accounts.length) })}
                  </h3>
                  <input
                    type="search"
                    value={acctQuery}
                    onChange={(e) => setAcctQuery(e.target.value)}
                    placeholder={t(lang, "account.filter_email")}
                    className="ms-auto w-40 rounded-lg border border-white/10 bg-slate-950/70 px-2.5 py-1 text-[11px] text-white placeholder-slate-500 outline-none focus:border-cyan-400/50 sm:w-56"
                  />
                </div>
                <div className="space-y-2">
                  {accounts
                    .filter((a) => !acctQuery.trim() || a.email.toLowerCase().includes(acctQuery.trim().toLowerCase()))
                    .map((a) => (
                      <div
                        key={a.id}
                        className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3"
                        data-testid={`admin-account-${a.id}`}
                      >
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100" dir="ltr">
                            {a.email}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              a.role === "admin" ? "bg-amber-400/15 text-amber-200" : "bg-slate-800 text-slate-300"
                            }`}
                          >
                            {t(lang, a.role === "admin" ? "account.role_admin" : "account.role_member")}
                          </span>
                          <span className="rounded-full bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300">
                            {planLabel(lang, a.quota?.plan ?? a.plan ?? "free")}
                          </span>
                          {a.blocked ? (
                            <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-200">
                              {t(lang, "account.blocked_badge")}
                            </span>
                          ) : null}
                          <span className="font-mono text-[10px] text-slate-500">
                            {a.quota?.unlimited
                              ? t(lang, "account.unlimited_short")
                              : tt(lang, "account.quota_today_short", {
                                  used: String(a.quota?.used ?? 0),
                                  limit: String(a.quota?.limit ?? 10),
                                })}
                            {" · "}
                            {tt(lang, "account.keys_count", { n: String(a.active_keys ?? 0) })}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(["free", "day", "month"] as const).map((p) => (
                            <button
                              key={p}
                              type="button"
                              disabled={busy === `plan:${a.id}:${p}`}
                              onClick={() => void setAccountPlan(a.id, p)}
                              className={`rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                                (a.plan ?? "free") === p && !a.quota?.unlimited
                                  ? "border-cyan-400/40 bg-cyan-400/15 text-cyan-100"
                                  : "border-white/10 bg-slate-950/50 text-slate-300 hover:bg-white/10"
                              }`}
                            >
                              {planLabel(lang, p)}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={busy === `key:${a.id}`}
                            onClick={() => void issueKey(a)}
                            className="flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-cyan-400/10 px-2.5 py-1 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-400/20 disabled:opacity-50"
                          >
                            {busy === `key:${a.id}` ? <Loader2 size={10} className="animate-spin" /> : <KeyRound size={10} />}
                            {t(lang, "account.new_key")}
                          </button>
                          <button
                            type="button"
                            disabled={busy === `block:${a.id}`}
                            onClick={() => void toggleBlock(a)}
                            className={`flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[10px] font-semibold disabled:opacity-50 ${
                              a.blocked
                                ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/20"
                                : "border-rose-400/25 bg-rose-400/10 text-rose-200 hover:bg-rose-400/20"
                            }`}
                          >
                            <Ban size={10} />
                            {t(lang, a.blocked ? "account.unblock" : "account.block")}
                          </button>
                        </div>
                      </div>
                    ))}
                  {accounts.length === 0 ? (
                    <p className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">
                      {t(lang, "account.no_accounts")}
                    </p>
                  ) : null}
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </motion.div>
    </div>
  );
}

function PlanChoice({
  active,
  onClick,
  icon,
  title,
  price,
  sub,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  price: number;
  sub: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`flex items-start gap-3 rounded-2xl border p-3 text-start transition-colors ${
        active
          ? "border-cyan-400/50 bg-cyan-400/10"
          : "border-white/[0.07] bg-white/[0.03] hover:border-white/20"
      }`}
    >
      <span className={`mt-0.5 ${active ? "text-cyan-200" : "text-slate-400"}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-white">{title}</span>
          <span className="font-mono text-xs font-bold text-cyan-200" dir="ltr">
            {price} TND
          </span>
        </span>
        <span className="mt-0.5 block text-[11px] text-slate-400">{sub}</span>
      </span>
    </button>
  );
}

function OrderCard({ order, lang }: { order: OrderRow; lang: Lang }) {
  const tone =
    order.status === "active"
      ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
      : order.status === "rejected"
        ? "border-rose-400/25 bg-rose-500/10 text-rose-200"
        : "border-amber-400/25 bg-amber-500/10 text-amber-200";
  return (
    <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3" data-testid={`order-${order.ref}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-[11px] font-semibold text-slate-100" dir="ltr">
          {order.ref}
        </span>
        <span className="rounded-full bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300">
          {planLabel(lang, order.plan)}
        </span>
        <span className="font-mono text-[11px] text-cyan-200" dir="ltr">
          {order.amount_tnd} TND
        </span>
        <span className={`ms-auto rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone}`}>
          {statusLabel(lang, order.status)}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
        {order.payment_method ? (
          <span>{tt(lang, "account.order_payment", { method: methodLabel(lang, order.payment_method) })}</span>
        ) : null}
        {order.payment_ref ? (
          <span>{tt(lang, "account.order_payment_ref", { ref: order.payment_ref })}</span>
        ) : null}
        {order.created_at ? (
          <span>{tt(lang, "account.order_created", { date: fmtDate(order.created_at) })}</span>
        ) : null}
        {order.expires_at ? (
          <span>{tt(lang, "account.order_expires", { date: fmtDate(order.expires_at) })}</span>
        ) : null}
        {order.note ? <span>{tt(lang, "account.order_note", { note: order.note })}</span> : null}
      </div>
    </div>
  );
}

function AdminOrderCard({
  order,
  lang,
  busy,
  onApprove,
  onReject,
}: {
  order: OrderRow;
  lang: Lang;
  busy: string | null;
  onApprove: (ref: string, paymentRef: string) => void;
  onReject: (ref: string, note: string) => void;
}) {
  const [paymentRef, setPaymentRef] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const approving = busy === `approve:${order.ref}`;
  const rejecting = busy === `reject:${order.ref}`;
  return (
    <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] p-3" data-testid={`admin-order-${order.ref}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-[11px] font-semibold text-slate-100" dir="ltr">
          {order.ref}
        </span>
        <span className="rounded-full bg-slate-900/70 px-2 py-0.5 text-[10px] text-slate-300">
          {planLabel(lang, order.plan)}
        </span>
        <span className="font-mono text-[11px] text-cyan-200" dir="ltr">
          {order.amount_tnd} TND
        </span>
        {order.account_email ? (
          <span className="truncate text-[11px] text-slate-300" dir="ltr">
            {order.account_email}
          </span>
        ) : null}
        {order.payment_method ? (
          <span className="text-[10px] text-slate-400">{methodLabel(lang, order.payment_method)}</span>
        ) : null}
      </div>
      {order.note ? (
        <p className="mt-1 text-[11px] text-slate-400">
          {tt(lang, "account.member_note", { note: order.note })}
        </p>
      ) : null}
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex gap-1.5">
          <input
            type="text"
            value={paymentRef}
            onChange={(e) => setPaymentRef(e.target.value)}
            placeholder={t(lang, "account.payment_ref_placeholder")}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-white placeholder-slate-500 outline-none focus:border-cyan-400/50"
          />
          <button
            type="button"
            disabled={approving || rejecting}
            onClick={() => onApprove(order.ref, paymentRef)}
            className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-slate-950 hover:brightness-110 disabled:opacity-50"
          >
            {approving ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle2 size={11} />}
            {t(lang, "account.confirm_payment")}
          </button>
        </div>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder={t(lang, "account.reject_reason_placeholder")}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-slate-950/70 px-2.5 py-1.5 text-[11px] text-white placeholder-slate-500 outline-none focus:border-cyan-400/50"
          />
          <button
            type="button"
            disabled={approving || rejecting}
            onClick={() => onReject(order.ref, rejectNote)}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
          >
            {rejecting ? <Loader2 size={11} className="animate-spin" /> : <XCircle size={11} />}
            {t(lang, "account.reject")}
          </button>
        </div>
      </div>
    </div>
  );
}
