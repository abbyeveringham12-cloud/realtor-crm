"use client";

import { useState } from "react";
import { createDeal } from "@/lib/actions";
import { DealFields } from "./deal-form";
import { FloatingPanel } from "./floating-panel";
import type { RecordContext } from "./record-context";

export type DealPanelData = { stages: { id: string; label: string; pipeline?: string }[] };

/** "+ Deal" on a contact: the full create-deal form in a pop-up, with this contact filled in. Saving opens the new deal. */
export function DealPanel({ ctx, data, onClose }: { ctx: RecordContext; data: DealPanelData; onClose: () => void }) {
  const contact = ctx.contact;
  const [saving, setSaving] = useState(false);
  return (
    <FloatingPanel
      title="Create deal"
      onClose={onClose}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button form="deal-panel-form" className="btn-primary" disabled={saving}>
            {saving ? "Saving…" : "Save deal"}
          </button>
        </div>
      }
    >
      <form id="deal-panel-form" action={createDeal} onSubmit={() => setSaving(true)} className="p-4">
        <DealFields
          stages={data.stages}
          users={ctx.users}
          contacts={contact ? [{ id: contact.id, label: contact.name }] : []}
          defaultContactId={contact?.id}
          defaultName={contact?.name}
        />
      </form>
    </FloatingPanel>
  );
}
