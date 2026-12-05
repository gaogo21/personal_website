export const articleHref = (id) => "/?article=" + encodeURIComponent(id);

export function linkedArticleId(href) {
  if (typeof href !== "string" || !href.startsWith("/?")) return null;
  const id = new URLSearchParams(href.slice(2)).get("article");
  return id && /^[\w-]{1,160}$/.test(id) ? id : null;
}

export function articleReferences(doc, ownId) {
  const ids = new Set();
  function visit(node) {
    for (const mark of node?.marks || []) {
      const id = mark.type === "link" && linkedArticleId(mark.attrs?.href);
      if (id && id !== ownId) ids.add(id);
    }
    node?.content?.forEach(visit);
  }
  visit(doc);
  return [...ids];
}
