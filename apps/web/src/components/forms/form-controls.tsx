import { Children, Fragment, isValidElement, useMemo, useState, type ChangeEvent, type ComponentProps, type ReactElement, type ReactNode } from "react";
import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";
import { Button } from "@/components/ui/button";
import { Input, Textarea, inputClassName } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const controlClassName = inputClassName;

export function FormField({
  label,
  htmlFor,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: unknown;
  className?: string;
  children: ReactNode;
}) {
  const message = getFormErrorMessage(error);

  return (
    <div className={cn("space-y-1.5", className)}>
      <label
        htmlFor={htmlFor}
        className="block text-xs font-semibold text-foreground"
      >
        {label}
      </label>
      {children}
      {message ? (
        <p id={`${htmlFor}-error`} role="alert" className="text-xs text-destructive">
          {message}
        </p>
      ) : hint ? (
        <p id={`${htmlFor}-hint`} className="text-[11px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormInput({
  className,
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return <Input className={className} {...props} />;
}

export function FormTextarea({
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <Textarea className={className} {...props} />
  );
}

export function FormSelect({
  className,
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  required,
  name,
  form,
  id,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const [uncontrolledValue, setUncontrolledValue] = useState(String(defaultValue ?? UNSET_VALUE));
  const options = useMemo(() => flattenOptions(children), [children]);
  const selected = String(value ?? uncontrolledValue);
  const firstValue = options[0]?.value ?? "";
  const actualSelected = selected === UNSET_VALUE || (selected === "" && !options.some((option) => option.value === ""))
    ? firstValue
    : selected;
  const placeholder = options.find((option) => option.value === "")?.label ?? options[0]?.label ?? "Choose an option";

  function change(next: string) {
    const nextValue = next === EMPTY_VALUE ? "" : next;
    if (value === undefined) setUncontrolledValue(nextValue);
    onChange?.({ target: { value: nextValue }, currentTarget: { value: nextValue } } as ChangeEvent<HTMLSelectElement>);
  }

  return (
    <Select value={actualSelected} onValueChange={change} disabled={disabled} required={required} name={name} form={form}>
      <SelectTrigger id={id} className={cn(controlClassName, "cursor-pointer", className)} {...props as ComponentProps<typeof SelectTrigger>}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option, index) => <SelectItem key={`${option.value}:${index}`} value={option.value === "" ? EMPTY_VALUE : option.value} disabled={option.disabled}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const EMPTY_VALUE = "__schoolhub_select_empty__";
const UNSET_VALUE = "__schoolhub_select_unset__";
type SelectOption = { value: string; label: ReactNode; disabled?: boolean };

function flattenOptions(children: ReactNode): SelectOption[] {
  return Children.toArray(children).flatMap((child): SelectOption[] => {
    if (!isValidElement(child)) return [];
    if (child.type === "option") {
      const option = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
      const label = option.props.children;
      return [{ value: String(option.props.value ?? optionText(label)), label, disabled: option.props.disabled }];
    }
    return child.type === Fragment ? flattenOptions((child.props as { children?: ReactNode }).children) : [];
  });
}

function optionText(value: ReactNode): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  return Children.toArray(value).map((child) => typeof child === "string" || typeof child === "number" ? String(child) : "").join("");
}

export function FormSubmitButton({
  children, className, isSubmitting = false, disabled, ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { isSubmitting?: boolean }) {
  return (
    <Button {...props} type="submit" loading={isSubmitting} disabled={disabled} className={className}>
      {isSubmitting ? "Saving…" : children}
    </Button>
  );
}

export function FormCancelButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <Button {...props} type="button" variant="outline" className={className} />;
}

function getFormErrorMessage(error: unknown): string | undefined {
  if (typeof error === "string") return error;
  if (Array.isArray(error)) {
    for (const item of error) {
      const message = getFormErrorMessage(item);
      if (message) return message;
    }
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return undefined;
}
