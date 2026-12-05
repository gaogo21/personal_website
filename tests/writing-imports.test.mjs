import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import { githubProject, repositoryName } from "../server/lookups.js";
import { openStore } from "../server/store.js";
import { recognize, ocrSettings } from "../server/ocr.js";

test("repository import handles metadata, rate limiting and unavailable repositories", async (t) => {
  const responses = [
    Response.json({
      name: "notes",
      html_url: "https://github.com/example/notes",
      language: "JS",
      description: "笔记",
      homepage: "https://example.org",
    }),
    new Response(null, { status: 403 }),
    new Response(
      '<meta name="octolytics-dimension-repository_nwo" content="example/notes"><meta property="og:title" content="GitHub - example/notes: Study &amp; Draw">',
    ),
    new Response(null, { status: 404 }),
  ];
  const requests = t.mock.method(globalThis, "fetch", async () =>
    responses.shift(),
  );
  assert.equal(
    (await githubProject("https://github.com/example/notes.git")).subtitle,
    "JS",
  );
  assert.equal(
    (await githubProject("https://github.com/example/notes")).text,
    "Study & Draw",
  );
  await assert.rejects(githubProject("https://github.com/example/private"), {
    status: 404,
  });
  assert.equal(repositoryName("https://github.com/example/.git"), "");
  await assert.rejects(githubProject("https://example.org/github.com"), {
    status: 400,
  });
  assert.equal(requests.mock.callCount(), 4);
});

test("imported covers, duplicate repositories and workshop links use the same public catalog", (t) => {
  const store = openStore(":memory:");
  t.after(() => store.db.close());
  const image = "https://covers.openlibrary.org/b/id/42-L.jpg?default=false";
  const id = store.saveGroup({ chapter: "reading", title: "新书", image });
  const project = {
    chapter: "works",
    title: "小工具",
    repoUrl: "https://github.com/example/notes.git",
    demoUrl: "https://example.org/demo",
  };
  const projectId = store.saveGroup(project);
  const { groups } = store.publicData();
  assert.equal(groups.find((g) => g.id === id).thumbnail, image);
  assert.equal(
    groups.find((g) => g.id === projectId).repoUrl,
    "https://github.com/example/notes",
  );
  assert.throws(
    () =>
      store.saveGroup({
        ...project,
        repoUrl: "https://github.com/EXAMPLE/notes",
      }),
    { status: 409 },
  );
  assert.throws(
    () => store.saveGroup({ ...project, repoUrl: "", demoUrl: "not-a-url" }),
    { status: 400 },
  );
  assert.throws(
    () =>
      store.saveGroup({
        chapter: "training",
        title: "健身",
        text: "主题",
        image,
      }),
    { status: 400 },
  );
  assert.throws(
    () =>
      store.saveGroup({
        chapter: "reading",
        title: "无效",
        image: "https://example.org/img.jpg",
      }),
    { status: 400 },
  );
});

test("cloud handwriting uses explicit settings and respects the local monthly cap", async (t) => {
  const settings = {
    FIELDNOTES_OCR_PROVIDER: "baidu",
    FIELDNOTES_OCR_MONTHLY_LIMIT: "1",
    BAIDU_OCR_API_KEY: "fixture",
    BAIDU_OCR_SECRET_KEY: "fixture",
  };
  for (const [key, value] of Object.entries(settings)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  const store = openStore(":memory:");
  t.after(() => store.db.close());
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push(url);
    if (url.includes("/token"))
      return Response.json({ access_token: "fixture-token", expires_in: 3600 });
    const frame = sharp(Buffer.from(options.body.get("image"), "base64"));
    assert.equal((await frame.metadata()).width, 2300);
    assert.equal((await frame.raw().toBuffer())[0], 255);
    return Response.json({
      words_result: [{ words: "今日训练" }, { words: "5.8 km" }],
    });
  });
  assert.match(ocrSettings().notice, /百度/);
  await assert.rejects(recognize(Buffer.from("bad"), "", store.db), {
    status: 400,
  });
  const png = await sharp({
    create: { width: 2300, height: 32, channels: 4, background: "#00000000" },
  })
    .png()
    .toBuffer();
  assert.equal((await recognize(png, "", store.db)).text, "今日训练\n5.8 km");
  await assert.rejects(recognize(png, "", store.db), { status: 429 });
  assert.equal(calls.length, 2);
});
