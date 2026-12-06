const { chromium } = require("playwright-core");
const { spawn } = require("node:child_process"),
  { once } = require("node:events"),
  fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const sharp = require("sharp");

async function checkBookProportions(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 }, reducedMotion: "reduce" });
  try {
    await page.route('**/book-proportions-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/bookshelf.css"><link rel="stylesheet" href="/admin/studio.css"></head><body style="background:white;padding:30px"><div class="admin-shelf" id="test-shelf"></div><div class="book-preview" id="test-preview"></div><div id="test-stage" style="position:fixed;inset:0;pointer-events:none"></div></body></html>' }));
    await page.goto(origin + '/book-proportions-fixture');
    await page.evaluate(async () => {
      const { shelfMarkup, mountShelf, bookModel, fitBookModels } = await import('/bookshelf.js');
      const dimensions = [[100,137], [100,200], [180,180], [240,180], [100,137], [100,200], [180,180], [240,180]];
      const books = dimensions.map(([w,h], i) => {
        const image = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#15335d"/><rect x="1" y="1" width="${w-2}" height="${h-2}" fill="none" stroke="#f44"/><text x="10" y="35" fill="white">Cover ${i+1}</text></svg>`);
        return { id: 'fit-' + i, title: 'Cover ' + i, author: '', image, thumbnail: image };
      });
      const shelf = document.querySelector('#test-shelf');
      shelf.innerHTML = shelfMarkup(books);
      mountShelf(shelf.querySelector('.shelf-viewport'));
      const preview = document.querySelector('#test-preview');
      preview.innerHTML = bookModel(books[0]);
      fitBookModels(preview);
      await Promise.all([...document.querySelectorAll('.jacket-front img')].map(img => img.decode()));
    });
    async function checkRatios() {
      const measurements = await page.locator('.book-model').evaluateAll(models => models.map(model => {
        const front = model.querySelector('.jacket-front'), image = front.querySelector('img'), style = getComputedStyle(front);
        return { actual: parseFloat(style.width) / parseFloat(style.height), expected: image.naturalWidth / image.naturalHeight, fit: getComputedStyle(image).objectFit };
      }));
      for (const item of measurements) {
        assert.ok(Math.abs(item.actual - item.expected) < .001, JSON.stringify(item));
        assert.equal(item.fit, 'contain');
      }
    }
    await checkRatios();
    // A replacement image must update the solid even after the initial load.
    await page.evaluate(async () => {
      const image = document.querySelector('#test-preview .jacket-front img');
      image.src = document.querySelectorAll('.shelf-book .jacket-front img')[2].src;
      await image.decode();
    });
    await checkRatios();
    const projection = await page.evaluate(async () => {
      const { mountRibbonBooks, projectedBookPose } = await import('/ribbon-books.js');
      const { RibbonCamera } = await import('/ribbon-geometry.js');
      const rail = document.querySelector('.shelf-viewport'), stage = document.querySelector('#test-stage');
      const shelf = mountRibbonBooks(stage, rail, () => {});
      shelf.measure();
      const camera = new RibbonCamera();
      camera.configure(innerWidth, innerHeight, scrollY, 0, 0, 0);
      shelf.paint(camera);
      const slots = [...rail.querySelectorAll('.shelf-book')];
      const result = [...stage.querySelectorAll('.surface-book')].map((hit,i) => {
        const source = slots[i], box = source.getBoundingClientRect();
        const actual = projectedBookPose(hit);
        return actual ? Math.abs(actual.x - box.x - box.width / 2) : 0;
      });
      camera.configure(innerWidth, innerHeight, scrollY, 1, 0, 0);
      shelf.paint(camera);
      const widths = [...stage.querySelectorAll('.surface-print')].map((print,i) => ({
        projected: parseFloat(getComputedStyle(print).getPropertyValue('--jacket-width')),
        source: parseFloat(getComputedStyle(slots[i].querySelector('.book-model')).width),
      }));
      shelf.hide();
      return { result, widths };
    });
    assert.ok(projection.result.every(delta => delta < 1));
    for (const widths of projection.widths) assert.ok(Math.abs(widths.projected - widths.source) < .01);
    await page.setViewportSize({ width: 390, height: 844 });
    await checkRatios();
    const books = page.locator('.shelf-book');
    await books.first().focus();
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.activeElement?.dataset.book === 'fit-7');
    assert.ok(await page.locator('.shelf-viewport').evaluate(node => node.scrollLeft > 0));
    console.log('Cover aspect ratios, image replacement, uncropped 3D faces, individual projection widths and mobile shelf navigation passed.');
  } finally { await page.close(); }
}

