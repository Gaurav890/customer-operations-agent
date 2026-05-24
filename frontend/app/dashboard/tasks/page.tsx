"use client";

import { useEffect, useMemo, useState } from "react";
import { SubNav } from "@/components/shell/SubNav";
import { KanbanBoard, KanbanColumn } from "@/components/shell/Kanban";
import { getTasks, updateTaskStatus, Task, TaskStatus } from "@/lib/api";

function getCookie(name: string): string | undefined {
  if (typeof document === "undefined") return undefined;
  return document.cookie.split("; ").find((r) => r.startsWith(`${name}=`))?.split("=")[1];
}

type View = "board" | "list";

const LANES: { key: TaskStatus; title: string; accent: "amber" | "indigo" | "red" | "emerald" | "gray" }[] = [
  { key: "pending",     title: "To do",        accent: "amber"   },
  { key: "in_progress", title: "In progress",  accent: "indigo"  },
  { key: "blocked",     title: "Blocked",      accent: "red"     },
  { key: "done",        title: "Done",         accent: "emerald" },
  { key: "archived",    title: "Archived",     accent: "gray"    },
];

const STATUS_LABEL: Record<TaskStatus, string> = {
  pending: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
  archived: "Archived",
};

export default function TasksPage() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>("board");
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    const id = getCookie("pm_id") || "";
    if (id) {
      getTasks(id).then((data) => {
        setTasks(data);
        setLoading(false);
      });
    } else {
      setLoading(false);
    }
  }, []);

  const setStatus = async (taskId: string, status: TaskStatus) => {
    const prev = tasks;
    setTasks((p) => p.map((t) => (t.id === taskId ? { ...t, status } : t)));
    try {
      await updateTaskStatus(taskId, status);
    } catch {
      setTasks(prev); // roll back on failure
    }
  };

  const byStatus = useMemo(() => {
    const out: Record<TaskStatus, Task[]> = {
      pending: [], in_progress: [], blocked: [], done: [], archived: [],
    };
    for (const t of tasks) {
      // Defensive: legacy "done" rows still drop into the done column.
      const s = (out[t.status] ? t.status : "pending") as TaskStatus;
      out[s].push(t);
    }
    return out;
  }, [tasks]);

  const columns: KanbanColumn<Task>[] = useMemo(
    () => LANES.map((l) => ({ ...l, items: byStatus[l.key] })),
    [byStatus]
  );

  const openCount = byStatus.pending.length + byStatus.in_progress.length + byStatus.blocked.length;

  return (
    <>
      <SubNav
        title="Tasks"
        subtitle={`${openCount} open · ${byStatus.done.length} done · ${byStatus.archived.length} archived`}
        views={[
          { key: "board", label: "Board", icon: "▦" },
          { key: "list",  label: "List",  icon: "≡" },
        ]}
        activeView={view}
        onViewChange={(v) => setView(v as View)}
      />

      {loading ? (
        <p className="text-gray-400 text-sm text-center py-12">Loading…</p>
      ) : tasks.length === 0 ? (
        <Empty />
      ) : view === "board" ? (
        <KanbanBoard
          columns={columns}
          renderCard={(t) => <TaskCard task={t} />}
          onMove={(id, _from, to) => setStatus(id, to as TaskStatus)}
        />
      ) : (
        <ListView
          byStatus={byStatus}
          showArchived={showArchived}
          setShowArchived={setShowArchived}
          setStatus={setStatus}
        />
      )}
    </>
  );
}

