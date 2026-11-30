import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useStore } from "../store";

/** `testId` is only on the header copy so `mode-badge` stays unique per page. */
export function ModeBadge({ testId = "mode-badge" }: { testId?: string | null }) {
  const live = useStore((s) => s.config.wisprEnabled && !s.liveDisabled);
  return (
    <span
      data-testid={testId ?? undefined}
      className={`flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.1em] ${
        live ? "bg-ok/10 text-ok" : "bg-amber/10 text-amber"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-ok" : "bg-amber"}`} />
      {live ? "Live: Wispr Flow" : "Demo Mode"}
    </span>
  );
}

export function Header() {
  // Home shows the tagline as its hero headline; avoid printing it twice.
  const onHome = useLocation().pathname === "/";
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors duration-300 ${isActive ? "bg-line/70 text-ink" : "text-muted hover:text-ink"}`;
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line/60 px-6">
      <Link to="/" className="flex items-baseline gap-3">
        <span className="whitespace-nowrap text-xl font-bold tracking-tight text-ink">
          Pata <span className="text-accent">Bolo</span>
        </span>
        <span className={`hidden text-sm text-muted ${onHome ? "" : "md:inline"}`}>
          GPS tells the ambulance where the caller is. Pata Bolo tells it where the patient is.
        </span>
      </Link>
      <nav className="flex items-center gap-2">
        <NavLink to="/" end className={navCls}>
          Home
        </NavLink>
        <NavLink to="/memory" className={navCls}>
          Landmark Memory
        </NavLink>
        <ModeBadge />
      </nav>
    </header>
  );
}

export function Footer() {
  const wispr = useStore((s) => s.config.wisprEnabled && !s.liveDisabled);
  return (
    <footer className="shrink-0 px-6 pb-2 text-center text-xs text-muted/70">
      {wispr ? "Voice: Wispr Flow" : "Voice: browser speech recognition"} · Map data © OpenStreetMap contributors · Practice
      scenarios use fictional data
    </footer>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed left-1/2 top-[72px] z-[2000] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          data-testid="toast"
          onClick={() => dismiss(t.id)}
          className={`toast-in pointer-events-auto max-w-[640px] rounded-xl border px-5 py-3 text-base shadow-2xl shadow-black/40 ${
            t.tone === "error"
              ? "border-alert/60 bg-[#2a1215] text-ink"
              : t.tone === "warn"
                ? "border-amber/60 bg-[#2a2010] text-ink"
                : "border-line bg-panel text-ink"
          }`}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}

export function Modal({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-[3000] flex items-center justify-center bg-black/60"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-xl border border-line bg-panel p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export function Panel({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={`rounded-xl border border-line/70 bg-panel ${className}`}>
      {children}
    </section>
  );
}
