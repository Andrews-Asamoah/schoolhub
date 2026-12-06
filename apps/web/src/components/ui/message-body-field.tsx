import DOMPurify from "dompurify";
import { BtnBold, BtnBulletList, BtnClearFormatting, BtnItalic, BtnNumberedList, BtnStrikeThrough, BtnUnderline, DefaultEditor, Toolbar } from "react-simple-wysiwyg";

interface MessageBodyFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  helperText?: string;
  maxLength?: number;
  required?: boolean;
  rows?: number;
}

const RICH_TEXT_TAGS = ["p", "br", "strong", "b", "em", "i", "u", "s", "del", "ul", "ol", "li", "blockquote", "code", "pre"];

/** Small shared WYSIWYG editor for messages and invoice notes. Values are sanitized HTML. */
export function MessageBodyField({
  id,
  label,
  value,
  onChange,
  placeholder = "Write your message…",
  helperText,
  maxLength = 10_000,
  required = false,
}: MessageBodyFieldProps) {
  const cleanValue = DOMPurify.sanitize(value, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
  const textFromHtml = (html: string) => {
    const text = document.createElement("div");
    text.innerHTML = html;
    return text.textContent ?? "";
  };
  const characterCount = textFromHtml(cleanValue).length;
  const updateContent = (html: string) => {
    const clean = DOMPurify.sanitize(html, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
    if (textFromHtml(clean).length <= maxLength) onChange(clean);
  };

  return (
    <div className="overflow-hidden rounded-xl border border-input bg-background transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3.5 py-2.5">
        <label id={`${id}-label`} htmlFor={id} className="text-xs font-semibold text-foreground">{label}</label>
        {helperText && <span className="text-[10px] font-medium text-muted-foreground">{helperText}</span>}
      </div>
      <DefaultEditor
        value={cleanValue}
        onChange={(event) => updateContent(event.target.value)}
        placeholder={placeholder}
        containerProps={{ className: "message-rich-editor" }}
        id={id}
        aria-labelledby={`${id}-label`}
        aria-required={required}
        aria-multiline="true"
      >
        <Toolbar aria-label={`${label} formatting`}>
          <BtnBold title="Bold" aria-label="Bold" />
          <BtnItalic title="Italic" aria-label="Italic" />
          <BtnUnderline title="Underline" aria-label="Underline" />
          <BtnStrikeThrough title="Strikethrough" aria-label="Strikethrough" />
          <BtnBulletList title="Bulleted list" aria-label="Bulleted list" />
          <BtnNumberedList title="Numbered list" aria-label="Numbered list" />
          <BtnClearFormatting title="Clear formatting" aria-label="Clear formatting" />
        </Toolbar>
      </DefaultEditor>
      <div className="flex justify-end border-t border-border/70 px-3.5 py-2">
        <span className={`text-[10px] tabular-nums ${characterCount >= maxLength ? "text-destructive" : "text-muted-foreground"}`}>{characterCount.toLocaleString()} / {maxLength.toLocaleString()}</span>
      </div>
    </div>
  );
}

/** Sanitizes rich-text HTML at the rendering boundary; legacy plaintext remains safe. */
export function FormattedMessageBody({ value, html, className = "" }: {
  value: string;
  html?: string | null;
  className?: string;
}) {
  if (!html) return <div className={`rich-text-content ${className}`}>{value.split("\n").map((line, index) => <p key={index}>{line || "\u00a0"}</p>)}</div>;
  const cleanHtml = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: RICH_TEXT_TAGS,
    ALLOWED_ATTR: ["start"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });
  return <div className={`rich-text-content ${className}`} dangerouslySetInnerHTML={{ __html: cleanHtml }} />;
}

export function legacyMessagePlainText(value: string) {
  const safe = DOMPurify.sanitize(value, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
  const container = document.createElement("div");
  container.innerHTML = safe;
  return container.textContent?.replace(/\s+/g, " ").trim() ?? "";
}
