"use client";

import clsx from "clsx";
import { forwardRef, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { create } from "zustand";
import { AlertTriangle, CheckCircle2, Info, Loader2, Lock, X } from "lucide-react";
import { clockNow, initials } from "@/lib/util";

export const cx = clsx;

/* ───────── Button ───────── */
type BtnVariant = "primary" | "secondary" | "ghost" | "danger" | "accent" | "soft";
type BtnSize = "sm" | "md" | "lg" | "icon";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: BtnSize; loading?: boolean; icon?: ReactNode }>(
  function Button({ variant = "primary", size = "md", loading, icon, className, children, disabled, ...rest }, ref) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        className={cx(
          "inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition-all duration-150 select-none disabled:cursor-not-allowed disabled:opacity-50 active:translate-y-px",
          size === "sm" && "h-8 px-3 text-[0.8rem]",
          size === "md" && "h-10 px-4 text-sm",
          size === "lg" && "h-12 px-5 text-[0.95rem]",
          size === "icon" && "h-9 w-9 text-sm",
          variant === "primary" && "bg-brand text-brand-ink shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_8px_20px_-10px_var(--color-brand)] hover:bg-brand-600",
          variant === "accent" && "bg-accent text-accent-ink shadow-[0_6px_16px_-8px_var(--color-accent)] hover:brightness-95",
          variant === "secondary" && "border border-line bg-raised text-ink shadow-card hover:border-ink-3/50 hover:bg-paper-2",
          variant === "ghost" && "text-ink-2 hover:bg-paper-2 hover:text-ink",
          variant === "soft" && "bg-brand-soft text-brand hover:bg-brand/20",
          variant === "danger" && "bg-rose-soft text-rose ring-1 ring-rose/30 ring-inset hover:bg-rose/20",
          className,
        )}
        {...rest}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
        {children}
      </button>
    );
  },
);

/* ───────── Badge ───────── */
export type Tone = "neutral" | "brand" | "accent" | "lime" | "mint" | "amber" | "rose" | "violet" | "sky" | "slate";
const TONES: Record<Tone, string> = {
  neutral: "bg-paper-2 text-ink-2 ring-line",
  brand: "bg-brand-soft text-brand ring-brand/20",
  accent: "bg-accent-soft text-accent ring-accent/25",
  lime: "bg-lime-soft text-lime ring-lime/20",
  slate: "bg-slate-soft text-slate ring-slate/15",
  mint: "bg-mint-soft text-mint ring-mint/15",
  amber: "bg-amber-soft text-amber ring-amber/20",
  rose: "bg-rose-soft text-rose ring-rose/15",
  violet: "bg-violet-soft text-violet ring-violet/15",
  sky: "bg-sky-soft text-sky ring-sky/15",
};
export function Badge({ tone = "neutral", children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[0.72rem] font-semibold whitespace-nowrap ring-1 ring-inset", TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

const STATUS_TONE: Record<string, Tone> = {
  // shipments
  Booked: "slate",
  Received: "sky",
  Sorted: "violet",
  Planned: "brand",
  Loaded: "brand",
  "Out for delivery": "accent",
  Delivered: "mint",
  "Failed attempt": "rose",
  Returned: "amber",
  Cancelled: "neutral",
  // routes
  Approved: "sky",
  Loading: "violet",
  Dispatched: "accent",
  Completed: "mint",
  // stops
  Pending: "slate",
  Arrived: "sky",
  Failed: "rose",
  Removed: "neutral",
  // fleet
  Available: "mint",
  "On route": "accent",
  Maintenance: "amber",
  "Off road": "rose",
  Active: "mint",
  Leave: "amber",
  Inactive: "neutral",
  "On shift": "mint",
  Scheduled: "sky",
  Absent: "rose",
  // exceptions
  Open: "rose",
  "In progress": "amber",
  Resolved: "mint",
  High: "rose",
  Medium: "amber",
  Low: "slate",
  Upheld: "mint",
  Rejected: "neutral",
  // transfers
  Requested: "amber",
  "In transit": "accent",
  // billing
  Draft: "neutral",
  Issued: "sky",
  Paid: "mint",
  Overdue: "rose",
  // customers
  "On hold": "amber",
  Prospect: "sky",
  // messages
  Sent: "sky",
};
export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? "neutral"} dot className={className}>
      {status}
    </Badge>
  );
}

