import { isRichTextAlignment, RICH_TEXT_ALIGNMENTS } from "@schoolhub/shared";
import DOMPurify from "dompurify";
import TextAlign from "@tiptap/extension-text-align";
import { CharacterCount, Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextAlignCenter, TextAlignJustify, TextAlignStart, TextAlignEnd, Bold, Italic, List, ListOrdered, Quote, Strikethrough, Underline as UnderlineIcon } from "lucide-react";
import { Fragment, useEffect, type ReactNode } from "react";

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

const ParagraphTextAlign = TextAlign.extend({
  addGlobalAttributes() {
    return [{
      types: this.options.types,
      attributes: {
        textAlign: {
          default: this.options.defaultAlignment,
          parseHTML: (element) => {
            const alignment = element.getAttribute("data-text-align");
            return isRichTextAlignment(alignment) ? alignment : this.options.defaultAlignment;
          },
          renderHTML: ({ textAlign }) => (
            isRichTextAlignment(textAlign) && textAlign !== this.options.defaultAlignment
              ? { "data-text-align": textAlign }
              : {}
          ),
        },
      },
    }];
  },
}).configure({ types: ["paragraph"], alignments: [...RICH_TEXT_ALIGNMENTS], defaultAlignment: "left" });

const ALIGNMENT_BUTTONS = [
  { alignment: "left", label: "Align left", Icon: TextAlignStart },
  { alignment: "center", label: "Align center", Icon: TextAlignCenter },
  { alignment: "right", label: "Align right", Icon: TextAlignEnd },
  { alignment: "justify", label: "Justify", Icon: TextAlignJustify },
];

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
    extensions: [
      StarterKit.configure({ heading: false, horizontalRule: false, link: false }),
      ParagraphTextAlign,
      CharacterCount.configure({ limit: maxLength, autoTrim: false }),
      Placeholder.configure({ placeholder }),
    ],
    content: value || "",
    editorProps: {
      attributes: {
        id,
        role: "textbox",
        "aria-label": label,
        "aria-labelledby": `${id}-label`,
        "aria-multiline": "true",
        "aria-required": String(required),
        "aria-describedby": `${id}-count`,
        class: "message-rich-editor min-h-40 w-full px-3.5 py-3 text-sm leading-7 text-foreground outline-none",
      },
    },
    onUpdate: ({ editor: currentEditor }) => onChange(currentEditor.getText().trim() ? currentEditor.getHTML() : ""),
  });

  useEffect(() => {
    if (!editor || (value ? editor.getHTML() === value : !editor.getText().trim())) return;
    editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value]);

  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      bold: currentEditor?.isActive("bold"),
      italic: currentEditor?.isActive("italic"),
      underline: currentEditor?.isActive("underline"),
      strike: currentEditor?.isActive("strike"),
      bulletList: currentEditor?.isActive("bulletList"),
      orderedList: currentEditor?.isActive("orderedList"),
      blockquote: currentEditor?.isActive("blockquote"),
      alignment: RICH_TEXT_ALIGNMENTS.find((alignment) => currentEditor?.isActive("paragraph", { textAlign: alignment })),
      characters: currentEditor?.storage.characterCount.characters() ?? 0,
    }),
  });
  const buttons = [
    { label: "Bold", Icon: Bold, active: state?.bold ?? false, run: () => editor?.chain().focus().toggleBold().run() },
    { label: "Italic", Icon: Italic, active: state?.italic ?? false, run: () => editor?.chain().focus().toggleItalic().run() },
    { label: "Underline", Icon: UnderlineIcon, active: state?.underline ?? false, run: () => editor?.chain().focus().toggleUnderline().run() },
    { label: "Strikethrough", Icon: Strikethrough, active: state?.strike ?? false, run: () => editor?.chain().focus().toggleStrike().run() },
    { label: "Bulleted list", Icon: List, active: state?.bulletList ?? false, run: () => editor?.chain().focus().toggleBulletList().run() },
    { label: "Numbered list", Icon: ListOrdered, active: state?.orderedList ?? false, run: () => editor?.chain().focus().toggleOrderedList().run() },
    { label: "Quote", Icon: Quote, active: state?.blockquote ?? false, run: () => editor?.chain().focus().toggleBlockquote().run() },
  ];
  const characters = state?.characters ?? 0;

  return (
    <div className="overflow-hidden rounded-xl border border-input bg-background transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20">
      <div className="flex items-center justify-between gap-3 border-b border-border/70 px-3.5 py-2.5">
        <span id={`${id}-label`} className="text-xs font-semibold text-foreground">{label}</span>
        {helperText && <span className="text-[10px] font-medium text-muted-foreground">{helperText}</span>}
      </div>
      <div role="toolbar" aria-label={`${label} formatting`} className="flex flex-wrap items-center gap-1 border-b border-border/70 px-2 py-1.5">
        {[...buttons, ...ALIGNMENT_BUTTONS.map(({ alignment, label, Icon }) => ({
          label,
          Icon,
          active: state?.alignment === alignment,
          run: () => editor?.chain().focus().setTextAlign(alignment).run(),
        }))].map(({ label: buttonLabel, Icon, active, run }) => (
          <button key={buttonLabel} type="button" title={buttonLabel} aria-label={buttonLabel} aria-pressed={active} onMouseDown={(event) => event.preventDefault()} onClick={run} disabled={!editor} className={`inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${active ? "bg-primary/10 text-primary" : ""}`}><Icon className="size-4" /></button>
        ))}
      </div>
      <EditorContent editor={editor} />
      <div className="flex justify-end border-t border-border/70 px-3.5 py-2">
        <span id={`${id}-count`} className={`text-[10px] tabular-nums ${characters >= maxLength ? "text-destructive" : "text-muted-foreground"}`}>{characters.toLocaleString()} / {maxLength.toLocaleString()}</span>
      </div>
    </div>
  );
}

