import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { GMAIL_SCOPES, gmailRedirectUri } from "@/lib/gmail";
import { currentUser } from "@/lib/session";

/** Start Google consent for sending mail from the signed-in user's Gmail. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL("/signin", req.url));
  const state = randomBytes(16).toString("hex");
  const back = new URL(req.url).searchParams.get("back") ?? "/settings";
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: process.env.AUTH_GOOGLE_ID!,
    redirect_uri: gmailRedirectUri(req.url),
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    login_hint: user.gmailAddress ?? user.email,
    state,
  }).toString();
  const res = NextResponse.redirect(url);
  const cookie = { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/gmail", maxAge: 600 };
  res.cookies.set("gmail_oauth_state", state, cookie);
  res.cookies.set("gmail_oauth_back", back.startsWith("/") && !back.startsWith("//") ? back : "/settings", cookie);
  return res;
}
