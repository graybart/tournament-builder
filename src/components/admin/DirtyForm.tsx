"use client";

import { createContext, useContext, useEffect, useId, useRef, useState } from "react";

/**
 * Unsaved-changes handling for admin forms:
 * - each changed field gets an "Unsaved" tag (data-dirty on its Field, styled in globals.css)
 * - the form's SubmitButton turns from secondary to primary and says "Unsaved changes"
 * - leaving the page (link, reload, closing the tab) asks first while anything is unsaved
 */

const DirtyContext = createContext<boolean | null>(null);

/** Inside a DirtyForm: whether it has unsaved changes. Outside one: null. */
export function useFormDirty() {
  return useContext(DirtyContext);
}

const LEAVE_MESSAGE = "You have unsaved settings. Leave this page without saving them?";
const dirtyOwners = new Set<string>();
let guardInstalled = false;

function installGuard() {
  if (guardInstalled || typeof window === "undefined") return;
  guardInstalled = true;
  window.addEventListener("beforeunload", (e) => {
    if (!dirtyOwners.size) return;
    e.preventDefault();
    e.returnValue = "";
  });
  // In-app links (Next.js navigates without unloading): ask before following one.
  document.addEventListener(
    "click",
    (e) => {
      if (!dirtyOwners.size || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search && url.hash) return; // same-page anchor
      if (!window.confirm(LEAVE_MESSAGE)) {
        e.preventDefault();
        e.stopPropagation();
      } else dirtyOwners.clear();
    },
    true,
  );
}

/** Ask before leaving the page while `dirty` is true (for forms that track their own state). */
export function useLeaveGuard(dirty: boolean) {
  const id = useId();
  useEffect(() => {
    installGuard();
    if (dirty) dirtyOwners.add(id);
    else dirtyOwners.delete(id);
    return () => {
      dirtyOwners.delete(id);
    };
  }, [dirty, id]);
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const valueOf = (el: Field) => (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? String(el.checked) : el.value);

/** A <form> that knows when its fields differ from how the page loaded them. */
export function DirtyForm({ children, onSubmit, ...props }: React.ComponentProps<"form">) {
  const ref = useRef<HTMLFormElement>(null);
  const initial = useRef(new Map<Field, string>());
  const [dirty, setDirty] = useState(false);
  useLeaveGuard(dirty);

  const fields = () => Array.from(ref.current?.elements ?? []).filter((el): el is Field => (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) && !!el.name && el.type !== "submit");
  const snapshot = () => {
    initial.current = new Map(fields().map((el) => [el, valueOf(el)]));
    ref.current?.querySelectorAll("[data-dirty]").forEach((n) => n.removeAttribute("data-dirty"));
    setDirty(false);
  };
  const check = () => {
    const form = ref.current;
    if (!form) return;
    form.querySelectorAll("[data-dirty]").forEach((n) => n.removeAttribute("data-dirty"));
    let any = false;
    for (const el of fields()) {
      // A field that appears later (an editor row opened or added) starts from what it shows; the
      // editor's hidden state input is what records an added or removed row.
      if (!initial.current.has(el)) initial.current.set(el, valueOf(el));
      const changed = initial.current.get(el) !== valueOf(el);
      if (!changed) continue;
      any = true;
      // Hidden inputs (JSON state of an editor) mark the form only; visible ones mark their field.
      if (el.type !== "hidden") (el.closest("[data-slot=field], [data-dirty-scope]") as HTMLElement | null)?.setAttribute("data-dirty", "true");
    }
    setDirty(any);
  };

  useEffect(() => {
    snapshot();
    const form = ref.current;
    if (!form) return;
    // Wait a frame so React has committed state-driven values (e.g. hidden JSON inputs).
    const later = () => requestAnimationFrame(check);
    form.addEventListener("input", later);
    form.addEventListener("change", later);
    form.addEventListener("click", later);
    return () => {
      form.removeEventListener("input", later);
      form.removeEventListener("change", later);
      form.removeEventListener("click", later);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <DirtyContext.Provider value={dirty}>
      <form
        ref={ref}
        {...props}
        onSubmit={(e) => {
          onSubmit?.(e);
          if (e.defaultPrevented && !props.action) return;
          // Saving: the page reloads with these values, so they're the new baseline.
          setTimeout(snapshot, 0);
        }}
      >
        {children}
      </form>
    </DirtyContext.Provider>
  );
}
