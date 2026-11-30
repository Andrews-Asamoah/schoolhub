import { Fragment, useRef, type ChangeEvent, type ReactNode } from "react";

interface MessageBodyFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  helperText?: string;
  maxLength?: number;
  rows?: number;
  required?: boolean;
}

/** Shared plain-text editor for private messages and notes printed on invoices. */
export function MessageBodyField({
  id,
  label,
  value,
  onChange,
  placeholder = "Write your message…",
  helperText = "Plain text",
  maxLength = 10_000,
  rows = 8,
  required = false,
}: MessageBodyFieldProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  function update(event: ChangeEvent<HTMLTextAreaElement>) {
    onChange(event.currentTarget.value);
  }

  function applyInline(marker: string) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selected = value.slice(start, end);
    const insertion = selected ? `${marker}${selected}${marker}` : `${marker}${marker}`;
    const next = `${value.slice(0, start)}${insertion}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = selected ? start + insertion.length : start + marker.length;
      textarea.setSelectionRange(cursor, selected ? cursor : cursor + marker.length);
    });
  }

  function applyLines(prefix: string) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const nextBreak = value.indexOf("\n", end);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const selected = value.slice(lineStart, lineEnd);
    const lines = selected.split("\n");
    const isNumberedList = prefix === "1. ";
    const matchesPrefix = (line: string) => isNumberedList ? /^\d+\. /.test(line) : line.startsWith(prefix);
    const alreadyFormatted = lines.every(matchesPrefix);
    const replacement = lines.map((line, index) => alreadyFormatted
      ? isNumberedList ? line.replace(/^\d+\. /, "") : line.slice(prefix.length)
      : `${isNumberedList ? `${index + 1}. ` : prefix}${line}`,
    ).join("\n");
    onChange(`${value.slice(0, lineStart)}${replacement}${value.slice(lineEnd)}`);
    requestAnimationFrame(() => {
      textarea.focus();
      textarea.setSelectionRange(lineStart, lineStart + replacement.length);
    });
  }

  const tools = [
    { label: "Bold", title: "Bold", action: () => applyInline("**"), icon: <strong>B</strong> },
    { label: "Italic", title: "Italic", action: () => applyInline("*"), icon: <em>I</em> },
    { label: "Strikethrough", title: "Strikethrough", action: () => applyInline("~~"), icon: <s>S</s> },
    { label: "Bulleted list", title: "Bulleted list", action: () => applyLines("- "), icon: <span aria-hidden="true">•</span> },
    { label: "Numbered list", title: "Numbered list", action: () => applyLines("1. "), icon: <span aria-hidden="true">1.</span> },
    { label: "Quote", title: "Quote", action: () => applyLines("> "), icon: <span aria-hidden="true">❝</span> },
  ];

  return (
    <div className="overflow-hidden rounded-xl border border-input bg-background transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3.5 py-2.5">
        <label htmlFor={id} className="text-xs font-semibold text-foreground">
          {label}
        </label>
        <span className="text-[10px] font-medium text-muted-foreground">{helperText}</span>
      </div>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-1 border-b border-border/70 px-2 py-1.5">
        {tools.map((tool) => <button key={tool.label} type="button" title={tool.title} aria-label={tool.label} onMouseDown={(event) => event.preventDefault()} onClick={tool.action} className="inline-flex size-8 items-center justify-center rounded-md text-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{tool.icon}</button>)}
        <span className="ml-auto text-[10px] text-muted-foreground">Formatting uses Markdown conventions</span>
      </div>
      <textarea
        ref={textareaRef}
        id={id}
        value={value}
        onChange={update}
        required={required}
        maxLength={maxLength}
        rows={rows}
        placeholder={placeholder}
        aria-describedby={`${id}-count`}
        className="block min-h-40 w-full resize-y border-0 bg-transparent px-3.5 py-3 text-sm leading-7 text-foreground outline-none placeholder:text-muted-foreground focus:ring-0"
      />
      <div className="flex justify-end border-t border-border/70 px-3.5 py-2">
        <span id={`${id}-count`} className="text-[10px] tabular-nums text-muted-foreground">
          {value.length.toLocaleString()} / {maxLength.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

const INLINE_FORMAT = /(\*\*[^*\n]+\*\*|~~[^~\n]+~~|`[^`\n]+`|\*[^*\n]+\*)/g;

function renderInline(text: string): ReactNode[] {
  const result: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(INLINE_FORMAT)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > cursor) result.push(text.slice(cursor, start));
    const content = token.slice(token.startsWith("**") || token.startsWith("~~") ? 2 : 1, token.startsWith("**") || token.startsWith("~~") ? -2 : -1);
    const formatted = token.startsWith("**") ? <strong>{content}</strong>
      : token.startsWith("~~") ? <s>{content}</s>
      : token.startsWith("`") ? <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{content}</code>
      : <em>{content}</em>;
    result.push(<Fragment key={`${start}-${cursor}`}>{formatted}</Fragment>);
    cursor = start + token.length;
  }
  if (cursor < text.length) result.push(text.slice(cursor));
  return result;
}

/** Renders the formatting subset produced by MessageBodyField without interpreting HTML. */
export function FormattedMessageBody({ value, className = "" }: { value: string; className?: string }) {
  return <div className={className}>{value.split("\n").map((line, index) => {
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+\.\s+(.*)$/);
    const quote = line.match(/^\s*&gt;\s?(.*)$/) ?? line.match(/^\s*>\s?(.*)$/);
    if (bullet) return <p key={index} className="pl-4 first:mt-0"><span className="-ml-4 mr-2" aria-hidden="true">•</span>{renderInline(bullet[1]!)}</p>;
    if (numbered) return <p key={index} className="pl-5"><span className="-ml-5 mr-2 tabular-nums" aria-hidden="true">{numbered[0].trim().split(".")[0]}.</span>{renderInline(numbered[1]!)}</p>;
    if (quote) return <blockquote key={index} className="border-l-2 border-border pl-3 text-muted-foreground">{renderInline(quote[1]!)}</blockquote>;
    return <p key={index} className={line ? "min-h-[1em]" : "min-h-[1em]"}>{renderInline(line)}</p>;
  })}</div>;
}

export function messageBodyPlainText(value: string) {
  return value.split("\n").map((line) => line.replace(/^\s*(?:[-*+]\s+|\d+\.\s+|>\s?)/, "").replace(/\*\*(.*?)\*\*/g, "$1").replace(/~~(.*?)~~/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1")).join("\n");
}
