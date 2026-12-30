import type { GitHubRepoSummary, GitHubTreeEntry } from '../src/types';
import { getSecretValue, normalizeRepoFilePath } from './store';

const GITHUB_API_BASE = 'https://api.github.com';

function buildHeaders(includeJson = false): Record<string, string> {
  const token = getSecretValue('GITHUB_PAT');
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'nawat-studio-workspace',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function parseRepoFullName(fullName: string): { owner: string; repo: string } | null {
  const parts = fullName.trim().split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }
  return { owner, repo };
}

async function githubFetch(urlPath: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(`${GITHUB_API_BASE}${urlPath}`, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

function mapRepo(raw: Record<string, unknown>): GitHubRepoSummary {
  const ownerObj = (raw.owner ?? {}) as Record<string, unknown>;
  return {
    id: Number(raw.id ?? 0),
    fullName: String(raw.full_name ?? ''),
    name: String(raw.name ?? ''),
    owner: String(ownerObj.login ?? ''),
    private: Boolean(raw.private),
    defaultBranch: String(raw.default_branch ?? 'main'),
    description: typeof raw.description === 'string' ? raw.description : null,
    updatedAt: String(raw.updated_at ?? ''),
    htmlUrl: String(raw.html_url ?? ''),
  };
}

export async function listGitHubRepos(defaultRepoFullName: string): Promise<{
  ok: boolean;
  repos: GitHubRepoSummary[];
  authenticated: boolean;
  error?: string;
}> {
  const hasPat = Boolean(getSecretValue('GITHUB_PAT'));
  const defaultParsed = parseRepoFullName(defaultRepoFullName);

  try {
    const endpoint = hasPat
      ? '/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator,organization_member'
      : `/users/${encodeURIComponent(defaultParsed?.owner ?? '68f7v47p5t-arch')}/repos?sort=updated&per_page=50`;

    const res = await githubFetch(endpoint, { headers: buildHeaders() });
    if (!res.ok) {
      const body = await res.text();
      return {
        ok: false,
        repos: [],
        authenticated: hasPat,
        error: `تعذر جلب المستودعات من GitHub (${res.status}): ${body.slice(0, 180)}`,
      };
    }

    const data = (await res.json()) as Array<Record<string, unknown>>;
    const repos = data.map(mapRepo);

    // Ensure default repo appears at the top if accessible
    const defaultIndex = repos.findIndex((r) => r.fullName.toLowerCase() === defaultRepoFullName.toLowerCase());
    if (defaultIndex > 0) {
      const [item] = repos.splice(defaultIndex, 1);
      repos.unshift(item);
    }

    return { ok: true, repos, authenticated: hasPat };
  } catch (err) {
    return {
      ok: false,
      repos: [],
      authenticated: hasPat,
      error: `خطأ في الاتصال بـ GitHub API: ${err instanceof Error ? err.message : 'غير معروف'}`,
    };
  }
}

export async function createGitHubRepo(input: {
  name: string;
  description?: string;
  isPrivate?: boolean;
}): Promise<{ ok: boolean; repo?: GitHubRepoSummary; error?: string }> {
  if (!getSecretValue('GITHUB_PAT')) {
    return {
      ok: false,
      error: 'يجب إضافة GITHUB_PAT في الخزنة (أو Settings → Secrets) قبل إنشاء مستودع جديد.',
    };
  }
  const cleanName = input.name.trim();
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(cleanName)) {
    return { ok: false, error: 'اسم المستودع يجب أن يحتوي على أحرف إنجليزية وأرقام أو شرطات فقط.' };
  }

  try {
    const res = await githubFetch('/user/repos', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({
        name: cleanName,
        description: input.description?.trim() ?? '',
        private: Boolean(input.isPrivate),
        auto_init: true,
      }),
    });
    const payload = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        error: `فشل إنشاء المستودع (${res.status}): ${String(payload.message ?? 'خطأ من GitHub')}`,
      };
    }
    return { ok: true, repo: mapRepo(payload) };
  } catch (err) {
    return {
      ok: false,
      error: `تعذر إنشاء المستودع: ${err instanceof Error ? err.message : 'غير معروف'}`,
    };
  }
}

export async function listGitHubBranches(repoFullName: string): Promise<{
  ok: boolean;
  branches: string[];
  error?: string;
}> {
  const parsed = parseRepoFullName(repoFullName);
  if (!parsed) return { ok: false, branches: [], error: 'اسم المستودع غير صالح.' };

  try {
    const res = await githubFetch(
      `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/branches?per_page=100`,
      { headers: buildHeaders() }
    );
    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        branches: [],
        error: `تعذر جلب الفروع (${res.status}): ${text.slice(0, 160)}`,
      };
    }
    const data = (await res.json()) as Array<{ name: string }>;
    return { ok: true, branches: data.map((b) => b.name) };
  } catch (err) {
    return { ok: false, branches: [], error: err instanceof Error ? err.message : 'فشل الاتصال بـ GitHub' };
  }
}

