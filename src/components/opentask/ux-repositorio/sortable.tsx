import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useId, useState, type HTMLAttributes, type ReactNode } from "react";

export type HandleProps = HTMLAttributes<HTMLElement> & { ref?: (el: HTMLElement | null) => void };

export type SortableRender<T> = (
  item: T,
  api: { handleProps?: HandleProps; isDragging: boolean },
) => ReactNode;

function Row<T extends { id: string }>({ item, render }: { item: T; render: SortableRender<T> }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
    >
      {render(item, { handleProps: { ...attributes, ...listeners, ref: setActivatorNodeRef }, isDragging })}
    </div>
  );
}

/**
 * Lista vertical reordenável (mouse, toque e teclado).
 * `onReorder` recebe os ids na nova ordem e a posição de origem/destino.
 */
export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  render,
  className,
}: {
  items: T[];
  onReorder: (orderedIds: string[], movedId: string, newIndex: number) => void;
  render: SortableRender<T>;
  className?: string;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const dndId = useId();
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = items.find((i) => i.id === activeId);

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const from = items.findIndex((i) => i.id === active.id);
    const to = items.findIndex((i) => i.id === over.id);
    if (from < 0 || to < 0) return;
    const next = arrayMove(items, from, to);
    onReorder(next.map((i) => i.id), String(active.id), to);
  }

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={(e) => setActiveId(String(e.active.id))}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
        <div className={className}>
          {items.map((item) => (
            <Row key={item.id} item={item} render={render} />
          ))}
        </div>
      </SortableContext>
      <DragOverlay>{active ? <div className="rounded-lg shadow-pop">{render(active, { isDragging: true })}</div> : null}</DragOverlay>
    </DndContext>
  );
}
