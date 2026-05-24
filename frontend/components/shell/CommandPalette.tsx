"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Cmd = {
  id: string;
  label: string;
  hint?: string;
  group: "Navigate" | "Action";
  run: () => void;
};

export default function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Toggle on ⌘K / Ctrl+K
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if (isCmdK) {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (open && e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Reset on open
  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const commands: Cmd[] = useMemo(() => {
    const nav = (label: string, href: string, hint?: string): Cmd => ({
      id: href,
      label,
      hint,
      group: "Navigate",
      run: () => {
        setOpen(false);
        router.push(href);
      },
    });
    return [
      nav("Go to Inbox", "/dashboard", "Home"),
      nav("Go to Drafts", "/dashboard/history", "Pending Gmail drafts"),
      nav("Go to Tasks", "/dashboard/tasks", "Action items"),
      nav("Go to Escalation Radar", "/dashboard/escalation", "Account health"),
      nav("Go to Style Training", "/dashboard/training", "Email style samples"),
      nav("Go to Team Admin", "/dashboard/admin", "Cross-PM view (admin only)"),
      nav("Go to Settings", "/dashboard/settings", "BYOK + account"),
      {
        id: "signout",
        label: "Sign out",
        group: "Action",
        run: () => {
          window.location.href = "/api/auth/signout";
        },
      },
    ];
  }, [router]);

  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.toLowerCase();
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint?.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const groups = useMemo(() => {
    const out: Record<string, Cmd[]> = {};
    for (const c of filtered) {
      out[c.group] = out[c.group] || [];
      out[c.group].push(c);
    }
    return out;
  }, [filtered]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      filtered[activeIdx]?.run();
    }
  };

  if (!open) return null;

  // Flat indexing maps active idx → command
  let runningIdx = 0;

  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/30" onClick={() => setOpen(false)} />
      <div
        className="fixed left-1/2 top-[18%] z-[61] -translate-x-1/2 w-[92%] max-w-[560px] bg-white rounded-xl shadow-2xl border border-gray-200 overflow-hidden"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center gap-2 px-4 h-11 border-b border-gray-100">
          <span className="text-gray-400 text-sm">⌘</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Jump to anything…"
            className="flex-1 outline-none text-sm bg-transparent placeholder:text-gray-400"
          />
          <span className="kbd">Esc</span>
        </div>
        <div className="max-h-[420px] overflow-auto py-1.5">
          {filtered.length === 0 && (
            <p className="text-xs text-gray-400 text-center py-6">No matches.</p>
          )}
          {Object.entries(groups).map(([group, cmds]) => (
            <div key={group}>
              <p className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wide text-gray-400 font-semibold">
                {group}
              </p>
              {cmds.map((c) => {
                const idx = runningIdx++;
                const active = idx === activeIdx;
                return (
                  <button
                    key={c.id}
                    onClick={() => c.run()}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left text-sm ${
                      active ? "bg-indigo-50 text-indigo-900" : "text-gray-800"
                    }`}
                  >
                    <span className="truncate">{c.label}</span>
                    {c.hint && (
                      <span className={`text-xs truncate ${active ? "text-indigo-500" : "text-gray-400"}`}>
                        {c.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <footer className="px-4 h-9 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-400">
          <span className="flex items-center gap-1.5">
            <span className="kbd">↑</span>
            <span className="kbd">↓</span>
            to navigate
          </span>
          <span className="flex items-center gap-1.5">
            <span className="kbd">↵</span>
            to select
          </span>
        </footer>
      </div>
    </>
  );
}
