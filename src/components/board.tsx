"use client";

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import clsx from "clsx";
import { HScroll } from "./h-scroll";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { DealSidePanel, type DealSidePanelData } from "./deal-side-panel";
import { StagePanel } from "./stage-panel";
import { moveDeal } from "@/lib/actions";
import { daysSince, fullName, initials, relative } from "@/lib/format";
import { propertySummary, revenueRange } from "@/lib/property";

export type BoardStage = { id: string; label: string; probability: number; kind: "open" | "won" | "lost"; hidden: boolean };
export type BoardTile = {
  id: string;
  name: string;
  stageId: string;
  dealType?: string | null;
  revenueMin: string | null;
  revenueMax: string | null;
  propertyType: string | null;
  bedrooms: number | null;
  bathrooms: number | null;
  address: string | null;
  stageEnteredAt: string;
  createdAt: string;
  sortOrder: number;
  ownerName: string | null;
  contactFirst: string | null;
  contactLast: string | null;
  contactEmail: string | null;
  lastContacted: string | null;
  nextTaskDue: string | null;
};

export function Board({
  stages,
  deals: initial,
  showHidden,
  panel,
}: {
  stages: BoardStage[];
  deals: BoardTile[];
  showHidden: boolean;
  /** The deal opened in the side panel (from ?deal=), loaded on the server. */
  panel?: DealSidePanelData | null;
}) {
  const [deals, setDeals] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const router = useRouter();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [openId, setOpenId] = useState<string | null>(searchParams.get("deal"));
  const justDragged = useRef(false);
  // Follow the URL too (back button, filters), not only clicks.
  const urlDeal = searchParams.get("deal");
  const [prevUrlDeal, setPrevUrlDeal] = useState(urlDeal);
  if (urlDeal !== prevUrlDeal) {
    setPrevUrlDeal(urlDeal);
    setOpenId(urlDeal);
  }

  // Stage editor: ?stage=<id> or ?stage=new. Only one side panel at a time.
  const stageParam = searchParams.get("stage");
  const editingStage = stageParam && stageParam !== "new" ? stages.find((s) => s.id === stageParam) ?? null : null;
  const stagePanelOpen = stageParam === "new" || !!editingStage;
  const setStageParam = useCallback(
    (v: string | null) => {
      const p = new URLSearchParams(searchParams.toString());
      p.delete("deal");
      if (v) p.set("stage", v);
      else p.delete("stage");
      router.push(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const urlWith = useCallback(
    (dealId: string | null) => {
      const p = new URLSearchParams(searchParams.toString());
      p.delete("stage");
      if (dealId) p.set("deal", dealId);
      else p.delete("deal");
      return `${pathname}${p.size ? `?${p}` : ""}`;
    },
    [pathname, searchParams],
  );
  const openDeal = (dealId: string) => {
    if (justDragged.current) return;
    // Phones skip the side panel (it fills the screen anyway) and go straight to the deal page.
    if (isPhone()) return router.push(`/deals/${dealId}`);
    setOpenId(dealId);
    router.push(urlWith(dealId), { scroll: false });
  };
  const closePanel = useCallback(() => {
    setOpenId(null);
    router.push(urlWith(null), { scroll: false });
  }, [router, urlWith]);

  // Keep local state in sync when the server sends fresh data (filters, revalidation).
  const [prevInitial, setPrevInitial] = useState(initial);
  if (initial !== prevInitial) {
    setPrevInitial(initial);
    setDeals(initial);
  }

  const visible = stages.filter((s) => showHidden || !s.hidden);
  const byStage = useMemo(() => {
    const m = new Map<string, BoardTile[]>();
    for (const s of stages) m.set(s.id, []);
    for (const d of deals) m.get(d.stageId)?.push(d);
    for (const list of m.values()) list.sort((a, b) => a.sortOrder - b.sortOrder);
    return m;
  }, [deals, stages]);

  const active = deals.find((d) => d.id === activeId) ?? null;

  function onDragStart(e: DragStartEvent) {
    justDragged.current = true;
    setActiveId(String(e.active.id));
  }

  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    // The browser can fire a click right after a drop; don't treat it as opening the deal.
    setTimeout(() => (justDragged.current = false), 0);
    const dealId = String(e.active.id);
    const stageId = e.over ? String(e.over.id) : null;
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || !stageId || stageId === deal.stageId) return;
    const column = byStage.get(stageId) ?? [];
    const sortOrder = column.length ? column[0]!.sortOrder - 1 : 0;
    const previous = deals;
    setDeals((ds) =>
      ds.map((d) => (d.id === dealId ? { ...d, stageId, sortOrder, stageEnteredAt: new Date().toISOString() } : d)),
    );
    setError(null);
    startTransition(async () => {
      try {
        await moveDeal(dealId, stageId, sortOrder);
        router.refresh();
      } catch {
        setDeals(previous);
        setError("Couldn't move that deal. Please try again.");
      }
    });
  }

  return (
    <>
      {error && <div className="mx-4 mb-2 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActiveId(null);
          setTimeout(() => (justDragged.current = false), 0);
        }}
      >
        <HScroll className="flex h-[calc(100vh-11rem)] min-h-96 gap-3 px-4 pb-4">
          {visible.map((s, i) => (
            <Column key={s.id} color={stageColor(s, i)} stage={s} deals={byStage.get(s.id) ?? []} openId={openId} onOpen={openDeal} onEdit={() => setStageParam(s.id)} />
          ))}
        </HScroll>
        <DragOverlay>{active ? <Tile deal={active} dragging /> : null}</DragOverlay>
      </DndContext>
      {stagePanelOpen && (
        <StagePanel
          key={stageParam}
          stage={editingStage}
          stages={stages}
          onClose={() => setStageParam(null)}
          onSaved={() => {
            setStageParam(null);
            router.refresh();
          }}
        />
      )}
      {openId && !stagePanelOpen && (
        <DealSidePanel
          data={panel?.deal.id === openId ? panel : null}
          loadingName={deals.find((d) => d.id === openId)?.name}
          onClose={closePanel}
        />
      )}
    </>
  );
}

