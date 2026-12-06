import http from "node:http";
import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, realpathSync, createReadStream } from "node:fs";
import { stat, realpath } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import {githubProject} from "./lookups.js";
import {ocrSettings, recognize} from "./ocr.js";
import { openStore, Problem } from "./store.js";
import { createImageGeneration } from "./image-generation.js";

const root = realpathSync(fileURLToPath(new URL("../dist/", import.meta.url)));
const directory = resolve(
  process.env.FIELDNOTES_DATA ||
    fileURLToPath(new URL("../.fieldnotes/", import.meta.url)),
);
mkdirSync(directory, { recursive: true, mode: 0o700 });
const store = openStore(resolve(directory, "content.sqlite"));
const { db } = store;
const listenHost = process.env.FIELDNOTES_HOST || "127.0.0.1";
const publicOrigin = process.env.FIELDNOTES_PUBLIC_ORIGIN
  ? new URL(process.env.FIELDNOTES_PUBLIC_ORIGIN)
  : null;
if (publicOrigin && (!['http:', 'https:'].includes(publicOrigin.protocol) || publicOrigin.username || publicOrigin.password || publicOrigin.pathname !== '/' || publicOrigin.search || publicOrigin.hash))
  throw new Error('FIELDNOTES_PUBLIC_ORIGIN must be an HTTP(S) origin.');
