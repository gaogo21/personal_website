import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { request } from "node:http";
import { test } from "node:test";
import { openStore } from "../server/store.js";
import { renderDocument } from "../dist/prose.js";
import { articleHref, articleReferences } from "../dist/article-links.js";

const doc = (text) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});
test("article links track published references and backlinks across drafts, renames and withdrawals", () => {
  const store = openStore(":memory:");
  const linked = (id) => ({ type: "text", text: "引用文章", marks: [{ type: "link", attrs: { href: articleHref(id) } }] });
  const body = { type: "doc", content: [{ type: "paragraph", content: [linked("rhythm"), linked("rhythm"), linked("morning")] }] };
  const article = (id) => store.publicData().groups.flatMap(g => g.articles).find(a => a.id === id);
  try {
    assert.deepEqual(articleReferences(body, "morning"), ["rhythm"]);
    const live = store.saveArticle({ ...store.article("morning"), summary: "晨跑笔记", doc: body, action: "publish" });
    assert.deepEqual(article("morning").references, ["rhythm"]);
    assert.deepEqual(article("rhythm").backlinks, ["morning"]);
    const draft = store.saveArticle({ ...live, doc: doc("删除引用的草稿"), action: "draft" });
    assert.deepEqual(article("rhythm").backlinks, ["morning"]);
    assert.deepEqual(store.adminData().articles.find(a => a.id === live.id).references, []);
    const target = store.saveArticle({ ...store.article("rhythm"), title: "新的训练标题", summary: "训练笔记", action: "publish" });
    assert.equal(article("rhythm").title, "新的训练标题");
    store.saveArticle({ ...target, action: "withdraw" });
    assert.deepEqual(article("morning").references, []);
    assert.ok(!store.publicData().groups.flatMap(g => g.articles).some(a => a.id === "rhythm"));
    const html = renderDocument(body, { articles: new Map([["morning", article("morning")]]) });
    assert.ok(!html.includes(articleHref("rhythm")));
    store.saveArticle({ ...store.article("rhythm"), action: "publish" });
    assert.deepEqual(article("rhythm").backlinks, ["morning"]);
    store.saveArticle({ ...draft, action: "publish" });
    assert.deepEqual(article("rhythm").backlinks, []);
  } finally { store.db.close(); }
});

