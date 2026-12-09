import { brand } from "@brand";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { appLabel, CODE_TTL_SECONDS, randomToken, sha256 } from "@/lib/oauth";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

type Params = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  scope?: string;
  resource?: string;
};

function back(redirectUri: string, params: Record<string, string | undefined>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

/** Checks the request; returns the app and redirect URI, or an error to show (never redirect to an unchecked URI). */
async function check(p: Params) {
  if (!p.client_id) return { error: "This link is missing the app's id." } as const;
  const client = await db.query.oauthClients.findFirst({ where: eq(schema.oauthClients.id, p.client_id) });
  if (!client) return { error: "This app isn't registered with the CRM. Try connecting again from the app." } as const;
  const redirectUri = p.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { error: "The app's return address doesn't match what it registered." } as const;
  if (p.response_type !== "code") return { client, redirectUri, redirectError: "unsupported_response_type" } as const;
  if (!p.code_challenge || p.code_challenge_method !== "S256") return { client, redirectUri, redirectError: "invalid_request" } as const;
  return { client, redirectUri } as const;
}

/** "Allow <app> to use the CRM?" — the page an AI app opens when someone connects it. */
export default async function Authorize({ searchParams }: { searchParams: Promise<Params> }) {
  const p = await searchParams;
  const me = await currentUser();
  if (!me) return null; // the layout shows "no access" for signed-in people who aren't on the team
  const c = await check(p);
  if ("error" in c) {
    return (
      <div className="mx-auto mt-16 max-w-md p-4">
        <div className="card p-6 text-sm text-slate-700">{c.error}</div>
      </div>
    );
  }
  if (c.redirectError) redirect(back(c.redirectUri, { error: c.redirectError, state: p.state }));
  const app = appLabel(c.client);

  async function decide(form: FormData) {
    "use server";
    const params = JSON.parse(String(form.get("params") ?? "{}")) as Params;
    const user = await currentUser();
    const v = await check(params);
    if ("error" in v || v.redirectError || !user) throw new Error("This sign-in request is no longer valid");
    if (form.get("decision") !== "allow") redirect(back(v.redirectUri, { error: "access_denied", state: params.state }));
    const code = randomToken("ncrm_code");
    await db.insert(schema.oauthCodes).values({
      codeHash: sha256(code),
      clientId: v.client.id,
      userId: user.id,
      redirectUri: v.redirectUri,
      codeChallenge: params.code_challenge!,
      expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000),
    });
    redirect(back(v.redirectUri, { code, state: params.state }));
  }

  return (
    <div className="mx-auto mt-16 max-w-md p-4">
      <div className="card space-y-4 p-6">
        <h1 className="text-lg font-semibold">Connect {app} to {brand.appName}?</h1>
        <p className="text-sm text-slate-600">
          {app} will be able to look up contacts, deals and tasks, and add or change them for you, as <b>{me.email}</b>. Everything it does shows up
          in the CRM under your name.
        </p>
        <p className="text-sm text-slate-600">You can disconnect it any time in Settings, under AI assistants.</p>
        <p className="text-xs text-slate-400">Returns to {new URL(c.redirectUri).host}</p>
        <form action={decide} className="flex gap-3">
          <input type="hidden" name="params" value={JSON.stringify(p)} />
          <button name="decision" value="allow" className="btn-primary flex-1 rounded-full py-2">
            Allow
          </button>
          <button name="decision" value="deny" className="flex-1 rounded-full border border-slate-300 py-2 text-sm">
            Cancel
          </button>
        </form>
      </div>
    </div>
  );
}