/* ───────── Card ───────── */
export function Card({ children, className, as: As = "section", ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article" } & React.HTMLAttributes<HTMLElement>) {
  return (
    <As className={cx("rounded-2xl border border-line bg-card shadow-card", className)} {...rest}>
      {children}
    </As>
  );
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line-2 px-5 py-4">
      <div className="flex min-w-0 items-start gap-3">
        {icon && <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">{icon}</div>}
        <div className="min-w-0">
          <h2 className="text-[0.95rem] font-bold text-ink">{title}</h2>
          {subtitle && <p className="mt-0.5 text-[0.8rem] text-ink-3">{subtitle}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/* ───────── Page header ───────── */
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="animate-rise mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="inline-flex items-center gap-1.5 text-[0.7rem] font-bold tracking-[0.14em] text-brand uppercase"><span className="h-1.5 w-1.5 rounded-full bg-accent" />{eyebrow}</p>}
        <h1 className="font-display mt-1 text-[1.6rem] leading-tight font-extrabold text-ink sm:text-[1.85rem]">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[0.92rem] text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ───────── Stat tile ───────── */
export function Stat({ label, value, hint, tone = "brand", icon, trend }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone; icon?: ReactNode; trend?: { value: string; good: boolean } }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-[0.78rem] font-semibold text-ink-3">{label}</p>
        {icon && <span className={cx("grid h-8 w-8 place-items-center rounded-lg", TONES[tone], "ring-0")}>{icon}</span>}
      </div>
      <p className="mt-2 text-[1.65rem] leading-none font-bold tracking-tight text-ink tabular-nums">{value}</p>
      <div className="mt-2 flex items-center gap-2 text-[0.76rem] text-ink-3">
        {trend && <span className={cx("font-semibold", trend.good ? "text-mint" : "text-rose")}>{trend.value}</span>}
        {hint}
      </div>
    </Card>
  );
}

/* ───────── Avatar ───────── */
export function Avatar({ name, hue = 220, size = 36, className }: { name: string; hue?: number; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx("inline-grid shrink-0 place-items-center rounded-full font-bold", className)}
      style={{ width: size, height: size, fontSize: size * 0.36, background: `hsl(${hue} 45% 22%)`, color: `hsl(${hue} 85% 80%)` }}
    >
      {initials(name)}
    </span>
  );
}

/* ───────── Form fields ───────── */
export function Field({ label, hint, error, children, required }: { label: string; hint?: string; error?: string | null; children: (id: string) => ReactNode; required?: boolean }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[0.8rem] font-semibold text-ink-2">
        {label}
        {required && <span className="text-rose"> *</span>}
      </label>
      {children(id)}
      {error ? <p className="text-[0.75rem] font-medium text-rose">{error}</p> : hint ? <p className="text-[0.75rem] text-ink-3">{hint}</p> : null}
    </div>
  );
}

const inputCls = "w-full rounded-xl border border-line bg-field px-3 text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 disabled:bg-paper disabled:text-ink-3 aria-[invalid=true]:border-rose";
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cx(inputCls, "h-10", className)} {...rest} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cx(inputCls, "min-h-24 py-2.5", className)} {...rest} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...rest }, ref) {
  return (
    <select ref={ref} className={cx(/\bw-/.test(className ?? "") ? inputCls.replace("w-full ", "") : inputCls, "h-10 appearance-none bg-[url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%237c8398%22 stroke-width=%222.5%22><path d=%22m6 9 6 6 6-6%22/></svg>')] bg-[length:14px] bg-[right_0.75rem_center] bg-no-repeat pr-9", className)} {...rest}>
      {children}
    </select>
  );
});