test("existing books, article ownership, draft isolation, revisions and durable publication", async () => {
  const directory = await mkdtemp(join(tmpdir(), "fieldnotes-store-"));
  const path = join(directory, "db.sqlite");
  let store = openStore(path);
  try {
    const seeded = store.adminData();
    assert.equal(
      seeded.groups.filter((g) => g.chapter === "reading").length,
      20,
    );
    assert.ok(
      seeded.articles.every((a) =>
        seeded.groups.some((g) => g.id === a.parent),
      ),
    );
    assert.equal(
      new Set([...seeded.groups, ...seeded.articles].map((e) => e.id)).size,
      seeded.groups.length + seeded.articles.length,
    );
    assert.throws(
      () => store.saveGroup({ chapter: "reading", title: "没有封面的书" }),
      /上传书籍/,
    );
    function uploadImage() {
      const id = randomUUID();
      store.db.prepare("INSERT INTO media VALUES(?,?,?)").run(id, "image/webp", Buffer.from("image"));
      return "/media/" + id;
    }
    const topic = { chapter: "training", title: "游泳", text: "每周泳池训练记录" };
    for (const chapter of ["study", "training"]) {
      assert.throws(() => store.saveGroup({ ...topic, chapter }), /主题封面/);
      assert.throws(() => store.saveGroup({ ...topic, chapter, image: uploadImage(), text: " " }), /主题简介/);
      assert.throws(() => store.saveGroup({ ...topic, chapter, image: uploadImage(), title: " " }), /名称/);
    }
    const group = store.saveGroup({ ...topic, image: uploadImage() });
    const input = {
      parent: group,
      title: "第一次训练",
      summary: "记录第一次下水训练。",
      image: uploadImage(),
      doc: doc("<一次训练>"),
      action: "draft",
    };
    assert.throws(
      () => store.saveArticle({ ...input, parent: "unknown" }),
      /所属/,
    );
    const publicDocs = () =>
      store.publicData().groups.find((g) => g.id === group).articles;
    for (const action of ["draft", "publish"]) {
      assert.throws(() => store.saveArticle({ ...input, image: "", action }), /文章封面/);
      assert.throws(() => store.saveArticle({ ...input, title: "", action }), /名称/);
      for (const summary of [undefined, "  "])
        assert.throws(() => store.saveArticle({ ...input, summary, action }), /文章简介/);
      assert.throws(() => store.saveArticle({ ...input, image: "/media/" + randomUUID(), action }), /已上传/);
    }
    const first = store.saveArticle(input);
    assert.equal(publicDocs().length, 0);
    assert.ok(!store.publicData().media.has(input.image.slice(7)));
    const live = store.saveArticle({ ...first, action: "publish" });
    assert.equal(live.state, "已发布");
    assert.throws(
      () => store.saveArticle({ ...first, action: "draft" }),
      /其他窗口/,
    );
    const pending = store.saveArticle({
      ...live,
      title: "修订标题",
      summary: "修订后的训练简介。",
      image: uploadImage(),
      action: "draft",
    });
    assert.equal(pending.state, "有未发布修改");
    assert.equal(publicDocs()[0].title, input.title);
    assert.equal(publicDocs()[0].summary, input.summary);
    assert.equal(publicDocs()[0].image, input.image);
    assert.ok(store.publicData().media.has(input.image.slice(7)));
    assert.ok(!store.publicData().media.has(pending.image.slice(7)));
    assert.equal(
      renderDocument(publicDocs()[0].doc),
      "<p>&lt;一次训练&gt;</p>",
    );
    store.db.close();
    store = openStore(path);
    assert.equal(publicDocs()[0].title, input.title);
    assert.equal(store.article(first.id).title, "修订标题");
    assert.equal(store.article(first.id).summary, pending.summary);
    assert.equal(store.article(first.id).image, pending.image);
    const updated = store.saveArticle({ ...pending, action: "publish" });
    assert.equal(publicDocs()[0].summary, pending.summary);
    store.saveArticle({ ...updated, action: "withdraw" });
    assert.equal(publicDocs().length, 0);
    const legacy = store.article("hackers-note-1");
    assert.throws(() => store.saveArticle({ ...legacy, action: "draft" }), /文章简介/);
    assert.equal(store.saveArticle({ ...legacy, action: "withdraw" }).state, "草稿");
    const badLink = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "入口",
              marks: [{ type: "link", attrs: { href: "javascript:void(0)" } }],
            },
          ],
        },
      ],
    };
    assert.throws(() => store.saveArticle({ ...input, doc: badLink }), /链接/);
  } finally {
    store.db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("training recommendation persists and follows publication order across drafts and withdrawals", async () => {
  const dir = await mkdtemp(join(tmpdir(), "training-feature-"));
  const path = join(dir, "db.sqlite");
  let store = openStore(path);
  try {
    const topicId = store.adminData().trainingTopicId;
    const feature = () => store.publicData().trainingFeature;
    assert.deepEqual(feature(), { topicId: "topic-running", articleId: "morning" });
    for (const id of ["topic-programming", "unknown", null])
      assert.throws(() => store.saveTrainingFeature({ topicId: id }), /健身记录/);
    const cover = randomUUID();
    store.db.prepare("INSERT INTO media VALUES(?,?,?)").run(cover, "image/webp", Buffer.from("image"));
    const input = { parent: topicId, title: "先建的草稿", summary: "本周训练", doc: doc("训练笔记"), image: "/media/" + cover };
    const draft = store.saveArticle({ ...input, action: "draft" });
    const later = store.saveArticle({ ...input, title: "先发布的训练", action: "publish" });
    assert.equal(feature().articleId, later.id);
    const live = store.saveArticle({ ...draft, action: "publish" });
    assert.equal(feature().articleId, live.id);
    const revised = store.saveArticle({ ...later, title: "未公开的标题", action: "draft" });
    assert.equal(feature().articleId, live.id);
    store.saveArticle({ ...live, action: "withdraw" });
    assert.equal(feature().articleId, revised.id);
    assert.equal(store.publicData().groups.find(g => g.id === topicId).articles.at(-1).title, later.title);
    store.saveTrainingFeature({ topicId: "topic-weekly" });
    store.saveArticle({ ...store.article("rhythm"), action: "withdraw" });
    assert.deepEqual(feature(), { topicId: "topic-weekly", articleId: null });
    store.saveTrainingFeature({ topicId: "" });
    const revision = store.publicData().revision;
    store.saveTrainingFeature({ topicId: "" });
    store.db.close();
    store = openStore(path);
    assert.equal(feature(), null);
    assert.equal(store.adminData().trainingTopicId, "");
    assert.equal(store.publicData().revision, revision);
  } finally {
    store.db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("admin login, same-origin writes, cover upload, public media and logout", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fieldnotes-http-"));
  const child = spawn(process.execPath, ["server/start.js"], {
    env: { ...process.env, FIELDNOTES_DATA: dir, PORT: "0", FIELDNOTES_HOST: "127.0.0.1", FIELDNOTES_PUBLIC_ORIGIN: "http://103.85.227.193:5186" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const closed = once(child, "close");
    child.kill();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  const [chunk] = await once(child.stdout, "data");
  const origin = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const rawStatus = (path, host, from) => new Promise((resolve, reject) => {
    const req = request(origin + path, { method: from ? 'POST' : 'GET', headers: { Host: host, ...(from ? { Origin: from, 'Content-Type': 'application/json' } : {}) } }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end(from ? '{}' : undefined);
  });
  assert.equal(await rawStatus('/api/session', '103.85.227.193:5186'), 200);
  assert.equal(await rawStatus('/api/session', 'unapproved.invalid:5186'), 403);
  assert.equal(await rawStatus('/api/setup', '103.85.227.193:5186', 'http://unapproved.invalid'), 403);
  assert.equal(await rawStatus('/api/setup', '103.85.227.193:5186', 'http://103.85.227.193:5186'), 400);
  let cookie = "";
  const post = (route, data, from = origin) =>
    fetch(origin + "/api/" + route, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: from,
        Cookie: cookie,
      },
      body: JSON.stringify(data),
    });
  assert.equal((await fetch(origin + "/api/admin/catalog")).status, 401);
  assert.equal((await post("admin/image-generation/jobs", { book: { title: "书名" } })).status, 401);
  for (const route of ["admin/image-generation/settings", "admin/image-generation/jobs", "admin/github", "admin/ocr"])
    assert.equal((await fetch(origin + "/api/" + route)).status, 401);
  const password = randomUUID();
  const credentials = { username: "站长.notes", password };
  assert.equal(
    (await post("setup", credentials, "http://unrelated.invalid")).status,
    403,
  );
  for (const username of [undefined, "", "   ", "a".repeat(65), "bad\u0000name"]) {
    assert.equal((await post("setup", { username, password })).status, 400);
  }
  assert.equal((await (await fetch(origin + "/api/session")).json()).setup, true);
  const setup = await post("setup", { ...credentials, username: "  " + credentials.username + "  " });
  assert.equal(setup.status, 200);
  cookie = setup.headers.get("set-cookie").split(";")[0];
  assert.equal((await post("admin/image-generation/jobs", { book: { title: "" } })).status, 400);
  assert.equal((await post("admin/image-generation/jobs", { book: { title: "书名" } }, "http://unrelated.invalid")).status, 403);
  assert.equal((await post("setup", credentials)).status, 409);
  const persisted = openStore(join(dir, "content.sqlite"));
  try {
    assert.equal(persisted.getSetting("admin_username"), credentials.username);
  } finally { persisted.db.close(); }
  const image = await readFile(new URL("../dist/assets/edition/thumbs/hackers.webp", import.meta.url));
  const pastedId = randomUUID();
  const retryImage = (bytes) => fetch(origin + "/api/admin/media", {
    method: "POST",
    headers: {Origin:origin,Cookie:cookie,"Content-Type":"image/webp","X-Image-Id":pastedId},
    body:bytes
  });
  for (let attempt=0;attempt<2;attempt++) {
    const uploaded = await retryImage(image);
    assert.equal(uploaded.status,201);
    assert.equal((await uploaded.json()).id,pastedId);
  }
  const other = await readFile(new URL("../dist/assets/edition/blue-site.webp", import.meta.url));
  assert.equal((await retryImage(other)).status,409);
  const upload = await fetch(origin + "/api/admin/media", {
    method: "POST",
    headers: { Origin: origin, Cookie: cookie, "Content-Type": "image/webp" },
    body: image,
  });
  assert.equal(upload.status, 201);
  const media = await upload.json();
  assert.equal((await fetch(origin + media.url)).status, 404);
  assert.equal(
    (
      await post("admin/groups", {
        chapter: "reading",
        title: "测试书",
        image: media.url,
      })
    ).status,
    200,
  );
  const cover = await fetch(origin + media.url);
  assert.equal(cover.headers.get("content-type"), "image/webp");
  assert.equal(cover.status, 200);
  assert.equal((await post("admin/logout", {})).status, 200);
  assert.equal(
    (
      await fetch(origin + "/api/admin/catalog", {
        headers: { Cookie: cookie },
      })
    ).status,
    401,
  );
  assert.equal((await post("login", { ...credentials, password: "invalid" })).status, 401);
  assert.equal((await post("login", { username: "other", password })).status, 401);
  assert.equal((await post("login", { username: "admin", password })).status, 401);
  assert.equal((await post("login", { password })).status, 401);
  assert.equal((await post("login", credentials)).status, 200);
  assert.equal((await post("login", { ...credentials, username: " " + credentials.username + " " })).status, 200);

  // Databases created before custom usernames only contain the password hash.
  const legacy = openStore(join(dir, "content.sqlite"));
  try { legacy.db.prepare("DELETE FROM settings WHERE key='admin_username'").run(); }
  finally { legacy.db.close(); }
  assert.equal((await post("login", { username: "admin", password })).status, 200);
  assert.equal((await post("login", credentials)).status, 401);
});

test("concurrent initialization stores one matching username and password without overwriting the winner", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "fieldnotes-setup-"));
  const child = spawn(process.execPath, ["server/start.js"], {
    env: { ...process.env, FIELDNOTES_DATA: dir, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    const closed = once(child, "close");
    child.kill();
    await closed;
    await rm(dir, { recursive: true, force: true });
  });
  const [chunk] = await once(child.stdout, "data");
  const origin = String(chunk).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const post = (route, data) => fetch(origin + "/api/" + route, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(data),
  });
  const candidates = [
    { username: "first-owner", password: randomUUID() },
    { username: "second-owner", password: randomUUID() },
  ];
  const results = await Promise.all(candidates.map(account => post("setup", account)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  const winner = candidates[results.findIndex(r => r.status === 200)];
  const loser = candidates.find(account => account !== winner);
  assert.equal((await post("login", winner)).status, 200);
  assert.equal((await post("login", loser)).status, 401);
  assert.equal((await post("login", { username: winner.username, password: loser.password })).status, 401);
});
