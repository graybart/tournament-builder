import Link from "next/link";
import { ExternalLink, QrCode } from "lucide-react";
import type { ReportingSettings as RS } from "@/engine/types";
import { updateReporting } from "@/app/admin/(authed)/t/[tid]/reporting/actions";
import { DirtyForm } from "@/components/admin/DirtyForm";
import { Section, SwitchRow } from "@/components/admin/bits";
import { SubmitButton } from "@/components/SubmitButton";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

/** Settings → Score reporting: who besides admins may report, and whether their scores wait for approval. */
export function ReportingSettings({ tid, slug, settings, hasPassword }: { tid: number; slug: string; settings: RS; hasPassword: boolean }) {
  return (
    <DirtyForm action={updateReporting} id="reporting">
      <Section
        title="Score reporting"
        description={
          <>
            Admins can always report scores. Let other people report too, on the{" "}
            <a href={`/report/${slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-link underline-offset-2 hover:underline">
              report page <ExternalLink className="size-3.5" />
            </a>{" "}
            (/report/{slug}).
          </>
        }
      >
        <input type="hidden" name="tid" value={tid} />
        <FieldGroup>
          <SwitchRow id="rep-scorers" name="scorers" label="Scorer accounts" description="People you add under People → Scorers sign in with their own username and password." defaultChecked={!!settings.scorers} />
          <SwitchRow
            id="rep-password"
            name="password"
            label="Reporting password"
            description="Anyone with the event’s reporting password can report. They type their name, which goes in the score edit log."
            defaultChecked={!!settings.password}
          />
          <Field>
            <FieldLabel htmlFor="rep-newPassword">{hasPassword ? "New reporting password" : "Reporting password"}</FieldLabel>
            <Input id="rep-newPassword" name="newPassword" type="text" autoComplete="off" spellCheck={false} placeholder={hasPassword ? "Leave empty to keep the current one" : "At least 8 characters"} />
            <FieldDescription>
              {hasPassword ? "A password is set. It isn’t shown again; type a new one to replace it (that signs out everyone using the old one)." : "Needed when the reporting password is on."}
            </FieldDescription>
          </Field>
          <SwitchRow
            id="rep-links"
            name="links"
            label="Per-match links"
            description="Every match gets its own secret link, for a QR code on its score sheet. Whoever has a match’s link can report that match only (they type their name)."
            defaultChecked={!!settings.links}
          />
          {settings.links && (
            <Link href={`/admin/t/${tid}/scores/links`} className="-mt-2 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-link underline-offset-2 hover:underline">
              <QrCode className="size-4" /> See every match’s link
            </Link>
          )}
          <SwitchRow
            id="rep-approval"
            name="approval"
            label="Admins approve reported scores"
            description="Scores from scorers, the reporting password and match links wait on the Scores tab until an admin approves them. Off: they count right away (admins can still correct them)."
            defaultChecked={!!settings.approval}
          />
          <SubmitButton className="self-start">Save score reporting</SubmitButton>
        </FieldGroup>
      </Section>
    </DirtyForm>
  );
}
