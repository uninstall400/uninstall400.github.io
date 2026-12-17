import DOMPurify from "dompurify";
import { marked } from "marked";

type Lang = "zh" | "en" | "ja";

interface Config {
  owner: string;
  repo: string;
  branch: string;
}

interface PostRecord {
  name: string;
  path: string;
  sha: string;
  title: string;
  description: string;
  publishedAt: string;
  tags: string[];
  draft: boolean;
  lang: Lang;
  body: string;
}

interface PostForm {
  slug: string;
  title: string;
  description: string;
  publishedAt: string;
  tags: string[];
  lang: Lang;
  body: string;
}

interface RepoInfo {
  full_name: string;
}

interface GitHubUser {
  login: string;
}

interface ContentItem {
  name: string;
  path: string;
  sha: string;
  type: string;
}

interface FileContent {
  content?: string;
  sha: string;
}

interface PutResponse {
  content?: { sha?: string };
  commit?: { html_url?: string; sha?: string };
}

const DEFAULT_CONFIG: Config = {
  owner: "uninstall400",
  repo: "uninstall400.github.io",
  branch: "main",
};

const TOKEN_KEY = "itzlune:writer-token";
const CONFIG_KEY = "itzlune:writer-config";
const REMEMBER_KEY = "itzlune:writer-remember";
const POSTS_DIR = "src/content/posts";
const UPLOADS_DIR = "public/uploads";
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

class GitHubError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

function must<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Editor markup is missing: ${selector}`);
  return element;
}

const authView = must<HTMLElement>("#w-auth");
const appView = must<HTMLElement>("#w-app");
const editor = must<HTMLElement>("#w-editor");
const tokenInput = must<HTMLInputElement>("#w-token");
const rememberCheckbox = must<HTMLInputElement>("#w-remember");
const ownerInput = must<HTMLInputElement>("#w-owner");
const repoInput = must<HTMLInputElement>("#w-repo");
const branchInput = must<HTMLInputElement>("#w-branch");
const connectButton = must<HTMLButtonElement>("#w-connect");
const authError = must<HTMLElement>("#w-auth-error");
const disconnectButton = must<HTMLButtonElement>("#w-disconnect");
const connStatus = must<HTMLElement>("#w-conn");

const postList = must<HTMLUListElement>("#w-postlist");
const sideHint = must<HTMLElement>("#w-side-hint");
const reloadButton = must<HTMLButtonElement>("#w-reload");
const newButton = must<HTMLButtonElement>("#w-new");

const modeLabel = must<HTMLElement>("#w-mode");
const editorTitle = must<HTMLElement>("#w-editor-title");
const stateBadge = must<HTMLElement>("#w-state");
const titleInput = must<HTMLInputElement>("#w-title");
const slugInput = must<HTMLInputElement>("#w-slug");
const dateInput = must<HTMLInputElement>("#w-date");
const langSelect = must<HTMLSelectElement>("#w-lang");
const descriptionInput = must<HTMLTextAreaElement>("#w-description");
const tagsInput = must<HTMLInputElement>("#w-tags");
const bodyInput = must<HTMLTextAreaElement>("#w-body");
const titleCount = must<HTMLElement>("#w-title-count");
const descriptionCount = must<HTMLElement>("#w-desc-count");

const editTab = must<HTMLButtonElement>("#w-tab-edit");
const previewTab = must<HTMLButtonElement>("#w-tab-preview");
const editPanel = must<HTMLElement>("#w-panel-edit");
const previewPanel = must<HTMLElement>("#w-panel-preview");
const preview = must<HTMLElement>("#w-preview");
const toolbar = must<HTMLElement>(".w-toolbar");
const imageInput = must<HTMLInputElement>("#w-image-input");

const saveDraftButton = must<HTMLButtonElement>("#w-save-draft");
const publishButton = must<HTMLButtonElement>("#w-publish");
const saveNote = must<HTMLElement>("#w-save-note");
const editorError = must<HTMLElement>("#w-editor-error");
const toastElement = must<HTMLElement>("#w-toast");

let config: Config = loadConfig();
let token = loadToken();
let posts: PostRecord[] = [];
let current: PostRecord | null = null;
let dirty = false;
let busy = false;
let uploading = false;
let slugTouched = false;
let previewTimer: number | undefined;
let toastTimer: number | undefined;
const localImageUrls = new Map<string, string>();

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function loadConfig(): Config {
  try {
    const raw = window.localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Config>;
      if (parsed.owner && parsed.repo && parsed.branch) {
        return {
          owner: parsed.owner,
          repo: parsed.repo,
          branch: parsed.branch,
        };
      }
    }
  } catch {}

  return { ...DEFAULT_CONFIG };
}

function saveConfig() {
  try {
    window.localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
  } catch {}
}

function loadToken() {
  try {
    return (
      window.localStorage.getItem(TOKEN_KEY) ||
      window.sessionStorage.getItem(TOKEN_KEY) ||
      ""
    );
  } catch {
    return "";
  }
}

function storeToken(value: string, remember: boolean) {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(TOKEN_KEY);
    (remember ? window.localStorage : window.sessionStorage).setItem(
      TOKEN_KEY,
      value,
    );
    window.localStorage.setItem(REMEMBER_KEY, remember ? "1" : "0");
  } catch {}
}

function clearStoredToken() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

function repoBase() {
  return `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
}

