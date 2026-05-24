"use client";

import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";

type DrawerState = {
  open: (content: ReactNode, opts?: { title?: string }) => void;
  close: () => void;
};

const DrawerCtx = createContext<DrawerState | null>(null);

export function useDrawer(): DrawerState {
  const ctx = useContext(DrawerCtx);
  if (!ctx) throw new Error("useDrawer must be used inside DrawerProvider");
  return ctx;
}

export function DrawerProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<ReactNode | null>(null);
  const [title, setTitle] = useState<string>("");

  const open = useCallback((c: ReactNode, opts?: { title?: string }) => {
    setContent(c);
    setTitle(opts?.title || "");
  }, []);
  const close = useCallback(() => {
    setContent(null);
    setTitle("");
  }, []);

  // Close on Escape
  useEffect(() => {
    if (!content) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [content, close]);

  return (
    <DrawerCtx.Provider value={{ open, close }}>
      {children}
      {content && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-black/20 z-40 animate-[fadeIn_120ms_ease-out]"
            onClick={close}
          />
          {/* Drawer */}
          <aside
            className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[560px] bg-white border-l border-gray-200 shadow-xl flex flex-col animate-[slideIn_180ms_ease-out]"
            role="dialog"
            aria-modal="true"
          >
            <header className="flex items-center justify-between px-4 h-12 border-b border-gray-100 shrink-0">
              <h2 className="text-sm font-semibold text-gray-900 truncate">{title || "Detail"}</h2>
              <button
                onClick={close}
                className="text-gray-400 hover:text-gray-700 text-lg leading-none px-2"
                aria-label="Close drawer"
              >
                ×
              </button>
            </header>
            <div className="flex-1 overflow-auto">{content}</div>
          </aside>
          <style>{`
            @keyframes slideIn { from { transform: translateX(100%); } to { transform: translateX(0); } }
            @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
          `}</style>
        </>
      )}
    </DrawerCtx.Provider>
  );
}
