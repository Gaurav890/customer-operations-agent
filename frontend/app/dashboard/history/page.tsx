"use client";

import { useEffect, useMemo, useState } from "react";
import { SubNav, StatusPill } from "@/components/shell/SubNav";
import { KanbanBoard, KanbanColumn } from "@/components/shell/Kanban";
import { useDrawer } from "@/components/shell/DrawerContext";
import {
  getHistory,
  getTranscript,
  regenerateDraft,
  pushDraftToGmail,
  markDraftUsed,
  updateDraftStatus,
  DraftRecord,
  DraftStatus,
} from "@/lib/api";

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.cookie.split("; ").find((r) => r.startsWith(`${name}=`))?.split("=")[1];
}

type View = "list" | "board";
type StatusFilter = "all" | "pending" | "sent" | "discarded";

export default function HistoryPage() {
  const drawer = useDrawer();
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>("list");
  const [filter, setFilter] = useState<StatusFilter>("all");

  useEffect(() => {
    const id = getCookie("pm_id") || "";
    if (!id) {
      setLoading(false);
      return;
    }
    getHistory(id).then((d) => {
      setDrafts(d);
      setLoading(false);
    });
  }, []);

  // ?d=DRAFT_ID deep-link from Inbox auto-opens the drawer
  useEffect(() => {
    if (drafts.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("d");
    if (id) {
      const draft = drafts.find((d) => d.id === id);
      if (draft) openDetail(draft);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts]);

  const updateDraft = (id: string, patch: Partial<DraftRecord>) =>
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  const moveDraft = async (id: string, to: DraftStatus) => {
    const prev = drafts;
    updateDraft(id, { status: to });
    try {
      await updateDraftStatus(id, to);
    } catch {
      setDrafts(prev);
    }
  };

  const openDetail = (draft: DraftRecord) =>
    drawer.open(
      <DraftDetail draft={draft} onUpdate={(p) => updateDraft(draft.id, p)} />,
      { title: draft.client_company || draft.client_name }
    );

  const filtered = useMemo(
    () => (filter === "all" ? drafts : drafts.filter((d) => d.status === filter)),
    [drafts, filter]
  );

  const byStatus = useMemo(() => ({
    pending:   drafts.filter((d) => d.status === "pending"),
    sent:      drafts.filter((d) => d.status === "sent"),
    discarded: drafts.filter((d) => d.status === "discarded"),
  }), [drafts]);

  const columns: KanbanColumn<DraftRecord>[] = useMemo(
    () => [
      { key: "pending",   title: "Pending review", accent: "amber",   items: byStatus.pending },
      { key: "sent",      title: "Sent",            accent: "emerald", items: byStatus.sent },
      { key: "discarded", title: "Discarded",       accent: "gray",    items: byStatus.discarded },
    ],
    [byStatus]
  );

  return (
    <>
      <SubNav
        title="Drafts"
        subtitle={`${drafts.length} total · ${byStatus.pending.length} pending · ${byStatus.sent.length} sent`}
        views={[
          { key: "list",  label: "List",  icon: "≡" },
          { key: "board", label: "Board", icon: "▦" },
        ]}
        activeView={view}
        onViewChange={(v) => setView(v as View)}
        actions={
          view === "list" ? (
            <div className="flex items-center bg-gray-100 rounded-md p-0.5">
              {(["all", "pending", "sent", "discarded"] as StatusFilter[]).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`text-[11px] font-medium px-2 py-1 rounded-[5px] capitalize transition-colors ${
                    filter === f ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-900"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          ) : null
        }
      />

      {loading ? (
        <p className="text-gray-400 text-sm text-center py-12">Loading…</p>
      ) : drafts.length === 0 ? (
        <div className="px-5 py-4">
          <div className="bg-white border border-gray-200 rounded-lg p-8 text-center">
            <p className="text-gray-500 text-sm">No drafts yet.</p>
            <p className="text-gray-400 text-xs mt-1">
              Drafts appear here when meetings are processed.
            </p>
          </div>
        </div>
      ) : view === "list" ? (
        <ListView drafts={filtered} onOpen={openDetail} />
      ) : (
        <KanbanBoard
          columns={columns}
          onMove={(id, _from, to) => moveDraft(id, to as DraftStatus)}
          renderCard={(d) => (
            <div onClick={() => openDetail(d)} className="cursor-pointer">
              <p className="font-medium text-gray-900 text-[12.5px] leading-snug truncate">
                {d.client_company || d.client_name}
              </p>
              <p className="text-[10.5px] text-gray-500 mt-0.5 truncate capitalize">
                {d.meeting_type?.replace(/_/g, " ")}
              </p>
              <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-gray-400">
                <span>{new Date(d.meeting_date || d.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
                {d.was_edited && <span className="text-amber-600">edited</span>}
              </div>
            </div>
          )}
        />
      )}
    </>
  );
}

function ListView({ drafts, onOpen }: { drafts: DraftRecord[]; onOpen: (d: DraftRecord) => void }) {
  return (
    <div className="px-5 py-4 max-w-[1100px]">
      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <table className="w-full text-[12.5px]">
          <thead className="bg-gray-50 text-[10.5px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="text-left font-medium px-3 py-2 w-[90px]">Status</th>
              <th className="text-left font-medium px-3 py-2">Client</th>
              <th className="text-left font-medium px-3 py-2 w-[140px]">Type</th>
              <th className="text-left font-medium px-3 py-2 w-[100px]">Date</th>
              <th className="text-right font-medium px-3 py-2 w-[80px]">Edited</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {drafts.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center text-gray-400 py-8 text-xs">
                  No drafts match this filter.
                </td>
              </tr>
            )}
            {drafts.map((d) => (
              <tr key={d.id} className="row-hover cursor-pointer" onClick={() => onOpen(d)}>
                <td className="px-3 py-2"><StatusPill tone={d.status}>{d.status}</StatusPill></td>
                <td className="px-3 py-2 font-medium text-gray-900 truncate">
                  {d.client_company || d.client_name}
                </td>
                <td className="px-3 py-2 text-gray-500 capitalize">{d.meeting_type?.replace(/_/g, " ")}</td>
                <td className="px-3 py-2 text-gray-500">
                  {new Date(d.meeting_date || d.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </td>
                <td className="px-3 py-2 text-right">
                  {d.was_edited ? (
                    <span className="text-[10.5px] text-amber-600">edited</span>
                  ) : (
                    <span className="text-gray-300">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DraftDetail({
  draft,
  onUpdate,
}: {
  draft: DraftRecord;
  onUpdate: (patch: Partial<DraftRecord>) => void;
}) {
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState<"" | "regen" | "push" | "mark">("");
  const [transcript, setTranscript] = useState<string | null>(draft.transcript || null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [currentDraft, setCurrentDraft] = useState(draft.agent_draft || "");

  const regenerate = async () => {
    setBusy("regen");
    try {
      const { new_draft } = await regenerateDraft(draft.id, feedback);
      setCurrentDraft(new_draft);
      onUpdate({ agent_draft: new_draft });
      setFeedback("");
    } finally {
      setBusy("");
    }
  };

  const push = async () => {
    setBusy("push");
    try {
      await pushDraftToGmail(draft.id, currentDraft);
      alert("Pushed to Gmail draft.");
    } finally {
      setBusy("");
    }
  };

  const mark = async (wasEdited: boolean) => {
    setBusy("mark");
    try {
      await markDraftUsed(draft.id, wasEdited);
      onUpdate({ status: "sent", was_edited: wasEdited });
    } finally {
      setBusy("");
    }
  };

  const loadTranscript = async () => {
    if (transcript) return;
    const { transcript: t } = await getTranscript(draft.id);
    setTranscript(t);
  };

  return (
    <div className="p-5 space-y-4 text-[13px]">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={draft.status}>{draft.status}</StatusPill>
        <span className="text-xs text-gray-500 capitalize">{draft.meeting_type?.replace(/_/g, " ")}</span>
        <span className="text-xs text-gray-400">·</span>
        <span className="text-xs text-gray-500">
          {new Date(draft.meeting_date || draft.created_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
        </span>
        {draft.was_edited && (
          <span className="text-[10.5px] text-amber-700 bg-amber-50 ring-1 ring-amber-200 px-1.5 py-0.5 rounded">edited before send</span>
        )}
      </div>

      <section>
        <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1">Draft</p>
        <textarea
          value={currentDraft}
          onChange={(e) => setCurrentDraft(e.target.value)}
          rows={Math.min(20, Math.max(8, currentDraft.split("\n").length))}
          className="w-full text-[12.5px] font-mono border border-gray-200 rounded-md px-3 py-2 ring-focus"
        />
      </section>

      <section className="bg-gray-50 border border-gray-200 rounded-lg p-3">
        <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1.5">
          Regenerate with feedback
        </p>
        <textarea
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="e.g. shorter, more formal, mention pricing"
          rows={2}
          className="w-full text-[12.5px] border border-gray-200 rounded-md px-3 py-2 ring-focus bg-white"
        />
        <button
          onClick={regenerate}
          disabled={busy === "regen"}
          className="mt-2 text-[12px] font-medium bg-gray-900 text-white px-3 py-1.5 rounded-md hover:bg-gray-800 disabled:opacity-40"
        >
          {busy === "regen" ? "Regenerating…" : "Regenerate"}
        </button>
      </section>

      <section className="flex flex-wrap items-center gap-2">
        <button
          onClick={push}
          disabled={busy === "push"}
          className="text-[12px] font-medium bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 disabled:opacity-40"
        >
          {busy === "push" ? "Pushing…" : "Push to Gmail draft"}
        </button>
        {draft.status === "pending" && (
          <>
            <button
              onClick={() => mark(false)}
              disabled={busy === "mark"}
              className="text-[12px] font-medium bg-emerald-600 text-white px-3 py-1.5 rounded-md hover:bg-emerald-700 disabled:opacity-40"
            >
              Sent verbatim
            </button>
            <button
              onClick={() => mark(true)}
              disabled={busy === "mark"}
              className="text-[12px] font-medium bg-amber-600 text-white px-3 py-1.5 rounded-md hover:bg-amber-700 disabled:opacity-40"
            >
              Sent with edits
            </button>
          </>
        )}
      </section>

      <section>
        <button
          onClick={() => {
            setShowTranscript((v) => !v);
            if (!transcript) loadTranscript();
          }}
          className="text-[11px] text-gray-500 hover:text-gray-900"
        >
          {showTranscript ? "▼" : "▶"} Transcript
        </button>
        {showTranscript && (
          <pre className="mt-2 text-[11.5px] font-mono bg-gray-50 border border-gray-200 rounded-md p-3 whitespace-pre-wrap max-h-[400px] overflow-auto">
            {transcript || "Loading…"}
          </pre>
        )}
      </section>
    </div>
  );
}
