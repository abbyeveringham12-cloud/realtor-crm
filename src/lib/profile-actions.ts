"use server";

import { brand } from "@brand";
import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import { adminEmails } from "@/auth.config";
import { appBaseUrl } from "@/lib/email-send";
import { sendGmail } from "@/lib/gmail";
import { checkPassword, hashPassword, hashToken, newResetToken, passwordProblem } from "@/lib/password";
import { currentUser } from "@/lib/session";

type Result = { ok: true; message?: string } | { ok: false; error: string };

const fail = (error: string): Result => ({ ok: false, error });

/** Settings > Profile: name, phone, time zone and photo. */
export async function saveProfile(form: FormData): Promise<Result> {
  const me = await currentUser();
  if (!me) return fail("Not signed in");
  const name = String(form.get("name") ?? "").trim().slice(0, 100);
  if (!name) return fail("Enter your name.");
  const phone = String(form.get("phone") ?? "").trim().slice(0, 40) || null;
  const timeZone = String(form.get("timeZone") ?? "").trim();
  if (timeZone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
    } catch {
      return fail("Pick a time zone from the list.");
    }
  }
  // "" = keep, "remove" = clear, data: URL = new upload.
  const photoIn = String(form.get("photoData") ?? "");
  let photoData = me.photoData ?? null;
  if (photoIn === "remove") photoData = null;
  else if (photoIn) {
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photoIn) || photoIn.length > 400_000) return fail("That photo couldn't be used. Try a JPG or PNG.");
    photoData = photoIn;
  }
  await db
    .update(schema.users)
    .set({ name, phone, timeZone: timeZone || null, photoData, updatedAt: new Date() })
    .where(eq(schema.users.id, me.id));
  revalidatePath("/", "layout");
  return { ok: true, message: "Profile saved." };
}

/** Settings > Profile: set a password, or change it (needs the current one). */
export async function changePassword(form: FormData): Promise<Result> {
  const me = await currentUser();
  if (!me) return fail("Not signed in");
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  if (me.passwordHash && !(await checkPassword(current, me.passwordHash))) return fail("Your current password isn't right.");
  const problem = passwordProblem(next);
  if (problem) return fail(problem);
  if (next !== String(form.get("confirm") ?? "")) return fail("The two new passwords don't match.");
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(next), passwordResetHash: null, passwordResetExpires: null, updatedAt: new Date() })
    .where(eq(schema.users.id, me.id));
  revalidatePath("/settings");
  return { ok: true, message: me.passwordHash ? "Password changed." : "Password set. You can now sign in with your email and this password." };
}

/** Settings > Profile: turn email-and-password sign-in off again (Google still works). */
export async function removePassword(): Promise<Result> {
  const me = await currentUser();
  if (!me) return fail("Not signed in");
  await db.update(schema.users).set({ passwordHash: null, passwordResetHash: null, passwordResetExpires: null, updatedAt: new Date() }).where(eq(schema.users.id, me.id));
  revalidatePath("/settings");
  return { ok: true, message: "Password removed. Sign in with Google." };
}

/**
 * "Forgot password" on the sign-in page, and "Email me a reset link" in Settings. Always answers the same way,
 * so it can't be used to find out who has an account. The email goes out from an admin's connected Gmail.
 */
export async function requestPasswordReset(form: FormData): Promise<Result> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const done: Result = { ok: true, message: `If ${email || "that address"} has a CRM account, a reset link is on its way. It works for 1 hour.` };
  if (!email) return fail("Enter your email address.");
  const user = await db.query.users.findFirst({ where: sql`lower(${schema.users.email}) = ${email}` });
  if (!user) return done;
  // One email per 2 minutes per account.
  if (user.passwordResetExpires && user.passwordResetExpires.getTime() - 58 * 60_000 > Date.now()) return done;
  const sender = await resetSender(user);
  if (!sender) return fail("Reset emails can't be sent right now because no admin has Gmail connected. Ask an admin for help.");
  const { token, hash } = newResetToken();
  await db
    .update(schema.users)
    .set({ passwordResetHash: hash, passwordResetExpires: new Date(Date.now() + 60 * 60_000) })
    .where(eq(schema.users.id, user.id));
  const link = `${(await appBaseUrl()) ?? ""}/reset?token=${token}`;
  const first = user.name && user.name !== user.email ? user.name.split(/\s+/)[0] : "";
  const hi = first ? `Hi ${first},` : "Hi,";
  const what = user.passwordHash ? `reset your ${brand.appName} password` : `set a password for ${brand.appName}`;
  const text = `${hi}\n\nUse this link to ${what}. It works for 1 hour:\n${link}\n\nIf you didn't ask for this, you can ignore this email. Your password won't change.`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px"><p>${hi}</p><p>Use this button to ${what}. It works for 1 hour.</p><p><a href="${link}" style="display:inline-block;background:${brand.colors.primary};color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:bold">Choose a password</a></p><p style="color:#64748b">If you didn't ask for this, you can ignore this email. Your password won't change.</p></div>`;
  try {
    await sendGmail(sender, {
      from: sender.gmailAddress ?? sender.email,
      fromName: brand.appName,
      to: [user.email],
      subject: user.passwordHash ? `Reset your ${brand.appName} password` : `Set your ${brand.appName} password`,
      text,
      html,
    });
  } catch {
    return fail("The reset email didn't send. Try again in a minute.");
  }
  return done;
}

/** The /reset page: a valid link sets the new password. */
export async function resetPassword(form: FormData): Promise<Result> {
  const token = String(form.get("token") ?? "");
  const next = String(form.get("password") ?? "");
  const problem = passwordProblem(next);
  if (problem) return fail(problem);
  if (next !== String(form.get("confirm") ?? "")) return fail("The two passwords don't match.");
  const [user] = await db
    .select({ id: schema.users.id, email: schema.users.email })
    .from(schema.users)
    .where(and(eq(schema.users.passwordResetHash, hashToken(token)), gt(schema.users.passwordResetExpires, new Date())))
    .limit(1);
  if (!user) return fail("This link has expired or was already used. Ask for a new one.");
  await db
    .update(schema.users)
    .set({ passwordHash: await hashPassword(next), passwordResetHash: null, passwordResetExpires: null, updatedAt: new Date() })
    .where(eq(schema.users.id, user.id));
  return { ok: true, message: user.email };
}

/** Who sends reset emails: the person themselves if their Gmail is connected, otherwise an admin with Gmail connected. */
async function resetSender(user: typeof schema.users.$inferSelect) {
  if (user.gmailRefreshToken) return user;
  const admins = adminEmails();
  const withGmail = await db.query.users.findMany({ where: isNotNull(schema.users.gmailRefreshToken) });
  return withGmail.find((u) => admins.includes(u.email.toLowerCase())) ?? null;
}
