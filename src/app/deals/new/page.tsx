import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { DealFields } from "@/components/deal-form";
import { createDeal } from "@/lib/actions";
import { fullName } from "@/lib/format";
import { getStages, getUsers } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function NewDeal({ searchParams }: { searchParams: Promise<{ contactId?: string; stage?: string }> }) {
  const { contactId, stage } = await searchParams;
  const [stages, users, contacts] = await Promise.all([
    getStages(),
    getUsers(),
    db
      .select({ id: schema.contacts.id, firstName: schema.contacts.firstName, lastName: schema.contacts.lastName, email: schema.contacts.email })
      .from(schema.contacts)
      .orderBy(asc(schema.contacts.firstName)),
  ]);
  return (
    <div className="mx-auto max-w-lg p-6">
      <h1 className="mb-4 text-[22px] font-bold">Add deal</h1>
      <form action={createDeal} className="card space-y-4 p-5">
        <DealFields stages={stages} users={users} contacts={contacts.map((c) => ({ id: c.id, label: fullName(c) }))} defaultContactId={contactId} defaultStageId={stages.some((s) => s.id === stage) ? stage : undefined} />
        <button className="btn-primary w-full">Add deal</button>
      </form>
    </div>
  );
}
