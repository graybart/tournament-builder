// Form pieces for the Format tab (server components; plain form fields).
import type { MatchFormat } from "@/engine/types";
import type { Option } from "@/db/formatView";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

/** A select of grouped options; adds the current value if it isn't in the list. */
export function OptionSelect({
  id,
  name,
  options,
  defaultValue,
  currentLabel,
  className,
}: {
  id: string;
  name: string;
  options: Option[];
  defaultValue: string;
  currentLabel?: string;
  className?: string;
}) {
  const groups = [...new Set(options.map((o) => o.group))];
  const has = options.some((o) => o.value === defaultValue);
  return (
    <NativeSelect id={id} name={name} defaultValue={defaultValue} wrapperClassName={className ?? "min-w-0 flex-1 basis-40"} className="h-9 text-sm">
      {!has && <NativeSelectOption value={defaultValue}>{currentLabel ?? "Current"}</NativeSelectOption>}
      {groups.map((g) =>
        g ? (
          <optgroup key={g} label={g}>
            {options
              .filter((o) => o.group === g)
              .map((o) => (
                <NativeSelectOption key={o.value} value={o.value}>
                  {o.label}
                </NativeSelectOption>
              ))}
          </optgroup>
        ) : (
          options
            .filter((o) => o.group === g)
            .map((o) => (
              <NativeSelectOption key={o.value} value={o.value}>
                {o.label}
              </NativeSelectOption>
            ))
        ),
      )}
    </NativeSelect>
  );
}

/** Mode, sets, targets, start score and cap for a match format. */
export function FormatFields({ prefix, format }: { prefix: string; format: MatchFormat }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${prefix}mode`} className="text-xs">
          Play
        </Label>
        <NativeSelect id={`${prefix}mode`} name={`${prefix}mode`} defaultValue={format.mode} className="h-9 text-sm">
          <NativeSelectOption value="best_of">Best of</NativeSelectOption>
          <NativeSelectOption value="fixed_sets">All sets</NativeSelectOption>
        </NativeSelect>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${prefix}sets`} className="text-xs">
          Sets
        </Label>
        <Input id={`${prefix}sets`} name={`${prefix}sets`} type="number" min={1} max={7} defaultValue={format.sets} className="h-9" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${prefix}targets`} className="text-xs">
          To (per set)
        </Label>
        <Input id={`${prefix}targets`} name={`${prefix}targets`} defaultValue={format.targets.join("/")} className="h-9" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${prefix}start`} className="text-xs">
          Start at
        </Label>
        <Input id={`${prefix}start`} name={`${prefix}start`} type="number" min={0} max={20} defaultValue={format.startAt ?? 0} className="h-9" />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor={`${prefix}cap`} className="text-xs">
          Cap (0 = none)
        </Label>
        <Input id={`${prefix}cap`} name={`${prefix}cap`} type="number" min={0} max={99} defaultValue={format.cap ?? 0} className="h-9" />
      </div>
      <input type="hidden" name={`${prefix}winBy`} value={format.winBy} />
    </div>
  );
}
