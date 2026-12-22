import type { Metadata } from "next";
import { KeyRound, Trash2, UserPlus } from "lucide-react";
import { createAccount, deleteAccount, resetAccountPassword, updateAccount } from "@/app/admin/accountActions";
import { ROLE_LABEL, listAdminAccounts, type Role } from "@/db/accounts";
import { listTournaments } from "@/db/queries";
import { requireSiteAdmin } from "@/lib/session";
import { Flash, type FlashParams } from "@/components/Flash";
import { Section } from "@/components/admin/bits";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

export const metadata: Metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

const ROLE_HELP: Record<Exclude<Role, "scorer">, string> = {
  owner: "Everything, including adding and removing owners and site admins.",
  admin: "Runs every tournament and can add tournament admins.",
  event_admin: "Runs only the tournaments checked below.",
};

function TournamentChecks({ id, tournaments, checked }: { id: string; tournaments: { id: number; name: string }[]; checked: Set<number> }) {
  if (!tournaments.length) return <p className="text-sm text-muted-foreground">No tournaments yet.</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">Tournaments they run</span>
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {tournaments.map((t) => (
          <Label key={t.id} htmlFor={`${id}-t${t.id}`} className="flex min-h-9 items-center gap-2 rounded-md border px-2.5 font-normal">
            <Checkbox id={`${id}-t${t.id}`} name="tournaments" value={String(t.id)} defaultChecked={checked.has(t.id)} />
            {t.name}
          </Label>
        ))}
      </div>
      <FieldDescription>Only used for tournament admins.</FieldDescription>
    </div>
  );
}

export default async function AccountsPage({ searchParams }: { searchParams: FlashParams }) {
  const [me, sp] = await Promise.all([requireSiteAdmin(), searchParams]);
  const [list, all] = await Promise.all([listAdminAccounts(), listTournaments()]);
  const tournaments = all.map((t) => ({ id: t.id, name: t.name }));
  const owner = me.account.role === "owner";
  const roles: Exclude<Role, "scorer">[] = owner ? ["owner", "admin", "event_admin"] : ["event_admin"];
  const mayEdit = (r: Role) => owner || r === "event_admin";

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Accounts</h1>
        <p className="text-sm text-muted-foreground">
          Who can sign in to run tournaments. Scorers are added per tournament, under its Settings → People.
          {!owner && " Only an owner can change owners and site admins."}
        </p>
      </div>
      <Flash ok={sp.ok} error={sp.error} />

      <ul className="flex flex-col gap-3">
        {list.map((a) => {
          const editable = mayEdit(a.role);
          const self = a.id === me.account.id;
          return (
            <li key={a.id}>
              <Section
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {a.name}
                    <span className="text-sm font-normal text-muted-foreground">@{a.username}</span>
                    <Badge variant={a.role === "owner" ? "default" : "outline"}>{ROLE_LABEL[a.role]}</Badge>
                    {a.disabled && <Badge variant="secondary">Off</Badge>}
                    {self && <Badge variant="secondary">You</Badge>}
                  </span>
                }
                description={
                  <>
                    {a.role === "event_admin" ? (a.tournaments.length ? `Runs ${a.tournaments.map((t) => t.name).join(", ")}. ` : "Not added to a tournament yet. ") : ""}
                    {a.lastLoginAt ? `Last signed in ${a.lastLoginAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}.` : "Hasn’t signed in yet."}
                  </>
                }
              >
                {editable ? (
                  <>
                    <form action={updateAccount} className="flex flex-col gap-3">
                      <input type="hidden" name="id" value={a.id} />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field className="gap-1.5">
                          <FieldLabel htmlFor={`n${a.id}`}>Name</FieldLabel>
                          <Input id={`n${a.id}`} name="name" defaultValue={a.name} maxLength={60} />
                        </Field>
                        <Field className="gap-1.5">
                          <FieldLabel htmlFor={`r${a.id}`}>Role</FieldLabel>
                          <NativeSelect id={`r${a.id}`} name="role" defaultValue={a.role} disabled={self}>
                            {roles.map((r) => (
                              <NativeSelectOption key={r} value={r}>
                                {ROLE_LABEL[r]}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        </Field>
                      </div>
                      <TournamentChecks id={`a${a.id}`} tournaments={tournaments} checked={new Set(a.tournaments.map((t) => t.id))} />
                      {!self && (
                        <Label htmlFor={`d${a.id}`} className="flex items-center gap-2 font-normal">
                          <Checkbox id={`d${a.id}`} name="disabled" defaultChecked={a.disabled} /> Turn off this account (signs them out)
                        </Label>
                      )}
                      <SubmitButton size="sm" className="self-start">
                        Save
                      </SubmitButton>
                    </form>
                    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                      <form action={resetAccountPassword} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={a.id} />
                        <Input name="password" type="text" autoComplete="off" spellCheck={false} placeholder="New password" aria-label={`New password for ${a.name}`} minLength={8} required className="h-8 max-w-56" />
                        <SubmitButton variant="outline" size="sm">
                          <KeyRound /> Set password
                        </SubmitButton>
                      </form>
                      {!self && (
                        <form action={deleteAccount} className="ml-auto">
                          <input type="hidden" name="id" value={a.id} />
                          <SubmitButton variant="ghost" size="sm" confirm={`Delete ${a.name}’s account? Their past edits stay in the logs.`} confirmLabel="Delete account">
                            <Trash2 /> Delete
                          </SubmitButton>
                        </form>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Only an owner can change this account.</p>
                )}
              </Section>
            </li>
          );
        })}
      </ul>

      <Section title={<span className="flex items-center gap-2"><UserPlus className="size-5" /> Add an account</span>} description="Give them their username and starting password; they can change the password under My account.">
        <form action={createAccount} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-username">Username</FieldLabel>
              <Input id="new-username" name="username" required autoComplete="off" autoCapitalize="none" spellCheck={false} pattern="[A-Za-z0-9._\-]{3,40}" />
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-name">Name</FieldLabel>
              <Input id="new-name" name="name" maxLength={60} autoComplete="off" />
            </Field>
            <Field className="gap-1.5">
              <FieldLabel htmlFor="new-password">Starting password</FieldLabel>
              <Input id="new-password" name="password" type="text" autoComplete="off" spellCheck={false} minLength={8} required />
            </Field>
          </div>
          <Field className="gap-1.5">
            <FieldLabel htmlFor="new-role">Role</FieldLabel>
            <NativeSelect id="new-role" name="role" defaultValue="event_admin">
              {roles.map((r) => (
                <NativeSelectOption key={r} value={r}>
                  {ROLE_LABEL[r]}: {ROLE_HELP[r]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <TournamentChecks id="new" tournaments={tournaments} checked={new Set()} />
          <SubmitButton className="self-start">Add account</SubmitButton>
        </form>
      </Section>
    </div>
  );
}
