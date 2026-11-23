import type { Metadata } from "next";
import { login } from "../actions";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "Organizer sign in", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4 py-10">
      <div className="flex justify-center">
        <span aria-hidden className="flex size-12 items-center justify-center rounded-xl bg-header text-xl font-black text-gold shadow-sm">
          O
        </span>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">Organizer sign in</CardTitle>
          <CardDescription>Use the shared organizer password.</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={login}>
            <input type="hidden" name="next" value={sp.next ?? "/admin"} />
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="name">Your name</FieldLabel>
                <Input id="name" name="name" autoComplete="nickname" required maxLength={40} />
                <FieldDescription>Shown in the score edit log.</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="password">Password</FieldLabel>
                <Input id="password" name="password" type="password" autoComplete="current-password" required />
              </Field>
              <SubmitButton size="lg" pendingText="Signing in…">
                Sign in
              </SubmitButton>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
