"use client";

import { useRef, useState } from "react";
import { RichText, type EditorApi } from "@/components/rich-text";
import { importAgreementFile } from "@/lib/agreement-actions";

/** Template name, Save, and the agreement text: paste it in or upload a Word / PDF file. */
export function AgreementTemplateEditor({ id, name, body }: { id: string | null; name: string; body: string }) {
  const editor = useRef<EditorApi>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    const current = editor.current?.getHtml().replace(/<[^>]+>/g, "").trim();
    if (current && !confirm(`Replace the text below with ${file.name}?`)) return;
    setBusy(true);
    setNote(null);
    const fd = new FormData();
    fd.set("file", file);
    const res = await importAgreementFile(fd).catch(() => ({ ok: false as const, error: "Upload failed. The file may be too large (5 MB max)." }));
    setBusy(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!res.ok) return setNote({ ok: false, text: res.error });
    editor.current?.setHtml(res.html);
    if (nameRef.current && !nameRef.current.value.trim()) nameRef.current.value = res.name;
    const blanks = (res.html.match(/_{5,}/g) ?? []).length;
    setNote({
      ok: true,
      text: `Imported ${file.name}. Check it over${blanks ? `, swap the ${blanks} blank line${blanks === 1 ? "" : "s"} (____) for fields like {client_names}` : ""}, then click Save.`,
    });
  };

  return (
    <>
      <input type="hidden" name="id" value={id ?? ""} />
      <div className="flex flex-wrap items-center gap-2">
        <input ref={nameRef} name="name" defaultValue={name} placeholder="Template name" required className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold" />
        <input ref={fileRef} type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        <button type="button" onClick={() => fileRef.current?.click()} disabled={busy} className="btn-secondary rounded-full px-4 disabled:opacity-60">
          {busy ? "Reading…" : "Upload Word or PDF"}
        </button>
        <button className="btn-primary rounded-full px-5">Save</button>
      </div>
      {note && <p className={`rounded-xl p-3 text-sm ${note.ok ? "bg-sky-50 text-sky-900" : "bg-rose-50 text-rose-700"}`}>{note.text}</p>}
      <div className="card p-6 sm:px-12 sm:py-10">
        <RichText name="body" initialHtml={body} minHeight={600} className="agreement-doc" placeholder="Paste or write the agreement here, or upload a Word or PDF file…" editorRef={editor} />
      </div>
    </>
  );
}
