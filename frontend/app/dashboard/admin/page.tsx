"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { SubNav, StatusPill } from "@/components/shell/SubNav";
import { KanbanBoard, KanbanColumn } from "@/components/shell/Kanban";
import { useDrawer } from "@/components/shell/DrawerContext";
import {
  getMe,
  getTeamSummary,
  getTeamEscalations,
  Me,
  TeamRow,
  TeamEscalationRow,
} from "@/lib/api";

type View = "table" | "board" | "escalations";

const RANGE_OPTIONS = [
  { label: "7d", days: 7 },
  { label: "14d", days: 14 },
  { label: "30d", days: 30 },
];

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function initialsOf(name: string): string {
  if (!name) return "?";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0][0]?.toUpperCase() ?? "?";
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function AdminPage() {
  const router = useRouter();
  const drawer = useDrawer();
  const [me, setMe] = useState<Me | null>(null);
  const [view, setView] = useState<View>("table");
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<TeamRow[]>([]);
  const [esc, setEsc] = useState<TeamEscalationRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getMe()
      .then((m) => {
        if (!m.is_admin) {
          router.replace("/dashboard");
          return;
        }
        setMe(m);
      })
      .catch(() => router.replace("/"));
  }, [router]);

  useEffect(() => {
    if (!me) return;
    setLoading(true);
    Promise.all([
      getTeamSummary(days).catch(() => [] as TeamRow[]),
      getTeamEscalations().catch(() => [] as TeamEscalationRow[]),
    ]).then(([t, e]) => {
      setRows(t);
      setEsc(e);
      setLoading(false);
    });
  }, [me, days]);

  const totals = useMemo(() => ({
    pms: rows.length,
    onboarded: rows.filter((r) => r.onboarding_complete).length,
    drafts: rows.reduce((s, r) => s + r.drafts_generated, 0),
    sent: rows.reduce((s, r) => s + r.drafts_sent, 0),
    escalations: rows.reduce((s, r) => s + r.escalations_high, 0),
  }), [rows]);

  const timeSavedMinutes = useMemo(
    () => rows.reduce(
      (sum, r) => sum + (r.drafts_sent - r.drafts_edited) * 20 + r.drafts_edited * 10,
      0
    ),
    [rows]
  );

  // For the per-PM board view, escalations become cards in PM columns.
  const escColumns: KanbanColumn<TeamEscalationRow & { id: string }>[] = useMemo(() => {
    const byPm: Record<string, TeamEscalationRow[]> = {};
    for (const e of esc) {
      (byPm[e.pm_id] = byPm[e.pm_id] || []).push(e);
    }
    return rows.map((pm) => ({
      key: pm.pm_id,
      title: pm.name,
      accent: byPm[pm.pm_id]?.some((e) => e.escalation_risk === "high") ? "red"
        : byPm[pm.pm_id]?.some((e) => e.escalation_risk === "medium") ? "amber"
        : "emerald",
      items: byPm[pm.pm_id] || [],
    }));
  }, [rows, esc]);

  const openEsc = (e: TeamEscalationRow) =>
    drawer.open(
      <div className="p-5 space-y-3 text-[13px]">
        <div className="flex items-center gap-2">
          <StatusPill tone={e.escalation_risk}>{e.escalation_risk}</StatusPill>
          <span className="text-xs text-gray-500">{e.meeting_type?.replace(/_/g, " ")} · {fmtDate(e.meeting_date)}</span>
        </div>
        <p className="text-gray-800">{e.sentiment_summary || "No sentiment summary."}</p>
        {e.risk_signals && e.risk_signals.length > 0 && (
          <ul className="space-y-1.5">
            {e.risk_signals.map((s, i) => (
              <li key={i} className="text-[12.5px] text-gray-700 flex gap-2">
                <span className="text-gray-300">•</span>
                <span>{s}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-[11px] text-gray-400 pt-2 border-t border-gray-100">PM: {e.pm_name} · {e.pm_email}</p>
      </div>,
      { title: e.client_company || e.client_name }
    );

  return (
    <>
      <SubNav
        title="Team admin"
        subtitle={`${totals.onboarded}/${totals.pms} active · ${totals.drafts} drafts · ${totals.escalations} high-risk`}
        views={[
          { key: "table",        label: "Table",        icon: "≡" },
          { key: "board",        label: "Board (by PM)", icon: "▦" },
          { key: "escalations",  label: "Escalations",  icon: "⚠" },
        ]}
        activeView={view}
        onViewChange={(v) => setView(v as View)}
        actions={
          <div className="flex items-center bg-gray-100 rounded-md p-0.5">
            {RANGE_OPTIONS.map((o) => (
              <button
                key={o.days}
                onClick={() => setDays(o.days)}
                className={`text-[11px] font-medium px-2 py-1 rounded-[5px] transition-colors ${
                  days === o.days ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        }
      />

      {loading ? (
        <p className="text-gray-400 text-sm text-center py-12">Loading team data…</p>
      ) : (
        <>
          {/* KPI strip (shown on all views) */}
          <div className="px-5 pt-4 grid grid-cols-2 md:grid-cols-5 gap-2">
            <Kpi label="Active PMs" value={`${totals.onboarded}/${totals.pms}`} accent="indigo" />
            <Kpi label="Drafts" value={totals.drafts} accent="indigo" />
            <Kpi label="Sent" value={totals.sent} accent="emerald" />
            <Kpi label="High-risk" value={totals.escalations} accent={totals.escalations ? "red" : "gray"} />
            <Kpi label="Time saved (est)" value={`${Math.round(timeSavedMinutes / 60)}h`} accent="emerald" />
          </div>

          {view === "table" && <TableView rows={rows} days={days} />}
          {view === "board" && (
            <KanbanBoard
              columns={escColumns}
              disabled
              renderCard={(e) => (
                <button onClick={() => openEsc(e)} className="text-left w-full">
                  <div className="flex items-center gap-1.5">
                    <StatusPill tone={e.escalation_risk}>{e.escalation_risk}</StatusPill>
                  </div>
                  <p className="font-medium text-gray-900 text-[12.5px] mt-1.5 leading-snug truncate">
                    {e.client_company || e.client_name}
                  </p>
                  {e.sentiment_summary && (
                    <p className="text-[10.5px] text-gray-500 mt-0.5 line-clamp-2">{e.sentiment_summary}</p>
                  )}
                  <p className="text-[10.5px] text-gray-400 mt-1">{fmtDate(e.meeting_date)}</p>
                </button>
              )}
            />
          )}
          {view === "escalations" && <EscalationsView rows={esc} onOpen={openEsc} />}
        </>
      )}
    </>
  );
}

function Kpi({
  label,
  value,
  accent,
}: {
  label: string;
  value: number | string;
  accent: "indigo" | "emerald" | "red" | "gray";
}) {
  const dots: Record<string, string> = {
    indigo: "bg-indigo-500",
    emerald: "bg-emerald-500",
    red: "bg-red-500",
    gray: "bg-gray-300",
  };
  return (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2.5">
      <div className="flex items-center gap-1.5 mb-1">
        <span className={`w-1.5 h-1.5 rounded-full ${dots[accent]}`} />
        <p className="text-[10.5px] uppercase tracking-wide font-medium text-gray-500">{label}</p>
      </div>
      <p className="text-xl font-semibold text-gray-900 leading-none">{value}</p>
    </div>
  );
}

function TableView({ rows, days }: { rows: TeamRow[]; days: number }) {
  return (
    <div className="px-5 py-4">
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <header className="px-3 h-9 flex items-center justify-between border-b border-gray-100">
          <h2 className="text-[12.5px] font-semibold text-gray-800">PMs</h2>
          <span className="text-[11px] text-gray-400">Last {days} days</span>
        </header>
        {rows.length === 0 ? (
          <p className="text-[12px] text-gray-400 px-3 py-6 text-center">No PMs yet.</p>
        ) : (
          <table className="w-full text-[12.5px]">
            <thead className="bg-gray-50 text-[10.5px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="text-left font-medium px-3 py-2">PM</th>
                <th className="text-right font-medium px-3 py-2">Drafts</th>
                <th className="text-right font-medium px-3 py-2">Sent</th>
                <th className="text-right font-medium px-3 py-2">Edit rate</th>
                <th className="text-right font-medium px-3 py-2">High risk</th>
                <th className="text-right font-medium px-3 py-2">Last meeting</th>
                <th className="text-right font-medium px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => (
                <tr key={r.pm_id} className="row-hover">
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-white text-[10px] font-semibold flex items-center justify-center shrink-0">
                        {initialsOf(r.name)}
                      </span>
                      <div className="min-w-0">
                        <p className="font-medium text-gray-900 truncate">
                          {r.name}
                          {r.is_admin && (
                            <span className="ml-1.5 pill pill-admin">Admin</span>
                          )}
                        </p>
                        <p className="text-[10.5px] text-gray-400 truncate">{r.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className="text-right font-medium text-gray-800 px-3 py-2">{r.drafts_generated}</td>
                  <td className="text-right text-gray-600 px-3 py-2">{r.drafts_sent}</td>
                  <td className="text-right text-gray-600 px-3 py-2">
                    {r.edit_rate === null ? "—" : `${Math.round(r.edit_rate * 100)}%`}
                  </td>
                  <td className="text-right px-3 py-2">
                    {r.escalations_high > 0 ? (
                      <span className="text-red-700 font-medium">{r.escalations_high}</span>
                    ) : (
                      <span className="text-gray-300">0</span>
                    )}
                  </td>
                  <td className="text-right text-gray-500 px-3 py-2">{fmtDate(r.last_meeting)}</td>
                  <td className="text-right px-3 py-2">
                    {r.onboarding_complete ? (
                      <StatusPill tone="healthy">Active</StatusPill>
                    ) : (
                      <StatusPill tone="neutral">Setup</StatusPill>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function EscalationsView({
  rows,
  onOpen,
}: {
  rows: TeamEscalationRow[];
  onOpen: (e: TeamEscalationRow) => void;
}) {
  return (
    <div className="px-5 py-4">
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <header className="px-3 h-9 flex items-center justify-between border-b border-gray-100">
          <h2 className="text-[12.5px] font-semibold text-gray-800">Cross-PM escalations</h2>
          {rows.length > 0 && <span className="text-[11px] text-gray-400">{rows.length}</span>}
        </header>
        {rows.length === 0 ? (
          <p className="text-[12px] text-gray-400 px-3 py-6 text-center">
            No active escalations — the team is in good shape.
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {rows.map((e) => (
              <li key={e.id}>
                <button
                  onClick={() => onOpen(e)}
                  className="w-full flex items-start gap-2.5 px-3 py-2 row-hover text-left"
                >
                  <StatusPill tone={e.escalation_risk}>{e.escalation_risk}</StatusPill>
                  <div className="flex-1 min-w-0">
                    <p className="text-[12.5px] font-medium text-gray-900 truncate">
                      {e.client_company || e.client_name}
                    </p>
                    {e.sentiment_summary && (
                      <p className="text-[11px] text-gray-500 line-clamp-1">{e.sentiment_summary}</p>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-[11px] font-medium text-gray-700">{e.pm_name}</p>
                    <p className="text-[10.5px] text-gray-400">{fmtDate(e.meeting_date)}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
