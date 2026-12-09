import { activeSequenceOptions, listEnrollments } from "@/lib/sequences";
import { EnrollButton, RecordEnrollments } from "./sequence-enrollments";

/** Sequences this contact (or this deal's contact) is in, with Pause/Resume/Remove and an Enroll button. Right column of record pages. */
export async function SequencesCard({ contactId, dealId }: { contactId: string | null; dealId?: string }) {
  if (!contactId) return null;
  const [rows, options] = await Promise.all([listEnrollments({ contactId }, 20), activeSequenceOptions()]);
  return (
    <div className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Sequences</h2>
        <EnrollButton contactId={contactId} dealId={dealId ?? null} options={options} />
      </div>
      <RecordEnrollments rows={rows} />
    </div>
  );
}