const imageGeneration = createImageGeneration(store, directory);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const derive = promisify(scrypt);
const bad = (status, message) => {
  throw new Problem(status, message);
};
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".md": "text/plain",
};
const attempts = new Map();
async function read(req, max) {
  if (Number(req.headers["content-length"]) > max)
    bad(413, "文件超过大小限制。");
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > max) bad(413, "文件超过大小限制。");
    parts.push(part);
  }
  return Buffer.concat(parts, size);
}
async function json(req) {
  if (req.headers["content-type"]?.split(";")[0] !== "application/json")
    bad(415, "请发送 JSON。");
  try {
    const object = JSON.parse((await read(req, 2300000)).toString());
    if (object && typeof object === "object" && !Array.isArray(object))
      return object;
  } catch (e) {
    if (e instanceof Problem) throw e;
  }
  bad(400, "数据格式不正确。");
}
function session(req) {
  const key = /(?:^|;\s*)fieldnotes=([a-f0-9]{64})(?:;|$)/.exec(
    req.headers.cookie || "",
  )?.[1];
  return (
    key &&
    db
      .prepare("SELECT token FROM sessions WHERE token=? AND expires>?")
      .get(hash(key), Date.now())?.token
  );
}
function reply(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
const ttl = 60 * 60 * 24 * 7;
async function authenticate(req, res, setup) {
  const body = await json(req);
  const auth = store.getSetting("credential");
  const address = req.socket.remoteAddress;
  const now = Date.now();
  const record = attempts.get(address);
  if (record && record.until > now && record.count >= 12)
    bad(429, "尝试次数较多，请稍后再试。");
  if (setup && auth) bad(409, "管理员已创建，请登录。");
  if (!setup && !auth) bad(409, "请先创建管理员账号。");
  const username = typeof body.username === "string" ? body.username.trim() : "";
  if (setup && (!username || username.length > 64 || /[\u0000-\u001f\u007f-\u009f]/u.test(username)))
    bad(400, "请输入 1 至 64 个字符的管理员用户名，不能包含控制字符。");
  if (
    typeof body.password !== "string" ||
    body.password.length > 256 ||
    (setup && body.password.length < 10)
  )
    bad(400, "请使用 10 至 256 个字符的密码。");
  const [salt, expected] = setup
    ? [randomBytes(16).toString("hex")]
    : auth.split(".");
  const key = await derive(body.password, salt, 64);
  if (setup) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!db.prepare("INSERT OR IGNORE INTO settings VALUES('credential',?)")
        .run(salt + "." + key.toString("hex")).changes)
        bad(409, "管理员已创建，请登录。");
      db.prepare("INSERT OR REPLACE INTO settings VALUES('admin_username',?)").run(username);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  } else if (!timingSafeEqual(key, Buffer.from(expected, "hex")) || username !== (store.getSetting("admin_username") ?? "admin")) {
    attempts.set(address, {
      until: record?.until > now ? record.until : now + 900000,
      count: record?.until > now ? record.count + 1 : 1,
    });
    bad(401, "账号或密码不正确。");
  }
  attempts.delete(address);
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(now);
  db.prepare("INSERT INTO sessions VALUES(?,?)").run(
    hash(token),
    now + ttl * 1000,
  );
  res.setHeader(
    "Set-Cookie",
    `fieldnotes=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl}`,
  );
  reply(res, 200, { ok: true });
}
async function upload(req, res) {
  const type = req.headers["content-type"]?.split(";")[0] || "";
  const video = ["video/mp4", "video/webm"].includes(type);
  if (!video && !["image/png", "image/jpeg", "image/webp"].includes(type))
    bad(415, "请选择 JPG、PNG、WebP 图片或 MP4、WebM 视频。");
  let bytes = await read(req, video ? 32 * 1024 * 1024 : 12 * 1024 * 1024);
  if (video) {
    if (
      type === "video/mp4"
        ? bytes.toString("ascii", 4, 8) !== "ftyp"
        : bytes.subarray(0, 4).toString("hex") !== "1a45dfa3"
    )
      bad(400, "无法识别这个视频。");
  } else {
    try {
      const input = sharp(bytes, { limitInputPixels: 42_000_000 });
      if (!["jpeg", "png", "webp"].includes((await input.metadata()).format))
        throw Error();
      bytes = await input
        .rotate()
        .resize({
          width: 1800,
          height: 1800,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 88 })
        .toBuffer();
    } catch {
      bad(400, "图片无法读取，请换用有效的 JPG、PNG 或 WebP 图片。");
    }
  }
  const id = req.headers["x-image-id"] ?? randomUUID();
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(id) || (video && req.headers["x-image-id"]))
    bad(400, "图片标识无效。");
  const existing = db.prepare("SELECT mime,bytes FROM media WHERE id=?").get(id);
  if (existing && (existing.mime !== "image/webp" || !bytes.equals(existing.bytes)))
    bad(409, "图片标识冲突。");
  if (!existing) db.prepare("INSERT INTO media VALUES(?,?,?)").run(
    id,
    video ? type : "image/webp",
    bytes,
  );
  reply(res, 201, { id, url: "/media/" + id, type: video ? "video" : "image" });
}
async function handle(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  const host = req.headers.host || "";
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host) && host !== publicOrigin?.host)
    bad(403, "访问地址未获允许。");
  const url = new URL(req.url, "http://" + host);
  const path = url.pathname;
  const get = req.method === "GET";
  if (
    !get &&
    req.method !== "HEAD" &&
    (req.method !== "POST" || req.headers.origin !== url.origin)
  )
    bad(403, "请从本站管理页面执行此操作。");
  if (path === "/api/session" && get)
    return reply(res, 200, {
      authenticated: !!session(req),
      setup: !store.getSetting("credential"),
    });
  if (path === "/api/setup" && req.method === "POST")
    return authenticate(req, res, true);
  if (path === "/api/login" && req.method === "POST")
    return authenticate(req, res, false);
  if (path === "/api/site" && get) {
    const { revision, groups, trainingFeature } = store.publicData();
    return reply(res, 200, { revision, groups, trainingFeature });
  }
  if (path === "/api/revision" && get)
    return reply(res, 200, { revision: store.getSetting("revision") });
  if (path.startsWith("/api/admin/")) {
    const token = session(req);
    if (!token) bad(401, "请先登录管理员后台。");
    if (get && path === "/api/admin/github")
      return reply(res, 200, await githubProject(url.searchParams.get("url")));
    if (get && path === "/api/admin/image-generation/settings")
      return reply(res, 200, imageGeneration.getConfig());
    if (get && path === "/api/admin/image-generation/jobs")
      return reply(res, 200, { jobs: imageGeneration.listJobs() });
    if (path === "/api/admin/ocr") {
      if (get) return reply(res, 200, ocrSettings());
      if (req.method === "POST") return reply(res, 200, await recognize(await read(req, 12 * 1024 * 1024), directory, db));
    }
    if (get && path === "/api/admin/catalog")
      return reply(res, 200, store.adminData());
    if (get && path.startsWith("/api/admin/articles/"))
      return reply(
        res,
        200,
        store.article(path.slice("/api/admin/articles/".length)),
      );
    if (req.method === "POST") {
      if (path === "/api/admin/image-generation/settings")
        return reply(res, 200, imageGeneration.saveConfig(await json(req)));
      if (path === "/api/admin/image-generation/models")
        return reply(res, 200, await imageGeneration.models(await json(req)));
      if (path === "/api/admin/image-generation/jobs")
        return reply(res, 202, { job: imageGeneration.enqueue(await json(req)) });
      const jobAction = /^\/api\/admin\/image-generation\/jobs\/([\da-f-]{36})$/.exec(path);
      if (jobAction)
        return reply(res, 200, { job: imageGeneration.changeJob(jobAction[1], (await json(req)).action) });
      if (path === "/api/admin/logout") {
        db.prepare("DELETE FROM sessions WHERE token=?").run(token);
        res.setHeader(
          "Set-Cookie",
          "fieldnotes=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        );
        return reply(res, 200, { ok: true });
      }
      if (path === "/api/admin/media") return upload(req, res);
      if (path === "/api/admin/training-feature")
        return reply(res, 200, { topicId: store.saveTrainingFeature(await json(req)) });
      if (path === "/api/admin/groups")
        return reply(res, 200, { id: store.saveGroup(await json(req)) });
      if (path === "/api/admin/articles")
        return reply(res, 200, store.saveArticle(await json(req)));
    }
    bad(404, "接口不存在。");
  }
  if (!get && req.method !== "HEAD") bad(405, "请求方法不支持。");
  if (path.startsWith("/media/")) {
    const id = path.slice(7);
    if (!store.publicData().media.has(id) && !session(req))
      bad(404, "媒体不存在。");
    const media = db.prepare("SELECT * FROM media WHERE id=?").get(id);
    if (!media) bad(404, "媒体不存在。");
    res.writeHead(200, {
      "Content-Type": media.mime,
      "Content-Length": media.bytes.byteLength,
      "Cache-Control": "private, no-cache",
    });
    return res.end(get ? media.bytes : undefined);
  }
  if (path === "/admin") {
    res.writeHead(302, { Location: "/admin/" });
    return res.end();
  }
  let file;
  try {
    file = await realpath(
      resolve(
        root,
        "." +
          decodeURIComponent(path) +
          (path.endsWith("/") ? "index.html" : ""),
      ),
    );
    if (!file.startsWith(root + sep) || !(await stat(file)).isFile())
      throw Error();
  } catch {
    bad(404, "页面不存在。");
  }
  res.writeHead(200, {
    "Content-Type": mime[extname(file)] || "application/octet-stream",
    "Cache-Control": "no-cache",
  });
  if (!get) return res.end();
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}
const server = http.createServer((req, res) =>
  handle(req, res).catch((error) => {
    if (!error.status) console.error(error);
    if (!res.headersSent)
      reply(res, error.status || 500, {
        error: error.status ? error.message : "保存或读取失败，请重试。",
      });
    else res.destroy();
  }),
);
server.listen(Number(process.env.PORT || 5186), listenHost, () =>
  console.log(
    "Fieldnotes http://127.0.0.1:" + server.address().port + "/admin/",
  ),
);
imageGeneration.start();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  imageGeneration.stop();
  server.close();
  server.closeIdleConnections();
  setTimeout(() => process.exit(0), 1500).unref();
});
