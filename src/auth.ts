import { sql } from "drizzle-orm";
import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig, isAdminEmail } from "@/auth.config";
import { db, schema } from "@/db";
import { checkPassword } from "@/lib/password";

export { authDisabled } from "@/auth.config";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    ...authConfig.providers,
    // Email and password, for people who set one in Settings > Profile (or from a reset link).
    Credentials({
      id: "password",
      credentials: { email: {}, password: {} },
      async authorize(c) {
        const email = String(c?.email ?? "").trim().toLowerCase();
        const password = String(c?.password ?? "");
        if (!email || !password) return null;
        const [u] = await db
          .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name, hash: schema.users.passwordHash })
          .from(schema.users)
          .where(sql`lower(${schema.users.email}) = ${email}`)
          .limit(1);
        if (!(await checkPassword(password, u?.hash))) return null;
        return { id: u!.id, email: u!.email.toLowerCase(), name: u!.name };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    /** Admins (ALLOWED_EMAILS) and anyone an admin invited in Settings > Team. */
    async signIn({ user }) {
      const email = user.email?.toLowerCase();
      if (!email) return false;
      // Keep their Google picture for avatars (used when no photo was uploaded in Settings > Profile).
      if (user.image?.startsWith("https://")) {
        await db
          .update(schema.users)
          .set({ googlePhotoUrl: user.image })
          .where(sql`lower(${schema.users.email}) = ${email}`)
          .catch(() => {});
      }
      if (isAdminEmail(email)) return true;
      const [invited] = await db.select({ id: schema.users.id }).from(schema.users).where(sql`lower(${schema.users.email}) = ${email}`).limit(1);
      return !!invited;
    },
  },
});