function encodePath(path: string) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function gh<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const init: RequestInit = { method: options.method ?? "GET", headers };

  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(`https://api.github.com${path}`, init);
  } catch {
    throw new GitHubError(0, "网络请求失败，请检查网络连接后重试。");
  }

  const data = (await response.json().catch(() => null)) as
    | { message?: string }
    | null;

  if (!response.ok) {
    const message =
      typeof data?.message === "string"
        ? data.message
        : `GitHub API ${response.status}`;
    const rateRemaining = response.headers.get("x-ratelimit-remaining");
    if (response.status === 403 && rateRemaining === "0") {
      throw new GitHubError(403, "GitHub API 速率限制已用完，请稍后再试。");
    }
    throw new GitHubError(response.status, message);
  }

  return data as T;
}

function errorText(error: unknown) {
  if (error instanceof GitHubError) {
    if (error.status === 0) return error.message;
    if (error.status === 401) return "GitHub 令牌无效或已过期，请重新生成令牌后再连接。";
    if (error.status === 403) return error.message;
    if (error.status === 404) {
      return "找不到仓库、分支或文件。请检查仓库设置里的 Owner、Repository 和 Branch，并确认令牌已授权给该仓库。";
    }
    if (error.status === 409) {
      return "这篇文章在别处被修改了（版本冲突）。请先复制你的修改，刷新列表后重新打开这篇文章，再重新粘贴保存。";
    }
    if (error.status === 422) {
      return "GitHub 拒绝了提交：文件可能已经存在，或内容格式不合法。请检查文件名后重试。";
    }
    return `GitHub 返回错误（${error.status}）：${error.message}`;
  }

  if (error instanceof Error) return error.message;
  return "发生了未知错误。";
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function encodeText(value: string) {
  return toBase64(textEncoder.encode(value));
}

function decodeText(value: string) {
  return textDecoder.decode(fromBase64(value));
}

function parseScalar(raw: string): string | boolean {
  const value = raw.trim();
  if (value === "true") return true;
  if (value === "false") return false;

  if (value.startsWith('"') && value.endsWith('"')) {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (typeof parsed === "string") return parsed;
    } catch {}
    return value.slice(1, -1);
  }

  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'");
  }

  return value.replace(/\s+#.*$/, "");
}

function parseFrontmatter(raw: string) {
  const normalized = raw.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!match) return { data: {}, body: normalized };

  const data: Record<string, string | boolean | string[]> = {};
  let currentKey = "";

  for (const line of match[1].split("\n")) {
    const itemMatch = line.match(/^\s*-\s*(.*)$/);
    if (itemMatch && Array.isArray(data[currentKey])) {
      const item = parseScalar(itemMatch[1]);
      if (typeof item === "string") (data[currentKey] as string[]).push(item);
      continue;
    }

    const fieldMatch = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!fieldMatch) continue;
    const key = fieldMatch[1];
    const value = fieldMatch[2].trim();
    currentKey = key;

    if (key === "tags" && value === "") {
      data[key] = [];
      continue;
    }

    if (key === "tags" && value.startsWith("[") && value.endsWith("]")) {
      data[key] = value
        .slice(1, -1)
        .split(",")
        .map((entry) => parseScalar(entry))
        .filter((entry): entry is string => typeof entry === "string" && entry.length > 0);
      continue;
    }

    data[key] = parseScalar(value);
  }

  return {
    data,
    body: normalized.slice(match[0].length).replace(/^\n+/, ""),
  };
}

