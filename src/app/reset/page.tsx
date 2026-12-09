import { brand } from "@brand";
import { BrandMark } from "@/components/brand-mark";
import { NewPasswordForm, RequestResetForm } from "@/components/reset-forms";

export const metadata = { title: `Reset password · ${brand.appName}` };

/** Public: ask for a password reset link, or use one to choose a new password. */
export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-sm p-8">
        <h1 className="text-center text-xl font-semibold">
          <BrandMark imgClass="size-12" textClass="text-brand-navy" />
        </h1>
        <p className="mb-6 mt-2 text-center text-sm text-slate-500">
          {token ? "Choose a password for signing in with your email." : "We'll email you a link to set or reset your password."}
        </p>
        {token ? <NewPasswordForm token={token} /> : <RequestResetForm />}
        <p className="mt-6 text-center text-sm">
          <a href="/signin" className="text-brand-700 hover:underline">Back to sign in</a>
        </p>
      </div>
    </div>
  );
}
