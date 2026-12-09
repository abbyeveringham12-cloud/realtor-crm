"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { importGmailSignature } from "@/lib/actions";

export function ImportSignatureButton() {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await importGmailSignature();
            setMsg(res.ok ? { ok: true, text: "Imported your Gmail signature." } : { ok: false, text: res.error });
            if (res.ok) router.refresh();
          })
        }
        className="btn-secondary"
      >
        {pending ? "Importing…" : "Import from Gmail"}
      </button>
      {msg && <span className={msg.ok ? "text-sm text-brand-700" : "text-sm text-red-600"}>{msg.text}</span>}
    </div>
  );
}
