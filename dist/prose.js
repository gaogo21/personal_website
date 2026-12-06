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
    case "codeBlock": {
      const text = (node.content || []).map(child => child.text || '').join('');
      const language = escapeHtml(a.language || 'plaintext');
      const lines = Array.from({ length: text.split('\n').length }, (_, i) => i + 1).join('\n');
      return `<div class="code-window reading-code" data-language="${language}">
        <div class="code-header"><span class="code-window-controls" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="code-copy-feedback" role="status" aria-live="polite"></span><button type="button" class="code-copy" aria-label="复制代码" title="复制代码"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg></button></div>
        <div class="code-scroll"><div class="code-lines" aria-hidden="true" data-lines="${text.split('\n').length}">${lines}</div><pre><code class="hljs language-${language}">${escapeHtml(text)}</code></pre></div></div>`;
    }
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
