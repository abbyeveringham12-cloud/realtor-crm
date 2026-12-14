import { ContactFields } from "@/components/contact-form";
import { createContact } from "@/lib/actions";
import { getContactOptions } from "@/lib/contact-options";

export const dynamic = "force-dynamic";

export default async function NewContact() {
  const lists = await getContactOptions();
  return (
    <div className="mx-auto max-w-lg p-6">
      <h1 className="mb-4 text-lg font-semibold">Create contact</h1>
      <form action={createContact} className="card space-y-4 p-5">
        <ContactFields leadSources={lists.leadSources.map((s) => s.value)} stages={lists.stages.map((s) => s.value)} />
        <button className="btn-primary w-full">Create contact</button>
      </form>
    </div>
  );
}
