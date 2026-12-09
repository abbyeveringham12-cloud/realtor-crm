import { asc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db, schema } from "@/db";
import { upsertLead } from "@/lib/leads";

/**
 * Lead intake for Zapier, Tidio, website forms, etc.
 * POST JSON with header `x-intake-secret: $INTAKE_SECRET` (or `?secret=` for tools that can't set headers).
 * Upserts the contact by email, then phone. Optionally opens a deal in the first pipeline stage.
 */
const body = z.object({
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  source: z.string().optional(),
  /** One of the Lead source options, e.g. "Website". Defaults to the first one in brand.config.ts for new contacts. */
  leadSource: z.string().optional(),
  city: z.string().optional(),
  message: z.string().optional(),
  propertyType: z.string().optional(),
  rentalInterest: z.string().optional(),
  currentlyRenting: z.string().optional(),
  bedrooms: z.union([z.string(), z.number()]).optional(),
  createDeal: z.union([z.boolean(), z.string()]).optional(),
});

export async function POST(req: Request) {
  const secret = process.env.INTAKE_SECRET;
  const given = req.headers.get("x-intake-secret") ?? new URL(req.url).searchParams.get("secret");
  if (!secret || given !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid body", issues: parsed.error.issues }, { status: 400 });
  const b = parsed.data;

  let firstName = b.firstName?.trim() || null;
  let lastName = b.lastName?.trim() || null;
  if (!firstName && !lastName && b.name) {
    const [f, ...rest] = b.name.trim().split(/\s+/);
    firstName = f || null;
    lastName = rest.join(" ") || null;
  }
  if (!b.email?.trim() && !b.phone?.trim() && !firstName) return NextResponse.json({ error: "need a name, email or phone" }, { status: 400 });
  const message = b.message?.trim() || null;

  const result = await db.transaction(async (tx) => {
    const { contactId, created, name } = await upsertLead(tx, {
      ...b,
      firstName,
      lastName,
      source: b.source ?? "Intake",
      bedrooms: b.bedrooms !== undefined ? String(b.bedrooms) : null,
    });

    if (message) {
      await tx.insert(schema.activities).values({ type: "note", contactId, subject: `New inquiry${b.source ? ` via ${b.source}` : ""}`, body: message });
    }

    let dealId: string | null = null;
    if (b.createDeal === true || b.createDeal === "true") {
      const [first] = await tx.select().from(schema.stages).orderBy(asc(schema.stages.position)).limit(1);
      if (first) {
        const now = new Date();
        const [d] = await tx
          .insert(schema.deals)
          .values({ name, contactId, stageId: first.id, stageEnteredAt: now, sortOrder: -now.getTime() / 1000 })
          .returning();
        await tx.insert(schema.stageHistory).values({ dealId: d!.id, stageId: first.id, enteredAt: now });
        dealId = d!.id;
      }
    }
    return { contactId, created, dealId };
  });

  return NextResponse.json(result, { status: result.created ? 201 : 200 });
}
