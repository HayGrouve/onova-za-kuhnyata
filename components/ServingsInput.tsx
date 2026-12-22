import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RECIPE_LIMITS } from "@/lib/constants";

/** How many people the amounts are for, above the ingredients they belong to. */
export function ServingsInput({
  id,
  value,
  onChange,
  onBlur,
  error,
}: {
  id: string;
  value: string | number;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
}) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-3">
        <Label htmlFor={id}>За колко души</Label>
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={RECIPE_LIMITS.servings}
          placeholder="напр. 4"
          className="w-24"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
        />
      </div>
      <p id={`${id}-hint`} className={error ? "mt-2 text-sm text-destructive" : "mt-2 text-xs text-muted-foreground"}>
        {error ?? "По желание. Така после количествата се преизчисляват за повече или по-малко хора."}
      </p>
    </div>
  );
}
