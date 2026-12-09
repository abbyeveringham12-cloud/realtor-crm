import { NextResponse } from "next/server";
import { checkPasscode, confidentialByToken, isExpired, sendPasscode, unlockCookieName, unlockCookieValue } from "@/lib/confidential";

/** Confidential email page: { action: "send" } texts a passcode, { action: "verify", code } unlocks it. */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await confidentialByToken(token);
  if (!row || isExpired(row)) return NextResponse.json({ error: "This message has expired." }, { status: 410 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; code?: string };
  try {
    if (body.action === "send") {
      await sendPasscode(row.id);
      return NextResponse.json({ ok: true });
    }
    if (body.action === "verify") {
      if (!(await checkPasscode(row.id, String(body.code ?? "")))) return NextResponse.json({ error: "That code isn't right, or it has expired. Ask for a new one." }, { status: 400 });
      const res = NextResponse.json({ ok: true });
      res.cookies.set(unlockCookieName(row.id), unlockCookieValue(row.id), { httpOnly: true, secure: true, sameSite: "lax", path: `/c/${token}`, maxAge: 12 * 3600 });
      return res;
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Something went wrong" }, { status: 400 });
  }
}