async function checkReadingNavigation(browser, origin) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, colorScheme: "light" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(origin + "/?article=debug");
    await page.waitForURL("**/read/?article=debug");
    await page.locator('#entry-title').waitFor();
    assert.equal(await page.locator('#entry-title').innerText(), "从能运行，到理解代码");
    assert.equal(await page.locator('.topic-link[aria-current]').innerText(), "学习手记\nStudies");
    assert.equal(await page.locator('details[data-group="topic-programming"]').getAttribute('open'), '');
    assert.equal(await page.locator('#directory-tree a[aria-current]').innerText(), "从能运行，到理解代码");
    assert.equal(await page.locator('dialog[open]').count(), 0);
    const widths = await page.evaluate(() => ({
      topics: document.querySelector('.reading-topics').getBoundingClientRect().width,
      directory: document.querySelector('.reading-directory').getBoundingClientRect().width,
      rounded: [...document.querySelectorAll('button,input,.topic-link,.overview-item')].some(n => parseFloat(getComputedStyle(n).borderRadius) > 0)
    }));
    assert.ok(widths.topics <= 126 && widths.directory <= 256);
    assert.equal(widths.rounded, false);
    await page.getByRole('button', { name: '切换深色模式' }).click();
    await page.reload();
    await page.locator('#entry-title').waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
    await page.getByRole('button', { name: '切换浅色模式' }).click();
    await page.locator('#directory-search').fill('一个按钮');
    await page.locator('#directory-tree a', { hasText: '一个按钮怎样说明自己' }).click();
    assert.equal(await page.locator('#entry-title').innerText(), '一个按钮怎样说明自己');
    await page.goBack();
    assert.equal(await page.locator('#entry-title').innerText(), '从能运行，到理解代码');
    await page.goForward();
    assert.equal(await page.locator('#entry-title').innerText(), '一个按钮怎样说明自己');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.locator('#topics-restore').click();
    assert.equal(await page.locator('#reading-main').getAttribute('inert'), '');
    await page.locator('#reading-topics').getByRole('link', { name: /健身记录/ }).click();
    assert.equal(await page.locator('#entry-title').innerText(), '健身记录');
    assert.equal(await page.locator('#topics-restore').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('#reading-main').getAttribute('inert'), null);
    await page.locator('#topics-restore').click();
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#topics-restore').getAttribute('aria-expanded'), 'false');
    await page.goto(origin + '/read/?article=unpublished-reading-test');
    await page.getByRole('heading', { name: '内容暂不可访问' }).waitFor();
    assert.match(await page.locator('#reading-content').innerText(), /尚未发布或已撤回/);
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(origin + '/#study');
    await page.locator('#study .notebook [data-open="topic-programming"]').click();
    await page.waitForURL('**/read/?group=topic-programming');
    await page.locator('.overview-list a').first().click();
    assert.equal(await page.locator('#entry-title').innerText(), '从能运行，到理解代码');
    assert.deepEqual(errors, []);
    console.log('Independent reading page, legacy links, tree positioning, narrow square layout, theme persistence, history, unavailable content and mobile navigation passed.');
  } finally { await context.close(); }
}

async function checkTrainingOrbit(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" });
  try {
    await page.goto(origin + "/#training");
    const card = page.locator(".sky-feature");
    await card.waitFor();
    async function poseAt(offset) {
      return card.evaluate(async (node, offset) => {
        const chapterTop = node.closest(".chapter").getBoundingClientRect().top + scrollY;
        scrollTo(0, chapterTop + offset * innerHeight);
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const pose = new DOMMatrix(getComputedStyle(node).transform);
        const cover = node.querySelector("img").getBoundingClientRect();
        return { x: cover.x + cover.width / 2, scale: Math.hypot(pose.a, pose.b), angle: Math.atan2(pose.b, pose.a) };
      }, offset);
    }
    const entering = await poseAt(-0.45);
    const centered = await poseAt(0);
    assert.ok(Math.abs(entering.x - centered.x) > 20);
    assert.ok(Math.abs(entering.scale - centered.scale) > 0.05);
    assert.ok(Math.abs(entering.angle - centered.angle) > 0.05);
    const reversed = await poseAt(-0.45);
    assert.ok(Math.abs(reversed.x - entering.x) < 1);
    assert.ok(Math.abs(reversed.scale - entering.scale) < 0.002);
    assert.ok(Math.abs(reversed.angle - entering.angle) < 0.002);
    await card.locator(".sky-feature-article").click();
    assert.equal(await page.locator("#entry-title").innerText(), "河岸往返，五公里");
    await page.goBack();
    await page.locator(".sky-feature").waitFor();
    await page.emulateMedia({ reducedMotion: "reduce" });
    const still = await poseAt(0);
    assert.equal(still.scale, 1);
    assert.equal(still.angle, 0);
  } finally {
    await page.close();
  }
}

async function checkImageToolbar(figure) {
  const img = await figure.locator("img").boundingBox();
  const buttons = figure
    .getByRole("group", { name: "图片操作" })
    .getByRole("button");
  assert.equal(await buttons.count(), 3);
  const bounds = await figure.boundingBox();
  let bottom = img.y;
  for (const button of await buttons.all()) {
    const box = await button.boundingBox();
    assert.ok(
      box.x >= img.x + img.width &&
        box.x + box.width <= bounds.x + bounds.width + 1,
    );
    assert.ok(box.y >= bottom - 1);
    bottom = box.y + box.height;
    assert.equal(
      await button.evaluate((el) => getComputedStyle(el).userSelect),
      "none",
    );
  }
  assert.ok(Math.abs((await buttons.first().boundingBox()).y - img.y) <= 1);
  const selectedText = await figure.evaluate(() => getSelection().toString());
  assert.doesNotMatch(selectedText, /提取文字|编辑说明|删除图片/);
}

