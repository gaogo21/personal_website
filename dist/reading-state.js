// Reading URLs identify content by stable IDs, independent of its title.
export function readingHref({ chapter, group, article } = {}) {
  const params = new URLSearchParams();
  if (article) params.set("article", article);
  else if (group) params.set("group", group);
  else if (chapter) params.set("chapter", chapter);
  return "/read/" + (params.size ? "?" + params : "");
}

export function resolveReading(groups, chapters, params) {
  const articleId = params.get("article"), groupId = params.get("group");
  if (articleId) {
    const group = groups.find(g => g.articles.some(a => a.id === articleId));
    return group ? { chapter: group.chapter, group, article: group.articles.find(a => a.id === articleId) }
      : { error: "这篇文章尚未发布或已撤回。" };
  }
  if (groupId) {
    const group = groups.find(g => g.id === groupId);
    return group ? { chapter: group.chapter, group } : { error: "这个目录暂不可访问。" };
  }
  const chapter = params.get("chapter") || "study";
  return chapters.some(c => c.id === chapter) ? { chapter } : { error: "这个主题暂不可访问。" };
}
