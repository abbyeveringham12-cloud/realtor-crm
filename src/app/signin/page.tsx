import { BrandMark } from "@/components/brand-mark";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";

export default async function SignIn({ searchParams }: { searchParams: Promise<{ error?: string; callbackUrl?: string }> }) {
  const { error, callbackUrl } = await searchParams;
  // An AI app connecting (Settings > AI assistants) sends people here first; take them back to its approval page.
  const oauthReturn = oauthPath(callbackUrl);
  return (
    <div className="flex min-h-screen items-center justify-center">
      <div className="card w-full max-w-sm p-8 text-center">
        <h1 className="text-xl font-semibold">
          <BrandMark imgClass="size-12" textClass="text-brand-navy" />
        </h1>
        <p className="mt-2 text-sm text-slate-500">Sign in with your work Google account, or your email and CRM password.</p>
        {error && (
          <p className="mt-4 rounded bg-red-50 p-2 text-sm text-red-700">
            {error === "password" ? "That email and password don't match. Try again or reset your password." : "That account isn't allowed to sign in."}
          </p>
        )}
        <form
          className="mt-6"
          action={async () => {
            "use server";
            if (oauthReturn) return signIn("google", { redirectTo: oauthReturn });
            await signIn("google", { redirectTo: "/" });
          }}
        >
          <button className="btn-primary w-full">Continue with Google</button>
        </form>
        <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
          <span className="h-px flex-1 bg-slate-200" />
          or
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        <form
          className="space-y-3 text-left"
          action={async (form: FormData) => {
            "use server";
            const back = oauthReturn ? `&callbackUrl=${encodeURIComponent(callbackUrl!)}` : "";
            try {
              await signIn("password", { email: form.get("email"), password: form.get("password"), redirectTo: oauthReturn ?? "/" });
            } catch (e) {
              if (e instanceof AuthError) {
                redirect(`/signin?error=${e.type === "CredentialsSignin" ? "password" : "AccessDenied"}${back}`);
              }
              throw e;
            }
          }}
        >
          <div>
            <label className="label" htmlFor="si-email">Email</label>
            <input id="si-email" name="email" type="email" autoComplete="email" required className="input" />
          </div>
          <div>
            <label className="label" htmlFor="si-password">Password</label>
            <input id="si-password" name="password" type="password" autoComplete="current-password" required className="input" />
          </div>
          <button className="btn-secondary w-full">Sign in with email</button>
          <p className="text-center text-sm">
            <a href="/reset" className="text-brand-700 hover:underline">Forgot or never set a password?</a>
          </p>
        </form>
      </div>
    </div>
  );
}

/** The path and query of an /oauth/authorize link, or null for anything else (no open redirects). */
function oauthPath(raw: string | undefined) {
  if (!raw) return null;
  try {
    const u = new URL(raw, "http://x");
    return u.pathname === "/oauth/authorize" ? `${u.pathname}${u.search}` : null;
  } catch {
    return null;
  }
}
