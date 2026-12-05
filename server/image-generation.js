import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const DEFAULT_BASE = 'https://gptch.cloud/v1';
const DEFAULT_SIZE = '2560x3840';
const SIZES = new Set([DEFAULT_SIZE, '2048x3072', '1024x1536']);
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const problem = (message, status = 400) => Object.assign(new Error(message), { status });

function baseUrl(input) {
  try {
    if (input != null && (typeof input !== 'string' || input.length > 2048)) throw Error();
    const url = new URL(String(input || DEFAULT_BASE).trim());
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
      throw Error();
    url.pathname = url.pathname.replace(/\/+$/, '') || '/v1';
    if (url.href.replace(/\/$/, '') !== DEFAULT_BASE) throw Error();
    return DEFAULT_BASE;
  } catch { throw problem('Base URL 固定为 https://gptch.cloud/v1，不允许修改。'); }
}

function text(value, limit, label, required = false) {
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim()))
    throw problem('请填写有效的' + label + '。');
  return value.trim();
}

function promptFor(book) {
  return `为书籍《${book.title}》设计一张原创的正面封面。${book.author ? '作者为“' + book.author + '”。' : '不要编造作者或出版社。'}
${book.text ? '设计参考（仅作题材背景）：' + book.text : '根据书名设计简洁、有辨识度的出版级视觉与字体排版，不编造具体情节。'}
竖版，宽高比严格为 2:3。书名必须逐字准确、清晰易读，文字完整，四周留出适当的排版安全距离，但画面背景和封面设计必须铺满整个画布，不留外部白边。
只输出一张高质量、高分辨率的二维平面封面设计。不画立体书、书脊、书页、桌面、背景场景、透视、投影、外框或样机；网站会用这张平面图片制作立体书。`;
}

