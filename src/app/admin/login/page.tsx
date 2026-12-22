import type { Metadata } from "next";
import { login, setupOwner } from "../actions";
import { accountCount } from "@/db/accounts";
import { AppMark } from "@/components/AppMark";
import { APP_ICON, APP_NAME } from "@/lib/brand";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: `Sign in · ${APP_NAME}`, icons: { icon: APP_ICON }, robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; ok?: string; error?: string }> }) {
  const sp = await searchParams;
  // A brand-new site has no accounts: make the first (owner) account instead.
  const setup = (await accountCount()) === 0;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4 py-10">
      <div className="flex flex-col items-center gap-2">
        <AppMark className="size-12 rounded-xl text-xl shadow-sm" />
        <span className="text-lg font-bold">{APP_NAME}</span>
      </div>
      <Flash ok={sp.ok} error={sp.error} />
      {setup ? (
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Set up the owner account</CardTitle>
            <CardDescription>
              First time here: enter the setup password (the site’s <code>ADMIN_PASSWORD</code>) and choose your own username and password. After this, everyone signs in with
              their own account and the setup password isn’t used again.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={setupOwner}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="setupPassword">Setup password</FieldLabel>
                  <Input id="setupPassword" name="setupPassword" type="password" autoComplete="off" required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="username">Your username</FieldLabel>
                  <Input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required pattern="[A-Za-z0-9._\-]{3,40}" />
                  <FieldDescription>Letters, numbers, dots, dashes; 3–40 characters.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="name">Your name</FieldLabel>
                  <Input id="name" name="name" autoComplete="name" maxLength={60} />
                  <FieldDescription>Shown in the score edit log.</FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">New password</FieldLabel>
                  <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password2">New password again</FieldLabel>
                  <Input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} required />
                </Field>
                <SubmitButton size="lg" pendingText="Setting up…">
                  Create owner account
                </SubmitButton>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="text-center">
            <CardTitle className="text-xl">Sign in</CardTitle>
            <CardDescription>Admins and scorers sign in with their own account.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={login}>
              <input type="hidden" name="next" value={sp.next ?? "/admin"} />
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="username">Username</FieldLabel>
                  <Input id="username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
                </Field>
                <Field>
                  <FieldLabel htmlFor="password">Password</FieldLabel>
                  <Input id="password" name="password" type="password" autoComplete="current-password" required />
                  <FieldDescription>Forgot it? Ask an admin to set a new one.</FieldDescription>
                </Field>
                <SubmitButton size="lg" pendingText="Signing in…">
                  Sign in
                </SubmitButton>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      )}
    </main>
  );
}
