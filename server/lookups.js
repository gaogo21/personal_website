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
