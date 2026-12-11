"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { type BoardTile, Tile, isPhone } from "./board";
import { DealSidePanel, type DealSidePanelData } from "./deal-side-panel";
import { DEAL_TYPE_COLORS } from "@/lib/goals";

const ACCENTS = {
  outbound: { color: DEAL_TYPE_COLORS.outbound, tint: "#eff6ff" },
  inbound: { color: DEAL_TYPE_COLORS.inbound, tint: "#fdf2f8" },
} as const;

/**
 * Won deals as a grid of tiles, coloured by deal type (blue outbound, pink inbound). Clicking a tile
 * opens the side panel (?deal=), or the deal page on phones; clicking the name goes to the deal page.
 */
export function WonGrid({ deals, panel }: { deals: BoardTile[]; panel?: DealSidePanelData | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const urlDeal = searchParams.get("deal");
  const [openId, setOpenId] = useState<string | null>(urlDeal);
  const [prevUrlDeal, setPrevUrlDeal] = useState(urlDeal);
  if (urlDeal !== prevUrlDeal) {
    setPrevUrlDeal(urlDeal);
    setOpenId(urlDeal);
  }
  const go = useCallback(
    (dealId: string | null) => {
      if (dealId && isPhone()) return router.push(`/deals/${dealId}`);
      setOpenId(dealId);
      const p = new URLSearchParams(searchParams.toString());
      if (dealId) p.set("deal", dealId);
      else p.delete("deal");
      router.push(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
        {deals.map((d) => (
          <div
            key={d.id}
            role="button"
            tabIndex={0}
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("a")) return;
              go(d.id);
            }}
            onKeyDown={(e) => e.key === "Enter" && go(d.id)}
          >
            <Tile deal={d} selected={d.id === openId} accent={d.dealType === "outbound" || d.dealType === "inbound" ? ACCENTS[d.dealType] : undefined} />
          </div>
        ))}
      </div>
      {deals.length === 0 && <p className="py-12 text-center text-sm text-slate-400">No won deals match these filters.</p>}
      {openId && <DealSidePanel data={panel?.deal.id === openId ? panel : null} loadingName={deals.find((d) => d.id === openId)?.name} onClose={() => go(null)} />}
    </>
  );
}
