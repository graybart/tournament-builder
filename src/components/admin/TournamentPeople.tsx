import { KeyRound, Power, Trash2, UserPlus } from "lucide-react";
import { addScorer, addTournamentAdmin, removeTournamentAdmin, updateScorer } from "@/app/admin/accountActions";
import { Section } from "@/components/admin/bits";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

interface Person {
  id: number;
  username: string;
  name: string;
  disabled: boolean;
  lastLoginAt: Date | null;
}

const lastSeen = (d: Date | null) => (d ? `Last signed in ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : "Hasn’t signed in yet");

/** New account fields: username, display name, starting password. */
function NewAccountFields({ prefix, passwordOptional }: { prefix: string; passwordOptional?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      <Field className="gap-1.5">
        <FieldLabel htmlFor={`${prefix}-username`}>Username</FieldLabel>
        <Input id={`${prefix}-username`} name="username" required autoComplete="off" autoCapitalize="none" spellCheck={false} pattern="[A-Za-z0-9._\-]{3,40}" />
      </Field>
      <Field className="gap-1.5">
        <FieldLabel htmlFor={`${prefix}-name`}>Name</FieldLabel>
        <Input id={`${prefix}-name`} name="name" autoComplete="off" maxLength={60} placeholder="Shown in the edit log" />
      </Field>
      <Field className="gap-1.5">
        <FieldLabel htmlFor={`${prefix}-password`}>Password</FieldLabel>
        <Input id={`${prefix}-password`} name="password" type="text" autoComplete="off" spellCheck={false} minLength={passwordOptional ? undefined : 8} required={!passwordOptional} />
      </Field>
    </div>
  );
}

/** Settings → People: this tournament's admins (site admins manage them) and its scorers. */
export function TournamentPeople({ tid, siteAdmin, admins, scorers }: { tid: number; siteAdmin: boolean; admins: Person[]; scorers: Person[] }) {
  return (
    <Section id="people" title="People" description="Site admins run every tournament. Add tournament admins who run only this one, and scorers who report its scores.">
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">Tournament admins</h3>
        {admins.length === 0 ? (
          <p className="text-sm text-muted-foreground">None. Site admins can run this tournament.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {admins.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{a.name}</span> <span className="text-sm text-muted-foreground">@{a.username}</span>
                  {a.disabled && (
                    <Badge variant="secondary" className="ml-2">
                      Off
                    </Badge>
                  )}
                  <span className="block text-xs text-muted-foreground">{lastSeen(a.lastLoginAt)}</span>
                </span>
                {siteAdmin && (
                  <form action={removeTournamentAdmin}>
                    <input type="hidden" name="tid" value={tid} />
                    <input type="hidden" name="id" value={a.id} />
                    <SubmitButton variant="ghost" size="sm" confirm={`Remove ${a.name} from this tournament? Their account stays; they just can’t run this tournament.`} confirmLabel="Remove">
                      Remove
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {siteAdmin ? (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="self-start">
                <UserPlus /> Add tournament admin
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <form action={addTournamentAdmin} className="mt-2 flex flex-col gap-3 rounded-lg border p-3">
                <input type="hidden" name="tid" value={tid} />
                <NewAccountFields prefix="ta" passwordOptional />
                <FieldDescription>Someone who already runs another tournament: just their username. Someone new: a username and a starting password (8+ characters) to give them.</FieldDescription>
                <SubmitButton size="sm" className="self-start">
                  Add tournament admin
                </SubmitButton>
              </form>
            </CollapsibleContent>
          </Collapsible>
        ) : (
          <p className="text-xs text-muted-foreground">Ask a site admin to add or remove tournament admins.</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">Scorers</h3>
        {scorers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No scorers yet.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {scorers.map((a) => (
              <li key={a.id} className="flex flex-col gap-2 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{a.name}</span> <span className="text-sm text-muted-foreground">@{a.username}</span>
                    {a.disabled && (
                      <Badge variant="secondary" className="ml-2">
                        Off
                      </Badge>
                    )}
                    <span className="block text-xs text-muted-foreground">{lastSeen(a.lastLoginAt)}</span>
                  </span>
                  <form action={updateScorer}>
                    <input type="hidden" name="tid" value={tid} />
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="op" value="toggle" />
                    <SubmitButton variant="ghost" size="sm">
                      <Power /> {a.disabled ? "Turn on" : "Turn off"}
                    </SubmitButton>
                  </form>
                  <form action={updateScorer}>
                    <input type="hidden" name="tid" value={tid} />
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="op" value="delete" />
                    <SubmitButton variant="ghost" size="sm" aria-label={`Delete ${a.name}`} confirm={`Delete scorer ${a.name}? Scores they reported stay.`} confirmLabel="Delete">
                      <Trash2 />
                    </SubmitButton>
                  </form>
                </div>
                <form action={updateScorer} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="tid" value={tid} />
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="op" value="password" />
                  <Input name="password" type="text" autoComplete="off" spellCheck={false} placeholder="New password" aria-label={`New password for ${a.name}`} minLength={8} required className="h-8 max-w-56" />
                  <SubmitButton variant="outline" size="sm">
                    <KeyRound /> Set password
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="outline" size="sm" className="self-start">
              <UserPlus /> Add scorer
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <form action={addScorer} className="mt-2 flex flex-col gap-3 rounded-lg border p-3">
              <input type="hidden" name="tid" value={tid} />
              <NewAccountFields prefix="sc" />
              <FieldDescription>Give them the username and password. They sign in at /admin/login (or the report page) and can only report this tournament’s scores.</FieldDescription>
              <SubmitButton size="sm" className="self-start">
                Add scorer
              </SubmitButton>
            </form>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </Section>
  );
}
