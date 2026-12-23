"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Eye, EyeOff, Loader2, QrCode } from "lucide-react";
import { toast } from "sonner";
import type { ReportingMode } from "@/engine/types";
import type { Reporting } from "@/lib/reporting";
import { revealReportingPassword, setReportingPassword, updateReporting } from "@/app/admin/(authed)/t/[tid]/reporting/actions";
import { cn } from "@/lib/utils";
import { DirtyForm } from "@/components/admin/DirtyForm";
import { Section, SwitchRow } from "@/components/admin/bits";
import { SubmitButton } from "@/components/SubmitButton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

const OPTIONS: { mode: ReportingMode; label: string; help: string }[] = [
  { mode: "scorers", label: "Admins and scorer accounts", help: "To keep reporting to admins only, don’t add any scorers." },
  { mode: "password", label: "Anyone with the scoring password", help: "They enter their name and the password on the report page." },
  { mode: "links", label: "Per-match QR links", help: "Each match’s QR code reports that match only." },
];

/** Settings → Score reporting: one mode, with its own approval and password options. */
export function ReportingSettings({ tid, slug, reporting, hasScoringPassword, hasQrPassword }: { tid: number; slug: string; reporting: Reporting; hasScoringPassword: boolean; hasQrPassword: boolean }) {
  const [mode, setMode] = useState<ReportingMode>(reporting.mode);
  return (
    <DirtyForm action={updateReporting} id="reporting">
      <Section
        title="Score reporting"
        description={
          <>
            Who can report scores besides admins, on the{" "}
            <a href={`/report/${slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-link underline-offset-2 hover:underline">
              report page <ExternalLink className="size-3.5" />
            </a>
            .
          </>
        }
      >
        <input type="hidden" name="tid" value={tid} />
        <RadioGroup name="mode" value={mode} onValueChange={(v) => setMode(v as ReportingMode)} className="gap-2" data-slot="field">
          {OPTIONS.map((o) => {
            const on = mode === o.mode;
            return (
              <div key={o.mode} className={cn("rounded-lg border p-3", on && "border-primary/60 bg-accent/40")}>
                <Label htmlFor={`rep-${o.mode}`} className="flex items-start gap-3 leading-snug">
                  <RadioGroupItem id={`rep-${o.mode}`} value={o.mode} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-semibold">{o.label}</span>
                    <span className="text-sm font-normal text-muted-foreground">{o.help}</span>
                  </span>
                </Label>
                {/* Every option's toggles stay in the form (hidden when not selected) so their values are kept. */}
                <div className={cn("mt-3 flex flex-col gap-2 pl-8", !on && "hidden")}>
                  {o.mode === "scorers" && (
                    <SwitchRow id="rep-scorerApproval" name="scorerApproval" label="Scorer account submissions must be approved by an admin" defaultChecked={reporting.scorerApproval} />
                  )}
                  {o.mode === "password" && (
                    <>
                      <SwitchRow id="rep-passwordApproval" name="passwordApproval" label="Must be approved by an admin" defaultChecked={reporting.passwordApproval} />
                      <PasswordRow tid={tid} which="scoring" label="Scoring password" isSet={hasScoringPassword} />
                    </>
                  )}
                  {o.mode === "links" && (
                    <>
                      <SwitchRow id="rep-linkPassword" name="linkPassword" label="Require password" defaultChecked={reporting.linkPassword} />
                      <PasswordRow tid={tid} which="qr" label="QR password" isSet={hasQrPassword} />
                      <SwitchRow id="rep-linkApproval" name="linkApproval" label="Must be approved by an admin" defaultChecked={reporting.linkApproval} />
                      {reporting.mode === "links" && (
                        <Link href={`/admin/t/${tid}/scores/links`} className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-link underline-offset-2 hover:underline">
                          <QrCode className="size-4" /> Match links
                        </Link>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </RadioGroup>
        <SubmitButton className="self-start">Save score reporting</SubmitButton>
      </Section>
    </DirtyForm>
  );
}

/** "Scoring password: •••••••• [show] [Change]". Changing it saves right away. */
function PasswordRow({ tid, which, label, isSet }: { tid: number; which: "scoring" | "qr"; label: string; isSet: boolean }) {
  const router = useRouter();
  const [shown, setShown] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const [pending, start] = useTransition();

  const toggle = () => {
    if (shown !== null) return setShown(null);
    start(async () => {
      const r = await revealReportingPassword(tid, which);
      if (r.ok) setShown(r.password);
      else toast.error(r.message ?? "Couldn’t show the password.");
    });
  };
  const save = () =>
    start(async () => {
      const r = await setReportingPassword(tid, which, next);
      (r.ok ? toast.success : toast.error)(r.message);
      if (r.ok) {
        setOpen(false);
        setNext("");
        setShown(null);
        router.refresh();
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm">
      <span className="font-medium">{label}:</span>
      <span className={cn("min-w-24 font-mono", !isSet && "font-sans text-muted-foreground italic")} aria-live="polite">
        {!isSet ? "Not set" : shown !== null ? shown : "••••••••"}
      </span>
      {isSet && (
        <Button type="button" variant="ghost" size="icon" className="size-8" onClick={toggle} disabled={pending} aria-label={shown !== null ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}>
          {pending && shown === null ? <Loader2 className="animate-spin" /> : shown !== null ? <EyeOff /> : <Eye />}
        </Button>
      )}
      <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={() => setOpen(true)}>
        {isSet ? "Change" : "Set password"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{isSet ? `Change ${label.toLowerCase()}` : `Set ${label.toLowerCase()}`}</DialogTitle>
            <DialogDescription>{which === "scoring" ? "Anyone signed in with the old password is signed out." : "QR links ask for it when Require password is on."}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`new-${which}`}>New password</Label>
            <Input
              id={`new-${which}`}
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={next}
              onChange={(e) => setNext(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && next.length >= 8) {
                  e.preventDefault();
                  save();
                }
              }}
            />
            <p className="text-xs text-muted-foreground">At least 8 characters.</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={save} disabled={pending || next.length < 8}>
              {pending && <Loader2 className="animate-spin" />} Save password
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
