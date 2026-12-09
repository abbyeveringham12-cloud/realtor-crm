import { eq, sql } from "drizzle-orm";
import { auth, authDisabled } from "@/auth";
import { isAdminEmail } from "@/auth.config";
import { db, schema } from "@/db";

/**
 * The signed-in CRM user. Admins (ALLOWED_EMAILS) get a user row on first sign-in; everyone else
 * needs one made by an invite in Settings > Team. Removing someone's row cuts off their access,
 * even if their browser is still signed in.
 */
export async function currentUser() {
  if (authDisabled) {
    const first = await db.query.users.findFirst({ orderBy: (u, { asc }) => asc(u.createdAt) });
    return first ?? null;
  }
  const session = await auth();
  const email = session?.user?.email?.toLowerCase();
  if (!email) return null;
  const existing = await db.query.users.findFirst({ where: sql`lower(${schema.users.email}) = ${email}` });
  if (existing) {
    // First visit: note it, and if they were invited without a name, use their Google name.
    if (!existing.joinedAt) {
      const name = existing.name === existing.email && session?.user?.name ? session.user.name : existing.name;
      const joinedAt = new Date();
      await db.update(schema.users).set({ name, joinedAt, updatedAt: joinedAt }).where(eq(schema.users.id, existing.id));
      return { ...existing, name, joinedAt };
    }
    return existing;
  }
  if (!isAdminEmail(email)) return null;
  const [created] = await db
    .insert(schema.users)
    .values({ email, name: session?.user?.name ?? email, joinedAt: new Date() })
    .onConflictDoNothing()
    .returning();
  return created ?? (await db.query.users.findFirst({ where: eq(schema.users.email, email) })) ?? null;
}

/** Can this user invite and remove teammates? */
export const isAdmin = (u: { email: string } | null | undefined) => authDisabled ? true : isAdminEmail(u?.email);