/** Colour strip on top of each stage column: a fixed rainbow by position, green for won, red for lost. */
const STAGE_COLORS = ["#a78bfa", "#f59e8b", "#818cf8", "#fbbf24", "#38bdf8", "#facc15", "#34d399", "#f472b6", "#60a5fa"];
function stageColor(stage: BoardStage, i: number) {
  if (stage.kind === "won") return "#4ade80";
  if (stage.kind === "lost") return "#f87171";
  return STAGE_COLORS[i % STAGE_COLORS.length]!;
}

function Column({
  color,
  stage,
  deals,
  openId,
  onOpen,
  onEdit,
}: {
  color: string;
  stage: BoardStage;
  deals: BoardTile[];
  openId: string | null;
  onOpen: (id: string) => void;
  onEdit: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const low = deals.reduce((sum, d) => sum + (Number(d.revenueMin ?? d.revenueMax) || 0), 0);
  const high = deals.reduce((sum, d) => sum + (Number(d.revenueMax ?? d.revenueMin) || 0), 0);
  return (
    <section
      ref={setNodeRef}
      className={clsx(
        "flex w-64 shrink-0 flex-col rounded-md border border-t-4 transition-colors",
        isOver ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white",
      )}
      style={{ borderTopColor: color }}
    >
      <header className="px-3 pb-2 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="truncate text-sm font-semibold text-[#1d2833]" title={stage.label}>
            {stage.label}
          </h2>
          <span className="flex shrink-0 items-center gap-1.5">
            <button type="button" onClick={onEdit} className="rounded px-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50" aria-label={`Edit stage ${stage.label}`}>
              Edit
            </button>
          </span>
        </div>
        <p className="mt-0.5 text-xs text-slate-500">
          {deals.length} {deals.length === 1 ? "deal" : "deals"}
          {revenueRange(low, high) ? <b className="ml-1 font-semibold text-[#2e9e5b]">{revenueRange(low, high)}</b> : null}
          <span className="ml-1 text-slate-400">· {Math.round(stage.probability * 100)}%</span>
        </p>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto bg-[#f6f8fa] p-2">
        {deals.map((d) => (
          <DraggableTile key={d.id} deal={d} selected={d.id === openId} onOpen={onOpen} />
        ))}
        {deals.length === 0 && <p className="py-8 text-center text-xs text-slate-500">No deals, drop one here</p>}
      </div>
    </section>
  );
}

function DraggableTile({ deal, selected, onOpen }: { deal: BoardTile; selected: boolean; onOpen: (id: string) => void }) {
  // Phones: no dragging (clunky on touch); change the stage from the deal page instead.
  const phone = useIsPhone();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id, disabled: phone });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...(phone ? {} : listeners)}
      onClick={(e) => {
        // Clicking the deal name goes to the deal page; anywhere else on the tile opens the side panel (deal page on phones).
        if ((e.target as HTMLElement).closest("a")) return;
        onOpen(deal.id);
      }}
      onKeyDown={(e) => {
        listeners?.onKeyDown?.(e);
        if (e.key === "Enter" && !e.defaultPrevented) onOpen(deal.id);
      }}
      className={clsx(isDragging && "opacity-30")}
    >
      <Tile deal={deal} selected={selected} />
    </div>
  );
}

