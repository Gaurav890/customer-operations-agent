"use client";

import { ReactNode, useMemo, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
  useDroppable,
  useDraggable,
} from "@dnd-kit/core";

export type KanbanColumn<T extends { id: string }> = {
  key: string;
  title: string;
  accent?: "amber" | "emerald" | "red" | "yellow" | "indigo" | "gray" | "violet";
  hintCount?: number;
  items: T[];
};

export function KanbanBoard<T extends { id: string }>({
  columns,
  renderCard,
  onMove,
  disabled,
}: {
  columns: KanbanColumn<T>[];
  renderCard: (item: T) => ReactNode;
  onMove?: (itemId: string, fromColumnKey: string, toColumnKey: string) => void;
  disabled?: boolean;
}) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const [activeId, setActiveId] = useState<string | null>(null);

  const allItems = useMemo(() => {
    const out: Record<string, { item: T; column: string }> = {};
    for (const col of columns) {
      for (const item of col.items) {
        out[item.id] = { item, column: col.key };
      }
    }
    return out;
  }, [columns]);

  const activeItem = activeId ? allItems[activeId] : null;

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const draggedId = String(e.active.id);
    const overId = e.over ? String(e.over.id) : null;
    if (!overId) return;
    const from = allItems[draggedId]?.column;
    // overId is a column key (we set it on droppable below)
    const to = overId;
    if (from && to && from !== to && onMove) onMove(draggedId, from, to);
  };

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
      <div className="flex gap-3 overflow-x-auto pb-4 px-5 pt-4">
        {columns.map((col) => (
          <Column key={col.key} column={col} renderCard={renderCard} disabled={disabled} />
        ))}
      </div>

      <DragOverlay>
        {activeItem ? (
          <div className="opacity-95 rotate-1 scale-[1.02] shadow-xl">
            <div className="bg-white border border-gray-200 rounded-lg p-3 w-[260px]">
              {renderCard(activeItem.item)}
            </div>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

const ACCENT_BG: Record<string, string> = {
  amber:   "bg-amber-400",
  emerald: "bg-emerald-500",
  red:     "bg-red-500",
  yellow:  "bg-yellow-400",
  indigo:  "bg-indigo-500",
  gray:    "bg-gray-400",
  violet:  "bg-violet-500",
};

function Column<T extends { id: string }>({
  column,
  renderCard,
  disabled,
}: {
  column: KanbanColumn<T>;
  renderCard: (item: T) => ReactNode;
  disabled?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key, disabled });
  const accent = column.accent || "gray";

  return (
    <div
      ref={setNodeRef}
      className={`shrink-0 w-[280px] rounded-lg flex flex-col transition-colors ${
        isOver ? "bg-indigo-50/60 ring-1 ring-indigo-200" : "bg-gray-50"
      }`}
    >
      {/* Column header */}
      <header className="px-3 h-9 flex items-center justify-between border-b border-gray-200/80">
        <div className="flex items-center gap-2">
          <span className={`w-1.5 h-1.5 rounded-full ${ACCENT_BG[accent]}`} />
          <span className="text-[12px] font-semibold text-gray-800">{column.title}</span>
          <span className="text-[11px] text-gray-400">{column.items.length}</span>
        </div>
      </header>

      {/* Cards */}
      <div className="p-2 space-y-2 min-h-[80px]">
        {column.items.length === 0 ? (
          <p className="text-[11px] text-gray-400 text-center py-4">No items</p>
        ) : (
          column.items.map((item) => (
            <DraggableCard key={item.id} id={item.id} disabled={disabled}>
              {renderCard(item)}
            </DraggableCard>
          ))
        )}
      </div>
    </div>
  );
}

function DraggableCard({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={`bg-white border border-gray-200 rounded-lg p-2.5 text-[12px] shadow-sm transition-shadow hover:shadow-md ${
        isDragging ? "opacity-30" : ""
      } drag-handle select-none`}
    >
      {children}
    </div>
  );
}