export function FormattedMessageBody({ value, html, className = "" }: {
  value: string;
  html?: string | null;
  className?: string;
}) {
  if (!html) return <LegacyMessageBody value={value} className={className} />;
  const cleanHtml = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: RICH_TEXT_TAGS,
    ALLOWED_ATTR: ["start", "data-text-align"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
  });
  return <div className={`rich-text-content ${className}`} dangerouslySetInnerHTML={{ __html: cleanHtml }} />;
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
function LegacyMessageBody({ value, className = "" }: { value: string; className?: string }) {
  return <div className={className}>{value.split("\n").map((line, index) => {
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+\.\s+(.*)$/);
    const quote = line.match(/^\s*&gt;\s?(.*)$/) ?? line.match(/^\s*>\s?(.*)$/);
    if (bullet) return <p key={index} className="pl-4 first:mt-0"><span className="-ml-4 mr-2" aria-hidden="true">•</span>{renderInline(bullet[1] ?? "")}</p>;
    if (numbered) return <p key={index} className="pl-5"><span className="-ml-5 mr-2 tabular-nums" aria-hidden="true">{numbered[0].trim().split(".")[0]}.</span>{renderInline(numbered[1] ?? "")}</p>;
    if (quote) return <blockquote key={index} className="border-l-2 border-border pl-3 text-muted-foreground">{renderInline(quote[1] ?? "")}</blockquote>;
    return <p key={index} className="min-h-[1em] whitespace-pre-wrap">{renderInline(line)}</p>;
  })}</div>;
}

export function legacyMessagePlainText(value: string) {
  return value.split("\n").map((line) => line.replace(/^\s*(?:[-*+]\s+|\d+\.\s+|>\s?)/, "").replace(/\*\*(.*?)\*\*/g, "$1").replace(/~~(.*?)~~/g, "$1").replace(/\*([^*]+)\*/g, "$1").replace(/`([^`]+)`/g, "$1")).join("\n");
}
