import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, access, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { Problem } from "./store.js";

const exec = promisify(execFile);
const source = fileURLToPath(new URL("./recognize.m", import.meta.url));
let executable, token;
async function compile(directory) {
  const digest = createHash("sha256")
    .update(await readFile(source))
    .digest("hex")
    .slice(0, 16);
  const dest = join(directory, "vision-" + process.arch + "-" + digest);
  try {
    await access(dest);
    return dest;
  } catch {}
  const staging = dest + "-" + randomUUID();
  try {
    await exec(
      "/usr/bin/xcrun",
      [
        "clang",
        "-fobjc-arc",
        "-framework",
        "Foundation",
        "-framework",
        "Vision",
        source,
        "-o",
        staging,
      ],
      { timeout: 60000 },
    );
    await rename(staging, dest);
    return dest;
  } finally {
    await rm(staging, { force: true });
  }
}
async function recognizeOnMac(bytes, directory) {
  executable ??= compile(directory).catch((e) => {
    executable = null;
    throw e;
  });
  const file = await executable;
  const running = exec(file, [], { timeout: 60000, maxBuffer: 1024 * 1024 });
  running.child.stdin.on("error", () => {});
  running.child.stdin.end(bytes);
  return (await running).stdout.trim();
}
function cloudCredentials() {
  return !!(process.env.BAIDU_OCR_API_KEY && process.env.BAIDU_OCR_SECRET_KEY);
}
export function ocrSettings() {
  const provider =
    process.env.FIELDNOTES_OCR_PROVIDER ||
    (process.platform === "darwin" ? "vision" : "baidu");
  const local = provider === "vision" && process.platform === "darwin";
  const cloud = provider === "baidu" && cloudCredentials();
  return {
    provider,
    available: local || cloud,
    notice: local
      ? "在运行本站的 Mac 上识别，图片留在本机。"
      : cloud
        ? "点击开始识别后，这张图片会发送至百度智能云手写文字识别。"
        : "尚未配置可用的 OCR 服务。",
  };
}
async function baiduToken() {
  if (token && token.until > Date.now()) return token.value;
  const res = await fetch("https://aip.baidubce.com/oauth/2.0/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.BAIDU_OCR_API_KEY,
      client_secret: process.env.BAIDU_OCR_SECRET_KEY,
    }),
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token)
    throw new Problem(503, "百度 OCR 凭据不可用，请检查服务端配置。");
  token = {
    value: data.access_token,
    until: Date.now() + Math.max(0, data.expires_in - 120) * 1000,
  };
  return token.value;
}
async function baidu(bytes, db) {
  const credential = await baiduToken();
  const key = "ocr-baidu-" + new Date().toISOString().slice(0, 7);
  const limit = Number(process.env.FIELDNOTES_OCR_MONTHLY_LIMIT || 400);
  if (!Number.isSafeInteger(limit) || limit < 1)
    throw new Problem(503, "云端 OCR 额度未启用。");
  const reserved = db
    .prepare(
      "INSERT INTO settings(key,value) VALUES(?, '1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1 WHERE CAST(value AS INTEGER) < ?",
    )
    .run(key, limit);
  if (!reserved.changes)
    throw new Problem(429, "本月本站的云端识别额度已用完。");
  const res = await fetch(
    "https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting?access_token=" +
      encodeURIComponent(credential),
    {
      method: "POST",
      body: new URLSearchParams({ image: bytes.toString("base64") }),
      signal: AbortSignal.timeout(25000),
    },
  );
  const data = await res.json();
  if (!res.ok || !Array.isArray(data.words_result)) {
    if ([110, 111].includes(data.error_code)) token = null;
    throw new Problem(502, "云端识别未完成，请检查额度或稍后再试。");
  }
  return data.words_result.map((line) => line.words).join("\n");
}
export async function recognize(bytes, directory, db) {
  const { provider, available } = ocrSettings();
  if (!available) throw new Problem(503, "OCR 服务尚未配置。");
  try {
    const input = sharp(bytes, { limitInputPixels: 42000000 });
    const meta = await input.metadata();
    if (!["png", "jpeg", "webp"].includes(meta.format)) throw Error();
    let frame = input.rotate().flatten({ background: "white" });
    if (provider === "baidu")
      frame = frame.resize({
        width: 4096,
        height: 4096,
        fit: "inside",
        withoutEnlargement: true,
      });
    bytes = await frame.jpeg({ quality: 92 }).toBuffer();
    if (provider === "baidu" && bytes.length > 2800000)
      bytes = await sharp(bytes)
        .resize({
          width: 2600,
          height: 2600,
          fit: "inside",
          withoutEnlargement: true,
        })
        .jpeg({ quality: 80 })
        .toBuffer();
  } catch {
    throw new Problem(
      400,
      "图片无法读取，请选择有效的 JPG、PNG 或 WebP 图片。",
    );
  }
  try {
    return {
      text:
        provider === "vision"
          ? await recognizeOnMac(bytes, directory)
          : await baidu(bytes, db),
    };
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw new Problem(
      503,
      provider === "vision"
        ? "本机识别失败，请检查 Mac 命令行工具并重试。"
        : "暂时无法连接云端识别服务。",
    );
  }
}
