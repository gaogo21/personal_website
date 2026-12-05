import { chapters, chapterById, number, thumbnail } from "./chapters.js";
export { chapters, chapterById, number, thumbnail };

let groups = [];
export let trainingFeature = null;
if (typeof window !== "undefined") {
  const response = await fetch("/api/site", { cache: "no-store" });
  if (!response.ok) throw new Error("个人志内容暂时无法载入。");
  const site = await response.json();
  groups = site.groups;
  trainingFeature = site.trainingFeature;
  let reloading = false;
  const checkEdition = async () => {
    if (document.hidden || reloading || document.querySelector("dialog[open]"))
      return;
    try {
      const res = await fetch("/api/revision", { cache: "no-store" });
      if (
        res.ok &&
        (await res.json()).revision !== site.revision &&
        !reloading &&
        !document.querySelector("dialog[open]")
      ) {
        reloading = true;
        location.reload();
      }
    } catch {
      /* Keep the currently readable edition while offline. */
    }
  };
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) checkEdition();
  });
  document.addEventListener("visibilitychange", checkEdition);
  document.addEventListener("close", checkEdition, true);
  setInterval(checkEdition, 12000);
  if ("BroadcastChannel" in window) {
    const updates = new BroadcastChannel("fieldnotes-publication");
    updates.onmessage = checkEdition;
  }
}
export const inChapter = (id) => groups.filter((group) => group.chapter === id);
const articles = groups.flatMap((group) =>
  (group.articles || []).map((article) => ({
    ...article,
    parent: group.id,
    chapter: group.chapter,
    kind: "文章",
    text: article.summary,
    image: article.image || group.image,
    thumbnail:
      article.image && article.image !== group.image
        ? article.image
        : thumbnail(group),
    subtitle: group.title,
    related: article.related || [],
  })),
);
export const entries = [...groups, ...articles];
export const entryById = new Map(entries.map((entry) => [entry.id, entry]));
