import type { Metadata } from "next";
import { login } from "../actions";
import { Flash, type FlashParams } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";

export const metadata: Metadata = { title: "Organizer sign in", robots: { index: false } };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; ok?: string; error?: string }>;
}) {
  const sp = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-3">
        <span aria-hidden className="flex size-11 items-center justify-center rounded-lg bg-navy text-lg font-black text-gold">
          O
        </span>
        <div>
          <h1 className="text-2xl font-bold leading-tight">Organizer sign in</h1>
          <p className="hint">Use the shared organizer password.</p>
        </div>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      <form action={login} className="card flex flex-col gap-4">
        <input type="hidden" name="next" value={sp.next ?? "/admin"} />
        <div className="field">
          <label htmlFor="name">Your name</label>
          <input id="name" name="name" autoComplete="nickname" required maxLength={40} />
          <span className="hint">Shown in the score edit log.</span>
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <SubmitButton pendingText="Signing in…">Sign in</SubmitButton>
      </form>
    </main>
  );
}
