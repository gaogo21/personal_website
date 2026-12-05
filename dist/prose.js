import { linkedArticleId } from "./article-links.js";

export function escapeHtml(value = "") {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
// Documents are normalized against the original editor schema on every write.
export function renderDocument(node, options = {}) {
  if (!node) return "";
  const a = node.attrs || {};
  const parts = (node.content || []).map(child => renderDocument(child, options)).join("");
  const align = a.textAlign
    ? ' style="text-align:' + escapeHtml(a.textAlign) + '"'
    : "";
  if (node.type === "text") {
    let text = escapeHtml(node.text);
    const styles = [];
    for (const m of node.marks || []) {
      const tag = { bold: "strong", italic: "em", strike: "s", code: "code" }[
        m.type
      ];
      if (tag) text = "<" + tag + ">" + text + "</" + tag + ">";
      else if (m.type === "link") {
        const id = linkedArticleId(m.attrs.href);
        const unavailable = id && options.articles && !options.articles.has(id);
        if (!unavailable)
          text = '<a href="' + escapeHtml(m.attrs.href) + '">' + text + "</a>";
      }
      else {
        const style =
          m.type === "fontSize"
            ? "font-size:" + m.attrs.px + "px"
            : (m.type === "textColor" ? "color:" : "background-color:") +
              m.attrs.color;
        styles.push(style);
      }
    }
    if (styles.length)
      text = '<span style="' + escapeHtml(styles.join(";")) + '">' + text + "</span>";
    return text;
  }
  switch (node.type) {
    case "doc":
      return parts;
    case "paragraph":
      return "<p" + align + ">" + parts + "</p>";
    case "heading":
      return (
        "<h" +
        a.level +
        ' id="' +
        escapeHtml(a.id) +
        '"' +
        align +
        ">" +
        parts +
        "</h" +
        a.level +
        ">"
      );
    case "hardBreak":
      return "<br>";
    case "horizontalRule":
      return "<hr>";
    case "codeBlock":
      return (
        "<pre" +
        align +
        '><code class="language-' +
        escapeHtml(a.language) +
        '">' +
        parts +
        "</code></pre>"
      );
    case "orderedList":
      return '<ol start="' + a.start + '">' + parts + "</ol>";
    case "table":
      return (
        '<div class="prose-table"><table><tbody>' +
        parts +
        "</tbody></table></div>"
      );
    case "image":
    case "video": {
      const url = escapeHtml(options.mediaUrl?.(a.mediaId) || "/media/" + a.mediaId);
      const asset =
        node.type === "image"
          ? '<img src="' +
            url +
            '" alt="' +
            escapeHtml(a.alt) +
            '" loading="lazy">'
          : '<video controls preload="metadata" src="' + url + '"></video>';
      return (
        "<figure>" +
        asset +
        (a.caption
          ? "<figcaption>" + escapeHtml(a.caption) + "</figcaption>"
          : "") +
        "</figure>"
      );
    }
    default: {
      const tag = {
        bulletList: "ul",
        blockquote: "blockquote",
        listItem: "li",
        tableRow: "tr",
        tableCell: "td",
        tableHeader: "th",
      }[node.type];
      return tag ? "<" + tag + ">" + parts + "</" + tag + ">" : "";
    }
  }
}
