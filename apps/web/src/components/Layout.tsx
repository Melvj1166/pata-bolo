import type { ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";
import { useStore } from "../store";

export function ModeBadge() {
  const live = useStore((s) => s.config.wisprEnabled && !s.liveDisabled);
  return (
    <span
      data-testid="mode-badge"
      className={`rounded-full border px-3 py-1 text-sm font-semibold ${
        live ? "border-ok/50 bg-ok/15 text-ok" : "border-amber/50 bg-amber/15 text-amber"
      }`}
    >
      {live ? "Live: Wispr Flow" : "Demo Mode"}
    </span>
  );
}

export function Header() {
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `rounded-lg px-3 py-1.5 text-sm transition-colors duration-300 ${isActive ? "bg-line text-ink" : "text-muted hover:text-ink"}`;
  return (
    <header className="flex shrink-0 items-center justify-between gap-4 border-b border-line bg-panel/60 px-6 py-3">
      <Link to="/" className="flex items-baseline gap-3">
        <span className="text-2xl font-bold tracking-tight text-ink">
          Pata <span className="text-accent">Bolo</span>
        </span>
        <span className="hidden text-sm text-muted md:inline">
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
  return (
    <footer className="shrink-0 border-t border-line px-6 py-2 text-center text-xs text-muted">
      Powered by Wispr Flow · Fictional demo data
    </footer>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-16 left-1/2 z-[2000] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <button
          key={t.id}
          data-testid="toast"
          onClick={() => dismiss(t.id)}
          className={`toast-in pointer-events-auto rounded-xl border px-5 py-3 text-base shadow-lg ${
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
    <section data-testid={testId} className={`rounded-xl border border-line bg-panel shadow-lg shadow-black/20 ${className}`}>
      {children}
    </section>
  );
}