export async function fetchGitHubTree(repoFullName: string, branch: string): Promise<{
  ok: boolean;
  entries: GitHubTreeEntry[];
  truncated?: boolean;
  error?: string;
}> {
  const parsed = parseRepoFullName(repoFullName);
  if (!parsed) return { ok: false, entries: [], error: 'اسم المستودع غير صالح.' };

  try {
    const res = await githubFetch(
      `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      { headers: buildHeaders() }
    );
    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        entries: [],
        error: `تعذر جلب شجرة الملفات (${res.status}): ${text.slice(0, 160)}`,
      };
    }
    const data = (await res.json()) as {
      tree?: Array<{ path: string; mode: string; type: 'blob' | 'tree'; sha: string; size?: number }>;
      truncated?: boolean;
    };
    const entries = (data.tree ?? [])
      .filter((item) => item.type === 'blob')
      .slice(0, 400);
    return { ok: true, entries, truncated: Boolean(data.truncated) };
  } catch (err) {
    return { ok: false, entries: [], error: err instanceof Error ? err.message : 'فشل الاتصال بـ GitHub' };
  }
}

export async function fetchGitHubFileContent(
  repoFullName: string,
  branch: string,
  filePath: string
): Promise<{
  ok: boolean;
  content?: string;
  sha?: string;
  path?: string;
  error?: string;
}> {
  const parsed = parseRepoFullName(repoFullName);
  const safePath = normalizeRepoFilePath(filePath);
  if (!parsed || !safePath) {
    return { ok: false, error: 'مسار المستودع أو الملف غير صالح.' };
  }

  const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
  try {
    const res = await githubFetch(
      `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`,
      { headers: buildHeaders() }
    );
    if (!res.ok) {
      const text = await res.text();
      return { ok: false, error: `تعذر قراءة الملف (${res.status}): ${text.slice(0, 160)}` };
    }
    const data = (await res.json()) as {
      content?: string;
      encoding?: string;
      sha?: string;
      path?: string;
      type?: string;
    };
    if (data.type !== 'file') {
      return { ok: false, error: 'العنصر المحدد ليس ملفاً نصياً.' };
    }
    const decoded =
      data.encoding === 'base64' && typeof data.content === 'string'
        ? Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8')
        : '';
    return { ok: true, content: decoded, sha: data.sha, path: data.path ?? safePath };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'فشل قراءة الملف' };
  }
}

export async function commitStagedFilesToGitHub(params: {
  repoFullName: string;
  branch: string;
  message: string;
  files: Array<{ path: string; content: string; sha: string | null }>;
}): Promise<{
  ok: boolean;
  committed: Array<{ path: string; sha: string; commitUrl?: string }>;
  error?: string;
}> {
  if (!getSecretValue('GITHUB_PAT')) {
    return {
      ok: false,
      committed: [],
      error: 'يتطلب رفع التعديلات وجود GITHUB_PAT في الخزنة (أو Settings → Secrets).',
    };
  }
  const parsed = parseRepoFullName(params.repoFullName);
  if (!parsed) {
    return { ok: false, committed: [], error: 'اسم المستودع غير صالح.' };
  }
  const commitMsg = params.message.trim() || 'تحديث من بيئة نواة ستوديو';
  const committed: Array<{ path: string; sha: string; commitUrl?: string }> = [];

  for (const file of params.files) {
    const safePath = normalizeRepoFilePath(file.path);
    if (!safePath) {
      return { ok: false, committed, error: `مسار غير صالح: ${file.path}` };
    }
    const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
    try {
      // Look up latest SHA on branch if not supplied
      let sha = file.sha;
      if (!sha) {
        const current = await fetchGitHubFileContent(params.repoFullName, params.branch, safePath);
        if (current.ok && current.sha) sha = current.sha;
      }

      const body: Record<string, unknown> = {
        message: commitMsg,
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        branch: params.branch,
      };
      if (sha) body.sha = sha;

      const res = await githubFetch(
        `/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${encodedPath}`,
        {
          method: 'PUT',
          headers: buildHeaders(true),
          body: JSON.stringify(body),
        }
      );
      const data = (await res.json()) as {
        message?: string;
        content?: { sha?: string };
        commit?: { html_url?: string };
      };
      if (!res.ok) {
        return {
          ok: false,
          committed,
          error: `فشل رفع ${safePath} (${res.status}): ${data.message ?? 'خطأ من GitHub'}`,
        };
      }
      committed.push({
        path: safePath,
        sha: data.content?.sha ?? '',
        commitUrl: data.commit?.html_url,
      });
    } catch (err) {
      return {
        ok: false,
        committed,
        error: `تعذر رفع ${safePath}: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`,
      };
    }
  }

  return { ok: true, committed };
}
