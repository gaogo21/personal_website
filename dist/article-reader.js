import { escapeHtml as esc, renderDocument } from "./prose.js";
import { articleHref } from "./article-links.js";

export function articleContents(entry, chapter, articles, mediaUrl) {
  const list = (label, ids) => {
    const targets = (ids || []).map(id => articles.get(id)).filter(Boolean);
    if (!targets.length) return "";
    return `<section class="article-references" aria-label="${label}"><h3>${label}</h3>${targets.map(target =>
      `<a href="${esc(articleHref(target.id))}"><span>${esc(target.title)}</span><span aria-hidden="true">↗</span></a>`).join("")}</section>`;
  };
  return `<div class="reader-eyebrow">${esc(entry.subtitle || chapter.title)}</div>
    <h2 id="entry-title">${esc(entry.title || "未命名文章")}</h2>
    ${entry.summary || entry.text ? `<p>${esc(entry.summary || entry.text)}</p>` : ""}
    ${entry.doc ? `<div class="article-prose">${renderDocument(entry.doc, { articles, mediaUrl })}</div>` : ""}
    ${list("本文引用", entry.references)}${list("引用本文", entry.backlinks)}`;
}
