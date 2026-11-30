import DOMPurify from "dompurify";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import { Bold, Italic, List, ListOrdered, Quote, Strikethrough, Underline as UnderlineIcon } from "lucide-react";
import { useEffect } from "react";

interface MessageBodyFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  helperText?: string;
  maxLength?: number;
  required?: boolean;
}

const RICH_TEXT_TAGS = ["p", "br", "strong", "b", "em", "i", "u", "s", "del", "ul", "ol", "li", "blockquote", "code", "pre"];

/** Shared WYSIWYG editor for messages and invoice notes. Values are sanitized HTML. */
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
  const editor = useEditor({
    immediatelyRender: false,
    extensions: [StarterKit, Underline, CharacterCount.configure({ limit: maxLength, autoTrim: false }), Placeholder.configure({ placeholder })],
    content: value || "",
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-label": label,
        "aria-labelledby": `${id}-label`,
        "aria-multiline": "true",
        "aria-required": String(required),
        "data-placeholder": placeholder,
        class: "message-rich-editor min-h-40 w-full px-3.5 py-3 text-sm leading-7 text-foreground outline-none",
      },
    },
    onUpdate: ({ editor: currentEditor }) => onChange(currentEditor.getHTML()),
  });

  useEffect(() => {
    if (editor && editor.getHTML() !== value) editor.commands.setContent(value || "", { emitUpdate: false });
  }, [editor, value]);

  const buttons = [
    { label: "Bold", Icon: Bold, active: editor?.isActive("bold") ?? false, run: () => editor?.chain().focus().toggleBold().run() },
    { label: "Italic", Icon: Italic, active: editor?.isActive("italic") ?? false, run: () => editor?.chain().focus().toggleItalic().run() },
    { label: "Underline", Icon: UnderlineIcon, active: editor?.isActive("underline") ?? false, run: () => editor?.chain().focus().toggleUnderline().run() },
    { label: "Strikethrough", Icon: Strikethrough, active: editor?.isActive("strike") ?? false, run: () => editor?.chain().focus().toggleStrike().run() },
    { label: "Bulleted list", Icon: List, active: editor?.isActive("bulletList") ?? false, run: () => editor?.chain().focus().toggleBulletList().run() },
    { label: "Numbered list", Icon: ListOrdered, active: editor?.isActive("orderedList") ?? false, run: () => editor?.chain().focus().toggleOrderedList().run() },
    { label: "Quote", Icon: Quote, active: editor?.isActive("blockquote") ?? false, run: () => editor?.chain().focus().toggleBlockquote().run() },
  ];
  const characters = editor?.storage.characterCount.characters() ?? 0;

  return (
    <div className="overflow-hidden rounded-xl border border-input bg-background transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3.5 py-2.5">
        <span id={`${id}-label`} className="text-xs font-semibold text-foreground">{label}</span>
        {helperText && <span className="text-[10px] font-medium text-muted-foreground">{helperText}</span>}
      </div>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-1 border-b border-border/70 px-2 py-1.5">
        {buttons.map(({ label: buttonLabel, Icon, active, run }) => (
          <button key={buttonLabel} type="button" title={buttonLabel} aria-label={buttonLabel} aria-pressed={active} onClick={run} disabled={!editor} className={`inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${active ? "bg-primary/10 text-primary" : ""}`}><Icon className="size-4" /></button>
        ))}
      </div>
      <EditorContent editor={editor} />
      <div className="flex justify-end border-t border-border/70 px-3.5 py-2">
        <span aria-live="polite" className={`text-[10px] tabular-nums ${characters >= maxLength ? "text-destructive" : "text-muted-foreground"}`}>{characters.toLocaleString()} / {maxLength.toLocaleString()}</span>
      </div>
    </div>
  );
}

/** Sanitizes rich-text HTML again at the rendering boundary; legacy plaintext remains safe. */
export function FormattedMessageBody({ value, className = "" }: { value: string; className?: string }) {
  const cleanHtml = DOMPurify.sanitize(value, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
  return <div className={`rich-text-content ${className}`} dangerouslySetInnerHTML={{ __html: cleanHtml }} />;
}

export function messageBodyPlainText(value: string) {
  const safe = DOMPurify.sanitize(value, { ALLOWED_TAGS: RICH_TEXT_TAGS, ALLOWED_ATTR: [] });
  const container = document.createElement("div");
  container.innerHTML = safe;
  return container.textContent?.replace(/\s+/g, " ").trim() ?? "";
}
