"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { BookmarkPlus, ChevronDown, FileStack, Trash2 } from "lucide-react";
import type { FormatPlan } from "@/engine/plan";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { deleteTemplateAction, loadTemplateAction, saveTemplateAction } from "./actions";

export interface TemplateRow {
  id: number;
  name: string;
  savedAt: string;
}

/** Save the plan as a named template, or load one to replace the draft. */
export function TemplatesMenu({
  tid,
  divisionId,
  plan,
  templates,
  hasDraft,
  onLoad,
}: {
  tid: number;
  divisionId: number;
  plan: FormatPlan;
  templates: TemplateRow[];
  hasDraft: boolean;
  onLoad: (p: FormatPlan) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState<TemplateRow | null>(null);
  const [name, setName] = useState("");
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const r = await saveTemplateAction(tid, divisionId, name, plan);
      if (r.ok) {
        toast.success(r.message);
        setSaving(false);
      } else toast.error(r.message, { duration: 8000 });
    });
  const load = (t: TemplateRow) =>
    start(async () => {
      const r = await loadTemplateAction(tid, t.id);
      setLoading(null);
      if (r.ok && r.plan) {
        onLoad(r.plan);
        toast.success(r.message, { duration: 8000 });
      } else toast.error(r.message);
    });
  const remove = (t: TemplateRow) =>
    start(async () => {
      if (!window.confirm(`Delete the template “${t.name}”? Tournaments built from it keep their format.`)) return;
      const r = await deleteTemplateAction(tid, t.id);
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            <FileStack /> Templates <ChevronDown />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56">
          <DropdownMenuItem
            disabled={!plan.blocks.length}
            onSelect={() => {
              setName("");
              setSaving(true);
            }}
          >
            <BookmarkPlus /> Save this plan as a template…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs text-muted-foreground">Start from a template</DropdownMenuLabel>
          {templates.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">None saved yet</p>}
          {templates.map((t) => (
            <DropdownMenuItem key={t.id} onSelect={() => (hasDraft ? setLoading(t) : load(t))}>
              <span className="flex-1">{t.name}</span>
              <span className="text-xs text-muted-foreground">{t.savedAt}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saving} onOpenChange={setSaving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              Keeps the stages, times, courts (by position) and scoring so you can load it next year. Specific teams are saved as their seeds. Using an existing name replaces that template.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
            className="flex flex-col gap-4"
          >
            <Field>
              <FieldLabel htmlFor="tpl-name">Template name</FieldLabel>
              <Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="GT Classic" autoFocus maxLength={80} list="tpl-names" />
              <datalist id="tpl-names">
                {templates.map((t) => (
                  <option key={t.id} value={t.name} />
                ))}
              </datalist>
            </Field>
            {templates.length > 0 && (
              <ul className="flex flex-col divide-y rounded-md border text-sm" aria-label="Saved templates">
                {templates.map((t) => (
                  <li key={t.id} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="flex-1">{t.name}</span>
                    <span className="text-xs text-muted-foreground">{t.savedAt}</span>
                    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Delete template ${t.name}`} onClick={() => remove(t)} disabled={pending}>
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setSaving(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || !name.trim()}>
                Save template
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!loading} onOpenChange={(o) => !o && setLoading(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Replace the draft with “{loading?.name}”?</DialogTitle>
            <DialogDescription>Your current draft plan is replaced. Nothing on the schedule changes until you build.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setLoading(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={() => loading && load(loading)} disabled={pending}>
              Replace draft
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
