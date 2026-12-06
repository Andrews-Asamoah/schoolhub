import { useState } from "react";
import { FormField, FormInput } from "@/components/forms/form-controls";
import { brandColorWarning, normalizeHexColor } from "@/lib/school-branding";

/**
 * A colour as a picker plus its hex code, kept in step. The hex box accepts "#3b82f6", "3B82F6" or "#38f"
 * and tidies it on leaving the field; a colour too light for white text gets a warning, not an error.
 */
export function ColorField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: unknown;
  hint?: string;
}) {
  const valid = normalizeHexColor(value);
  const [focused, setFocused] = useState(false);
  const warning = !focused ? brandColorWarning(value) : null;
  return (
    <FormField label={label} htmlFor={id} error={error} hint={warning ?? hint}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={valid ? valid.toLowerCase() : "#000000"}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border border-border bg-card p-1"
        />
        <FormInput
          id={id}
          value={value}
          maxLength={7}
          spellCheck={false}
          autoCapitalize="characters"
          inputMode="text"
          placeholder="#3B82F6"
          onFocus={() => setFocused(true)}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => {
            setFocused(false);
            const tidy = normalizeHexColor(value);
            if (tidy && tidy !== value) onChange(tidy);
          }}
          className="font-mono uppercase"
        />
      </div>
    </FormField>
  );
}
