"use client";

import { useTransition } from "react";
import { toggleTask } from "@/lib/actions";

export function TaskCheckbox({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <input
      type="checkbox"
      aria-label="Complete task"
      disabled={pending}
      onChange={() => start(() => toggleTask(id))}
      className="size-4 accent-brand-600"
    />
  );
}