function normalizeDate(value: string) {
  const match = value.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : todayISO();
}

function parsePost(item: ContentItem, raw: string): PostRecord {
  const { data, body } = parseFrontmatter(raw);
  const fallbackTitle = item.name.replace(/\.(md|mdx)$/i, "");
  const title =
    typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : fallbackTitle;
  const description =
    typeof data.description === "string" ? data.description.trim() : "";
  const publishedAt = normalizeDate(
    typeof data.publishedAt === "string" ? data.publishedAt : "",
  );
  const tags = Array.isArray(data.tags)
    ? data.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : [];
  const draft = data.draft === true || data.draft === "true";
  const lang: Lang =
    data.lang === "en" || data.lang === "ja" || data.lang === "zh"
      ? data.lang
      : "zh";

  return {
    name: item.name,
    path: item.path,
    sha: item.sha,
    title,
    description,
    publishedAt,
    tags,
    draft,
    lang,
    body,
  };
}

function serializePost(form: PostForm, draft: boolean) {
  const lines = ["---", `title: ${JSON.stringify(form.title)}`];
  if (form.description) {
    lines.push(`description: ${JSON.stringify(form.description)}`);
  }
  lines.push(`publishedAt: ${form.publishedAt}`);

  if (form.tags.length > 0) {
    lines.push("tags:", ...form.tags.map((tag) => `  - ${JSON.stringify(tag)}`));
  } else {
    lines.push("tags: []");
  }

  lines.push(`draft: ${draft}`, `lang: ${form.lang}`, "---");

  const body = form.body.replace(/\r\n/g, "\n").trimEnd();
  return `${lines.join("\n")}\n\n${body}\n`;
}

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
}

function uniqueSlug(base: string) {
  const taken = new Set(
    posts.map((post) => post.name.replace(/\.(md|mdx)$/i, "").toLowerCase()),
  );
  let candidate = base;
  let index = 2;
  while (taken.has(candidate.toLowerCase())) {
    candidate = `${base}-${index}`;
    index += 1;
  }
  return candidate;
}

function updateAutoSlug() {
  if (current || slugTouched) return;
  const title = titleInput.value.trim();
  if (!title) {
    slugInput.value = "";
    return;
  }
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)
    ? dateInput.value
    : todayISO();
  const base = slugify(title) || `note-${date.replace(/-/g, "")}`;
  slugInput.value = uniqueSlug(base);
}

function postSlug(name: string) {
  return name.replace(/\.(md|mdx)$/i, "");
}

function setState(state: "new" | "draft" | "live") {
  stateBadge.dataset.state = state;
  stateBadge.textContent =
    state === "live" ? "已发布" : state === "draft" ? "草稿" : "未保存";
}

function updateButtons() {
  saveDraftButton.disabled = busy;
  publishButton.disabled = busy;
  if (current) {
    saveDraftButton.textContent = current.draft ? "存为草稿" : "存为草稿（下线）";
    publishButton.textContent = current.draft ? "发布文章" : "保存并更新";
  } else {
    saveDraftButton.textContent = "存为草稿";
    publishButton.textContent = "发布文章";
  }
}

function updateCounts() {
  titleCount.textContent = String(titleInput.value.length);
  descriptionCount.textContent = String(descriptionInput.value.length);
}

function renderPreview() {
  const markdown = bodyInput.value.trim();
  if (!markdown) {
    preview.innerHTML = '<p class="w-preview__empty">还没有正文。</p>';
    return;
  }

  try {
    const rendered = marked.parse(markdown) as string;
    preview.innerHTML = DOMPurify.sanitize(rendered);
    preview.querySelectorAll("img").forEach((image) => {
      const source = image.getAttribute("src");
      const localUrl = source ? localImageUrls.get(source) : undefined;
      if (localUrl) image.setAttribute("src", localUrl);
    });
  } catch {
    preview.textContent = "Markdown 预览失败，请检查正文格式。";
  }
}

function schedulePreview() {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(renderPreview, 120);
}

