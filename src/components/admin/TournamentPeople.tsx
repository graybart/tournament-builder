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
export function TournamentPeople({ tid, siteAdmin, admins, scorers, hubs }: { tid: number; siteAdmin: boolean; admins: Person[]; scorers: Person[]; hubs: Person[] }) {
  return (
    <Section id="people" title="People" description="Tournament admins run only this tournament. Scorers report its scores. Hub accounts only run the scoreboard hub.">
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
                <FieldDescription>For an existing tournament admin, just the username. For someone new, a username and starting password.</FieldDescription>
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

      <MemberList tid={tid} role="scorer" title="Scorers" people={scorers} empty="No scorers yet." help="Scorers can only report this tournament’s scores." />
      <MemberList
        tid={tid}
        role="hub"
        title="Hub only"
        people={hubs}
        empty="No hub accounts yet."
        help="Hub accounts can only open the live scoring hub page and keep the USB hub connected, e.g. on a spare laptop. They can’t change scores."
      />
    </Section>
  );
}

/** Scorers or hub-only accounts: list, turn off, reset password, delete, add. */
function MemberList({ tid, role, title, people, empty, help }: { tid: number; role: "scorer" | "hub"; title: string; people: Person[]; empty: string; help: string }) {
  const noun = role === "hub" ? "hub account" : "scorer";
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-bold">{title}</h3>
      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {people.map((a) => (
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
                  <SubmitButton variant="ghost" size="sm" aria-label={`Delete ${a.name}`} confirm={`Delete ${noun} ${a.name}?`} confirmLabel="Delete">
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
            <UserPlus /> Add {noun}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <form action={addScorer} className="mt-2 flex flex-col gap-3 rounded-lg border p-3">
            <input type="hidden" name="tid" value={tid} />
            <input type="hidden" name="role" value={role} />
            <NewAccountFields prefix={role === "hub" ? "hb" : "sc"} />
            <FieldDescription>{help}</FieldDescription>
            <SubmitButton size="sm" className="self-start">
              Add {noun}
            </SubmitButton>
          </form>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