async function checkArticlePreviewAndLinks(context, origin) {
  const page = await context.newPage();
  const visitor = await context.browser().newPage();
  try {
    await page.goto(origin + "/admin/");
    const cover = await page.request.post(origin + "/api/admin/media", {
      headers: { Origin: origin, "Content-Type": "image/webp" },
      data: await fs.readFile("dist/assets/edition/thumbs/morning.webp"),
    });
    assert.equal(cover.status(), 201);
    const image = (await cover.json()).url;
    const save = async (title, action, doc) => {
      const response = await page.request.post(origin + "/api/admin/articles", {
        headers: { Origin: origin },
        data: { parent: "topic-running", title, summary: "双链预览验证", image, action,
          doc: doc || { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "文章正文" }] }] } },
      });
      assert.equal(response.status(), 200);
      return response.json();
    };
    const target = await save("双链目标文章", "publish");
    const source = await save("双链来源文章", "draft");
    await page.goto(origin + "/admin/#training/topic-running/" + source.id);
    const body = page.locator(".tiptap");
    await body.fill("预览未保存内容 ");
    await body.press("End");
    await page.keyboard.type("[[");
    const picker = page.getByRole("dialog", { name: "引用文章", exact: true });
    await picker.getByRole("searchbox").fill(target.title);
    await picker.getByRole("searchbox").press("Enter");
    await body.locator('a[href="/?article=' + target.id + '"]').waitFor();
    const preview = page.getByRole("button", { name: "预览", exact: true });
    assert.equal(await preview.getAttribute("title"), "预览");
    assert.equal((await preview.innerText()).trim(), "");
    assert.equal(await preview.evaluate(node => node.parentElement.className), "body-editor-toolbar");
    await preview.click();
    const frame = page.frameLocator('iframe[title="文章实时预览"]');
    assert.match(await frame.locator(".article-prose").innerText(), /预览未保存内容/);
    const left = await body.boundingBox();
    const right = await page.locator(".live-preview").boundingBox();
    assert.ok(left.x + left.width <= right.x + 1);
    await frame.locator("body").evaluate(() => {
      window.previewLifetime = 1;
      window.previewParagraph = document.querySelector(".article-prose p");
    });
    await body.press("End");
    await page.keyboard.type(" live update");
    await frame.getByText(/live update/).waitFor();
    assert.equal(await frame.locator("body").evaluate(() => window.previewLifetime), 1);
    assert.equal(await frame.locator(".article-prose p").first().evaluate(node => node === window.previewParagraph), true);
    await body.dispatchEvent("compositionstart", { data: "" });
    await page.keyboard.insertText("中文输入");
    await page.waitForTimeout(220);
    assert.doesNotMatch(await frame.locator(".article-prose").innerText(), /中文输入/);
    await body.dispatchEvent("compositionend", { data: "中文输入" });
    await frame.getByText(/中文输入/).waitFor();
    assert.equal(await preview.getAttribute("aria-pressed"), "true");
    await frame.getByRole("region", { name: "本文引用" }).getByRole("link").click();
    const linkedFrame = page.frameLocator('iframe[title="文章预览内容"]');
    await linkedFrame.getByRole("heading", { name: target.title, exact: true }).waitFor();
    await linkedFrame.getByRole("region", { name: "引用本文" }).getByRole("link").click();
    await linkedFrame.getByRole("heading", { name: source.title, exact: true }).waitFor();
    await page.getByRole("button", { name: "关闭预览" }).click();
    await preview.click();
    assert.equal(await preview.getAttribute("aria-pressed"), "false");
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByRole("button", { name: "确认发布", exact: true }).click();
    await page.locator("dialog.sheet[open]").waitFor({ state: "detached" });
    await visitor.goto(origin + "/?article=" + source.id);
    await visitor.getByRole("region", { name: "本文引用" }).getByRole("link").click();
    assert.equal(await visitor.locator("#entry-title").innerText(), target.title);
    await visitor.getByRole("region", { name: "引用本文" }).getByRole("link").click();
    assert.equal(await visitor.locator("#entry-title").innerText(), source.title);
    await visitor.reload();
    await visitor.getByRole("heading", { name: source.title, exact: true }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await preview.click();
    await frame.getByRole("heading", { name: source.title, exact: true }).waitFor();
    assert.ok(await frame.locator("body").evaluate(body => body.scrollWidth <= innerWidth));
    assert.equal(await body.isVisible(), false);
    await page.getByRole("button", { name: "返回编辑", exact: true }).click();
    assert.equal(await body.isVisible(), true);
    assert.match(await body.innerText(), /live update/);
    const sizes = [12, 24, 36, 48];
    const highlighted = await save("大字号底色验证", "publish", {
      type: "doc",
      content: sizes.map(px => ({ type: "paragraph", content: [{
        type: "text", text: "放大字体后红色背景应完整覆盖文字",
        marks: [
          { type: "bold" },
          { type: "fontSize", attrs: { px } },
          { type: "textColor", attrs: { color: "#ffff00" } },
          { type: "backgroundColor", attrs: { color: "#ff4555" } },
        ],
      }] })),
    });
    await page.goto(origin + "/admin/#training/topic-running/" + highlighted.id);
    await page.getByRole("button", { name: "预览", exact: true }).click();
    const backgrounds = frame.locator('.article-prose span[style*="background-color"]');
    await backgrounds.last().waitFor();
    for (const [index, size] of sizes.entries()) {
      const metrics = await backgrounds.nth(index).evaluate(node => {
        const style = getComputedStyle(node);
        return { font: parseFloat(style.fontSize), height: node.getBoundingClientRect().height,
          background: style.backgroundColor, color: style.color };
      });
      assert.equal(metrics.font, size);
      assert.ok(metrics.height >= size);
      assert.equal(metrics.background, "rgb(255, 69, 85)");
      assert.equal(metrics.color, "rgb(255, 255, 0)");
    }
    await visitor.goto(origin + "/?article=" + highlighted.id);
    const publishedBackground = visitor.locator('.article-prose span[style*="background-color"]').last();
    await publishedBackground.waitFor();
    assert.equal(await publishedBackground.evaluate(node => getComputedStyle(node).fontSize), "48px");
    console.log("Large highlighted text keeps its background and text colors at every font size in preview and publication.");
    const rows = [
      [["来自哪里", "为什么"], ["一个阿富汗女人的来信", "使用记录，cherry AI 中文来自哪里？"], ["", ""]],
      [["说明", "网址"], ["长文本自动换行。".repeat(20), "https://example.com/" + "longpath".repeat(30)]],
      [Array.from({ length: 6 }, (_, i) => "标题" + i), Array.from({ length: 6 }, (_, i) => "内容" + i + "longword".repeat(8))],
    ];
    const tableArticle = await save("表格排版验证", "publish", {
      type: "doc", content: rows.map(table => ({ type: "table", content: table.map((row, index) => ({
        type: "tableRow", content: row.map(text => ({
          type: index ? "tableCell" : "tableHeader",
          content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }],
        })),
      })) })),
    });
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(origin + "/admin/#training/topic-running/" + tableArticle.id);
    await page.getByRole("button", { name: "预览", exact: true }).click();
    await frame.locator("table").last().waitFor();
    await frame.locator("body").evaluate(() => document.fonts.ready);
    const tableMetrics = locator => locator.evaluateAll(tables => tables.map(table => {
      const wrapper = table.closest(".editor-table-scroll,.prose-table");
      return { width: table.getBoundingClientRect().width, scroll: wrapper.scrollWidth, client: wrapper.clientWidth,
        cells: [...table.querySelectorAll("td,th")].map(cell => ({
          height: cell.getBoundingClientRect().height,
          margin: getComputedStyle(cell.querySelector("p")).margin,
        })) };
    }));
    const sourceTables = await tableMetrics(page.locator(".tiptap table"));
    const previewTables = await tableMetrics(frame.locator("table"));
    for (let i = 0; i < rows.length; i++) {
      assert.ok(Math.abs(sourceTables[i].width - previewTables[i].width) < 2, JSON.stringify({ table: i, editor: sourceTables[i].width, preview: previewTables[i].width }));
      for (let j = 0; j < sourceTables[i].cells.length; j++) {
        assert.ok(Math.abs(sourceTables[i].cells[j].height - previewTables[i].cells[j].height) < 1);
        assert.equal(previewTables[i].cells[j].margin, "0px");
      }
    }
    assert.ok(sourceTables[2].scroll > sourceTables[2].client);
    assert.ok(previewTables[2].scroll > previewTables[2].client);
    const firstCell = page.locator(".tiptap table").first().locator("th").first();
    await firstCell.getByText("来自哪里", { exact: true }).click();
    await page.waitForFunction(() => document.activeElement.matches(".tiptap"));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => getSelection().anchorNode.parentElement.closest("td,th")?.cellIndex === 1);
    await page.keyboard.press("Shift+Tab");
    await page.waitForFunction(() => getSelection().anchorNode.parentElement.closest("td,th")?.cellIndex === 0);
    await page.keyboard.press("End");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.insertText("格内换行");
    await frame.locator("table").first().getByText(/格内换行/).waitFor();
    await visitor.setViewportSize({ width: 390, height: 844 });
    await visitor.goto(origin + "/?article=" + tableArticle.id);
    await visitor.locator(".article-prose table").last().waitFor();
    const mobileTables = await tableMetrics(visitor.locator(".article-prose table"));
    assert.ok(mobileTables[2].scroll > mobileTables[2].client);
    assert.ok(await visitor.locator("#reading-main").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    console.log("Consistent table widths, wrapping, spacing, keyboard navigation and mobile horizontal scrolling passed.");
    console.log("Live split preview, editor state, article picker, published references, backlinks, direct URLs and mobile mode switching passed.");
  } finally {
    await page.close();
    await visitor.close();
  }
}

