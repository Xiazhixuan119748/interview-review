import { useRef, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  FolderGit2,
  FolderUp,
  Globe,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CandidateProfile, ProjectItem } from '../types';
import { fetchProjectLink, saveProfile, summarizeProjectWithAI, uploadResumeFile } from '../api';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '__pycache__',
  '.venv',
  'venv',
  'env',
  'target',
  '.idea',
  '.vscode',
  'coverage',
  '.cache',
  'out',
  'bin',
  'obj',
  'vendor',
  '.gradle',
]);

const IGNORED_FILES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'poetry.lock',
  'cargo.lock',
  'go.sum',
  '.ds_store',
]);

const TEXT_EXTENSIONS = new Set([
  '.md', '.markdown', '.txt', '.rst',
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.java', '.kt', '.rs', '.c', '.cpp', '.cc', '.h', '.hpp', '.cs', '.rb', '.php', '.swift',
  '.json', '.yaml', '.yml', '.toml', '.ini', '.env.example', '.sql', '.graphql', '.proto',
  '.sh', '.bash', '.zsh', '.dockerfile', '.vue', '.svelte', '.html', '.css', '.scss',
]);

function isIgnoredPath(relPath: string): boolean {
  const parts = relPath.split('/').filter(Boolean);
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (IGNORED_DIRS.has(parts[i].toLowerCase())) return true;
  }
  const fileName = (parts[parts.length - 1] || '').toLowerCase();
  if (IGNORED_FILES.has(fileName)) return true;
  return false;
}

function isReadableTextFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  if (lower === 'dockerfile' || lower === 'makefile' || lower === 'readme') return true;
  const dot = lower.lastIndexOf('.');
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(lower.slice(dot));
}

async function parseProjectFiles(fileList: FileList): Promise<{
  rootName: string;
  fileCount: number;
  content: string;
}> {
  const allFiles = Array.from(fileList);
  const firstRel = allFiles[0]?.webkitRelativePath || '';
  const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : '';

  const validFiles = allFiles
    .map((f) => ({
      file: f,
      relPath: f.webkitRelativePath || f.name,
    }))
    .filter(({ relPath }) => !isIgnoredPath(relPath))
    .sort((a, b) => {
      // Put README / docs first so the AI sees high-level design immediately
      const aDoc = /readme|\.md$/i.test(a.relPath) ? 0 : 1;
      const bDoc = /readme|\.md$/i.test(b.relPath) ? 0 : 1;
      if (aDoc !== bDoc) return aDoc - bDoc;
      return a.relPath.localeCompare(b.relPath);
    });

  const treeLines = validFiles.map((x) => `- ${x.relPath}`);
  const sections: string[] = [
    `【项目目录结构（共 ${validFiles.length} 个有效文件）】`,
    treeLines.join('\n'),
    '',
    '【项目文档与源代码内容】',
  ];

  let readCount = 0;
  for (const { file, relPath } of validFiles) {
    // Skip binary or huge single files (> 1MB)
    if (!isReadableTextFile(file.name) || file.size > 1024 * 1024) continue;
    try {
      const text = await file.text();
      if (!text.trim()) continue;
      readCount += 1;
      sections.push(`\n===== 文件: ${relPath} =====\n${text.trim()}`);
    } catch {
      // skip unreadable file
    }
  }

  return {
    rootName,
    fileCount: readCount,
    content: sections.join('\n'),
  };
}

interface ProfileViewProps {
  profile: CandidateProfile;
  onUpdated: (next: CandidateProfile) => void;
}

