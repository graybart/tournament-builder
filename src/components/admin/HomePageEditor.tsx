"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ExternalLink, Eye, EyeOff, Handshake, Plus, RotateCcw, Trash2 } from "lucide-react";
import { BLOCK_LABEL, DEFAULT_HOME, blockTitle, canCollapse, isCollapsible, normalizeHome, sponsorTemplate, type BlockContent, type HomeBlock } from "@/lib/homeBlocks";
import { cn } from "@/lib/utils";
import { RichContent } from "@/components/RichContent";
import { SubmitButton } from "@/components/SubmitButton";
import { Section } from "@/components/admin/bits";
import { DirtyForm } from "@/components/admin/DirtyForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

/** Blocks whose text the organizer writes. */
const HAS_CONTENT = new Set(["event", "custom"]);

/**
 * Settings → Home page: reorder, hide and edit the public home page's blocks, and add custom
 * ones. Text is Markdown; "Advanced mode" switches a block to HTML + CSS (shown sandboxed).
 */
export function HomePageEditor({ tid, slug, initial, action }: { tid: number; slug: string; initial: unknown; action: (fd: FormData) => Promise<void> }) {
  const [blocks, setBlocks] = useState<HomeBlock[]>(() => normalizeHome(initial));
  const [reset, setReset] = useState(false);
  const set = (i: number, patch: Partial<HomeBlock>) => {
    setReset(false);
    setBlocks((bs) => bs.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  };
  const move = (i: number, d: -1 | 1) =>
    setBlocks((bs) => {
      const n = [...bs];
      const [b] = n.splice(i, 1);
      n.splice(i + d, 0, b!);
      return n;
    });
  const addCustom = (title = "New block", content: BlockContent = { format: "markdown", body: "" }) => {
    setReset(false);
    setBlocks((bs) => [
      ...bs,
      {
        id: `custom-${Date.now().toString(36)}`,
        type: "custom",
        title,
        content,
      },
    ]);
  };

  return (
    <DirtyForm action={action} id="home-page">
      <Section
        title="Home page"
        description={
          <>
            The first page visitors see. Drag blocks into order with the arrows, hide the ones you don&rsquo;t need, and add your own.{" "}
            <a href={`/${slug}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-link underline-offset-2 hover:underline">
              Open the home page <ExternalLink className="size-3.5" />
            </a>
          </>
        }
      >
        <input type="hidden" name="tid" value={tid} />
        <input type="hidden" name="homeJson" value={reset ? "null" : JSON.stringify(blocks)} />
        <ol className="flex flex-col gap-2">
          {blocks.map((b, i) => (
            <li key={b.id}>
              <BlockRow
                block={b}
                first={i === 0}
                last={i === blocks.length - 1}
                onChange={(p) => set(i, p)}
                onMove={(d) => move(i, d)}
                onDelete={() => setBlocks((bs) => bs.filter((_, j) => j !== i))}
              />
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => addCustom()}>
            <Plus /> Add custom block
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => addCustom("Sponsors", { format: "html", body: sponsorTemplate() })}>
            <Handshake /> Add sponsors block
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setBlocks(normalizeHome(DEFAULT_HOME));
              setReset(true);
            }}
          >
            <RotateCcw /> Reset to default layout
          </Button>
        </div>
        <SubmitButton className="self-start">Save home page</SubmitButton>
      </Section>
    </DirtyForm>
  );
}

function BlockRow({
  block,
  first,
  last,
  onChange,
  onMove,
  onDelete,
}: {
  block: HomeBlock;
  first: boolean;
  last: boolean;
  onChange: (p: Partial<HomeBlock>) => void;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn("rounded-lg border bg-card", block.hidden && "opacity-60")} data-dirty-scope>
      <div className="flex items-center gap-1 p-2">
        <span className="flex flex-col">
          <Button type="button" variant="ghost" size="icon-sm" className="h-6" aria-label={`Move ${blockTitle(block)} up`} disabled={first} onClick={() => onMove(-1)}>
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className="h-6" aria-label={`Move ${blockTitle(block)} down`} disabled={last} onClick={() => onMove(1)}>
            <ArrowDown />
          </Button>
        </span>
        <CollapsibleTrigger className="group flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 font-semibold">
              <span className="truncate">{blockTitle(block)}</span>
              {(block.type === "custom" || block.title) && <Badge variant="outline">{BLOCK_LABEL[block.type]}</Badge>}
              {block.hidden && <Badge variant="secondary">Hidden</Badge>}
              {block.content?.format === "html" && <Badge variant="outline">HTML</Badge>}
              {isCollapsible(block) && block.collapsed && <Badge variant="secondary">Folded</Badge>}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={block.hidden ? `Show ${blockTitle(block)}` : `Hide ${blockTitle(block)}`}
          onClick={() => onChange({ hidden: !block.hidden })}
        >
          {block.hidden ? <EyeOff /> : <Eye />}
        </Button>
      </div>
      <CollapsibleContent className="flex flex-col gap-4 border-t p-3">
        <Field>
          <FieldLabel htmlFor={`title-${block.id}`}>Heading</FieldLabel>
          <Input
            id={`title-${block.id}`}
            value={block.title ?? ""}
            placeholder={block.type === "event" ? "The event name" : BLOCK_LABEL[block.type]}
            onChange={(e) => onChange({ title: e.target.value })}
            maxLength={80}
          />
        </Field>
        {HAS_CONTENT.has(block.type) && (
          <ContentEditor
            id={block.id}
            content={block.content}
            hint={block.type === "event" ? "Leave empty to show the About text from Event settings." : undefined}
            onChange={(content) => onChange({ content })}
          />
        )}
        {canCollapse(block) && (
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-2 text-sm">
              <Switch
                id={`fold-${block.id}`}
                checked={isCollapsible(block)}
                onCheckedChange={(v) =>
                  onChange({
                    collapsible: v ? undefined : false,
                    collapsed: v ? block.collapsed : undefined,
                  })
                }
              />
              <Label htmlFor={`fold-${block.id}`} className="font-normal">
                {block.type === "event" ? "Visitors can fold away the details (name, dates and venue stay)" : "Visitors can fold this block away"}
              </Label>
            </span>
            {isCollapsible(block) && (
              <span className="flex items-center gap-2 text-sm">
                <Switch id={`folded-${block.id}`} checked={!!block.collapsed} onCheckedChange={(v) => onChange({ collapsed: v || undefined })} />
                <Label htmlFor={`folded-${block.id}`} className="font-normal">
                  Folded by default
                </Label>
              </span>
            )}
            <FieldDescription>Each visitor&rsquo;s browser remembers what they opened or folded.</FieldDescription>
          </div>
        )}
        {block.type === "custom" && (
          <Button type="button" variant="outline-destructive" size="sm" className="self-start" onClick={onDelete}>
            <Trash2 /> Delete block
          </Button>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ContentEditor({ id, content, hint, onChange }: { id: string; content?: BlockContent; hint?: string; onChange: (c: BlockContent | undefined) => void }) {
  const c: BlockContent = content ?? { format: "markdown", body: "" };
  const [preview, setPreview] = useState(false);
  const advanced = c.format === "html";
  const update = (patch: Partial<BlockContent>) => {
    const next = { ...c, ...patch };
    onChange(next.body.trim() || next.format === "html" ? next : undefined);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Label htmlFor={`body-${id}`}>{advanced ? "HTML + CSS" : "Text (Markdown)"}</Label>
        <span className="flex items-center gap-2 text-sm">
          <Switch id={`adv-${id}`} checked={advanced} onCheckedChange={(v) => update({ format: v ? "html" : "markdown" })} />
          <Label htmlFor={`adv-${id}`} className="font-normal">
            Advanced mode (HTML + CSS)
          </Label>
        </span>
      </div>
      <Textarea
        id={`body-${id}`}
        value={c.body}
        onChange={(e) => update({ body: e.target.value })}
        rows={advanced ? 10 : 6}
        className={cn(advanced && "font-mono text-xs")}
        placeholder={
          advanced
            ? '<style>.box{padding:12px;border-radius:8px;background:#eee}</style>\n<div class="box">…</div>'
            : "**Parking** is in Lot B.\n\n- Doors open 7:30 AM\n- [Event rules](https://example.com/rules)"
        }
      />
      {advanced && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => {
            if (c.body.trim() && !window.confirm("Add the sponsor logo template below what's already here?")) return;
            update({
              body: c.body.trim() ? `${c.body.trimEnd()}\n\n${sponsorTemplate()}` : sponsorTemplate(),
            });
          }}
        >
          <Handshake /> Insert sponsor logo template
        </Button>
      )}
      <FieldDescription>
        {advanced
          ? "Styles, images and links work. Scripts don't run: the block is shown in a sandbox so a pasted snippet can't affect the rest of the site."
          : "Markdown: **bold**, *italic*, # headings, - lists, [links](https://…) and ![images](https://…)."}
        {hint ? ` ${hint}` : ""}
      </FieldDescription>
      {c.body.trim() && (
        <div className="flex flex-col gap-2">
          <Button type="button" variant="ghost" size="sm" className="self-start" onClick={() => setPreview((p) => !p)}>
            <Eye /> {preview ? "Hide preview" : "Preview"}
          </Button>
          {preview && (
            <div className="rounded-lg border bg-background p-3">
              <RichContent content={c} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
