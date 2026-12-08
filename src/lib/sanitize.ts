import { isTag, isText, type ChildNode, type Element } from "domhandler";
import { escapeAttribute, escapeText } from "entities";
import { parseDocument } from "htmlparser2";
import { marked } from "marked";

const ALLOWED_TAGS = new Set([
  "a",
  "aside",
  "blockquote",
  "br",
  "code",
  "col",
  "colgroup",
  "del",
  "details",
  "div",
  "em",
  "h2",
  "h3",
  "h4",
  "hr",
  "iframe",
  "img",
  "input",
  "label",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

const VOID_TAGS = new Set(["br", "col", "hr", "img", "input"]);

const ALLOWED_ATTRS = new Map<string, Set<string>>([
  ["a", new Set(["href", "name", "target", "rel", "class"])],
  ["code", new Set(["class"])],
  ["p", new Set(["class"])],
  ["pre", new Set(["class"])],
  ["span", new Set(["class"])],
  ["table", new Set(["class"])],
  ["td", new Set(["colspan", "rowspan", "class"])],
  ["th", new Set(["colspan", "rowspan", "class"])],
  ["iframe", new Set(["src", "width", "height"])],
  ["img", new Set(["src", "alt", "title", "width", "height"])],
  ["input", new Set(["type", "checked"])],
]);

// Editor presets (spacing, align, callouts, task lists, details, embeds).
// Allowed on any allowed tag, but only with these exact values - never free CSS.
const PRESET_ATTRS: Record<string, RegExp> = {
  "data-spacing": /^(tight|loose)$/,
  "data-align": /^(center|right)$/,
  "data-callout": /^(info|tip|warning)$/,
  "data-type": /^(taskList|taskItem|detailsContent)$/,
  "data-checked": /^(true|false)$/,
  "data-youtube-video": /^$/,
};

const YOUTUBE_EMBED = /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]+(\?[\w=&%.-]*)?$/;

// Images are linked by URL - https only, so no data:/base64 bloat, no mixed
// content, no javascript:.
const IMAGE_SRC = /^https:\/\/[^\s"'<>]+$/i;
// User posts: our own media only. Any other host would be a tracking pixel that
// logs every reader's IP.
const UGC_IMAGE_SRC = /^https:\/\/api\.hafizbahtiar\.com\/api\/v1\/media\/images\/[\w.-]+$/;
const imageSrcOk = (src: string, ugc: boolean) => (ugc ? UGC_IMAGE_SRC : IMAGE_SRC).test(src);

const SAFE_HREF_PATTERN = /^(https?:|mailto:|tel:|#|\/(?!\/))/i;
const DROPPED_CONTENT_TAGS = new Set(["script", "style"]);

// User-generated content (posts by registered users): no embeds, no form inputs,
// no classes (site CSS could restyle the page), links marked nofollow/ugc.
const UGC_DROPPED_TAGS = new Set(["iframe", "input"]);

const renderAttrs = (node: Element, tagName: string, ugc: boolean): string => {
  const allowedAttrs = ALLOWED_ATTRS.get(tagName) ?? new Set<string>();
  const attrs: string[] = [];

  for (const [rawName, rawValue] of Object.entries(node.attribs)) {
    const name = rawName.toLowerCase();
    const value = rawValue.trim();

    if (Object.hasOwn(PRESET_ATTRS, name)) {
      if (PRESET_ATTRS[name].test(value)) {
        attrs.push(value ? `${name}="${escapeAttribute(value)}"` : name);
      }
      continue;
    }

    if (!allowedAttrs.has(name) || name.startsWith("on")) {
      continue;
    }

    if (ugc && (name === "class" || name === "target")) {
      continue;
    }

    if (name === "src" && !(tagName === "img" ? imageSrcOk(value, ugc) : YOUTUBE_EMBED.test(value))) {
      continue;
    }

    if ((name === "width" || name === "height") && !/^\d{1,4}$/.test(value)) {
      continue;
    }

    if (name === "type" && value !== "checkbox") {
      continue;
    }

    if (name === "href" && !SAFE_HREF_PATTERN.test(value)) {
      continue;
    }

    if (tagName === "a" && name === "rel") {
      continue;
    }

    attrs.push(`${name}="${escapeAttribute(value)}"`);
  }

  if (tagName === "a") {
    attrs.push(ugc ? 'rel="nofollow ugc noopener noreferrer" target="_blank"' : 'rel="noopener noreferrer"');
  }

  // Published task lists are read-only.
  if (tagName === "input") {
    attrs.push("disabled");
  }

  if (tagName === "img") {
    // Hotlinked: don't leak which page the reader is on to the image host.
    attrs.push('loading="lazy" decoding="async" referrerpolicy="no-referrer"');
  }

  if (tagName === "iframe") {
    attrs.push(
      'loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"',
    );
  }

  return attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
};

const renderNode = (node: ChildNode, ugc: boolean): string => {
  if (isText(node)) {
    return escapeText(node.data);
  }

  if (!isTag(node)) {
    return "";
  }

  const tagName = node.name.toLowerCase();
  if (DROPPED_CONTENT_TAGS.has(tagName)) {
    return "";
  }

  const children = node.children.map((child) => renderNode(child, ugc)).join("");
  if (!ALLOWED_TAGS.has(tagName) || (ugc && UGC_DROPPED_TAGS.has(tagName))) {
    return children;
  }

  // An embed or checkbox that failed validation is dropped entirely.
  if (tagName === "iframe" && !YOUTUBE_EMBED.test(node.attribs.src?.trim() ?? "")) {
    return "";
  }
  if (tagName === "input" && node.attribs.type !== "checkbox") {
    return "";
  }
  // An image without a valid https src is dropped entirely (no empty <img>).
  if (tagName === "img" && !imageSrcOk(node.attribs.src?.trim() ?? "", ugc)) {
    return "";
  }

  const attrs = renderAttrs(node, tagName, ugc);
  if (tagName === "iframe") {
    return `<iframe${attrs}></iframe>`;
  }
  if (VOID_TAGS.has(tagName)) {
    return `<${tagName}${attrs}>`;
  }

  return `<${tagName}${attrs}>${children}</${tagName}>`;
};

export const sanitizeRichHtml = (html: string, opts: { ugc?: boolean } = {}): string => {
  const document = parseDocument(html, {
    decodeEntities: true,
    lowerCaseAttributeNames: true,
    lowerCaseTags: true,
  });

  return document.children.map((node) => renderNode(node, !!opts.ugc)).join("");
};

/** Stored rich text (Markdown or TextEditor HTML) → safe HTML. `breaks`: single newlines become <br> (the editor's load mode). */
export const renderRichText = (value: string, breaks = false): string =>
  sanitizeRichHtml(String(marked.parse(value || "", { breaks })));

/** TextEditor's typography, shared with pages that show its content without the editor. */
export const RICH_TEXT_CLASS =
  "prose prose-lg dark:prose-invert max-w-none text-gray-700 dark:text-gray-200 leading-relaxed focus:outline-none min-h-55 sm:min-h-60 md:min-h-70 lg:min-h-80 prose-headings:text-gray-950 dark:prose-headings:text-white prose-strong:text-gray-950 dark:prose-strong:text-white prose-a:text-sky-600 dark:prose-a:text-sky-300 prose-a:font-medium prose-a:no-underline prose-a:hover:text-sky-500 dark:prose-a:hover:text-sky-200 prose-code:text-sky-700 dark:prose-code:text-sky-300 prose-code:bg-gray-100 dark:prose-code:bg-gray-950/70 prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded prose-code:before:content-none prose-code:after:content-none prose-pre:bg-gray-950 prose-pre:text-gray-200 dark:prose-pre:bg-white/4 prose-pre:border prose-pre:border-gray-950/5 dark:prose-pre:border-white/10 prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:font-mono prose-blockquote:border-sky-500/40 prose-blockquote:text-gray-600 dark:prose-blockquote:text-gray-300 prose-hr:border-gray-200 dark:prose-hr:border-gray-800";

/** A registered user's markdown post → safe HTML (strict UGC mode). Used by the public page and the editor preview. */
export const renderUserMarkdown = (markdown: string): string =>
  sanitizeRichHtml(marked.parse(markdown, { async: false, gfm: true }) as string, { ugc: true });

const BLOCK_TAGS = new Set(["p", "div", "li", "br", "h2", "h3", "h4", "blockquote", "pre", "tr", "aside", "summary"]);

/**
 * Rich-text HTML (TextEditor output) → plain text, for places that must stay
 * inline or short (e.g. inside a <button>). Plain-text input passes through.
 * The result is text, so render it with normal `{}` escaping - never set:html.
 */
export const toPlainText = (html: string): string => {
  const walk = (node: ChildNode): string => {
    if (isText(node)) return node.data;
    if (!isTag(node) || DROPPED_CONTENT_TAGS.has(node.name)) return "";
    const inner = node.children.map(walk).join("");
    return BLOCK_TAGS.has(node.name) ? ` ${inner} ` : inner;
  };
  return parseDocument(html, { decodeEntities: true }).children.map(walk).join("").replace(/\s+/g, " ").trim();
};

export const serializeJsonForHtml = (value: unknown): string => {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
};
