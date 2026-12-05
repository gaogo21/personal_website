export function repositoryName(value) {
  const m = /^https:\/\/github\.com\/([\w-]+)\/([\w.-]+)\/?$/i.exec(
    value?.trim() || "",
  );
  const repo = m?.[2].replace(/\.git$/i, "");
  if (!repo || /^\.+$/.test(repo)) return "";
  return m[1] + "/" + repo;
}
export function webLink(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (
      ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {}
  return "";
}
function unavailable(message, status = 502) {
  return Object.assign(new Error(message), { status });
}
async function remote(url, options = {}) {
  try {
    return await fetch(url, {
      signal: AbortSignal.timeout(18000),
      headers: {
        "User-Agent": "Fieldnotes/1.0 (personal library)",
        ...options,
      },
    });
  } catch {
    throw unavailable("外部服务连接超时，请稍后重试或手动填写。");
  }
}
function unescapeMeta(value) {
  return value.replace(
    /&(?:amp|quot|lt|gt|#39|#x27);/g,
    (entity) =>
      ({
        "&amp;": "&",
        "&quot;": '"',
        "&lt;": "<",
        "&gt;": ">",
        "&#39;": "'",
        "&#x27;": "'",
      })[entity],
  );
}
export async function githubProject(value) {
  const name = repositoryName(value);
  if (!name) throw unavailable("请输入完整的 GitHub 仓库地址。", 400);
  const repoUrl = "https://github.com/" + name;
  const res = await remote("https://api.github.com/repos/" + name, {
    Accept: "application/vnd.github+json",
  });
  if (res.ok) {
    const data = await res.json();
    return {
      title: data.name,
      repoUrl: data.html_url,
      subtitle: data.language || "",
      text: data.description || "",
      demoUrl: webLink(data.homepage),
    };
  }
  if (![403, 429].includes(res.status))
    throw unavailable(
      "未找到可读取的公开仓库，请检查地址。",
      res.status === 404 ? 404 : 502,
    );
  // Shared outbound IPs can exhaust GitHub's anonymous REST quota.
  const page = await remote(repoUrl);
  if (page.ok) {
    const html = await page.text();
    const canonical =
      /name="octolytics-dimension-repository_nwo" content="([\w.-]+\/[\w.-]+)"/.exec(
        html,
      )?.[1];
    if (canonical) {
      const description =
        /property="og:title" content="([^"]*)"/.exec(html)?.[1] || "";
      return {
        title: canonical.split("/")[1],
        repoUrl: "https://github.com/" + canonical,
        subtitle: "",
        text: unescapeMeta(description.split(": ").slice(1).join(": ")),
        demoUrl: "",
      };
    }
  }
  throw unavailable("GitHub 当前限流，可保留仓库地址手动填写项目。", 429);
}
function bookResult(book, fallback = {}) {
  const id =
    book.cover_i || book.covers?.find((id) => id > 0) || fallback.cover_i;
  return {
    title: book.title || fallback.title,
    author: (fallback.author_name || book.author_name || []).join("、"),
    edition: [
      book.publishers?.[0],
      book.publish_date || book.first_publish_year,
    ]
      .filter(Boolean)
      .join(" · "),
    image:
      Number.isSafeInteger(id) && id > 0
        ? "https://covers.openlibrary.org/b/id/" + id + "-L.jpg?default=false"
        : "",
    key: /^\/works\/OL\d+W$/.test(book.key) ? book.key : "",
  };
}
export async function findBooks(query, work) {
  if (work) {
    if (!/^\/works\/OL\d+W$/.test(work))
      throw unavailable("作品标识无效。", 400);
    const res = await remote(
      "https://openlibrary.org" + work + "/editions.json?limit=40",
    );
    if (!res.ok) throw unavailable("暂时无法读取版本列表。");
    return (await res.json()).entries
      .map((book) => bookResult(book))
      .filter((book) => book.image);
  }
  const term = String(query || "").trim();
  if (!term || term.length > 240) throw unavailable("请输入书名或 ISBN。", 400);
  const isbn = term.replace(/[\s-]/g, "").toUpperCase();
  if (/^(?:\d{9}[\dX]|\d{13})$/.test(isbn)) {
    const key = "ISBN:" + isbn;
    const res = await remote(
      "https://openlibrary.org/api/books?" +
        new URLSearchParams({ bibkeys: key, format: "json", jscmd: "data" }),
    );
    if (!res.ok) throw unavailable("暂时无法查询 ISBN。");
    const data = (await res.json())[key];
    return data
      ? [
          {
            title: data.title,
            author: (data.authors || []).map((a) => a.name).join("、"),
            edition: [data.publishers?.[0]?.name, data.publish_date, isbn]
              .filter(Boolean)
              .join(" · "),
            key: "",
            image: data.cover
              ? "https://covers.openlibrary.org/b/isbn/" +
                isbn +
                "-L.jpg?default=false"
              : "",
          },
        ]
      : [];
  }
  const res = await remote(
    "https://openlibrary.org/search.json?" +
      new URLSearchParams({
        title: term,
        fields: "key,title,author_name,first_publish_year,cover_i",
        limit: "10",
        lang: "zh",
      }),
  );
  if (!res.ok) throw unavailable("图书目录暂时不可用，请稍后重试。");
  return (await res.json()).docs.map((book) => bookResult(book));
}
