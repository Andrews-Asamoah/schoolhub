import { isRichTextAlignment } from "@schoolhub/shared";
import sanitizeHtml from "sanitize-html";

const RICH_TEXT_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "del", "ul", "ol", "li", "blockquote", "code", "pre"],
  allowedAttributes: { ol: ["start"], p: ["data-text-align"] },
  transformTags: {
    p: (tagName, attributes) => {
      const alignment = attributes["data-text-align"];
      const attribs: Record<string, string> = {};
      if (isRichTextAlignment(alignment)) attribs["data-text-align"] = alignment;
      return { tagName, attribs };
    },
  },
  disallowedTagsMode: "discard",
  nonTextTags: ["script", "style", "textarea", "option", "noscript", "xmp", "iframe", "object", "svg", "math"],
};

export function sanitizeRichText(value: string) {
  return sanitizeHtml(value, RICH_TEXT_OPTIONS);
}

const TEXT_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };

export function richTextPlainText(sanitizedHtml: string) {
  const withBreaks = sanitizedHtml.replace(/<\/(?:p|li|pre)>(?:<\/li>)?|<br\s*\/?>/g, "\n");
  return sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(amp|lt|gt|quot|nbsp);/g, (_, entity: string) => TEXT_ENTITIES[entity]!)
    .replace(/\u00a0/g, " ")
    .trimEnd();
}
