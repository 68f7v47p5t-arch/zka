import { useEffect, useState } from 'react';
import {
  FileCode2,
  GitCommitHorizontal,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { computeLineDiff, formatUnifiedDiff } from '../lib/diff';
import type {
  EscalationPack,
  GitHubTreeEntry,
  ProjectSettings,
  StagedFileChange,
} from '../types';

interface GitHubPanelProps {
  settings: ProjectSettings;
  stagedChanges: StagedFileChange[];
  onStagedUpdated: (next: StagedFileChange[]) => void;
  onOpenEscalation: (pack: EscalationPack) => void;
}

export function GitHubPanel({
  settings,
  stagedChanges,
  onStagedUpdated,
  onOpenEscalation,
}: GitHubPanelProps) {
  const [tree, setTree] = useState<GitHubTreeEntry[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const [activePath, setActivePath] = useState<string | null>(null);
  const [originalContent, setOriginalContent] = useState('');
  const [editedContent, setEditedContent] = useState('');
  const [originalSha, setOriginalSha] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [newFilePath, setNewFilePath] = useState('');
  const [viewMode, setViewMode] = useState<'editor' | 'diff'>('editor');
  const [commitMessage, setCommitMessage] = useState('تحديث مؤكد عبر نواة ستوديو');
  const [committing, setCommitting] = useState(false);
  const [commitNotice, setCommitNotice] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadTree() {
    setLoadingTree(true);
    setTreeError(null);
    const res = await apiRequest<{ ok: boolean; entries: GitHubTreeEntry[]; error?: string }>(
      `/api/github/tree?repo=${encodeURIComponent(settings.repoFullName)}&branch=${encodeURIComponent(settings.branch)}`
    );
    setLoadingTree(false);
    if (!res.ok) {
      setTree([]);
      setTreeError(res.error ?? res.data.error ?? 'تعذر تحميل ملفات المستودع.');
      return;
    }
    setTree(res.data.entries ?? []);
  }

  useEffect(() => {
    loadTree();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.repoFullName, settings.branch]);

  async function openFile(filePath: string) {
    setActivePath(filePath);
    setFileError(null);
    setCommitNotice(null);

    const staged = stagedChanges.find((c) => c.path === filePath);
    if (staged) {
      setOriginalContent(staged.originalContent);
      setEditedContent(staged.updatedContent);
      setOriginalSha(staged.originalSha);
      setViewMode('diff');
      return;
    }

    setLoadingFile(true);
    const res = await apiRequest<{ ok: boolean; content?: string; sha?: string; error?: string }>(
      `/api/github/file?repo=${encodeURIComponent(settings.repoFullName)}&branch=${encodeURIComponent(settings.branch)}&path=${encodeURIComponent(filePath)}`
    );
    setLoadingFile(false);
    if (!res.ok) {
      setFileError(res.error ?? res.data.error ?? 'تعذر قراءة الملف.');
      return;
    }
    setOriginalContent(res.data.content ?? '');
    setEditedContent(res.data.content ?? '');
    setOriginalSha(res.data.sha ?? null);
    setViewMode('editor');
  }

  async function handleStageCurrent() {
    if (!activePath) return;
    const res = await apiRequest<{ stagedChanges: StagedFileChange[] }>('/api/github/stage', {
      method: 'POST',
      body: JSON.stringify({
        path: activePath,
        originalContent,
        updatedContent: editedContent,
        originalSha,
        source: 'manual',
      }),
    });
    if (res.ok) {
      onStagedUpdated(res.data.stagedChanges);
      setViewMode('diff');
      setCommitNotice({ ok: true, text: `تم تجهيز ${activePath} في قائمة الفروقات للمراجعة قبل الـ Commit.` });
    } else {
      setCommitNotice({ ok: false, text: res.error ?? 'تعذر تجهيز التعديل.' });
    }
  }

  async function handleCreateNewFile() {
    const clean = newFilePath.trim();
    if (!clean) return;
    setActivePath(clean);
    setOriginalContent('');
    setEditedContent('');
    setOriginalSha(null);
    setNewFilePath('');
    setViewMode('editor');
  }

  async function handleUnstage(filePath: string) {
    const res = await apiRequest<{ stagedChanges: StagedFileChange[] }>(
      `/api/github/stage?path=${encodeURIComponent(filePath)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      onStagedUpdated(res.data.stagedChanges);
    }
  }

  async function handleConfirmCommit() {
    if (stagedChanges.length === 0) return;
    setCommitting(true);
    setCommitNotice(null);
    const res = await apiRequest<{
      ok: boolean;
      committed?: Array<{ path: string; commitUrl?: string }>;
      stagedChanges?: StagedFileChange[];
      error?: string;
    }>('/api/github/commit', {
      method: 'POST',
      body: JSON.stringify({
        repoFullName: settings.repoFullName,
        branch: settings.branch,
        message: commitMessage.trim() || 'تحديث من نواة ستوديو',
      }),
    });
    setCommitting(false);
    if (res.data.stagedChanges) onStagedUpdated(res.data.stagedChanges);

    if (!res.ok) {
      setCommitNotice({ ok: false, text: res.error ?? res.data.error ?? 'فشل رفع التعديلات إلى GitHub.' });
      return;
    }
    setCommitNotice({
      ok: true,
      text: `تم رفع ${res.data.committed?.length ?? 0} ملف بنجاح إلى ${settings.repoFullName}:${settings.branch}.`,
    });
    loadTree();
  }

  function handleEscalateDiff() {
    const diffText = stagedChanges
      .map((s) => formatUnifiedDiff(s.path, s.originalContent, s.updatedContent))
      .join('\n\n')
      .slice(0, 6000);
    onOpenEscalation({
      id: `esc_diff_${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
      originalPrompt: `مراجعة تغييرات GitHub المقترحة على ${settings.repoFullName}:${settings.branch}`,
      affectedFiles: stagedChanges.map((s) => s.path),
      diffPreview: diffText,
      confidence: 70,
      reason: 'طلب مراجعة يدوية للفروقات (Diff) قبل تأكيد الـ Commit على المستودع.',
      risks: ['تحقق من عدم كسر التوافق أو حذف أسطر مهمة قبل الرفع.'],
      modelUsed: 'manual-diff-review',
      readyPrompt: `راجع التعديلات التالية المقترحة على ${settings.repoFullName}:${settings.branch} وتأكد من سلامتها قبل تنفيذ Commit:\n\n\`\`\`diff\n${diffText}\n\`\`\``,
    });
  }

  const filteredTree = tree.filter((item) =>
    item.path.toLowerCase().includes(filter.trim().toLowerCase())
  );

  const activeStaged = stagedChanges.find((s) => s.path === activePath);
  const diffLines = computeLineDiff(
    activeStaged ? activeStaged.originalContent : originalContent,
    activeStaged ? activeStaged.updatedContent : editedContent
  );

  return (
    <div className="flex h-full min-h-0">
      {/* File Tree Sidebar */}
      <div className="w-72 shrink-0 flex flex-col border-l border-[#2E3033] bg-[#18191B] min-h-0">
        <div className="p-4 border-b border-[#2E3033] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">ملفات المستودع</h2>
            <button
              type="button"
              onClick={loadTree}
              title="تحديث القائمة"
              className="p-1.5 rounded-md text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTree ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="text-[11px] font-mono text-[#8E918F] truncate">
            {settings.repoFullName} / {settings.branch}
          </div>
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="تصفية المسارات..."
            className="w-full h-9 px-3 rounded-lg bg-[#1A1B1E] border border-[#3C4043] text-xs text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
          />
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newFilePath}
              onChange={(e) => setNewFilePath(e.target.value)}
              placeholder="إنشاء ملف: src/app.ts"
              dir="ltr"
              className="flex-1 h-8 px-2.5 rounded-md bg-[#1A1B1E] border border-[#3C4043] text-xs font-mono text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
            />
            <button
              type="button"
              onClick={handleCreateNewFile}
              title="ملف جديد"
              className="h-8 px-2.5 rounded-md bg-[#282A2C] hover:bg-[#3C4043] text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {treeError && (
            <div className="p-3 m-1 text-xs text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/20 rounded-lg leading-relaxed">
              {treeError}
            </div>
          )}
          {!treeError && !loadingTree && filteredTree.length === 0 && (
            <p className="text-xs text-[#8E918F] p-3">لا توجد ملفات مطابقة أو يحتاج المستودع الخاص إلى GITHUB_PAT في الخزنة.</p>
          )}
          {filteredTree.map((item) => {
            const isStaged = stagedChanges.some((s) => s.path === item.path);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => openFile(item.path)}
                dir="ltr"
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-left text-xs font-mono transition-colors cursor-pointer ${
                  activePath === item.path
                    ? 'bg-[#1A73E8]/20 text-[#A8C7FA]'
                    : 'text-[#C4C7C5] hover:bg-[#282A2C]'
                }`}
              >
                <span className="truncate">{item.path}</span>
                {isStaged && <span className="text-[10px] text-[#FDD663] shrink-0">M</span>}
              </button>
            );
          })}
        </div>

        {/* Staged Queue */}
        <div className="border-t border-[#2E3033] p-3 space-y-2 bg-[#131314]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#C4C7C5]">
              تعديلات بانتظار الرفع ({stagedChanges.length})
            </span>
            {stagedChanges.length > 0 && (
              <button
                type="button"
                onClick={handleEscalateDiff}
                className="text-[11px] text-[#FDD663] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>تصعيد</span>
              </button>
            )}
          </div>
          {stagedChanges.length === 0 ? (
            <p className="text-[11px] text-[#8E918F]">لم تُجهَّز أي تعديلات بعد.</p>
          ) : (
            <div className="space-y-1 max-h-32 overflow-y-auto">
              {stagedChanges.map((s) => (
                <div key={s.path} className="flex items-center justify-between gap-2 text-[11px] bg-[#1A1B1E] rounded px-2 py-1">
                  <button
                    type="button"
                    onClick={() => openFile(s.path)}
                    dir="ltr"
                    className="font-mono text-[#A8C7FA] truncate hover:underline cursor-pointer"
                  >
                    {s.path}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnstage(s.path)}
                    title="إلغاء التجهيز"
                    className="text-[#9AA0A6] hover:text-[#F28B82] cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Editor & Diff Viewer */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-[#2E3033] bg-[#18191B]">
          <div className="flex items-center gap-3 min-w-0">
            <FileCode2 className="w-4 h-4 text-[#A8C7FA] shrink-0" />
            <span dir="ltr" className="text-xs font-mono text-white truncate">
              {activePath ?? 'اختر ملفاً من المستودع أو أنشئ ملفاً جديداً'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-[#282A2C] rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('editor')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'editor' ? 'bg-[#1A73E8] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                المحرر
              </button>
              <button
                type="button"
                onClick={() => setViewMode('diff')}
                className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  viewMode === 'diff' ? 'bg-[#1A73E8] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                عارض الفروقات (Diff)
              </button>
            </div>

            {activePath && (
              <button
                type="button"
                onClick={handleStageCurrent}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#8AB4F8]/40 text-[#A8C7FA] hover:bg-[#8AB4F8]/10 cursor-pointer whitespace-nowrap"
              >
                تجهيز التعديل للـ Diff
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-auto p-5 bg-[#131314]">
          {loadingFile ? (
            <div className="flex items-center gap-2 text-sm text-[#9AA0A6]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جاري تحميل الملف من GitHub...</span>
            </div>
          ) : fileError ? (
            <div className="text-sm text-[#F28B82] bg-[#F28B82]/10 border border-[#F28B82]/20 rounded-lg p-4">
              {fileError}
            </div>
          ) : !activePath ? (
            <div className="max-w-xl mx-auto py-16 text-center space-y-3">
              <h3 className="text-lg font-medium text-white">عارض الملفات والفروقات قبل الرفع</h3>
              <p className="text-sm text-[#9AA0A6]">
                اختر أي ملف من شجرة المستودع لعرضه وتعديله، ثم راجع الفروقات سطراً بسطر قبل الضغط على زر تأكيد الـ Commit إلى GitHub.
              </p>
            </div>
          ) : viewMode === 'editor' ? (
            <textarea
              dir="ltr"
              value={editedContent}
              onChange={(e) => setEditedContent(e.target.value)}
              spellCheck={false}
              className="w-full h-full min-h-[360px] rounded-xl bg-[#1A1B1E] border border-[#3C4043] p-4 font-mono text-xs text-[#E3E3E3] leading-6 focus:outline-none focus:border-[#8AB4F8]"
            />
          ) : (
            <div dir="ltr" className="rounded-xl bg-[#1A1B1E] border border-[#3C4043] overflow-hidden font-mono text-xs">
              {diffLines.map((line, idx) => (
                <div
                  key={idx}
                  className={`flex gap-3 px-3 py-0.5 whitespace-pre-wrap break-all ${
                    line.kind === 'add'
                      ? 'bg-[#81C995]/15 text-[#81C995]'
                      : line.kind === 'remove'
                        ? 'bg-[#F28B82]/15 text-[#F28B82]'
                        : 'text-[#C4C7C5]'
                  }`}
                >
                  <span className="w-8 shrink-0 text-right text-[#8E918F] select-none tabular-nums">
                    {line.oldLine ?? ''}
                  </span>
                  <span className="w-8 shrink-0 text-right text-[#8E918F] select-none tabular-nums">
                    {line.newLine ?? ''}
                  </span>
                  <span className="w-3 shrink-0 select-none">
                    {line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : ' '}
                  </span>
                  <span className="flex-1">{line.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Manual Commit Confirmation Bar */}
        <div className="p-4 border-t border-[#2E3033] bg-[#18191B] space-y-2.5">
          {commitNotice && (
            <div
              className={`text-xs px-3 py-2 rounded-lg border ${
                commitNotice.ok
                  ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                  : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
              }`}
            >
              {commitNotice.text}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              placeholder="رسالة الـ Commit..."
              className="flex-1 min-w-[220px] h-10 px-3.5 rounded-lg bg-[#1A1B1E] border border-[#3C4043] text-xs text-white placeholder-[#8E918F] focus:outline-none focus:border-[#8AB4F8]"
            />
            <button
              type="button"
              disabled={committing || stagedChanges.length === 0}
              onClick={handleConfirmCommit}
              className="h-10 px-4 rounded-lg bg-[#1E8E3E] hover:bg-[#188038] disabled:opacity-45 text-white text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <GitCommitHorizontal className="w-4 h-4" />
              <span>
                {committing
                  ? 'جاري الرفع إلى GitHub...'
                  : `تأكيد يدوي ورفع Commit (${stagedChanges.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
