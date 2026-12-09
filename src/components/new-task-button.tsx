"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { RecordContext } from "./record-context";
import { TaskPanel } from "./task-panel";

/** "Create task" on the Tasks page: a general task, or one linked to a contact (and their deal). */
export function NewTaskButton({ ctx }: { ctx: RecordContext }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-primary">
        Create task
      </button>
      {open && (
        <TaskPanel
          ctx={ctx}
          pickContact
          onClose={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