function setTab(tab: "edit" | "preview") {
  const showPreview = tab === "preview";
  editTab.setAttribute("aria-selected", String(!showPreview));
  previewTab.setAttribute("aria-selected", String(showPreview));
  editTab.tabIndex = showPreview ? -1 : 0;
  previewTab.tabIndex = showPreview ? 0 : -1;
  editPanel.hidden = showPreview;
  previewPanel.hidden = !showPreview;
  if (showPreview) renderPreview();
}

function showAuthError(message: string) {
  authError.textContent = message;
  authError.hidden = false;
}

function hideAuthError() {
  authError.hidden = true;
  authError.textContent = "";
}

function showEditorError(message: string) {
  editorError.textContent = message;
  editorError.hidden = false;
}

function clearEditorMessages() {
  editorError.hidden = true;
  editorError.textContent = "";
  saveNote.hidden = true;
  saveNote.replaceChildren();
}

function toast(message: string) {
  toastElement.textContent = message;
  toastElement.dataset.show = "true";
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastElement.dataset.show = "false";
  }, 3200);
}

function setAuthBusy(value: boolean) {
  connectButton.disabled = value;
  connectButton.textContent = value ? "正在连接…" : "连接 GitHub";
}

function setEditorBusy(value: boolean) {
  editor.setAttribute("aria-busy", String(value));
  saveDraftButton.disabled = value;
  publishButton.disabled = value;
}

function showAuth() {
  appView.hidden = true;
  authView.hidden = false;
  disconnectButton.hidden = true;
  connStatus.textContent = "未连接";
}

function showApp() {
  authView.hidden = true;
  appView.hidden = false;
  disconnectButton.hidden = false;
}

function setConnectionStatus(login: string) {
  connStatus.textContent = `已连接 · ${login ? `@${login}` : config.owner} · ${config.owner}/${config.repo}`;
}

function fillForm(post: PostRecord | null) {
  clearEditorMessages();
  hideAuthError();

  if (post) {
    titleInput.value = post.title;
    slugInput.value = postSlug(post.name);
    dateInput.value = post.publishedAt;
    langSelect.value = post.lang;
    descriptionInput.value = post.description;
    tagsInput.value = post.tags.join(", ");
    bodyInput.value = post.body;
    slugInput.disabled = true;
    slugTouched = true;
    modeLabel.textContent = post.name;
    editorTitle.textContent = "编辑文章";
    setState(post.draft ? "draft" : "live");
  } else {
    titleInput.value = "";
    slugInput.value = "";
    dateInput.value = todayISO();
    langSelect.value = "zh";
    descriptionInput.value = "";
    tagsInput.value = "";
    bodyInput.value = "";
    slugInput.disabled = false;
    slugTouched = false;
    modeLabel.textContent = "新文章";
    editorTitle.textContent = "写一篇新文章";
    setState("new");
  }

  dirty = false;
  updateCounts();
  updateButtons();
  renderPreview();
  setTab("edit");
}

function confirmDiscard() {
  if (!dirty) return true;
  return window.confirm("当前文章有未保存的修改，继续会丢弃这些修改。");
}

function readForm(): PostForm {
  const tags = tagsInput.value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean);

  return {
    slug: current ? postSlug(current.name) : slugInput.value.trim(),
    title: titleInput.value.trim(),
    description: descriptionInput.value.trim(),
    publishedAt: dateInput.value,
    tags: [...new Set(tags)],
    lang: langSelect.value as Lang,
    body: bodyInput.value.replace(/\r\n/g, "\n"),
  };
}

