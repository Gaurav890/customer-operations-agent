"use client";

import { ReactNode } from "react";

export type ViewKey = string;

export type View = {
  key: ViewKey;
  label: string;
  icon?: string;
};

export function SubNav({
  title,
  subtitle,
  views,
  activeView,
  onViewChange,
  actions,
}: {
  title: string;
  subtitle?: string;
  views?: View[];
  activeView?: ViewKey;
  onViewChange?: (v: ViewKey) => void;
  actions?: ReactNode;
}) {
  return (
    <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b border-gray-200">
      <div className="px-5 h-12 flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold text-gray-900 truncate">{title}</h1>
            {subtitle && <span className="text-xs text-gray-400 truncate">{subtitle}</span>}
          </div>
        </div>

        {views && activeView && onViewChange && (
          <div className="flex items-center bg-gray-100 rounded-md p-0.5">
            {views.map((v) => {
              const active = v.key === activeView;
              return (
                <button
                  key={v.key}
                  onClick={() => onViewChange(v.key)}
                  className={`text-[12px] font-medium px-2.5 py-1 rounded-[5px] transition-colors flex items-center gap-1 ${
                    active
                      ? "bg-white text-gray-900 shadow-sm"
                      : "text-gray-500 hover:text-gray-900"
                  }`}
                  title={v.label}
                >
                  {v.icon && <span className="text-[12px]">{v.icon}</span>}
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {actions && <div className="flex items-center gap-1.5">{actions}</div>}

        <button
          onClick={() => {
            const ev = new KeyboardEvent("keydown", { key: "k", metaKey: true });
            window.dispatchEvent(ev);
          }}
          className="hidden md:inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-900 px-2 py-1 rounded hover:bg-gray-50"
          title="Command palette"
        >
          <span className="kbd">⌘K</span>
        </button>
      </div>
    </header>
  );
}

export type StatusTone =
  | "pending" | "sent" | "discarded"
  | "high" | "medium" | "low" | "healthy"
  | "admin" | "neutral";

export function StatusPill({
  tone,
  children,
}: {
  tone: StatusTone | string;   // accept arbitrary strings, fall back to neutral
  children: ReactNode;
}) {
  const validTones = new Set<string>([
    "pending", "sent", "discarded",
    "high", "medium", "low", "healthy",
    "admin", "neutral",
  ]);
  const t: StatusTone = validTones.has(tone) ? (tone as StatusTone) : "neutral";
  if (t === "neutral") {
    return <span className="pill bg-gray-100 text-gray-700 ring-1 ring-gray-200">{children}</span>;
  }
  return <span className={`pill pill-${t}`}>{children}</span>;
}