async function limitedBytes(response, maximum) {
  if (Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel();
    throw problem('接口返回内容过大。', 502);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body || []) {
    size += chunk.byteLength;
    if (size > maximum) {
      throw problem('接口返回内容过大。', 502);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

export function createImageGeneration(store, directory) {
  const { db } = store;
  db.exec(`CREATE TABLE IF NOT EXISTS image_jobs (
    id TEXT PRIMARY KEY, request_key TEXT UNIQUE NOT NULL, status TEXT NOT NULL,
    title TEXT NOT NULL, book_data TEXT NOT NULL, provider_config TEXT NOT NULL,
    prompt TEXT NOT NULL, response_payload TEXT, result_media_id TEXT, group_id TEXT,
    error TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS image_jobs_status ON image_jobs(status,created_at);`);
  // A running synchronous provider request cannot safely be resubmitted after a restart.
  db.prepare(`UPDATE image_jobs SET status='interrupted',error=?,updated_at=? WHERE status='generating'`)
    .run('服务已重启，上次生图请求的结果无法确认。重新生成可能再次计费。', Date.now());
  let master;
  const keyPath = join(directory, 'image-generation.key');
  function encryptionKey() {
    if (master) return master;
    try { master = readFileSync(keyPath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const generated = randomBytes(32);
      try { writeFileSync(keyPath, generated, { flag: 'wx', mode: 0o600 }); }
      catch (writeError) { if (writeError.code !== 'EEXIST') throw writeError; }
      master = readFileSync(keyPath);
    }
    if (master.length !== 32) throw problem('生图凭据加密文件无效，请恢复原数据目录中的密钥文件。', 500);
    return master;
  }
  function encrypt(value) {
    const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
    const data = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), data].map(part => part.toString('base64')).join('.');
  }
  function decrypt(value) {
    try {
      const [iv, tag, data] = value.split('.').map(part => Buffer.from(part, 'base64'));
      const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv);
      cipher.setAuthTag(tag);
      return Buffer.concat([cipher.update(data), cipher.final()]).toString('utf8');
    } catch { throw problem('无法读取保存的 API Key，请重新输入并保存。'); }
  }
  function storedConfig() {
    const value = store.getSetting('image-generation');
    return value ? JSON.parse(value) : { baseUrl: DEFAULT_BASE, model: '', size: DEFAULT_SIZE };
  }
  function publicConfig(config = storedConfig()) {
    const matches = config.baseUrl === DEFAULT_BASE;
    return { baseUrl: DEFAULT_BASE, model: matches ? config.model : '', size: config.size, hasKey: matches && !!config.key, quality: 'high', count: 1, ratio: '2:3' };
  }
  function configFor(input = {}, needModel = false) {
    const previous = storedConfig(), base = baseUrl(input.baseUrl ?? DEFAULT_BASE);
    const supplied = input.apiKey === undefined ? '' : text(input.apiKey, 4096, 'API Key');
    if (/[\u0000-\u0020\u007f]/u.test(supplied)) throw problem('API Key 不能包含空格或换行。');
    if (!supplied && (!previous.key || base !== previous.baseUrl))
      throw problem('请输入 gptch.cloud 对应的 API Key。');
    const model = text(input.model ?? (previous.baseUrl === DEFAULT_BASE ? previous.model : '') ?? '', 200, '生图模型', needModel);
    const size = input.size ?? previous.size ?? DEFAULT_SIZE;
    if (!SIZES.has(size)) throw problem('请选择支持的 2:3 竖版尺寸。');
    return { baseUrl: base, key: supplied ? encrypt(supplied) : previous.key, model, size };
  }
  function persist(config) {
    db.prepare("INSERT INTO settings(key,value) VALUES('image-generation',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
      .run(JSON.stringify(config));
  }
  function saveConfig(input) {
    const config = configFor(input);
    persist(config);
    return publicConfig(config);
  }
  function safeMessage(message, key) {
    return String(message || '').replaceAll(key, '[已隐藏]').replace(/Bearer\s+[^\s"']+/gi, 'Bearer [已隐藏]').slice(0, 500);
  }
  async function providerRequest(config, path, body, signal) {
    const endpoint = baseUrl(config.baseUrl);
    const key = decrypt(config.key);
    let response;
    try {
      response = await fetch(endpoint + path, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal,
        headers: { Authorization: 'Bearer ' + key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw problem(body ? '生图请求连接中断或超时，结果无法确认。重新生成可能再次计费。' : '无法连接模型列表接口，请检查 Base URL 和网络。', body ? 504 : 502);
    }
    let result;
    try {
      const bytes = await limitedBytes(response, body && response.ok ? 96 * 1024 * 1024 : 2 * 1024 * 1024);
      result = JSON.parse(bytes.toString('utf8'));
    } catch {
      throw problem(body && response.ok ? '生图结果接收中断，结果无法确认。重新生成可能再次计费。' : '接口没有返回有效的 JSON 数据。', body && response.ok ? 504 : 502);
    }
    if (!response.ok) {
      const detail = safeMessage(result?.error?.message || result?.message || '', key);
      throw problem(`接口返回 ${response.status}${detail ? '：' + detail : '，请检查 Key、模型权限和生成参数。'}`, 502);
    }
    return result;
  }
  async function models(input) {
    const config = configFor(input);
    const result = await providerRequest(config, '/models', null, AbortSignal.timeout(30000));
    if (!Array.isArray(result.data)) throw problem('模型接口返回格式不兼容，需要 data 模型数组。', 502);
    const seen = new Set();
    const data = result.data.filter(model => typeof model.id === 'string' && model.id.length <= 200 && !seen.has(model.id) && seen.add(model.id))
      .map(model => ({ id: model.id, image: /gpt-image|dall-e|imagen|flux|(?:^|[-_])image(?:[-_]|$)|stable-diffusion/i.test(model.id) }));
    return { models: data.slice(0, 1000), total: data.length, imageCount: data.filter(model => model.image).length };
  }
  function bookInput(input = {}) {
    const book = {
      title: text(input.title, 160, '书籍名称', true),
      author: text(input.author ?? '', 160, '作者'),
      category: text(input.category ?? '', 80, '分类'),
      text: text(input.text ?? '', 4000, '简介'),
    };
    if (input.id) {
      const row = db.prepare("SELECT * FROM groups WHERE id=? AND chapter='reading'").get(input.id);
      if (!row) throw problem('这本书暂不可访问。', 404);
      if (row.version !== input.version) throw problem('书籍已被修改，请重新打开编辑页面。', 409);
      book.id = row.id;
      book.version = row.version;
    }
    return book;
  }
  function publicJob(row) {
    return {
      id: row.id, title: row.title, status: row.status, error: row.error,
      createdAt: row.created_at, updatedAt: row.updated_at, groupId: row.group_id,
      resultImage: row.result_media_id ? '/media/' + row.result_media_id : '',
      canResume: !!(row.response_payload || row.result_media_id) && row.status === 'failed' &&
        !/^返回图片|^书籍在生成期间/.test(row.error || ''),
    };
  }
  function listJobs() {
    return db.prepare('SELECT id,title,status,error,created_at,updated_at,group_id,result_media_id,response_payload IS NOT NULL AS has_response FROM image_jobs ORDER BY created_at DESC LIMIT 100')
      .all().map(row => publicJob({ ...row, response_payload: row.has_response }));
  }
  let processing = false, stopped = false, activeController;
  function wake() {
    if (!processing && !stopped) setImmediate(() => pump().catch(() => {}));
  }
  function enqueue(input) {
    const requestKey = text(input.requestId, 100, '任务标识', true);
    const previous = db.prepare('SELECT * FROM image_jobs WHERE request_key=?').get(requestKey);
    if (previous) return publicJob(previous);
    const book = bookInput(input.book), config = configFor(input.settings, true);
    const queued = db.prepare("SELECT count(*) AS n FROM image_jobs WHERE status IN ('queued','generating','saving')").get().n;
    if (queued >= 20) throw problem('待处理任务已达到 20 个，请等待部分任务完成后再提交。', 429);
    const id = randomUUID(), now = Date.now();
    db.exec('BEGIN IMMEDIATE');
    try {
      persist(config);
      db.prepare('INSERT INTO image_jobs(id,request_key,status,title,book_data,provider_config,prompt,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(id, requestKey, 'queued', book.title, JSON.stringify(book), JSON.stringify(config), promptFor(book), now, now);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    wake();
    return publicJob(db.prepare('SELECT * FROM image_jobs WHERE id=?').get(id));
  }
  async function imageBytes(job) {
    if (job.result_media_id) {
      const media = db.prepare('SELECT bytes FROM media WHERE id=?').get(job.result_media_id);
      if (media) return Buffer.from(media.bytes);
    }
    const payload = JSON.parse(job.response_payload);
    if (payload.b64_json) {
      const encoded = payload.b64_json.replace(/^data:image\/[^;]+;base64,/, '').replace(/\s/g, '');
      if (encoded.length > Math.ceil(MAX_IMAGE_BYTES * 4 / 3) + 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))
        throw problem('生成图片的 Base64 数据无效或过大。', 502);
      return Buffer.from(encoded, 'base64');
    }
    let url;
    try { url = new URL(payload.url); } catch { throw problem('接口没有返回有效图片地址。', 502); }
    for (let attempt = 0; attempt < 5; attempt++) {
      // Some gateways return a public HTTP asset URL even when their API uses HTTPS.
      // Fetch the asset on the server without forwarding the provider API key.
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
        throw problem('生成图片地址无效。', 502);
      let response;
      try { response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(120000) }); }
      catch { throw problem('图片下载失败，可在任务列表中重试保存，不会再次生图。', 502); }
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        await response.body?.cancel();
        if (!location) throw problem('图片地址跳转无效。', 502);
        url = new URL(location, url);
        continue;
      }
      if (!response.ok) throw problem('图片下载失败，可重试保存。临时链接过期后可能需要重新生成。', 502);
      return limitedBytes(response, MAX_IMAGE_BYTES);
    }
    throw problem('图片地址跳转次数过多。', 502);
  }
  async function saveResult(job, config) {
    const bytes = await imageBytes(job);
    let metadata;
    try { metadata = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata(); }
    catch { throw problem('接口返回的内容不是有效图片。', 502); }
    if (!['png', 'jpeg', 'webp'].includes(metadata.format)) throw problem('生成图片须为 PNG、JPEG 或 WebP。', 502);
    let mediaId = job.result_media_id;
    if (!mediaId) {
      mediaId = randomUUID();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO media VALUES(?,?,?)').run(mediaId, 'image/' + metadata.format, bytes);
        db.prepare('UPDATE image_jobs SET result_media_id=?,response_payload=NULL,updated_at=? WHERE id=?').run(mediaId, Date.now(), job.id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    const rotated = [5, 6, 7, 8].includes(metadata.orientation);
    const width = rotated ? metadata.height : metadata.width, height = rotated ? metadata.width : metadata.height;
    const [wantedWidth, wantedHeight] = config.size.split('x').map(Number);
    if (Math.abs(width / height - 2 / 3) > 0.001)
      throw problem(`返回图片为 ${width}×${height}，不是 2:3。原图已保留，未自动上架。`, 502);
    if (width < wantedWidth || height < wantedHeight)
      throw problem(`返回图片仅 ${width}×${height}，低于所选规格 ${config.size}。原图已保留，请更换模型或规格。`, 502);
    const thumbnail = await sharp(bytes).rotate().resize({ width: 800, height: 1200, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer();
    const book = JSON.parse(job.book_data), thumbnailId = randomUUID(), groupId = book.id || randomUUID();
    db.exec('BEGIN IMMEDIATE');
    try {
      const existing = book.id ? db.prepare("SELECT * FROM groups WHERE id=? AND chapter='reading'").get(book.id) : null;
      if (book.id && (!existing || existing.version !== book.version))
        throw problem('书籍在生成期间被修改。封面已保留，请重新打开书籍处理，未覆盖现有内容。', 409);
      const data = {
        ...(existing ? JSON.parse(existing.data) : {}),
        id: groupId, chapter: 'reading', kind: '藏书', title: book.title, author: book.author,
        category: book.category, text: book.text, image: '/media/' + mediaId, thumbnail: '/media/' + thumbnailId,
      };
      db.prepare('INSERT INTO media VALUES(?,?,?)').run(thumbnailId, 'image/webp', thumbnail);
      if (existing) db.prepare('UPDATE groups SET data=?,version=version+1 WHERE id=?').run(JSON.stringify(data), groupId);
      else db.prepare('INSERT INTO groups(id,chapter,data) VALUES(?,?,?)').run(groupId, 'reading', JSON.stringify(data));
      db.prepare("UPDATE settings SET value=CAST(value AS INTEGER)+1 WHERE key='revision'").run();
      db.prepare("UPDATE image_jobs SET status='succeeded',group_id=?,response_payload=NULL,provider_config='{}',error='',updated_at=? WHERE id=?")
        .run(groupId, Date.now(), job.id);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  async function pump() {
    if (processing || stopped) return;
    processing = true;
    try {
      while (!stopped) {
        let job = db.prepare("SELECT * FROM image_jobs WHERE status IN ('queued','saving') ORDER BY created_at LIMIT 1").get();
        if (!job) break;
        try {
          const config = JSON.parse(job.provider_config);
          if (job.status === 'queued') {
            db.prepare("UPDATE image_jobs SET status='generating',updated_at=? WHERE id=?").run(Date.now(), job.id);
            activeController = new AbortController();
            const signal = AbortSignal.any([activeController.signal, AbortSignal.timeout(15 * 60 * 1000)]);
            const result = await providerRequest(config, '/images/generations', {
              model: config.model, prompt: job.prompt, n: 1, quality: 'high', size: config.size, output_format: 'png',
            }, signal);
            const image = result.data?.[0];
            if (!image || (!image.b64_json && !image.url)) throw problem('接口未返回 data[0].b64_json 或 data[0].url 图片结果。', 502);
            db.prepare("UPDATE image_jobs SET status='saving',response_payload=?,updated_at=? WHERE id=?")
              .run(JSON.stringify({ b64_json: image.b64_json, url: image.url }), Date.now(), job.id);
            job = db.prepare('SELECT * FROM image_jobs WHERE id=?').get(job.id);
          }
          await saveResult(job, config);
        } catch (error) {
          const uncertain = error.status === 504;
          db.prepare('UPDATE image_jobs SET status=?,error=?,updated_at=? WHERE id=?')
            .run(uncertain ? 'interrupted' : 'failed', error.status ? error.message : '图片保存或上架失败，请重试保存或检查服务器存储。', Date.now(), job.id);
        } finally { activeController = null; }
      }
    } finally { processing = false; }
  }
  function changeJob(id, action) {
    const job = db.prepare('SELECT * FROM image_jobs WHERE id=?').get(id);
    if (!job) throw problem('任务不存在。', 404);
    if (action === 'cancel') {
      if (job.status !== 'queued') throw problem('只有尚未开始的任务可以取消。', 409);
      db.prepare("UPDATE image_jobs SET status='cancelled',provider_config='{}',error='',updated_at=? WHERE id=?").run(Date.now(), id);
    } else if (action === 'resume') {
      if (job.status !== 'failed' || !(job.response_payload || job.result_media_id)) throw problem('这个任务没有可继续保存的结果。', 409);
      db.prepare("UPDATE image_jobs SET status='saving',error='',updated_at=? WHERE id=?").run(Date.now(), id);
    } else if (action === 'retry') {
      if (!['failed', 'interrupted'].includes(job.status)) throw problem('这个任务当前不能重新生成。', 409);
      // Keep the old result and failure record when a new paid request is submitted.
      return enqueue({ requestId: randomUUID(), book: JSON.parse(job.book_data) });
    } else throw problem('任务操作无效。');
    wake();
    return publicJob(db.prepare('SELECT * FROM image_jobs WHERE id=?').get(id));
  }
  return {
    getConfig: publicConfig, saveConfig, models, listJobs, enqueue, changeJob,
    start: wake,
    stop() { stopped = true; activeController?.abort(); },
  };
}