function validateForm(form: PostForm, draft: boolean) {
  if (!form.title) {
    return { message: "请填写文章标题。", field: titleInput };
  }
  if (form.title.length > 120) {
    return { message: "标题不能超过 120 个字符。", field: titleInput };
  }
  if (form.description.length > 240) {
    return { message: "摘要不能超过 240 个字符。", field: descriptionInput };
  }
  if (/^[-–—_]+$/u.test(form.description)) {
    return {
      message: "摘要不能只是一个占位符，请写一句真正的内容，或者留空。",
      field: descriptionInput,
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.publishedAt)) {
    return { message: "请选择有效的发布日期。", field: dateInput };
  }
  if (!current) {
    if (!form.slug) {
      return { message: "请填写文件名（网址）。", field: slugInput };
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug)) {
      return {
        message: "文件名只能使用小写英文字母、数字和短横线。",
        field: slugInput,
      };
    }
    if (form.slug.length > 80) {
      return { message: "文件名不要超过 80 个字符。", field: slugInput };
    }
    const path = `${POSTS_DIR}/${form.slug}.md`;
    if (
      posts.some(
        (post) =>
          post.path === path || post.path === `${POSTS_DIR}/${form.slug}.mdx`,
      )
    ) {
      return {
        message: "已有同名文章，请换一个文件名。",
        field: slugInput,
      };
    }
  }
  if (!draft && !form.body.trim()) {
    return { message: "发布前需要填写正文。", field: bodyInput };
  }
  return null;
}

function renderPostList() {
  postList.replaceChildren();

  for (const post of posts) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "w-postitem";
    if (current?.path === post.path) {
      button.setAttribute("aria-current", "true");
    }

    const title = document.createElement("span");
    title.className = "w-postitem__title";
    title.textContent = post.title;

    const meta = document.createElement("span");
    meta.className = "w-postitem__meta";

    const date = document.createElement("span");
    date.textContent = post.publishedAt;

    const badge = document.createElement("span");
    badge.className = `w-badge ${post.draft ? "w-badge--draft" : "w-badge--live"}`;
    badge.textContent = post.draft ? "草稿" : "已发布";

    meta.append(date, badge);
    button.append(title, meta);
    button.addEventListener("click", () => {
      if (current?.path === post.path && !dirty) return;
      if (!confirmDiscard()) return;
      current = post;
      fillForm(post);
      renderPostList();
    });

    item.append(button);
    postList.append(item);
  }
}

async function loadPosts() {
  sideHint.textContent = "正在加载文章…";
  const items = await gh<ContentItem[] | ContentItem>(
    `${repoBase()}/contents/${encodePath(POSTS_DIR)}?ref=${encodeURIComponent(config.branch)}`,
  );

  if (!Array.isArray(items)) {
    throw new Error("文章目录返回了意外的数据，请检查仓库设置。");
  }

  const files = items.filter(
    (item) => item.type === "file" && /\.mdx?$/i.test(item.name),
  );

  const loaded = await Promise.all(
    files.map(async (item) => {
      const file = await gh<FileContent>(
        `${repoBase()}/contents/${encodePath(item.path)}?ref=${encodeURIComponent(config.branch)}`,
      );
      const raw = file.content ? decodeText(file.content) : "";
      return parsePost({ ...item, sha: file.sha || item.sha }, raw);
    }),
  );

  posts = loaded.sort(
    (a, b) =>
      b.publishedAt.localeCompare(a.publishedAt) ||
      a.name.localeCompare(b.name),
  );

  if (current && !dirty) {
    const refreshed = posts.find((post) => post.path === current?.path);
    if (refreshed) current = refreshed;
  }

  renderPostList();
  updateSideHint();
}

function updateSideHint() {
  sideHint.textContent =
    posts.length > 0 ? `共 ${posts.length} 篇` : "还没有文章，从一篇新的开始。";
}

function showSaveNote(post: PostRecord, commitUrl: string) {
  saveNote.hidden = false;
  saveNote.replaceChildren();

  const message = post.draft
    ? "已存为草稿并提交到 GitHub。草稿不会出现在正式网站上。"
    : "已发布并提交到 GitHub，通常 1–2 分钟内自动上线。";
  saveNote.append(document.createTextNode(`${message} `));

  if (!post.draft) {
    const articleLink = document.createElement("a");
    articleLink.href = `/articles/${postSlug(post.name)}/`;
    articleLink.target = "_blank";
    articleLink.rel = "noreferrer";
    articleLink.textContent = "查看文章";
    saveNote.append(articleLink, document.createTextNode(" "));
  }

  if (commitUrl) {
    const commitLink = document.createElement("a");
    commitLink.href = commitUrl;
    commitLink.target = "_blank";
    commitLink.rel = "noreferrer";
    commitLink.textContent = "查看提交";
    saveNote.append(commitLink);
  }
}

