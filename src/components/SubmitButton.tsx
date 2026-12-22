"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFormDirty } from "@/components/admin/DirtyForm";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Props = React.ComponentProps<typeof Button> & {
  pendingText?: string;
  /** Ask first (shadcn AlertDialog). The text is the question shown to the organizer. */
  confirm?: string;
  confirmLabel?: string;
};

/** Submit button that shows progress while its form's server action runs, with optional confirm step. */
export function SubmitButton({ children, pendingText = "Saving…", confirm, confirmLabel, variant: asked, className, ...rest }: Props) {
  const { pending } = useFormStatus();
  // In a DirtyForm, a save button is secondary until something changes.
  const dirty = useFormDirty();
  const variant = asked ?? (dirty === null ? undefined : dirty ? "default" : "secondary");
  const ref = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const destructive = variant === "destructive" || variant === "outline-destructive";
  const button = (
    <>
      <Button
        ref={ref}
        className={dirty === null ? className : undefined}
        type="submit"
        variant={variant}
        disabled={pending || rest.disabled}
        aria-busy={pending || undefined}
        {...rest}
        onClick={(e) => {
          if (confirm && !asking) {
            e.preventDefault();
            setAsking(true);
          }
          rest.onClick?.(e);
        }}
      >
        {pending ? (
          <>
            <Loader2 className="animate-spin" />
            {pendingText}
          </>
        ) : (
          children
        )}
      </Button>
      {confirm && (
        <AlertDialog open={asking} onOpenChange={setAsking}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you sure?</AlertDialogTitle>
              <AlertDialogDescription>{confirm}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant={destructive ? "destructive" : "default"}
                onClick={() => {
                  // Submit the original form with this button as the submitter (keeps name/value).
                  const btn = ref.current;
                  setAsking(false);
                  if (btn?.form) btn.form.requestSubmit(btn);
                }}
              >
                {confirmLabel ?? (typeof children === "string" ? children : "Continue")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
  if (dirty === null) return button;
  return (
    <div className={cn("flex flex-wrap items-center gap-3", className)}>
      {button}
      {dirty && (
        <span role="status" className="rounded-full bg-warning px-2.5 py-0.5 text-xs font-bold text-warning-foreground">
          Unsaved changes
        </span>
      )}
    </div>
  );
}