async function checkLinkEditing(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const address = 'http://10.100.3.64:81/browse/FMS-33261';
  const popup = page.getByRole('dialog', { name: '链接', exact: true });
  const body = page.locator('.tiptap');
  const open = () => page.getByRole('button', { name: '链接', exact: true }).click();
  async function select(selector, start, end = start) {
    await page.locator(selector).evaluate((el, { start, end }) => {
      const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      const range = document.createRange();
      range.setStart(text, start); range.setEnd(text, end);
      el.closest('[contenteditable=true]').focus();
      getSelection().removeAllRanges(); getSelection().addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
    }, { start, end });
    await page.waitForFunction(() => window.testLinkEditor.captureSelection().anchor !== undefined);
  }
  try {
    await page.route('**/link-editor-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/admin/editor/editor.css"><link rel="stylesheet" href="/admin/editor/menus.css"></head><body><div id="edit"></div></body></html>' }));
    await page.goto(origin + '/link-editor-fixture');
    await page.evaluate(async () => {
      const { createBodyEditor } = await import('/admin/editor/editor.bundle.js');
      window.testLinkEditor = createBodyEditor(document.querySelector('#edit'), { toolbarStyle: 'icons', content: {
        type: 'doc', content: [{ type: 'paragraph', content: [
          { type: 'text', text: '前缀 ' }, { type: 'text', text: '选中文字', marks: [{ type: 'bold' }] }, { type: 'text', text: ' 后缀' },
        ] }],
      } });
    });
    await select('.tiptap strong', 0, 4);
    await open();
    assert.equal(await popup.getByLabel('显示名称', { exact: true }).inputValue(), '选中文字');
    await popup.getByLabel('链接地址', { exact: true }).fill(address);
    await popup.getByRole('button', { name: '应用链接', exact: true }).click();
    assert.equal(await body.locator('a').getAttribute('href'), address);
    assert.equal(await body.innerText(), '前缀 选中文字 后缀');
    assert.ok(Number(await body.locator('a').evaluate(el => getComputedStyle(el).fontWeight)) >= 600);
    // A caret inside an existing link edits the whole link, not a duplicate.
    await select('.tiptap a', 1);
    await open();
    assert.equal(await popup.getByLabel('链接地址', { exact: true }).inputValue(), address);
    assert.equal(await popup.getByLabel('显示名称', { exact: true }).inputValue(), '选中文字');
    await popup.getByLabel('显示名称', { exact: true }).fill('工单 FMS-33261');
    await popup.getByLabel('链接地址', { exact: true }).fill('https://example.com/ticket');
    await popup.getByLabel('显示名称', { exact: true }).press('Enter');
    assert.equal(await body.locator('a').count(), 1);
    assert.equal(await body.innerText(), '前缀 工单 FMS-33261 后缀');
    assert.equal(await body.locator('a').getAttribute('href'), 'https://example.com/ticket');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal(await body.locator('a').innerText(), '选中文字');
    assert.equal(await body.locator('a').getAttribute('href'), address);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    await select('.tiptap a', 1);
    await open();
    await popup.getByRole('button', { name: '移除链接', exact: true }).click();
    assert.equal(await body.locator('a').count(), 0);
    assert.equal(await body.innerText(), '前缀 工单 FMS-33261 后缀');
    await page.evaluate(() => window.testLinkEditor.setContent({ type: 'doc', content: [{ type: 'paragraph', content: [] }] }));
    await body.click();
    await open();
    await popup.getByLabel('链接地址', { exact: true }).fill(address);
    await popup.getByLabel('显示名称', { exact: true }).fill('访问工单');
    await popup.getByRole('button', { name: '应用链接', exact: true }).click();
    assert.equal(await body.locator('a').innerText(), '访问工单');
    await page.keyboard.type(' 后续正文');
    assert.equal(await body.locator('a').innerText(), '访问工单');
    assert.equal((await body.innerText()).replace(/\u00a0/g, ' '), '访问工单 后续正文');
    await select('.tiptap a', 1);
    await open();
    await popup.getByLabel('链接地址', { exact: true }).fill('javascript:alert(1)');
    await popup.getByLabel('显示名称', { exact: true }).fill('无效链接');
    await popup.getByRole('button', { name: '应用链接', exact: true }).click();
    assert.equal(await body.locator('a').getAttribute('href'), address);
    assert.equal(await body.locator('a').innerText(), '访问工单');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 844 });
    await select('.tiptap a', 1);
    await open();
    const rect = await popup.boundingBox();
    assert.ok(rect.x >= 0 && rect.x + rect.width <= 390);
    await popup.getByLabel('显示名称', { exact: true }).fill('取消的改动');
    await page.keyboard.press('Escape');
    assert.equal(await body.locator('a').innerText(), '访问工单');
    await open();
    await popup.getByLabel('显示名称', { exact: true }).fill('');
    await popup.getByRole('button', { name: '应用链接', exact: true }).click();
    assert.equal(await body.locator('a').innerText(), address);
    await page.setViewportSize({ width: 1100, height: 850 });
    await page.evaluate(async address => {
      window.testLinkEditor.destroy();
      const { createBodyEditor } = await import('/admin/editor/editor.bundle.js');
      window.testLinkEditor = createBodyEditor(document.querySelector('#edit'), { toolbarStyle: 'classic', content: {
        type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '原链接', marks: [{ type: 'link', attrs: { href: address } }] }] }],
      } });
    }, address);
    await page.locator('.editor-more summary').click();
    await select('.tiptap a', 1);
    assert.equal(await page.getByLabel('链接地址', { exact: true }).inputValue(), address);
    assert.equal(await page.getByLabel('显示名称', { exact: true }).inputValue(), '原链接');
    await page.getByLabel('显示名称', { exact: true }).fill('经典工具栏链接');
    await page.getByRole('button', { name: '应用链接', exact: true }).click();
    assert.equal(await body.locator('a').innerText(), '经典工具栏链接');
    assert.equal(await body.locator('a').getAttribute('href'), address);
    await page.evaluate(() => window.testLinkEditor.destroy());
    assert.deepEqual(errors, []);
    console.log('HTTP/HTTPS link address and display-name editing, caret range, formatting, undo/redo, removal, insertion, Enter/Escape and mobile layout passed.');
  } finally { await page.close(); }
}