async function submitPost(draft: boolean) {
  if (busy) return;
  if (!token) {
    toast("请先连接 GitHub。");
    return;
  }

  clearEditorMessages();
  const form = readForm();
  const invalid = validateForm(form, draft);
  if (invalid) {
    showEditorError(invalid.message);
    toast(invalid.message);
    invalid.field?.focus();
    return;
  }

  if (current && !current.draft && draft) {
    const confirmed = window.confirm(
      "保存为草稿会把这篇文章从线上撤下（部署后生效）。要继续吗？",
    );
    if (!confirmed) return;
  }

  const path = current ? current.path : `${POSTS_DIR}/${form.slug}.md`;
  const raw = serializePost(form, draft);
  const message = current
    ? `post: update "${form.title}"${!current.draft && draft ? " (draft)" : ""}`
    : draft
      ? `post: draft "${form.title}"`
      : `post: publish "${form.title}"`;

  const payload: {
    message: string;
    content: string;
    branch: string;
    sha?: string;
  } = {
    message,
    content: encodeText(raw),
    branch: config.branch,
  };
  if (current) payload.sha = current.sha;

  busy = true;
  setEditorBusy(true);

  try {
    const response = await gh<PutResponse>(
      `${repoBase()}/contents/${encodePath(path)}`,
      { method: "PUT", body: payload },
    );

    const next: PostRecord = {
      name: path.split("/").pop() ?? `${form.slug}.md`,
      path,
      sha: response.content?.sha ?? current?.sha ?? "",
      title: form.title,
      description: form.description,
      publishedAt: form.publishedAt,
      tags: form.tags,
      draft,
      lang: form.lang,
      body: form.body,
    };

    const existingIndex = posts.findIndex((post) => post.path === path);
    if (existingIndex >= 0) posts[existingIndex] = next;
    else posts.push(next);
    posts.sort(
      (a, b) =>
        b.publishedAt.localeCompare(a.publishedAt) ||
        a.name.localeCompare(b.name),
    );

    current = next;
    slugInput.value = postSlug(next.name);
    slugInput.disabled = true;
    slugTouched = true;
    modeLabel.textContent = next.name;
    editorTitle.textContent = "编辑文章";
    setState(next.draft ? "draft" : "live");
    dirty = false;

    renderPostList();
    updateSideHint();
    updateButtons();
    showSaveNote(next, response.commit?.html_url ?? "");
    toast(next.draft ? "草稿已提交到 GitHub。" : "已提交并发布，稍后自动上线。");
  } catch (error) {
    const messageText = errorText(error);
    showEditorError(messageText);
    toast(messageText);
  } finally {
    busy = false;
    setEditorBusy(false);
    updateButtons();
  }
}

function insertImageMarkdown(url: string, alt: string) {
  const value = bodyInput.value;
  const start = bodyInput.selectionStart;
  const end = bodyInput.selectionEnd;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const prefix =
    before.length === 0
      ? ""
      : before.endsWith("\n\n")
        ? ""
        : before.endsWith("\n")
          ? "\n"
          : "\n\n";
  const suffix = after.length === 0 ? "\n" : after.startsWith("\n") ? "" : "\n";
  bodyInput.setRangeText(
    `${prefix}![${alt}](${url})${suffix}`,
    start,
    end,
    "end",
  );
  bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
  bodyInput.focus();
}

function prefixLines(prefix: string) {
  const value = bodyInput.value;
  const start = bodyInput.selectionStart;
  const end = bodyInput.selectionEnd;
  const blockStart = value.lastIndexOf("\n", start - 1) + 1;
  let blockEnd = value.indexOf("\n", end);
  if (blockEnd === -1) blockEnd = value.length;

  const block = value.slice(blockStart, blockEnd);
  const prefixed = block
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");

  bodyInput.setRangeText(prefixed, blockStart, blockEnd, "end");
  bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
  bodyInput.focus();
}

function insertLink() {
  const start = bodyInput.selectionStart;
  const end = bodyInput.selectionEnd;
  const selected = bodyInput.value.slice(start, end) || "链接文字";
  const snippet = `[${selected}](https://)`;
  bodyInput.setRangeText(snippet, start, end, "end");
  const urlStart = start + selected.length + 3;
  bodyInput.setSelectionRange(urlStart, urlStart + 8);
  bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
  bodyInput.focus();
}

