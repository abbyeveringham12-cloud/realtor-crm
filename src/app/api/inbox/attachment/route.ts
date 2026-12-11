import { getAttachment } from "@/lib/gmail-inbox";
import { currentUser } from "@/lib/session";

/** An email attachment (or a picture inside an email) from the signed-in user's Gmail. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Not signed in", { status: 401 });
  const u = new URL(req.url).searchParams;
  const m = u.get("m") ?? "";
  const a = u.get("a") ?? "";
  if (!/^[A-Za-z0-9]+$/.test(m) || !a) return new Response("Bad request", { status: 400 });
  try {
    const data = await getAttachment(user, m, a);
    const name = (u.get("n") || "attachment").replace(/["\r\n]/g, "");
    const type = u.get("t") || "application/octet-stream";
    // Pictures and PDFs open in the browser; everything else downloads. Never serve HTML/SVG inline.
    const inline = /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/i.test(type);
    return new Response(new Uint8Array(data), {
      headers: {
        "content-type": inline ? type : "application/octet-stream",
        "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Couldn't load the attachment", { status: 502 });
  }
}