/* ───────── Tabs / segmented ───────── */
export function Tabs<T extends string>({ value, onChange, items, className }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; className?: string }) {
  return (
    <div role="tablist" className={cx("scroll-thin flex gap-1 overflow-x-auto rounded-xl bg-paper-2 p-1", className)}>
      {items.map((it) => (
        <button
          key={it.value}
          role="tab"
          aria-selected={value === it.value}
          onClick={() => onChange(it.value)}
          className={cx("inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[0.8rem] font-semibold transition-all", value === it.value ? "bg-raised text-ink shadow-card" : "text-ink-3 hover:text-ink")}
        >
          {it.label}
          {it.count !== undefined && <span className={cx("rounded-full px-1.5 text-[0.68rem] tabular-nums", value === it.value ? "bg-brand-soft text-brand" : "bg-line-2 text-ink-3")}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ───────── Modal & drawer ───────── */
export function Modal({ open, onClose, title, description, children, footer, size = "md" }: { open: boolean; onClose: () => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; size?: "sm" | "md" | "lg" | "xl" }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input,select,textarea,button")?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="animate-fade absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={onClose} />
      <div ref={ref} className={cx("animate-rise relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-card shadow-pop sm:rounded-3xl", size === "sm" && "sm:max-w-md", size === "md" && "sm:max-w-xl", size === "lg" && "sm:max-w-3xl", size === "xl" && "sm:max-w-5xl")}>
        <div className="flex items-start justify-between gap-4 border-b border-line-2 px-6 py-5">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
            {description && <p className="mt-1 text-sm text-ink-2">{description}</p>}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="scroll-thin overflow-y-auto px-6 py-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line-2 bg-paper/60 px-6 py-4">{footer}</div>}
      </div>
    </div>
  );
}

export function Drawer({ open, onClose, title, children, width = "max-w-md" }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true">
      <div className="animate-fade absolute inset-0 bg-black/50" onClick={onClose} />
      <aside className={cx("animate-slide-in absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-card shadow-pop", width)}>
        <div className="flex items-center justify-between border-b border-line-2 px-5 py-4">
          <div className="min-w-0 flex-1">{title}</div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <div className="scroll-thin flex-1 overflow-y-auto">{children}</div>
      </aside>
    </div>
  );
}

/* ───────── States ───────── */
export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-paper-2 text-ink-3">{icon}</div>}
      <p className="font-semibold text-ink">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-ink-3">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PermissionDenied({ what = "this area" }: { what?: string }) {
  return (
    <Card className="mx-auto mt-10 max-w-lg">
      <EmptyState icon={<Lock className="h-5 w-5" />} title="You don't have access" body={`Your role doesn't include access to ${what}. The attempt has been recorded. Ask your administrator if you need access.`} />
    </Card>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} aria-hidden />;
}

export function Progress({ value, tone = "brand", className, label }: { value: number; tone?: "brand" | "mint" | "amber" | "rose" | "accent" | "sky" | "lime"; className?: string; label?: string }) {
  const color = { brand: "bg-brand", mint: "bg-mint", amber: "bg-amber", rose: "bg-rose", accent: "bg-accent", sky: "bg-sky", lime: "bg-lime" }[tone];
  return (
    <div className={cx("h-2 w-full overflow-hidden rounded-full bg-line-2", className)} role="progressbar" aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className={cx("h-full rounded-full transition-[width] duration-500", color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Callout({ tone = "brand", icon, title, children, className }: { tone?: "brand" | "amber" | "rose" | "mint" | "violet" | "accent" | "lime"; icon?: ReactNode; title?: ReactNode; children?: ReactNode; className?: string }) {
  const map = { brand: "bg-brand-tint border-brand/15 text-ink", accent: "bg-accent-soft/50 border-accent/30", lime: "bg-lime-soft/60 border-lime/20", amber: "bg-amber-soft/60 border-amber/20", rose: "bg-rose-soft/60 border-rose/20", mint: "bg-mint-soft/60 border-mint/20", violet: "bg-violet-soft/60 border-violet/20" };
  const ic = { accent: "text-accent-ink", lime: "text-lime", brand: "text-brand", amber: "text-amber", rose: "text-rose", mint: "text-mint", violet: "text-violet" };
  return (
    <div className={cx("flex gap-3 rounded-xl border px-4 py-3 text-sm", map[tone], className)}>
      <span className={cx("mt-0.5 shrink-0", ic[tone])}>{icon ?? <Info className="h-4 w-4" />}</span>
      <div className="min-w-0">
        {title && <p className="font-semibold text-ink">{title}</p>}
        {children && <div className="text-ink-2">{children}</div>}
      </div>
    </div>
  );
}

/* ───────── Toasts ───────── */
interface ToastItem {
  id: number;
  tone: "success" | "error" | "info";
  text: string;
}
const useToasts = create<{ items: ToastItem[]; push: (t: Omit<ToastItem, "id">) => void; drop: (id: number) => void }>((set) => ({
  items: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items, { ...t, id }].slice(-4) }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), 4200);
  },
  drop: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}));
export const toast = {
  success: (text: string) => useToasts.getState().push({ tone: "success", text }),
  error: (text: string) => useToasts.getState().push({ tone: "error", text }),
  info: (text: string) => useToasts.getState().push({ tone: "info", text }),
};
/** Runs an action result from `attempt()` and toasts the outcome. */
export function done<T>(r: { ok: true; value: T } | { ok: false; error: string }, success?: string): r is { ok: true; value: T } {
  if (r.ok) {
    if (success) toast.success(success);
    return true;
  }
  toast.error(r.error);
  return false;
}
export function Toaster() {
  const { items, drop } = useToasts();
  return (
    <div className="pointer-events-none fixed top-4 right-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className="animate-slide-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-line bg-raised px-4 py-3 text-sm shadow-pop">
          {t.tone === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint" /> : t.tone === "error" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" />}
          <p className="flex-1 text-ink">{t.text}</p>
          <button onClick={() => drop(t.id)} aria-label="Dismiss" className="text-ink-3 hover:text-ink">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ───────── Table ───────── */
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("scroll-thin overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">{children}</table>
    </div>
  );
}
export function Th({ children, className, ...rest }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th className={cx("border-b border-line-2 bg-paper-2/60 px-4 py-2.5 text-[0.7rem] font-bold tracking-[0.06em] text-ink-3 uppercase", className)} {...rest}>
      {children}
    </th>
  );
}
export function Td({ children, className, ...rest }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={cx("border-b border-line-2 px-4 py-3 align-middle text-ink-2", className)} {...rest}>
      {children}
    </td>
  );
}

/* ───────── Misc ───────── */
export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-sans text-[0.7rem] font-semibold text-ink-3">{children}</kbd>;
}

export function useMounted() {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-72">
      <svg className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9" aria-label={placeholder} />
    </div>
  );
}

/** Operations-clock time that re-renders on an interval. */
export function useNow(everyMs = 15_000): Date {
  const [now, setNow] = useState(() => clockNow());
  useEffect(() => {
    const t = setInterval(() => setNow(clockNow()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