function insertCode() {
  const start = bodyInput.selectionStart;
  const end = bodyInput.selectionEnd;
  const selected = bodyInput.value.slice(start, end) || "code";
  const snippet = `\`\`\`\n${selected}\n\`\`\``;
  bodyInput.setRangeText(snippet, start, end, "end");
  bodyInput.dispatchEvent(new Event("input", { bubbles: true }));
  bodyInput.focus();
}

function imageExtension(blob: Blob) {
  if (blob.type === "image/webp") return "webp";
  if (blob.type === "image/png") return "png";
  if (blob.type === "image/jpeg") return "jpg";
  if (blob.type === "image/gif") return "gif";
  if (blob.type === "image/svg+xml") return "svg";
  return "webp";
}

async function prepareImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("请选择图片文件。");
  }

  if (file.type === "image/gif" || file.type === "image/svg+xml") {
    return file;
  }

  const bitmap = await createImageBitmap(file);
  const maxSide = 1600;
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("浏览器无法处理这张图片。");
  }

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/webp", 0.82);
  });
  if (!blob) throw new Error("图片压缩失败，请换一张图片。");
  return blob;
}

async function uploadImage(file: File) {
  if (!token) {
    toast("请先连接 GitHub。");
    return;
  }
  if (uploading) return;
  uploading = true;
  toast("正在处理并上传图片…");

  try {
    const blob = await prepareImage(file);
    if (blob.size > MAX_IMAGE_BYTES) {
      throw new Error("处理后的图片仍然超过 4MB，请换一张小一点的图片。");
    }

    const now = new Date();
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const baseName = slugify(file.name.replace(/\.[^.]+$/, "")) || "image";
    const filename = `${stamp}-${baseName.slice(0, 40)}.${imageExtension(blob)}`;
    const path = `${UPLOADS_DIR}/${filename}`;
    const bytes = new Uint8Array(await blob.arrayBuffer());

    await gh<PutResponse>(
      `${repoBase()}/contents/${encodePath(path)}`,
      {
        method: "PUT",
        body: {
          message: `post: upload image ${filename}`,
          content: toBase64(bytes),
          branch: config.branch,
        },
      },
    );

    const url = `/uploads/${filename}`;
    localImageUrls.set(url, URL.createObjectURL(blob));
    insertImageMarkdown(url, baseName);
    toast("图片已上传到仓库，并插入正文。");
  } catch (error) {
    const message = errorText(error);
    showEditorError(message);
    toast(message);
  } finally {
    uploading = false;
  }
}

function handleToolbarClick(action: string) {
  if (action === "h2") prefixLines("## ");
  else if (action === "quote") prefixLines("> ");
  else if (action === "link") insertLink();
  else if (action === "code") insertCode();
  else if (action === "image") imageInput.click();
}

function onTitleInput() {
  dirty = true;
  updateCounts();
  updateAutoSlug();
}

function onDescriptionInput() {
  dirty = true;
  updateCounts();
}

function onSlugInput() {
  dirty = true;
  slugTouched = true;
}

function onDateInput() {
  dirty = true;
  updateAutoSlug();
}

function onBodyInput() {
  dirty = true;
  schedulePreview();
}

function bindEditorEvents() {
  titleInput.addEventListener("input", onTitleInput);
  descriptionInput.addEventListener("input", onDescriptionInput);
  slugInput.addEventListener("input", onSlugInput);
  dateInput.addEventListener("input", onDateInput);
  langSelect.addEventListener("change", () => {
    dirty = true;
  });
  tagsInput.addEventListener("input", () => {
    dirty = true;
  });
  bodyInput.addEventListener("input", onBodyInput);

  editTab.addEventListener("click", () => setTab("edit"));
  previewTab.addEventListener("click", () => setTab("preview"));

  const tablist = editTab.parentElement;
  tablist?.addEventListener("keydown", (event) => {
    if (!(event instanceof KeyboardEvent)) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const nextIsPreview = previewTab.getAttribute("aria-selected") !== "true";
    setTab(nextIsPreview ? "preview" : "edit");
    (nextIsPreview ? previewTab : editTab).focus();
  });

  toolbar.addEventListener("click", (event) => {
    const target = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>("[data-md]")
      : null;
    if (!target) return;
    handleToolbarClick(target.dataset.md ?? "");
  });

  imageInput.addEventListener("change", () => {
    const file = imageInput.files?.[0];
    imageInput.value = "";
    if (file) void uploadImage(file);
  });

  saveDraftButton.addEventListener("click", () => {
    void submitPost(true);
  });
  publishButton.addEventListener("click", () => {
    void submitPost(false);
  });

  newButton.addEventListener("click", () => {
    if (!confirmDiscard()) return;
    current = null;
    fillForm(null);
    renderPostList();
    titleInput.focus();
  });

  reloadButton.addEventListener("click", async () => {
    reloadButton.disabled = true;
    try {
      await loadPosts();
      toast("文章列表已刷新。");
    } catch (error) {
      sideHint.textContent = `加载失败：${errorText(error)}`;
      toast(errorText(error));
    } finally {
      reloadButton.disabled = false;
    }
  });

  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  document.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey)) return;
    if (event.key.toLowerCase() !== "s") return;
    if (appView.hidden) return;
    event.preventDefault();
    if (busy) return;
    void submitPost(current ? current.draft : true);
  });
}

