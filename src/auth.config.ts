import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";

/**
 * The part of the sign-in setup that middleware uses. It can't touch the database (middleware runs on
 * the edge), so the check of who may sign in lives in src/auth.ts.
 */
export const authDisabled = process.env.AUTH_DISABLED === "true";

/** Admins: the people in ALLOWED_EMAILS. They can always sign in, and they can invite and remove teammates. */
export const adminEmails = () =>
  (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

export const isAdminEmail = (email: string | null | undefined) => !!email && adminEmails().includes(email.toLowerCase());

export const authConfig = {
  providers: [Google],
  trustHost: true,
  pages: { signIn: "/signin" },
  callbacks: {
    authorized({ auth }) {
      return authDisabled || !!auth?.user;
    },
  },
} satisfies NextAuthConfig;
