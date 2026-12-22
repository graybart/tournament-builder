import type { Metadata } from "next";
import { updateMyAccount } from "@/app/admin/accountActions";
import { ROLE_LABEL } from "@/db/accounts";
import { requireAdmin } from "@/lib/session";
import { Flash, type FlashParams } from "@/components/Flash";
import { Section } from "@/components/admin/bits";
import { SubmitButton } from "@/components/SubmitButton";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export const metadata: Metadata = { title: "My account" };
export const dynamic = "force-dynamic";

export default async function MyAccountPage({ searchParams }: { searchParams: FlashParams }) {
  const [me, sp] = await Promise.all([requireAdmin(), searchParams]);
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-4">
      <h1 className="text-2xl font-bold tracking-tight">My account</h1>
      <Flash ok={sp.ok} error={sp.error} />
      <Section title={`@${me.account.username}`} description={ROLE_LABEL[me.account.role]}>
        <form action={updateMyAccount}>
          <input type="hidden" name="back" value="/admin/me" />
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="name">Name</FieldLabel>
              <Input id="name" name="name" defaultValue={me.account.name} maxLength={60} autoComplete="name" />
              <FieldDescription>Shown in the score edit log.</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="current">Current password</FieldLabel>
              <Input id="current" name="current" type="password" autoComplete="current-password" />
              <FieldDescription>Only needed to change your password.</FieldDescription>
            </Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="password">New password</FieldLabel>
                <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} />
              </Field>
              <Field>
                <FieldLabel htmlFor="password2">New password again</FieldLabel>
                <Input id="password2" name="password2" type="password" autoComplete="new-password" minLength={8} />
              </Field>
            </div>
            <SubmitButton className="self-start">Save</SubmitButton>
          </FieldGroup>
        </form>
      </Section>
    </div>
  );
}
