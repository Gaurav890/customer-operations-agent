"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { SubNav, StatusPill } from "@/components/shell/SubNav";
import {
  getHistory,
  getEscalation,
  getTasks,
  getMe,
  DraftRecord,
  EscalationRow,
  Task,
  Me,
} from "@/lib/api";

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.cookie.split("; ").find((r) => r.startsWith(`${name}=`))?.split("=")[1];
}

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export default function InboxPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [escalation, setEscalation] = useState<EscalationRow[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const pmId = getCookie("pm_id") || "";
    if (!pmId) {
      router.replace("/");
      return;
    }
    Promise.all([
      getMe().catch(() => null),
      getHistory(pmId).catch(() => [] as DraftRecord[]),
      getEscalation(pmId).catch(() => [] as EscalationRow[]),
      getTasks(pmId).catch(() => [] as Task[]),
    ]).then(([m, h, e, t]) => {
      if (m && !m.onboarding_complete) {
        router.replace("/dashboard/onboarding");
        return;
      }
      setMe(m);
      setDrafts(h);
      setEscalation(e);
      setTasks(t);
      setLoading(false);
    });
  }, [router]);

  const pendingDrafts = drafts.filter((d) => d.status === "pending");
  const sentThisWeek = useMemo(() => {
    const wk = Date.now() - 7 * 86_400_000;
    return drafts.filter((d) => d.status === "sent" && new Date(d.created_at).getTime() > wk).length;
  }, [drafts]);
  const highRisk = escalation.filter((e) => e.escalation_risk === "high");
  const monitorRisk = escalation.filter((e) => e.escalation_risk === "medium" || e.escalation_risk === "low");
  const pendingTasks = tasks.filter((t) => t.status === "pending");

  // Time saved estimate
  const timeSavedMin = useMemo(() => {
    const sent = drafts.filter((d) => d.status === "sent");
    return sent.reduce((s, d) => s + (d.was_edited ? 10 : 20), 0);
  }, [drafts]);

  return (
    <>
      <SubNav
        title={`${greeting()}${me?.name ? `, ${me.name.split(" ")[0]}` : ""}`}
        subtitle={new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
      />
      <div className="px-5 py-5 max-w-[1180px]">
        {loading ? (
          <p className="text-gray-400 text-sm text-center py-12">Loading…</p>
        ) : (
          <>
            {me && !me.has_anthropic_key && (
              <BannerNoKey />
            )}

            {/* KPI strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
              <Kpi label="Drafts waiting" value={pendingDrafts.length} accent="amber" href="/dashboard/history" />
              <Kpi label="High-risk accounts" value={highRisk.length} accent={highRisk.length ? "red" : "gray"} href="/dashboard/escalation" />
              <Kpi label="Open tasks" value={pendingTasks.length} accent="indigo" href="/dashboard/tasks" />
              <Kpi label="Time saved (est.)" value={`${Math.round(timeSavedMin / 60)}h`} hint={`${sentThisWeek} sent in 7d`} accent="emerald" />
            </div>

            {/* Two-column main */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
              {/* Drafts (2/3) */}
              <section className="lg:col-span-2 bg-white border border-gray-200 rounded-lg overflow-hidden">
                <header className="px-3 h-9 flex items-center justify-between border-b border-gray-100">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[12.5px] font-semibold text-gray-800">Drafts waiting</h2>
                    {pendingDrafts.length > 0 && (
                      <span className="text-[11px] text-gray-400">{pendingDrafts.length}</span>
                    )}
                  </div>
                  <a href="/dashboard/history" className="text-[11px] text-indigo-600 hover:underline">View all →</a>
                </header>
                {pendingDrafts.length === 0 ? (
                  <p className="text-[12px] text-gray-400 px-3 py-6">Inbox zero — no pending drafts.</p>
                ) : (
                  <ul className="divide-y divide-gray-50">
                    {pendingDrafts.slice(0, 6).map((d) => (
                      <li key={d.id}>
                        <a href={`/dashboard/history?d=${d.id}`} className="flex items-center gap-3 px-3 py-2 row-hover">
                          <StatusPill tone="pending">Pending</StatusPill>
                          <div className="flex-1 min-w-0">
                            <p className="text-[12.5px] font-medium text-gray-900 truncate">
                              {d.client_company || d.client_name}
                            </p>
                            <p className="text-[11px] text-gray-400 truncate">
                              {d.meeting_type?.replace(/_/g, " ")} ·{" "}
                              {new Date(d.meeting_date || d.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                            </p>
                          </div>
                          <span className="text-[11px] text-indigo-600 opacity-0 group-hover:opacity-100">Review →</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Right column: escalations + tasks */}
              <div className="space-y-3">
                <section className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                  <header className="px-3 h-9 flex items-center justify-between border-b border-gray-100">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[12.5px] font-semibold text-gray-800">Needs attention</h2>
                      {(highRisk.length + monitorRisk.length) > 0 && (
                        <span className="text-[11px] text-gray-400">{highRisk.length + monitorRisk.length}</span>
                      )}
                    </div>
                    <a href="/dashboard/escalation" className="text-[11px] text-indigo-600 hover:underline">Radar →</a>
                  </header>
                  {highRisk.length + monitorRisk.length === 0 ? (
                    <p className="text-[12px] text-gray-400 px-3 py-6">All clients healthy.</p>
                  ) : (
                    <ul className="divide-y divide-gray-50">
                      {[...highRisk, ...monitorRisk].slice(0, 5).map((r) => (
                        <li key={r.id} className="px-3 py-2 flex items-center gap-2">
                          <StatusPill tone={r.escalation_risk}>{r.escalation_risk}</StatusPill>
                          <span className="text-[12.5px] text-gray-900 truncate flex-1">
                            {r.client_company || r.client_name}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="bg-white border border-gray-200 rounded-lg overflow-hidden">
                  <header className="px-3 h-9 flex items-center justify-between border-b border-gray-100">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[12.5px] font-semibold text-gray-800">Open tasks</h2>
                      {pendingTasks.length > 0 && (
                        <span className="text-[11px] text-gray-400">{pendingTasks.length}</span>
                      )}
                    </div>
                    <a href="/dashboard/tasks" className="text-[11px] text-indigo-600 hover:underline">All →</a>
                  </header>
                  {pendingTasks.length === 0 ? (
                    <p className="text-[12px] text-gray-400 px-3 py-6">No open tasks.</p>
                  ) : (
                    <ul className="divide-y divide-gray-50">
                      {pendingTasks.slice(0, 5).map((t) => (
                        <li key={t.id} className="px-3 py-2 flex items-start gap-2">
                          <span className="mt-1 w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <p className="text-[12.5px] text-gray-900 truncate">{t.description}</p>
                            <p className="text-[11px] text-gray-400 truncate">{t.client_name}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

function Kpi({
  label,
  value,
  accent,
  href,
  hint,
}: {
  label: string;
  value: string | number;
  accent: "amber" | "red" | "emerald" | "indigo" | "gray";
  href?: string;
  hint?: string;
}) {
  const dots: Record<string, string> = {
    amber: "bg-amber-400",
    red: "bg-red-500",
    emerald: "bg-emerald-500",
    indigo: "bg-indigo-500",
    gray: "bg-gray-300",
  };
  const inner = (
    <div className="bg-white border border-gray-200 rounded-lg px-3 py-2.5 hover:border-gray-300 transition-colors">
      <div className="flex items-center gap-1.5 mb-1">
        <span className={`w-1.5 h-1.5 rounded-full ${dots[accent]}`} />
        <p className="text-[10.5px] uppercase tracking-wide font-medium text-gray-500">{label}</p>
      </div>
      <p className="text-xl font-semibold text-gray-900 leading-none">{value}</p>
      {hint && <p className="text-[10.5px] text-gray-400 mt-1">{hint}</p>}
    </div>
  );
  return href ? <a href={href}>{inner}</a> : inner;
}

function BannerNoKey() {
  return (
    <div className="mb-3 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start gap-2.5">
      <span className="text-[14px] mt-0.5">🔑</span>
      <div className="flex-1 min-w-0">
        <p className="text-[12.5px] font-medium text-amber-900">Add your Claude API key</p>
        <p className="text-[11px] text-amber-800">
          Drafts are using the shared operator budget. Take over your own billing in Settings.
        </p>
      </div>
      <a
        href="/dashboard/settings"
        className="text-[11px] font-medium text-amber-900 bg-white border border-amber-300 px-2.5 py-1 rounded-md hover:bg-amber-100 whitespace-nowrap"
      >
        Add key →
      </a>
    </div>
  );
}
