import type { ReactNode } from "react";
import { Text, type TextProps } from "react-native";

export function markdownMessageToHtml(value: string) {
  const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const lines = value.replace(/\r/g, "").split("\n");
  const output: string[] = [];
  let list: "ul" | "ol" | null = null;
  const closeList = () => { if (list) output.push(`</${list}>`); list = null; };
  for (const line of lines) {
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const next = bullet ? "ul" : "ol";
      if (list !== next) { closeList(); list = next; output.push(`<${list}>`); }
      output.push(`<li>${inlineMarkdown(escape((bullet ?? numbered)![1]))}</li>`);
    } else {
      closeList();
      if (line.trim()) output.push(`<p>${inlineMarkdown(escape(line))}</p>`);
      else output.push("<p><br></p>");
    }
  }
  closeList();
  return output.join("");
}
function inlineMarkdown(value: string) {
  return value
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/~~(.+?)~~/g, "<s>$1</s>")
    .replace(/\+\+(.+?)\+\+/g, "<u>$1</u>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
}
function htmlToMarkdown(html: string) {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li)>/gi, "\n")
    .replace(/<li>/gi, "• ")
    .replace(/<strong>|<b>/gi, "**").replace(/<\/strong>|<\/b>/gi, "**")
    .replace(/<em>|<i>/gi, "*").replace(/<\/em>|<\/i>/gi, "*")
    .replace(/<u>/gi, "__").replace(/<\/u>/gi, "__")
    .replace(/<s>|<del>/gi, "~~").replace(/<\/s>|<\/del>/gi, "~~")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .trim();
}
function inlineNodes(value: string): ReactNode[] {
  const pattern = /(\*\*[^*]+\*\*|~~[^~]+~~|\+\+[^+]+\+\+|\*[^*]+\*)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) nodes.push(value.slice(cursor, index));
    const token = match[0];
    const doubled = token.startsWith("**") || token.startsWith("~~") || token.startsWith("++");
    const content = token.slice(doubled ? 2 : 1, doubled ? -2 : -1);
    const style = token.startsWith("**") ? { fontWeight: "700" as const }
      : token.startsWith("~~") ? { textDecorationLine: "line-through" as const }
      : token.startsWith("++") ? { textDecorationLine: "underline" as const }
      : { fontStyle: "italic" as const };
    nodes.push(<Text key={index} style={style}>{content}</Text>);
    cursor = index + token.length;
  }
  if (cursor < value.length) nodes.push(value.slice(cursor));
  return nodes;
}
export function RichMessageText({ body, html, ...props }: { body: string; html?: string | null } & TextProps) {
  const content = html ? htmlToMarkdown(html) : body;
  const lines = content.split("\n");
  return <Text {...props}>{lines.map((line, index) => <Text key={index}>{line.startsWith("• ") ? "• " : ""}{inlineNodes(line.startsWith("• ") ? line.slice(2) : line)}{index < lines.length - 1 ? "\n" : ""}</Text>)}</Text>;
}
export function richMessagePreview(value: string) {
  return htmlToMarkdown(value).replace(/\s+/g, " ").trim();
}