async function checkReadingCode(browser, origin) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const source = '// 注释\nprotected string Name(int count) {\n    return "<script>safe</script>" + count;\n}\n';
  try {
    await page.route('**/code-reader-fixture', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/admin/editor/editor.css"><link rel="stylesheet" href="/read/reading.css"><link rel="stylesheet" href="/admin/editor/code-block.css"></head><body><div id="edit"></div><div class="article-prose" id="read"></div></body></html>' }));
    await page.goto(origin + '/code-reader-fixture');
    await page.evaluate(async source => {
      const { createBodyEditor } = await import('/admin/editor/editor.bundle.js');
      const { renderDocument } = await import('/prose.js');
      const { enhanceCodeBlocks } = await import('/code-blocks.js');
      const doc = { type: 'doc', content: ['csharp', 'javascript', 'plaintext'].map(language => ({ type: 'codeBlock', attrs: { language }, content: [{ type: 'text', text: source }] })) };
      window.testCodeEditor = createBodyEditor(document.querySelector('#edit'), { content: doc });
      const root = document.querySelector('#read');
      root.innerHTML = renderDocument(doc);
      enhanceCodeBlocks(root);
      enhanceCodeBlocks(root); // Re-rendering must not duplicate the copy handler.
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      document.addEventListener('copy', () => { window.copiedCode = document.activeElement.value; window.copyEvents = (window.copyEvents || 0) + 1; });
    }, source);
    const inspect = selector => page.locator(selector).evaluateAll(blocks => blocks.map(block => ({
      text: block.querySelector('pre code').textContent,
      lines: block.querySelector('.code-lines').textContent,
      tokens: [...block.querySelectorAll('pre code span')].map(span => [span.className, span.textContent, getComputedStyle(span).color]),
      frame: [getComputedStyle(block).backgroundColor, getComputedStyle(block).borderRadius],
      font: [getComputedStyle(block.querySelector('code')).fontSize, getComputedStyle(block.querySelector('code')).lineHeight],
    })));
    assert.deepEqual(await inspect('#read .code-window'), await inspect('#edit .code-window'));
    assert.ok(await page.locator('#read .hljs-keyword').count());
    assert.equal(await page.locator('#read .code-language-select, #read .code-language').count(), 0);
    await page.locator('#read .code-copy').first().click();
    await page.waitForFunction(() => document.querySelector('#read .code-copy-feedback').textContent === '已复制');
    assert.equal(await page.evaluate(() => window.copiedCode), source);
    assert.equal(await page.evaluate(() => window.copyEvents), 1);
    for (const theme of ['light', 'dark']) {
      await page.locator('html').evaluate((html, theme) => html.dataset.theme = theme, theme);
      assert.deepEqual(await inspect('#read .code-window'), await inspect('#edit .code-window'));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await page.evaluate(() => window.testCodeEditor.destroy());
    assert.deepEqual(errors, []);
    console.log('Reading/editor code token colors, frame, line numbers, dark/light themes, mobile layout and IP HTTP copy fallback passed.');
  } finally { await page.close(); }
}

(async () => {
  const live = process.env.FIELDNOTES_BROWSER_LIVE === "1",
    mod = process.platform === "darwin" ? "Meta" : "Control";
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "studio-iteration-")),
    child = spawn(process.execPath, ["server/start.js"], {
      env: {
        ...process.env,
        PORT: "0",
        FIELDNOTES_DATA: tmp,
        FIELDNOTES_OCR_PROVIDER: "vision",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
  let browser;
  try {
    const url = new URL(
        String((await once(child.stdout, "data"))[0])
          .split(" ")[1]
          .trim(),
      ),
      origin = url.origin;
    browser = await chromium.launch({ channel: "chrome" });
    await checkLinkEditing(browser, origin);
    await checkReadingCode(browser, origin);
    await checkTrainingOrbit(browser, origin);
    await checkBookProportions(browser, origin);
    const ctx = await browser.newContext({
        viewport: { width: 1200, height: 860 },
        permissions: ["clipboard-read", "clipboard-write"],
        reducedMotion: "reduce",
      }),
      page = await ctx.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    // Match public IP HTTP: getRandomValues exists, randomUUID is unavailable.
    await ctx.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }));
    await page.goto(origin + "/admin/#training/topic-running/new");
    assert.equal(await page.evaluate(() => typeof crypto.randomUUID), 'undefined');
    await page.getByRole("heading", { name: "创建管理员账号" }).waitFor();
    const usernameField = page.getByRole("textbox", { name: "管理员用户名" });
    assert.equal(await usernameField.inputValue(), "");
    assert.equal(await usernameField.getAttribute("readonly"), null);
    await usernameField.fill("我的个人志");
    await page.locator("[name=password]").fill("temporary-local-test");
    await page.locator("[name=confirm]").fill("temporary-local-test");
    await page.locator(".auth-card button").click();
    const body = page.locator(".tiptap"),
      fig = body.locator(".writing-image"),
      dialog = page.locator("dialog.sheet[open]"),
      submit = dialog.locator("[type=submit]");
    const png = await sharp({
      text: {
        text: "学习手记  跑步 5.8 km",
        font: "PingFang SC 44",
        rgba: true,
      },
    })
      .flatten({ background: "white" })
      .extend({
        top: 16,
        bottom: 150,
        left: 16,
        right: 820,
        background: "white",
      })
      .png()
      .toBuffer();
    const b64 = png.toString("base64");
    if (!live) {
      await ctx.route("**/api/admin/ocr", (route) =>
        route.fulfill({
          json:
            route.request().method() === "GET"
              ? { available: true, notice: "本地测试识别器" }
              : { text: "学习手记 跑步 5.8 km" },
        }),
      );
      await ctx.route("**/api/admin/github?**", (route) =>
        route.fulfill({
          json: {
            title: "Hello-World",
            repoUrl: "https://github.com/octocat/Hello-World",
            text: "Example project",
          },
        }),
      );

    }
    await body.fill("起点");
    await page.keyboard.press("End");
    await page.evaluate(async (base) => {
      const bytes = Uint8Array.from(atob(base), (c) => c.charCodeAt(0));
      await navigator.clipboard.write([
        new ClipboardItem({
          "image/png": new Blob([bytes], { type: "image/png" }),
        }),
      ]);
    }, b64);
    let blocked = true,
      uploads = [];
    await page.route("**/api/admin/media", async (route) => {
      const id = route.request().headers()["x-image-id"];
      if (id) {
        uploads.push(id);
        if (blocked)
          return route.fulfill({
            status: 503,
            contentType: "application/json",
            body: '{"error":"模拟断网"}',
          });
      }
      return route.continue();
    });
    await page.keyboard.press(mod + "+v");
    await fig.waitFor();
    await fig.locator("[data-retry]").waitFor();
    await page.keyboard.type("after-image");
    await page.waitForFunction(
      () =>
        document.querySelector("#save-state")?.textContent === "已暂存到本机",
    );
    assert.match(await body.innerText(), /after-image/);
    await page.reload();
    await fig.waitFor();
    await fig.locator("[data-retry]").waitFor();
    const imageActions = fig.getByRole("group", { name: "图片操作" });
    assert.equal(await imageActions.isVisible(), false);
    assert.equal(await fig.locator("figcaption").isVisible(), false);
    assert.equal(await fig.locator("input").count(), 0);
    const photo = fig.locator("img");
    const unselected = await photo.screenshot();
    const boxBefore = await photo.boundingBox();
    await fig.locator("img").click();
    await checkImageToolbar(fig);
    assert.deepEqual(await photo.boundingBox(), boxBefore);
    // Exclude fractional perimeter pixels where the selection outline is anti-aliased.
    const inside = {
      left: 2,
      top: 2,
      width: Math.floor(boxBefore.width) - 4,
      height: Math.floor(boxBefore.height) - 4,
    };
    const pixels = (buffer) => sharp(buffer).extract(inside).raw().toBuffer();
    assert.ok(
      (await pixels(unselected)).equals(await pixels(await photo.screenshot())),
      "选中边框应保留图片原色",
    );
    await imageActions.getByRole("button", { name: "删除图片" }).click();
    await fig.waitFor({ state: "detached" });
    assert.match(await body.innerText(), /after-image/);
    await page.keyboard.press(mod + "+z");
    await fig.locator("[data-retry]").waitFor();
    assert.equal(
      await fig
        .locator("img")
        .evaluate((el) => el.complete && el.naturalWidth > 0),
      true,
    );
    blocked = false;
    await fig.locator("[data-retry]").click();
    await fig.locator("[data-retry]").waitFor({ state: "hidden" });
    await page.waitForFunction(
      () =>
        !document.querySelector(".writing-image [role=status]")?.textContent,
    );
    assert.equal(new Set(uploads).size, 1);
    await fig.locator("img").click();
    await imageActions.getByRole("button", { name: "编辑说明" }).click();
    await dialog.getByRole("textbox", { name: /图片说明/ }).fill("跑步日记");
    await submit.click();
    assert.equal(await fig.locator("figcaption").innerText(), "跑步日记");
    await body.getByText("after-image", { exact: true }).click();
    await imageActions.waitFor({ state: "hidden" });
    await fig.locator("img").click();
    await fig.getByRole("button", { name: "提取文字" }).click();
    await dialog.locator("[data-recognize]").click();
    const transcript = dialog.locator("[name=transcript]");
    await page.waitForFunction(() =>
      document.querySelector("[name=transcript]")?.value.includes("5.8"),
    );
    console.log(
      "Clipboard, interrupted upload, recovery and OCR review passed.",
    );
    await transcript.fill("校对后 5.8 km");
    await dialog.locator("[name=keep]").uncheck();
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await fig.count(), 0);
    assert.match(await body.innerText(), /校对后 5.8 km/);
    await body.click();
    await page.keyboard.press(mod + "+z");
    await fig.waitFor();
    assert.equal(await fig.count(), 1);
    await fig.locator("img").click();
    await fig.getByRole("button", { name: "提取文字" }).click();
    await dialog.locator("[data-recognize]").click();
    await page.waitForFunction(() =>
      document.querySelector("[name=transcript]")?.value.includes("5.8"),
    );
    await transcript.fill("第二次校对");
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await fig.count(), 1);
    assert.match(await body.innerText(), /第二次校对/);
    const routeNew = origin + "/admin/#study/topic-reading-design/new";
    const second = await ctx.newPage();
    await second.goto(routeNew);
    await second.locator(".tiptap").fill("独立的学习草稿");
    await second.waitForFunction(
      () =>
        document.querySelector("#save-state")?.textContent === "已暂存到本机",
    );
    await second.reload();
    assert.match(await second.locator(".tiptap").innerText(), /独立的学习草稿/);
    await second.close();
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await dialog.locator("[name=title]").fill("跑步");
    await dialog.locator("[name=summary]").fill("识别记录");
    await dialog
      .locator("[name=cover]")
      .setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png });
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    const site = async () =>
      (await (await fetch(origin + "/api/site")).json()).groups;
    const article = (await site())
      .find((g) => g.id === "topic-running")
      .articles.at(-1);
    assert.match(JSON.stringify(article.doc), /第二次校对/);
    assert.equal(
      article.doc.content.find((n) => n.type === "image").attrs.caption,
      "跑步日记",
    );
    assert.equal(
      article.doc.content.filter((n) => n.type === "image").length,
      1,
    );
    assert.equal((await fetch(origin + "/media/" + uploads[0])).status, 200);
    await page.goto(origin + "/admin/#training/topic-running/new");
    assert.equal(
      await page
        .locator(".tiptap")
        .innerText()
        .then((s) => s.trim()),
      "",
    );
    await page.getByRole("button", { name: "插入媒体" }).click();
    await dialog.locator("[data-photo-ocr]").click();
    await dialog
      .locator("[name=photo]")
      .setInputFiles({ name: "note.png", mimeType: "image/png", buffer: png });
    await dialog.locator("[data-recognize]").click();
    await page.waitForFunction(() =>
      document.querySelector("[name=transcript]")?.value.includes("5.8"),
    );
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    assert.equal(await fig.count(), 0);
    assert.match(await body.innerText(), /5.8/);
    console.log(
      "OCR undo, retention modes, per-writer recovery, publish and photo OCR passed",
    );
    await page.locator("button[data-section=works]").click();
    await page.locator(".list-heading [data-action=new-group]").click();
    await dialog
      .locator("[name=repoUrl]")
      .fill("https://github.com/octocat/Hello-World");
    await dialog.locator("[data-github]").click();
    await page.waitForFunction(
      () =>
        document.querySelector("dialog [name=title]")?.value === "Hello-World",
      {},
      { timeout: 45000 },
    );
    await dialog.locator("[name=title]").fill("我的工具");
    await dialog.locator("[name=demoUrl]").fill("https://example.org/demo");
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    const work = (await site()).find((g) => g.title === "我的工具");
    assert.equal(work.repoUrl, "https://github.com/octocat/Hello-World");
    await page.getByRole("button", { name: "写文章" }).click();
    await body.fill("项目说明");
    await page.locator(".writer-actions [data-action=publish]").click();
    await dialog.locator("[name=title]").fill("第一篇开发手记");
    await dialog.locator("[name=summary]").fill("项目介绍");
    await dialog
      .locator("[name=cover]")
      .setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png });
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    const pub = await ctx.newPage();
    await pub.goto(origin + "/#works");
    await pub
      .locator('#works .work-piece[data-open="' + work.id + '"]')
      .click();
    assert.equal(
      await pub.getByRole("link", { name: /看源码/ }).getAttribute("href"),
      work.repoUrl,
    );
    assert.equal(
      await pub.getByRole("link", { name: /看演示/ }).getAttribute("href"),
      work.demoUrl,
    );
    await pub.locator(".overview-list a").first().click();
    assert.equal(
      await pub.locator("#entry-title").innerText(),
      "第一篇开发手记",
    );
    await pub.close();
    console.log(
      "GitHub project import, article hierarchy and public source/demo links passed",
    );
    await page.locator("button[data-section=reading]").click();
    await page.locator("[data-action=new-group]").first().click();
    await dialog.locator('[name=coverMode][value=manual]').check();
    await dialog.locator('[name=title]').fill('Dune');
    await dialog.locator('[name=cover]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
    assert.equal(await dialog.locator(".book-preview .book-model").count(), 1);
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    const book = (await site()).find((b) => b.title === "Dune");
    assert.ok(book.image.startsWith("/media/"));
    const front = await ctx.newPage();
    await front.goto(origin + "/#bookshelf");
    const slot = front.locator('.shelf-book[data-book="' + book.id + '"]');
    assert.equal(
      await slot.locator(".original").getAttribute("src"),
      book.image,
    );
    await front.close();
    await page.bringToFront();
    // Two images in one clipboard event must remain in order, and undo together.
    await page.goto(origin + "/admin/#study/topic-programming/new");
    const firstImage = await sharp({
      create: { width: 20, height: 20, channels: 3, background: "red" },
    })
      .png()
      .toBuffer();
    const secondImage = await sharp({
      create: { width: 35, height: 20, channels: 3, background: "green" },
    })
      .png()
      .toBuffer();
    await body.click();
    await body.evaluate(
      (el, images) => {
        const data = new DataTransfer();
        images.forEach((base, i) =>
          data.items.add(
            new File(
              [Uint8Array.from(atob(base), (c) => c.charCodeAt(0))],
              i + ".png",
              { type: "image/png" },
            ),
          ),
        );
        el.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
      },
      [firstImage.toString("base64"), secondImage.toString("base64")],
    );
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".writing-image img")]
          .map((img) => img.naturalWidth)
          .join(",") === "20,35",
    );
    await page.keyboard.press(mod + "+z");
    await page.waitForFunction(() => !document.querySelector(".writing-image"));
    await page.keyboard.press(mod + "+Shift+z");
    await page.waitForFunction(
      () => document.querySelectorAll(".writing-image").length === 2,
    );
    await page.keyboard.type("following");
    assert.equal(await fig.count(), 2);
    assert.match(await body.innerText(), /following/);
    await page.evaluate(async () =>
      navigator.clipboard.writeText(" pasted text"),
    );
    await page.keyboard.press(mod + "+v");
    await page.waitForFunction(() =>
      document.querySelector(".tiptap").textContent.includes("pasted text"),
    );
    for (const [index, key, remainingWidth] of [
      [0, "Backspace", 35],
      [1, "Delete", 20],
    ]) {
      await fig.nth(index).locator("img").click();
      assert.equal(await body.locator(".image-actions:visible").count(), 1);
      await page.keyboard.press(key);
      assert.equal(await fig.count(), 1);
      assert.equal(
        await fig.locator("img").evaluate((img) => img.naturalWidth),
        remainingWidth,
      );
      assert.match(await body.innerText(), /following/);
      await page.keyboard.press(mod + "+z");
      await page.waitForFunction(
        () => document.querySelectorAll(".writing-image").length === 2,
      );
    }
    await body.locator("p").last().click();
    console.log(
      "Multi-image order, atomic undo, redo, typing and plain text paste passed.",
    );
    const videoBytes = await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 48;
      canvas.height = 48;
      const stream = canvas.captureStream(12),
        recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const complete = new Promise(
        (resolve) =>
          (recorder.ondataavailable = async (e) =>
            resolve([...new Uint8Array(await e.data.arrayBuffer())])),
      );
      recorder.start();
      const context = canvas.getContext("2d");
      context.fillStyle = "navy";
      context.fillRect(0, 0, 48, 48);
      await new Promise((resolve) => setTimeout(resolve, 180));
      recorder.stop();
      const encoded = await complete;
      stream.getTracks().forEach((track) => track.stop());
      return encoded;
    });
    await page.getByRole("button", { name: "插入媒体" }).click();
    await dialog.locator("[name=file]").setInputFiles({
      name: "training.webm",
      mimeType: "video/webm",
      buffer: Buffer.from(videoBytes),
    });
    await dialog.locator("[name=caption]").fill("训练视频");
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await dialog.locator("[name=title]").fill("图文与视频");
    await dialog.locator("[name=summary]").fill("多媒体记录");
    await dialog
      .locator("[name=cover]")
      .setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png });
    await submit.click();
    await dialog.waitFor({ state: "detached" });
    const mediaArticle = (await site())
      .find((g) => g.id === "topic-programming")
      .articles.find((a) => a.title === "图文与视频");
    const video = mediaArticle.doc.content.find((n) => n.type === "video");
    assert.equal(video.attrs.caption, "训练视频");
    assert.equal(
      (await fetch(origin + "/media/" + video.attrs.mediaId)).headers.get(
        "content-type",
      ),
      "video/webm",
    );
    console.log(
      "Recorded WebM upload, publication and visitor media access passed.",
    );
    const touch = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      storageState: await ctx.storageState(),
    });
    const mobile = await touch.newPage();
    await touch.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true }));
    await mobile.goto(origin + "/admin/#training/topic-running/new");
    await mobile.getByRole("button", { name: "插入媒体" }).click();
    await mobile.locator("[data-photo-ocr]").click();
    const modal = mobile.locator("dialog.ocr-sheet");
    assert.equal(await modal.locator("[data-camera]").isVisible(), true);
    assert.equal(
      await modal.locator("[name=camera]").getAttribute("capture"),
      "environment",
    );
    assert.ok(
      await modal.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().width <= innerWidth,
      ),
    );
    await modal.getByRole("button", { name: "取消" }).tap();
    await mobile.goto(origin + "/admin/#training/topic-running/" + article.id);
    const savedImage = mobile.locator(".writing-image");
    assert.equal(
      await savedImage.locator("figcaption").innerText(),
      "跑步日记",
    );
    await savedImage.locator("img").tap();
    await checkImageToolbar(savedImage);
    await savedImage.getByRole("button", { name: "删除图片" }).tap();
    await savedImage.waitFor({ state: "detached" });
    await mobile.getByRole("button", { name: "发布", exact: true }).tap();
    await mobile.getByRole("button", { name: "确认发布" }).tap();
    await mobile.locator("dialog.sheet[open]").waitFor({ state: "detached" });
    const updated = (await site())
      .find((g) => g.id === "topic-running")
      .articles.find((a) => a.id === article.id);
    assert.equal(
      updated.doc.content.some((n) => n.type === "image"),
      false,
    );
    assert.match(JSON.stringify(updated.doc), /第二次校对/);
    await mobile.getByRole("button", { name: "插入媒体" }).tap();
    const mediaSheet = mobile.getByRole("dialog", { name: "插入媒体" });
    await mediaSheet
      .locator("[name=file]")
      .setInputFiles({ name: "note.png", mimeType: "image/png", buffer: png });
    await mediaSheet.getByRole("button", { name: "插入", exact: true }).tap();
    await savedImage.waitFor();
    assert.equal(await savedImage.locator("figcaption").isVisible(), false);
    console.log(
      "Image selection, optional captions, mouse and keyboard deletion, undo and touch publication passed.",
    );
    await touch.close();
    await checkArticlePreviewAndLinks(ctx, origin);
    await checkReadingNavigation(browser, origin);
    assert.deepEqual(errors, []);
    console.log(
      "Manual book cover, jacket preview, shelf, reader and mobile camera layout passed.",
    );
  } finally {
    await browser?.close();
    const stop = once(child, "exit");
    child.kill();
    await stop;
    await fs.rm(tmp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
