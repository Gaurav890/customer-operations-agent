"use client";

import { useEffect, useMemo, useState } from "react";
import { SubNav, StatusPill } from "@/components/shell/SubNav";
import { KanbanBoard, KanbanColumn } from "@/components/shell/Kanban";
import { useDrawer } from "@/components/shell/DrawerContext";
import { getEscalation, updateDraftRisk, EscalationRow, RiskLevel } from "@/lib/api";

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.cookie.split("; ").find((r) => r.startsWith(`${name}=`))?.split("=")[1];
}

type View = "list" | "board";

export default function EscalationPage() {
  const drawer = useDrawer();
  const [rows, setRows] = useState<EscalationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>("board");

  useEffect(() => {
    const id = getCookie("pm_id") || "";
    if (!id) {
      setLoading(false);
      return;
    }
    getEscalation(id)
      .then((data) => {
        setRows(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const high    = rows.filter((r) => r.escalation_risk === "high");
  const medium  = rows.filter((r) => r.escalation_risk === "medium");
  const low     = rows.filter((r) => r.escalation_risk === "low");
  const healthy = rows.filter((r) => r.escalation_risk === "healthy");

  const columns: KanbanColumn<EscalationRow>[] = useMemo(
    () => [
      { key: "high",    title: "High",    accent: "red",     items: high },
      { key: "medium",  title: "Medium",  accent: "amber",   items: medium },
      { key: "low",     title: "Low",     accent: "yellow",  items: low },
      { key: "healthy", title: "Healthy", accent: "emerald", items: healthy },
    ],
    [high, medium, low, healthy]
  );

  const openDetail = (row: EscalationRow) =>
    drawer.open(<EscalationDetail row={row} />, { title: row.client_company || row.client_name });

  const moveRisk = async (id: string, to: RiskLevel) => {
    const prev = rows;
    setRows((p) => p.map((r) => (r.id === id ? { ...r, escalation_risk: to } : r)));
    try {
      await updateDraftRisk(id, to);
    } catch {
      setRows(prev);
    }
  };

  return (
    <>
      <SubNav
        title="Escalation Radar"
        subtitle={`${rows.length} accounts · ${high.length} high · ${medium.length + low.length} monitor`}
        views={[
          { key: "board", label: "Board", icon: "▦" },
          { key: "list",  label: "List",  icon: "≡" },
        ]}
        activeView={view}
        onViewChange={(v) => setView(v as View)}
      />

      {loading ? (
        <p className="text-gray-400 text-sm text-center py-12">Loading…</p>
      ) : rows.length === 0 ? (
        <div className="px-5 py-4">
          <div className="bg-white border border-gray-200 rounded-lg p-8 text-center">
            <p className="text-gray-500 text-sm">No escalation data yet.</p>
            <p className="text-gray-400 text-xs mt-1">Scores appear automatically after meetings are processed.</p>
          </div>
        </div>
      ) : view === "board" ? (
        <KanbanBoard
          columns={columns}
          // Drag = manual override of the AI-derived risk_level.
          onMove={(id, _from, to) => moveRisk(id, to as RiskLevel)}
          renderCard={(r) => (
            <div onClick={() => openDetail(r)} className="cursor-pointer">
              <p className="font-medium text-gray-900 text-[12.5px] leading-snug">
                {r.client_company || r.client_name}
              </p>
              {r.sentiment_summary && (
                <p className="text-[11px] text-gray-500 mt-1 line-clamp-2">{r.sentiment_summary}</p>
              )}
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-gray-400">
                <span>{r.meeting_type?.replace(/_/g, " ")}</span>
                <span>{new Date(r.meeting_date || "").toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
              </div>
            </div>
          )}
        />
      ) : (
        <div className="px-5 py-4 max-w-[920px] space-y-4">
          {[
            { label: "High", rows: high,    tone: "high" as const },
            { label: "Monitor closely", rows: [...medium, ...low], tone: "medium" as const },
            { label: "Healthy", rows: healthy, tone: "healthy" as const },
          ].map((g) => g.rows.length === 0 ? null : (
            <section key={g.label}>
              <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1.5">
                {g.label} · {g.rows.length}
              </p>
              <ul className="bg-white border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
                {g.rows.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => openDetail(r)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 row-hover text-left"
                    >
                      <StatusPill tone={r.escalation_risk}>{r.escalation_risk}</StatusPill>
                      <div className="flex-1 min-w-0">
                        <p className="text-[12.5px] font-medium text-gray-900 truncate">
                          {r.client_company || r.client_name}
                        </p>
                        {r.sentiment_summary && (
                          <p className="text-[11px] text-gray-500 truncate">{r.sentiment_summary}</p>
                        )}
                      </div>
                      <span className="text-[11px] text-gray-400 shrink-0">
                        {new Date(r.meeting_date || "").toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function EscalationDetail({ row }: { row: EscalationRow }) {
  return (
    <div className="p-5 space-y-4 text-[13px]">
      <div className="flex items-center gap-2">
        <StatusPill tone={row.escalation_risk}>{row.escalation_risk}</StatusPill>
        <span className="text-xs text-gray-500">
          {row.meeting_type?.replace(/_/g, " ")} · {new Date(row.meeting_date || "").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </span>
      </div>

      {row.sentiment_summary && (
        <section>
          <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1">Sentiment</p>
          <p className="text-gray-800">{row.sentiment_summary}</p>
        </section>
      )}

      {row.risk_signals && row.risk_signals.length > 0 && (
        <section>
          <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1">Signals detected</p>
          <ul className="space-y-1.5">
            {row.risk_signals.map((s, i) => (
              <li key={i} className="flex gap-2 text-gray-700">
                <span className="text-gray-300">•</span>
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <a href="/dashboard/history" className="inline-block text-xs text-indigo-600 hover:underline">
        View meeting history →
      </a>
    </div>
  );
}