const PHONE_QUERY = "(max-width: 767.98px)";

/** True below the md breakpoint (phone layout). */
export const isPhone = () => typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;

function useIsPhone() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(PHONE_QUERY);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}

/** One deal card. `accent` colours its left edge and background (Won deals: blue outbound, pink inbound). */
export function Tile({ deal, dragging, selected, accent }: { deal: BoardTile; dragging?: boolean; selected?: boolean; accent?: { color: string; tint: string } }) {
  const days = daysSince(deal.stageEnteredAt);
  const contact = deal.contactFirst || deal.contactLast || deal.contactEmail
    ? fullName({ firstName: deal.contactFirst, lastName: deal.contactLast, email: deal.contactEmail })
    : null;
  const due = deal.nextTaskDue ? new Date(deal.nextTaskDue) : null;
  const overdue = due ? due.getTime() < Date.now() : false;
  return (
    <article
      className={clsx(
        "cursor-pointer rounded-md border bg-white p-3 shadow-xs hover:border-brand-500",
        selected ? "border-brand-500 ring-2 ring-brand-500" : "border-slate-200",
        dragging && "rotate-2 cursor-grabbing shadow-lg",
      )}
      style={accent ? { borderLeft: `5px solid ${accent.color}`, background: accent.tint } : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/deals/${deal.id}`} className="text-sm font-semibold text-slate-800 hover:text-brand-700 hover:underline">
          {deal.name}
        </Link>
        {deal.ownerName && (
          <span
            title={deal.ownerName}
            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-700"
          >
            {initials(deal.ownerName)}
          </span>
        )}
      </div>
      {contact && contact !== deal.name && <p className="mt-0.5 truncate text-xs text-slate-500">{contact}</p>}
      {revenueRange(deal.revenueMin, deal.revenueMax) && (
        <p className="mt-1 text-sm font-medium">{revenueRange(deal.revenueMin, deal.revenueMax)}</p>
      )}
      {(propertySummary(deal) || deal.address) && (
        <p className="mt-0.5 truncate text-xs text-slate-600" title={deal.address ?? undefined}>
          {[propertySummary(deal), deal.address].filter(Boolean).join(" · ")}
        </p>
      )}
      <dl className="mt-2 space-y-0.5 text-xs text-slate-500">
        <div className="flex justify-between">
          <dt>In stage</dt>
          <dd suppressHydrationWarning className={clsx(days > 14 && "font-medium text-amber-600")}>{days === 0 ? "today" : `${days}d`}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Created</dt>
          <dd suppressHydrationWarning>{relative(deal.createdAt)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Last contact</dt>
          <dd suppressHydrationWarning>{relative(deal.lastContacted)}</dd>
        </div>
        {due && (
          <div className="flex justify-between">
            <dt>Next task</dt>
            <dd suppressHydrationWarning className={clsx(overdue && "font-medium text-red-600")}>{relative(due)}</dd>
          </div>
        )}
      </dl>
    </article>
  );
}