function TaskCard({ task }: { task: Task }) {
  return (
    <div>
      <p className="font-medium text-gray-900 text-[12.5px] leading-snug">{task.description}</p>
      <div className="mt-1.5 flex items-center justify-between text-[10.5px]">
        <span className="text-gray-500 truncate">{task.client_name || "—"}</span>
        <span className="text-gray-400 shrink-0">
          {new Date(task.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
        </span>
      </div>
    </div>
  );
}

function ListView({
  byStatus,
  showArchived,
  setShowArchived,
  setStatus,
}: {
  byStatus: Record<TaskStatus, Task[]>;
  showArchived: boolean;
  setShowArchived: (v: boolean) => void;
  setStatus: (id: string, status: TaskStatus) => void;
}) {
  // Group OPEN lanes (pending/in_progress/blocked) by client, like the old view.
  const grouped = useMemo(() => {
    const open = [...byStatus.pending, ...byStatus.in_progress, ...byStatus.blocked];
    const out: Record<string, Task[]> = {};
    for (const t of open) {
      const k = t.client_name || "Other";
      (out[k] = out[k] || []).push(t);
    }
    return out;
  }, [byStatus]);
  const clients = Object.keys(grouped).sort();

  return (
    <div className="px-5 py-4 max-w-[920px]">
      {clients.length === 0 && (
        <p className="text-[12px] text-gray-400 py-2">No open tasks.</p>
      )}
      {clients.map((client) => (
        <section key={client} className="mb-4">
          <div className="flex items-center gap-2 mb-1.5">
            <span className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500">{client}</span>
            <span className="text-[10.5px] text-gray-400">{grouped[client].length}</span>
          </div>
          <ul className="bg-white border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
            {grouped[client].map((t) => (
              <li key={t.id} className="flex items-center gap-2.5 px-3 py-2 row-hover">
                <StatusDropdown task={t} setStatus={setStatus} />
                <p className="text-[12.5px] text-gray-900 flex-1 min-w-0 truncate">{t.description}</p>
                <span className="text-[11px] text-gray-400 shrink-0">
                  {new Date(t.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {byStatus.done.length > 0 && (
        <section className="mb-4">
          <p className="text-[10.5px] uppercase tracking-wide font-semibold text-gray-500 mb-1.5">
            Done · {byStatus.done.length}
          </p>
          <ul className="bg-white border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
            {byStatus.done.map((t) => (
              <li key={t.id} className="flex items-center gap-2.5 px-3 py-2 row-hover">
                <StatusDropdown task={t} setStatus={setStatus} />
                <p className="text-[12.5px] text-gray-500 line-through flex-1 truncate">{t.description}</p>
                <span className="text-[11px] text-gray-300 shrink-0">{t.client_name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {byStatus.archived.length > 0 && (
        <div className="mt-4">
          <button
            onClick={() => setShowArchived(!showArchived)}
            className="text-[11px] text-gray-400 hover:text-gray-700"
          >
            {showArchived ? "▼" : "▶"} {byStatus.archived.length} archived
          </button>
          {showArchived && (
            <ul className="mt-2 bg-white border border-gray-200 rounded-lg overflow-hidden divide-y divide-gray-100">
              {byStatus.archived.map((t) => (
                <li key={t.id} className="flex items-center gap-2.5 px-3 py-2 opacity-60">
                  <StatusDropdown task={t} setStatus={setStatus} />
                  <p className="text-[12.5px] text-gray-500 line-through flex-1 truncate">{t.description}</p>
                  <span className="text-[11px] text-gray-300 shrink-0">{t.client_name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const STATUS_COLOR: Record<TaskStatus, string> = {
  pending:     "bg-amber-100 text-amber-700 ring-amber-200",
  in_progress: "bg-indigo-100 text-indigo-700 ring-indigo-200",
  blocked:     "bg-red-100 text-red-700 ring-red-200",
  done:        "bg-emerald-100 text-emerald-700 ring-emerald-200",
  archived:    "bg-gray-100 text-gray-600 ring-gray-200",
};

function StatusDropdown({
  task,
  setStatus,
}: {
  task: Task;
  setStatus: (id: string, s: TaskStatus) => void;
}) {
  return (
    <select
      value={task.status}
      onChange={(e) => setStatus(task.id, e.target.value as TaskStatus)}
      className={`text-[10.5px] font-medium uppercase tracking-wide rounded px-1.5 py-0.5 ring-1 cursor-pointer ${STATUS_COLOR[task.status]} ring-focus`}
      onClick={(e) => e.stopPropagation()}
    >
      {LANES.map((l) => (
        <option key={l.key} value={l.key}>{STATUS_LABEL[l.key]}</option>
      ))}
    </select>
  );
}

function Empty() {
  return (
    <div className="px-5 py-4">
      <div className="bg-white border border-gray-200 rounded-lg p-8 text-center">
        <p className="text-gray-500 text-sm">No tasks yet.</p>
        <p className="text-gray-400 text-xs mt-1">
          Action items get added when you review a draft in History.
        </p>
      </div>
    </div>
  );
}
