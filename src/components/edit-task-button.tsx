"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RecordContext } from "./record-context";
import { TaskPanel } from "./task-panel";
import type { TimelineItem } from "./timeline";

/** "Edit" on a Tasks page row: change any detail, or link the task to a contact and deal. */
export function EditTaskButton({ task, ctx, contactName, dealName }: { task: TimelineItem; ctx: RecordContext; contactName: string | null; dealName: string | null }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary px-3 py-1 text-xs">
        Edit
      </button>
      {open && (
        <TaskPanel
          task={task}
          ctx={ctx}
          pickContact
          contactName={contactName}
          dealName={dealName}
          onClose={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