async function handleConnect() {
  const candidateToken = tokenInput.value.trim();
  if (!candidateToken) {
    showAuthError("请先粘贴 GitHub 令牌。");
    tokenInput.focus();
    return;
  }

  const candidateConfig: Config = {
    owner: ownerInput.value.trim(),
    repo: repoInput.value.trim(),
    branch: branchInput.value.trim() || "main",
  };
  if (!candidateConfig.owner || !candidateConfig.repo) {
    showAuthError("请填写仓库的 Owner 和 Repository。");
    return;
  }

  const previousConfig = config;
  const previousToken = token;
  config = candidateConfig;
  token = candidateToken;
  hideAuthError();
  setAuthBusy(true);

  try {
    await gh<RepoInfo>(
      `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`,
    );
    let login = "";
    try {
      login = (await gh<GitHubUser>("/user")).login;
    } catch {}

    saveConfig();
    storeToken(candidateToken, rememberCheckbox.checked);
    tokenInput.value = "";
    setConnectionStatus(login);
    showApp();

    try {
      await loadPosts();
    } catch (error) {
      sideHint.textContent = `加载失败：${errorText(error)}`;
      showEditorError(errorText(error));
    }
    toast("已连接 GitHub，可以开始写文章了。");
  } catch (error) {
    config = previousConfig;
    token = previousToken;
    showAuthError(errorText(error));
  } finally {
    setAuthBusy(false);
  }
}

async function restoreSession() {
  connStatus.textContent = "正在恢复连接…";
  try {
    await gh<RepoInfo>(
      `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`,
    );
    let login = "";
    try {
      login = (await gh<GitHubUser>("/user")).login;
    } catch {}
    setConnectionStatus(login);
    showApp();

    try {
      await loadPosts();
    } catch (error) {
      sideHint.textContent = `加载失败：${errorText(error)}`;
    }
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) clearStoredToken();
    token = "";
    showAuth();
    showAuthError(`恢复之前的连接失败：${errorText(error)}`);
  }
}

function handleDisconnect() {
  if (!confirmDiscard()) return;
  clearStoredToken();
  token = "";
  posts = [];
  current = null;
  dirty = false;
  postList.replaceChildren();
  sideHint.textContent = "正在加载文章…";
  tokenInput.value = "";
  showAuth();
  hideAuthError();
  fillForm(null);
}

function init() {
  token = loadToken();
  config = loadConfig();
  ownerInput.value = config.owner;
  repoInput.value = config.repo;
  branchInput.value = config.branch;
  try {
    const remember = window.localStorage.getItem(REMEMBER_KEY);
    rememberCheckbox.checked = remember === "0" ? false : true;
    if (window.sessionStorage.getItem(TOKEN_KEY) && !window.localStorage.getItem(TOKEN_KEY)) {
      rememberCheckbox.checked = false;
    }
  } catch {}

  fillForm(null);
  bindEditorEvents();

  connectButton.addEventListener("click", () => {
    void handleConnect();
  });
  tokenInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void handleConnect();
    }
  });
  disconnectButton.addEventListener("click", handleDisconnect);

  if (token) {
    showAuth();
    void restoreSession();
  } else {
    showAuth();
  }
}

init();
