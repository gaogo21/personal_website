import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {repositoryName, webLink} from "./lookups.js";
import { entries } from "./seed.js";
import { normalizeDocument } from "./contract.mjs";
import { articleReferences } from "../dist/article-links.js";

export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new Problem(status, message);
};
const docOf = (paragraphs) => ({
  type: "doc",
  content: paragraphs
    .filter(Boolean)
    .map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});
function field(input, key, limit, required = false) {
  const value = input[key] ?? "";
  if (
    typeof value !== "string" ||
    value.length > limit ||
    (required && !value.trim())
  )
    fail(400, "请填写有效的名称或文字，并检查长度。");
  return value.trim();
}
export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY,chapter TEXT NOT NULL,data TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS articles (id TEXT PRIMARY KEY,parent TEXT NOT NULL REFERENCES groups(id),draft TEXT NOT NULL,published TEXT,version INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS articles_parent ON articles(parent);
    CREATE TABLE IF NOT EXISTS media (id TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);`);
  const getSetting = (key) =>
    db.prepare("SELECT value FROM settings WHERE key=?").get(key)?.value;
  const insertGroup = db.prepare(
    "INSERT INTO groups(id,chapter,data) VALUES(?,?,?)",
  );
  const insertArticle = db.prepare(
    "INSERT INTO articles(id,parent,draft,published) VALUES(?,?,?,?)",
  );
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function seedArticle(id, parent, title, paragraphs, related = []) {
    const value = JSON.stringify({ title, doc: docOf(paragraphs), related });
    insertArticle.run(id, parent, value, value);
  }
  transaction(() => {
    if (getSetting("revision")) return;
    for (const { notes, body, ...e } of entries.filter((e) =>
      ["reading", "works"].includes(e.chapter),
    )) {
      insertGroup.run(e.id, e.chapter, JSON.stringify(e));
      if (notes)
        notes.forEach(([title, text], i) =>
          seedArticle(e.id + "-note-" + (i + 1), e.id, title, [text]),
        );
      if (body) seedArticle(e.id + "-detail", e.id, e.title, [body], e.related);
    }
    const topics = [
      [
        "topic-reading-design",
        "阅读与设计",
        "study",
        ["sketch", "interface", "margin"],
      ],
      ["topic-programming", "程序与调试", "study", ["debug"]],
      ["topic-running", "晨跑手记", "training", ["morning"]],
      ["topic-weekly", "训练节奏", "training", ["rhythm"]],
    ];
    for (const [id, title, chapter, ids] of topics) {
      const source = entries.find((e) => e.id === ids[0]);
      insertGroup.run(
        id,
        chapter,
        JSON.stringify({
          id,
          title,
          chapter,
          kind: "主题",
          text: source.text,
          author: "",
          en: "",
          related: [],
          image: source.image,
          thumbnail: "assets/edition/thumbs/" + source.id + ".webp",
          print: source.id,
        }),
      );
      for (const key of ids) {
        const e = entries.find((item) => item.id === key);
        seedArticle(key, id, e.title, [e.text, e.body], e.related);
      }
    }
    db.prepare("INSERT INTO settings VALUES('revision','1')").run();
  });
  const bump = () =>
    db.exec(
      "UPDATE settings SET value=CAST(value AS INTEGER)+1 WHERE key='revision'",
    );
  // Older editions displayed the parent cover for each article. Snapshot it
  // independently in both versions, preserving unpublished edits.
  transaction(() => {
    if (getSetting("article-covers")) return;
    db.exec(`UPDATE articles SET
      draft = CASE WHEN json_extract(draft,'$.image') IS NULL
        THEN json_set(draft,'$.image',json_extract(groups.data,'$.image')) ELSE draft END,
      published = CASE WHEN published IS NOT NULL AND json_extract(published,'$.image') IS NULL
        THEN json_set(published,'$.image',json_extract(groups.data,'$.image')) ELSE published END
      FROM groups WHERE articles.parent=groups.id`);
    db.prepare("INSERT INTO settings VALUES('article-covers','1')").run();
    bump();
  });
  transaction(() => {
    if (getSetting("training-feature") !== undefined) return;
    db.exec(`ALTER TABLE articles ADD COLUMN publication_revision INTEGER NOT NULL DEFAULT 0;
      INSERT INTO settings VALUES('training-feature', COALESCE(
        (SELECT id FROM groups WHERE chapter='training' ORDER BY rowid LIMIT 1), ''));`);
    bump();
  });
  function saveTrainingFeature({ topicId }) {
    return transaction(() => {
      if (
        typeof topicId !== "string" ||
        (topicId && !db.prepare("SELECT 1 FROM groups WHERE id=? AND chapter='training'").get(topicId))
      ) fail(400, "请选择健身记录中的主题。");
      if (getSetting("training-feature") !== topicId) {
        db.prepare("UPDATE settings SET value=? WHERE key='training-feature'").run(topicId);
        bump();
      }
      return topicId;
    });
  }
  function coverImage(value, current, missingMessage) {
    const image = value === undefined ? current : value;
    if (!image) fail(400, missingMessage);
    if (image !== current) {
      const match =
        typeof image === "string" && /^\/media\/([\da-f-]{36})$/.exec(image);
      if (
        !match ||
        !db
          .prepare("SELECT 1 FROM media WHERE id=? AND mime LIKE 'image/%'")
          .get(match[1])
      )
        fail(400, "请选择已上传的图片。");
    }
    return image;
  }
  function groups() {
    return db
      .prepare("SELECT data,version FROM groups ORDER BY rowid")
      .all()
      .map((r) => ({ ...JSON.parse(r.data), version: r.version }));
  }
  function saveGroup(input) {
    return transaction(() => {
      const old =
        input.id && db.prepare("SELECT * FROM groups WHERE id=?").get(input.id);
      if (input.id && !old) fail(404, "条目不存在。");
      if (old && input.version !== old.version)
        fail(409, "内容已在其他窗口更新，请重新打开再编辑。");
      const chapter = old?.chapter || input.chapter;
      if (!["reading", "works", "study", "training"].includes(chapter))
        fail(400, "请选择有效的板块。");
      const prior = old ? JSON.parse(old.data) : {};
      const id = old?.id || randomUUID();
      const isTopic = chapter === "study" || chapter === "training";
      const catalogCover = chapter === "reading" && typeof input.image === "string" &&
        /^https:\/\/covers\.openlibrary\.org\/b\/(?:id\/[1-9]\d{0,11}|isbn\/(?:\d{9}[\dX]|\d{13}))-L\.jpg\?default=false$/.test(input.image);
      const image = catalogCover ? input.image : coverImage(
        input.image,
        prior.image ||
          (chapter === "works" ? "assets/edition/blue-site.webp" : undefined),
        chapter === "reading" ? "请上传书籍正面封面。" : "请上传主题封面。",
      );
      const text = field(input, "text", 4000);
      if (isTopic && !text) fail(400, "请填写主题简介。");
      const data = {
        ...prior,
        id,
        chapter,
        kind: { reading: "藏书", works: "项目" }[chapter] || "主题",
        title: field(input, "title", 160, true),
        author: field(input, "author", 160),
        text,
        en: field({ ...prior, ...input }, "en", 180),
        category: field({ ...prior, ...input }, "category", 80),
        subtitle: field({ ...prior, ...input }, "subtitle", 160),
        related: prior.related || [],
        image,
        thumbnail: image === prior.image ? prior.thumbnail || image : image,
      };
      if (chapter === "works") {
        const repo = field({...prior,...input}, "repoUrl", 2048);
        const demo = field({...prior,...input}, "demoUrl", 2048);
        if (repo && !repositoryName(repo)) fail(400, "请填写有效的 GitHub 仓库地址。");
        if (demo && !webLink(demo)) fail(400, "演示地址须为有效的网页链接。");
        data.repoUrl = repo ? "https://github.com/" + repositoryName(repo) : "";
        data.demoUrl = webLink(demo);
        if (data.repoUrl && db.prepare("SELECT id FROM groups WHERE chapter='works' AND lower(json_extract(data,'$.repoUrl'))=lower(?) AND id<>?").get(data.repoUrl,id))
          fail(409, "这个仓库已有项目，可以在原项目下继续写文章。");
      }
      if (old)
        db.prepare("UPDATE groups SET data=?,version=version+1 WHERE id=?").run(
          JSON.stringify(data),
          id,
        );
      else insertGroup.run(id, chapter, JSON.stringify(data));
      bump();
      return id;
    });
  }
  function article(id) {
    const r = db.prepare("SELECT * FROM articles WHERE id=?").get(id);
    if (!r) fail(404, "文章不存在。");
    return {
      id,
      parent: r.parent,
      ...JSON.parse(r.draft),
      version: r.version,
      state: stateOf(r),
      references: articleReferences(JSON.parse(r.draft).doc, id),
    };
  }
  function stateOf(row) {
    return !row.published
      ? "草稿"
      : row.draft === row.published
        ? "已发布"
        : "有未发布修改";
  }
  function adminData() {
    return {
      trainingTopicId: getSetting("training-feature"),
      groups: groups(),
      articles: db
        .prepare("SELECT * FROM articles ORDER BY rowid")
        .all()
        .map((r) => {
          const { title, image, doc } = JSON.parse(r.draft);
          return {
            id: r.id,
            parent: r.parent,
            title,
            image,
            references: articleReferences(doc, r.id),
            state: stateOf(r),
            version: r.version,
          };
        }),
    };
  }
  function validateMedia(node) {
    if (["image", "video"].includes(node.type)) {
      const exists = (id, type) =>
        db
          .prepare("SELECT 1 FROM media WHERE id=? AND mime LIKE ?")
          .get(id, type + "/%");
      if (
        !exists(node.attrs.mediaId, node.type) ||
        (node.attrs.posterMediaId && !exists(node.attrs.posterMediaId, "image"))
      )
        fail(400, "正文引用的媒体不存在。");
    }
    node.content?.forEach(validateMedia);
  }
  function saveArticle(input) {
    return transaction(() => {
      const old = input.id && article(input.id);
      if (old && old.version !== input.version)
        fail(409, "这篇文章已在其他窗口修改，请重新打开后编辑。");
      const parent = old?.parent || input.parent;
      if (
        typeof parent !== "string" ||
        !db.prepare("SELECT id FROM groups WHERE id=?").get(parent)
      )
        fail(400, "先选择文章所属的书籍或主题。");
      let doc;
      try {
        doc = normalizeDocument(input.doc);
      } catch (error) {
        fail(400, error.message);
      }
      validateMedia(doc);
      const title = field(input, "title", 240, true);
      const image = coverImage(input.image, old?.image, "请上传文章封面。");
      if (!["publish", "draft", "withdraw"].includes(input.action))
        fail(400, "请选择保存方式。");
      if (input.action === "withdraw" && (!old || old.state === "草稿"))
        fail(400, "只能撤回已发布的文章。");
      const summary = input.action === "withdraw" ? old.summary : field(input, "summary", 4000);
      if (input.action !== "withdraw" && !summary)
        fail(400, "请填写文章简介。");
      if (input.action === "publish" && !doc.content.length)
        fail(400, "请先填写正文。");
      const draft = JSON.stringify({
        title,
        summary,
        doc,
        related: old?.related || [],
        image,
      });
      const id = old?.id || randomUUID();
      if (old) {
        db.prepare(
          "UPDATE articles SET draft=?,published=CASE ? WHEN 'publish' THEN ? WHEN 'withdraw' THEN NULL ELSE published END,version=version+1 WHERE id=?",
        ).run(draft, input.action, draft, id);
      } else
        insertArticle.run(
          id,
          parent,
          draft,
          input.action === "publish" ? draft : null,
        );
      if (input.action !== "draft") bump();
      if (input.action === "publish")
        db.prepare("UPDATE articles SET publication_revision=? WHERE id=?")
          .run(Number(getSetting("revision")), id);
      return article(id);
    });
  }
  let cache;
  function publicData() {
    const revision = getSetting("revision");
    if (cache?.revision === revision) return cache;
    const catalog = groups().map(({ version, ...g }) => ({
      ...g,
      articles: [],
    }));
    const byId = new Map(catalog.map((g) => [g.id, g]));
    const media = new Set();
    function collect(node) {
      if (node.attrs?.mediaId) media.add(node.attrs.mediaId);
      if (node.attrs?.posterMediaId) media.add(node.attrs.posterMediaId);
      node.content?.forEach(collect);
    }
    for (const g of catalog)
      for (const image of [g.image, g.thumbnail])
        if (image?.startsWith("/media/")) media.add(image.slice(7));
    for (const r of db
      .prepare(
        "SELECT id,parent,published FROM articles WHERE published IS NOT NULL ORDER BY rowid",
      )
      .all()) {
      const data = JSON.parse(r.published);
      if (data.image?.startsWith("/media/")) media.add(data.image.slice(7));
      collect(data.doc);
      byId.get(r.parent).articles.push({ id: r.id, ...data });
    }
    const published = catalog.flatMap(group => group.articles);
    const articleById = new Map(published.map(article => [article.id, article]));
    for (const article of published) {
      article.references = articleReferences(article.doc, article.id).filter(id => articleById.has(id));
      article.backlinks = [];
    }
    for (const article of published)
      for (const id of article.references) articleById.get(id).backlinks.push(article.id);
    const topicId = getSetting("training-feature");
    let trainingFeature = null;
    if (topicId && byId.has(topicId)) {
      // Older editions only retained insertion order for published articles.
      const latest = db.prepare(`SELECT id FROM articles WHERE parent=? AND published IS NOT NULL
        ORDER BY publication_revision DESC, rowid DESC LIMIT 1`).get(topicId);
      trainingFeature = { topicId, articleId: latest?.id ?? null };
    }
    cache = { revision, groups: catalog, media, trainingFeature };
    return cache;
  }
  return {
    db,
    getSetting,
    adminData,
    article,
    saveArticle,
    saveGroup,
    saveTrainingFeature,
    publicData,
  };
}
