import { eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { bookingLinksOf } from "@/lib/booking-settings";
import { encrypt } from "@/lib/crypto";
import { gmailRedirectUri } from "@/lib/gmail";
import { currentUser } from "@/lib/session";

export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/signin", req.url));
  const params = new URL(req.url).searchParams;
  const jar = await cookies();
  const back = jar.get("gmail_oauth_back")?.value ?? "/settings";
  const fail = (msg: string) => NextResponse.redirect(new URL(`/settings?gmail_error=${encodeURIComponent(msg)}`, req.url));

  if (params.get("error")) return fail(params.get("error")!);
  const code = params.get("code");
  if (!code || !params.get("state") || params.get("state") !== jar.get("gmail_oauth_state")?.value) {
    return fail("The sign-in link expired. Try Connect Gmail again.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.AUTH_GOOGLE_ID!,
      client_secret: process.env.AUTH_GOOGLE_SECRET!,
      redirect_uri: gmailRedirectUri(req.url),
      grant_type: "authorization_code",
    }),
  });
  const tok = (await res.json()) as { refresh_token?: string; id_token?: string; scope?: string; error_description?: string };
  if (!res.ok) return fail(tok.error_description ?? "Google refused the connection.");
  if (!tok.scope?.includes("gmail.send")) return fail("Sending permission wasn't granted. Tick the Gmail box on Google's screen.");
  if (!tok.refresh_token) return fail("Google didn't return a long-lived token. Try again.");

  // id_token came straight from Google over TLS, so reading its payload is enough here.
  let address = user.email;
  let picture: string | null = null;
  try {
    const payload = JSON.parse(Buffer.from(tok.id_token!.split(".")[1]!, "base64url").toString()) as { email?: string; picture?: string };
    if (payload.email) address = payload.email.toLowerCase();
    if (payload.picture?.startsWith("https://")) picture = payload.picture;
  } catch {}

  // Keep the booking page photo in step with the Google account photo.
  const booking = picture ? { ...bookingLinksOf(user)[0]!, photoUrl: picture } : user.booking;

  await db
    .update(schema.users)
    .set({ gmailRefreshToken: encrypt(tok.refresh_token), gmailAddress: address, googleScopes: tok.scope ?? null, booking, updatedAt: new Date() })
    .where(eq(schema.users.id, user.id));

  const out = NextResponse.redirect(new URL(back.includes("?") ? `${back}&gmail=connected` : `${back}?gmail=connected`, req.url));
  out.cookies.delete({ name: "gmail_oauth_state", path: "/api/gmail" });
  out.cookies.delete({ name: "gmail_oauth_back", path: "/api/gmail" });
  return out;
}