export default function ProfileView({ profile, onUpdated }: ProfileViewProps) {
  const [resumeFileName, setResumeFileName] = useState(profile.resumeFileName || '');
  const [resumeText, setResumeText] = useState(profile.resumeText || '');
  const [projects, setProjects] = useState<ProjectItem[]>(profile.projects || []);

  const [uploadingResume, setUploadingResume] = useState(false);
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [summarizingAll, setSummarizingAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const resumeInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const filesInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  async function handleImportLocalFiles(proj: ProjectItem, fileList: FileList) {
    if (!fileList || fileList.length === 0) return;
    setImportingId(proj.id);
    setError('');
    setMessage('');
    try {
      const parsed = await parseProjectFiles(fileList);
      const nextContent = proj.fetchedContent
        ? `${proj.fetchedContent}\n\n${parsed.content}`
        : parsed.content;
      updateProject(proj.id, {
        name: proj.name.trim() ? proj.name : parsed.rootName || proj.name,
        fetchedContent: nextContent,
      });
      setMessage(
        `已导入本地${parsed.rootName ? `文件夹「${parsed.rootName}」` : '文件'}：共读取 ${parsed.fileCount} 个代码/文档文件（${parsed.content.length} 字），记得点击底部「保存知识库」！`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '导入本地项目文件失败');
    } finally {
      setImportingId(null);
      const folderEl = folderInputRefs.current[proj.id];
      if (folderEl) folderEl.value = '';
      const filesEl = filesInputRefs.current[proj.id];
      if (filesEl) filesEl.value = '';
    }
  }

  async function handleResumeUpload(file: File) {
    setUploadingResume(true);
    setError('');
    setMessage('');
    try {
      const res = await uploadResumeFile(file);
      setResumeFileName(res.fileName);
      setResumeText(res.text);
      onUpdated({
        ...profile,
        resumeFileName: res.fileName,
        resumeText: res.text,
        projects,
      });
      setMessage(`已成功解析简历「${res.fileName}」（共 ${res.text.length} 字）！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '简历解析失败');
    } finally {
      setUploadingResume(false);
      if (resumeInputRef.current) resumeInputRef.current.value = '';
    }
  }

  function addProject() {
    setProjects((prev) => [
      ...prev,
      {
        id: `proj-${Date.now()}`,
        name: '',
        url: '',
        summary: '',
        highlights: '',
        fetchedContent: '',
      },
    ]);
  }

  function updateProject(id: string, patch: Partial<ProjectItem>) {
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }

  function removeProject(id: string) {
    setProjects((prev) => prev.filter((p) => p.id !== id));
  }

  async function handleSummarizeOne(proj: ProjectItem) {
    setSummarizingId(proj.id);
    setError('');
    setMessage('');
    try {
      const res = await summarizeProjectWithAI(proj);
      const nextProjects = projects.map((p) =>
        p.id === proj.id ? { ...p, summary: res.summary, highlights: res.highlights } : p
      );
      setProjects(nextProjects);
      const saved = await saveProfile({ resumeFileName, resumeText, projects: nextProjects });
      onUpdated(saved);
      setMessage(`已用 AI 从真实论文/源码提炼出「${proj.name}」的架构与重难点事实卡并自动保存！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 提炼项目失败');
    } finally {
      setSummarizingId(null);
    }
  }

  async function handleSummarizeAll() {
    const targets = projects.filter((p) => p.fetchedContent.trim());
    if (targets.length === 0) {
      setError('请先给项目抓取链接内容或上传项目文件夹。');
      return;
    }
    setSummarizingAll(true);
    setError('');
    setMessage('');
    let current = [...projects];
    try {
      for (let i = 0; i < targets.length; i += 1) {
        const proj = targets[i];
        setSummarizingId(proj.id);
        setMessage(`正在用 AI 提炼第 ${i + 1}/${targets.length} 个项目：${proj.name}...`);
        const res = await summarizeProjectWithAI(proj);
        current = current.map((p) =>
          p.id === proj.id ? { ...p, summary: res.summary, highlights: res.highlights } : p
        );
        setProjects(current);
      }
      const saved = await saveProfile({ resumeFileName, resumeText, projects: current });
      onUpdated(saved);
      setMessage(`全部 ${targets.length} 个项目的真实架构与重难点事实卡已提炼并保存！之后复盘与高频题答案都会严格基于这些真实内容生成。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '批量提炼失败');
    } finally {
      setSummarizingId(null);
      setSummarizingAll(false);
    }
  }

  async function handleFetchLink(proj: ProjectItem) {
    if (!proj.url.trim()) {
      setError('请先填写项目链接（如 GitHub 仓库地址或论文/文档链接）。');
      return;
    }
    setFetchingId(proj.id);
    setError('');
    setMessage('');
    try {
      const res = await fetchProjectLink(proj.url.trim());
      updateProject(proj.id, { fetchedContent: res.content });
      setMessage(`已成功抓取「${res.source}」（${res.content.length} 字），记得点击底部「保存知识库」！`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '抓取项目链接失败');
    } finally {
      setFetchingId(null);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const updated = await saveProfile({
        resumeFileName,
        resumeText,
        projects: projects.filter(
          (p) => p.name.trim() || p.url.trim() || p.summary.trim() || p.highlights.trim()
        ),
      });
      setProjects(updated.projects);
      onUpdated(updated);
      setMessage('简历与项目知识库已保存！下次新建复盘或对已有面试点击「重新分析」时将自动生效。');
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 p-6 text-white shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5" />
          <h1 className="text-xl font-bold">我的简历与项目知识库</h1>
        </div>
        <p className="mt-1.5 text-sm text-emerald-50">
          上传真实简历、项目链接和你自己总结的项目重难点。AI 复盘时会严格以这里的内容为事实基准，帮你查漏补缺（指出面试漏讲的亮点）并生成贴合你真实经历的高分回答，绝不胡编数据！
        </p>
      </div>

      {/* Section 1: Resume */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">1. 我的简历</h2>
              <p className="text-xs text-slate-500">
                支持上传 PDF / Markdown / TXT 简历自动提取文字，或直接粘贴编辑。
              </p>
            </div>
          </div>

          <div>
            <input
              ref={resumeInputRef}
              type="file"
              accept=".pdf,.md,.txt,application/pdf,text/plain,text/markdown"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleResumeUpload(f);
              }}
            />
            <button
              type="button"
              disabled={uploadingResume}
              onClick={() => resumeInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
            >
              {uploadingResume ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  正在解析 PDF...
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5" />
                  上传简历 (PDF/MD/TXT)
                </>
              )}
            </button>
          </div>
        </div>

        {resumeFileName && (
          <div className="text-xs font-medium text-emerald-700">
            当前已关联简历文件：{resumeFileName}（共 {resumeText.length} 字）
          </div>
        )}

        <textarea
          rows={8}
          value={resumeText}
          onChange={(e) => setResumeText(e.target.value)}
          placeholder="点击右上角上传你的 PDF 简历，或直接把简历全文粘贴到这里..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 text-sm leading-relaxed focus:border-indigo-500 focus:bg-white focus:outline-none"
        />
      </section>

      {/* Section 2: Projects & Highlights */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">2. 核心项目链接与重难点总结</h2>
              <p className="text-xs text-slate-500">
                把你简历上的核心项目、GitHub 链接、自己总结的难点/方案对比/真实压测数据写在这里。
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.some((p) => p.fetchedContent.trim()) && (
              <button
                type="button"
                disabled={summarizingAll || Boolean(summarizingId)}
                onClick={handleSummarizeAll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
              >
                {summarizingAll ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                一键 AI 提炼全部项目事实卡
              </button>
            )}
            <button
              type="button"
              onClick={addProject}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              <Plus className="h-3.5 w-3.5" />
              添加项目
            </button>
          </div>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
            <p className="text-sm text-slate-500">还没有添加项目，点击右上角「添加项目」录入你的核心项目与重难点。</p>
          </div>
        ) : (
          <div className="space-y-4">
            {projects.map((proj, idx) => (
              <div
                key={proj.id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                    项目 {idx + 1}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={(el) => {
                        folderInputRefs.current[proj.id] = el;
                      }}
                      type="file"
                      multiple
                      webkitdirectory=""
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) handleImportLocalFiles(proj, e.target.files);
                      }}
                    />
                    <input
                      ref={(el) => {
                        filesInputRefs.current[proj.id] = el;
                      }}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) handleImportLocalFiles(proj, e.target.files);
                      }}
                    />
                    {proj.fetchedContent.trim() && (
                      <button
                        type="button"
                        disabled={summarizingId === proj.id || summarizingAll}
                        onClick={() => handleSummarizeOne(proj)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                        title="让 AI 从抓回的论文/源码中提炼精准的架构、重难点和真实指标，避免百万字源码撑爆上下文"
                      >
                        {summarizingId === proj.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        AI 提炼事实卡
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={importingId === proj.id}
                      onClick={() => folderInputRefs.current[proj.id]?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      title="直接选择本地整个项目文件夹，自动过滤 node_modules/.git 并读取目录结构、文档和核心代码"
                    >
                      {importingId === proj.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderUp className="h-3.5 w-3.5" />
                      )}
                      上传项目文件夹
                    </button>
                    <button
                      type="button"
                      disabled={importingId === proj.id}
                      onClick={() => filesInputRefs.current[proj.id]?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      上传文件
                    </button>
                    <button
                      type="button"
                      onClick={() => removeProject(proj.id)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      项目名称
                    </label>
                    <input
                      type="text"
                      value={proj.name}
                      onChange={(e) => updateProject(proj.id, { name: e.target.value })}
                      placeholder="例如：Aeloon Agent 平台 / Diet-Agent"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      项目链接（GitHub / 论文 / Demo，可选）
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={proj.url}
                        onChange={(e) => updateProject(proj.id, { url: e.target.value })}
                        placeholder="https://github.com/..."
                        className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={fetchingId === proj.id || !proj.url.trim()}
                        onClick={() => handleFetchLink(proj)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                        title="自动抓取 GitHub README 或网页文档"
                      >
                        {fetchingId === proj.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 text-indigo-600" />
                        )}
                        抓取内容
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    项目简介与我的个人分工
                  </label>
                  <textarea
                    rows={2}
                    value={proj.summary}
                    onChange={(e) => updateProject(proj.id, { summary: e.target.value })}
                    placeholder="简要说明项目背景、整体架构，以及哪些模块是你主导实现的..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    我总结的项目重难点、方案对比与真实数据（AI 会严格以此为准生成参考回答）
                  </label>
                  <textarea
                    rows={4}
                    value={proj.highlights}
                    onChange={(e) => updateProject(proj.id, { highlights: e.target.value })}
                    placeholder="例如：1. 为什么用 DAG 调度而不是简单并发？读写冲突如何判定？2. 压测真实数据：P99 从 1.2s 降到 280ms... 3. 遇到的坑与兜底策略..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                {proj.fetchedContent && (
                  <details className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3">
                    <summary className="cursor-pointer text-xs font-semibold text-emerald-800">
                      已抓取项目文档/README（共 {proj.fetchedContent.length} 字，点击展开查看或编辑）
                    </summary>
                    <textarea
                      rows={5}
                      value={proj.fetchedContent}
                      onChange={(e) => updateProject(proj.id, { fetchedContent: e.target.value })}
                      className="mt-2 w-full rounded-lg border border-emerald-200 bg-white p-2.5 text-xs focus:border-indigo-500 focus:outline-none"
                    />
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {message && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {message}
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {saving ? '正在保存...' : '保存简历与项目知识库'}
        </button>
      </div>
    </div>
  );
}
