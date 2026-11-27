import { useRef, useState } from 'react';
import {
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileText,
  Film,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { importBackup, importFullBackupArchive } from '../api';
import type { InterviewReview } from '../types';
import { downloadAllInterviewsMarkdown } from '../utils/exportMarkdown';

interface BackupModalProps {
  open: boolean;
  reviews: InterviewReview[];
  onClose: () => void;
  onImported: () => void;
}

export default function BackupModal({ open, reviews, onClose, onImported }: BackupModalProps) {
  const [includeSettings, setIncludeSettings] = useState(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  function handleExportAllMd() {
    setError('');
    setMessage('');
    const count = downloadAllInterviewsMarkdown(reviews);
    if (count === 0) {
      setError('当前还没有已完成分析的面经记录可导出。');
      return;
    }
    setMessage(`已一键导出全部 ${count} 场面试的完整面经总集 (.md)，可直接导入 Notion / Obsidian / 飞书阅读！`);
  }

  function handleExportJson() {
    setError('');
    setMessage('');
    const url = `/api/backup/export?includeSettings=${includeSettings ? '1' : '0'}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `interview-review-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setMessage('轻量数据备份 (.json) 已开始下载！');
  }

  function handleExportFull() {
    setError('');
    setMessage('');
    const url = `/api/backup/export-full?includeSettings=${includeSettings ? '1' : '0'}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `interview-review-full-backup-${new Date().toISOString().slice(0, 10)}.tar`;
    a.click();
    setMessage('完整备份包（含所有已上传录屏视频 .tar）已开始流式打包下载，请等待浏览器下载完成！');
  }

  async function handleFileSelected(file: File) {
    setImporting(true);
    setError('');
    setMessage('');
    try {
      const isTar = file.name.toLowerCase().endsWith('.tar');
      const res = isTar
        ? await importFullBackupArchive(file, importMode)
        : await importBackup(JSON.parse(await file.text()), importMode);

      const parts = [`${res.importedReviewsCount} 条面试复盘`];
      if (res.importedMediaCount > 0) parts.push(`${res.importedMediaCount} 个录屏/录音文件`);
      if (res.importedProfile) parts.push('简历与项目知识库');
      if (res.importedSettings) parts.push('AI 模型配置');
      setMessage(`导入成功！已恢复：${parts.join('、')}。`);
      onImported();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '导入失败，请确认选择的是本软件导出的 .json 或 .tar 备份文件。'
      );
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <DatabaseBackup className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">数据迁移：导出 / 导入备份</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 overflow-y-auto p-6">
          {/* Export section */}
          <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
            <h3 className="text-sm font-bold text-slate-900">1. 导出全部复盘数据</h3>
            <p className="text-xs leading-relaxed text-slate-600">
              一键打包你的所有<strong>面经报告、逐题诊断、语音逐字稿、改进清单进度、简历与项目知识库</strong>为单个轻量 <code>.json</code> 文件，方便换电脑迁移。
            </p>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={includeSettings}
                onChange={(e) => setIncludeSettings(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              同时导出 AI 模型配置与 API Key（仅限迁移到自己信任的电脑时勾选）
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportAllMd}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
              >
                <FileText className="h-4 w-4" />
                一键导出全部面经 (.md)
              </button>
              <button
                type="button"
                onClick={handleExportFull}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
              >
                <Film className="h-4 w-4" />
                完整导出：含录屏视频 (.tar)
              </button>
              <button
                type="button"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
              >
                <Download className="h-4 w-4" />
                仅导出文字备份 (.json)
              </button>
            </div>
          </div>

          {/* Import section */}
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <h3 className="text-sm font-bold text-slate-900">2. 从备份文件恢复数据</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  importMode === 'merge'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                合并导入（推荐，保留本机已有记录）
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  importMode === 'replace'
                    ? 'bg-rose-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                覆盖导入
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".tar,.json,application/x-tar,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFileSelected(f);
              }}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {importing ? '正在解包并导入...' : '选择备份文件 (.tar 或 .json) 导入'}
            </button>
          </div>

          <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-800">
            <strong>两种格式说明</strong>：<code>.tar</code> 完整包会流式打包全部原录屏视频 + 面经 + 知识库，到新电脑一键导入即可直接回放原视频；<code>.json</code> 轻量包仅包含文字与面经数据，体积小方便云端随时同步。
          </p>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {message && (
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
