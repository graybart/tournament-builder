// Small building blocks shared by admin pages (all built from shadcn/ui parts).
import { cn } from "@/lib/utils";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/** A titled card section of an admin page. */
export function Section({
  title,
  description,
  action,
  children,
  className,
  id,
  tone,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  id?: string;
  tone?: "danger";
}) {
  return (
    <Card aria-labelledby={id} role="region" className={cn(tone === "danger" && "border-destructive/40", className)}>
      <CardHeader>
        <CardTitle id={id} className={cn("text-lg", tone === "danger" && "text-destructive")}>
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
        {action && <CardAction>{action}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

/** A switch with a label and optional description, submitted as "on" when checked. */
export function SwitchRow({ id, name, label, description, defaultChecked }: { id: string; name: string; label: React.ReactNode; description?: React.ReactNode; defaultChecked?: boolean }) {
  return (
    <div data-slot="field" className="flex items-start justify-between gap-4 rounded-lg border p-3 data-[dirty=true]:border-warning">
      <Label htmlFor={id} className="flex flex-col items-start gap-1 leading-snug">
        <span data-slot="field-label">{label}</span>
        {description && <span className="text-sm font-normal text-muted-foreground">{description}</span>}
      </Label>
      <Switch id={id} name={name} defaultChecked={defaultChecked} />
    </div>
  );
}

/** A checkbox with a label, for lists like courts. */
export function CheckItem({ id, name, value, label, defaultChecked }: { id: string; name: string; value: string | number; label: React.ReactNode; defaultChecked?: boolean }) {
  return (
    <Label htmlFor={id} className="flex min-h-10 items-center gap-2 rounded-md border bg-card px-3 font-medium has-[[data-state=checked]]:border-primary/50 has-[[data-state=checked]]:bg-accent">
      <Checkbox id={id} name={name} value={String(value)} defaultChecked={defaultChecked} />
      {label}
    </Label>
  );
}
