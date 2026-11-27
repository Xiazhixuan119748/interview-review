import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  Download,
  FileText,
  Lightbulb,
  Loader2,
  MessageSquareText,
  Pencil,
  Play,
  RefreshCw,
  Save,
  Settings,
  Square,
  ThumbsUp,
  Trash2,
} from 'lucide-react';
import type { ActionItem, InterviewReview } from '../types';
import { fetchReview, reanalyzeReview, updateReview } from '../api';
import { CATEGORY_META, classifyQA, type MainCategory } from './QuestionBankView';

interface ReviewDetailProps {
  review: InterviewReview;
  onUpdated: (review: InterviewReview) => void;
  onDeleted: (id: string) => void;
  onOpenSettings: () => void;
}

function scoreColor(score: number) {
  if (score >= 85) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
  if (score >= 70) return 'text-indigo-600 bg-indigo-50 border-indigo-200';
  return 'text-amber-600 bg-amber-50 border-amber-200';
}

function barColor(score: number) {
  if (score >= 85) return 'bg-emerald-500';
  if (score >= 70) return 'bg-indigo-500';
  return 'bg-amber-500';
}

export default function ReviewDetail({
  review,
  onUpdated,
  onDeleted,
  onOpenSettings,
}: ReviewDetailProps) {
  const [activeTab, setActiveTab] = useState<'qa' | 'actions' | 'transcript' | 'markdown'>('qa');
  const [qaFilter, setQaFilter] = useState<MainCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingQaId, setEditingQaId] = useState<string | null>(null);
  const [editingRefText, setEditingRefText] = useState('');
  const [savingRef, setSavingRef] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);

  // Poll backend while analysis is running
  useEffect(() => {
    if (review.status !== 'analyzing') return;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await fetchReview(review.id);
        onUpdated(fresh);
      } catch {
        // ignore transient network errors
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [review.id, review.status, onUpdated]);

  function seekTo(seconds: number) {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seconds);
    el.play().catch(() => {});
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  async function handleCopy(text: string, id: string) {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  }

  function handleDownloadMarkdown() {
    const content = review.markdownReport || '';
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${review.company}-${review.role}-${review.round}-面经复盘.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleToggleAction(actionId: string) {
    if (!review.analysis) return;
    const nextPlan: ActionItem[] = review.analysis.actionPlan.map((item) =>
      item.id === actionId ? { ...item, done: !item.done } : item
    );
    const updated = await updateReview(review.id, { actionPlan: nextPlan });
    onUpdated(updated);
  }

  async function handleSaveReferenceAnswer(qaId: string) {
    if (!review.analysis) return;
    setSavingRef(true);
    try {
      const nextQaList = review.analysis.qaList.map((item) =>
        item.id === qaId ? { ...item, referenceAnswer: editingRefText } : item
      );
      const updated = await updateReview(review.id, { qaList: nextQaList });
      onUpdated(updated);
      setEditingQaId(null);
    } finally {
      setSavingRef(false);
    }
  }

  async function handleReanalyze() {
    setReanalyzing(true);
    try {
      const updated = await reanalyzeReview(review.id);
      onUpdated(updated);
    } finally {
      setReanalyzing(false);
    }
  }

  const isAudioOnly = review.mediaMimeType?.startsWith('audio/');
  const analysis = review.analysis;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">
              {review.company} · {review.role}
            </h1>
            <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
              {review.round}
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
              {review.providerUsed === 'gemini'
                ? 'Gemini 多模态'
                : review.providerUsed === 'openai'
                  ? 'OpenAI 兼容'
                  : '演示模式'}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            面试日期：{review.interviewDate}
            {review.sourceType === 'record' ? ' · 在线录屏' : ' · 上传文件'}
            {review.mediaOriginalName ? ` · ${review.mediaOriginalName}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleReanalyze}
            disabled={reanalyzing || review.status === 'analyzing'}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${reanalyzing ? 'animate-spin' : ''}`} />
            重新分析
          </button>
          {analysis && (
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Download className="h-3.5 w-3.5" />
              导出面经 .md
            </button>
          )}
          <button
            type="button"
            onClick={() => onDeleted(review.id)}
            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-100"
            title="删除这条复盘"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Media Player */}
      {review.mediaUrl && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="mb-2.5 flex items-center justify-between text-xs text-slate-500">
            <span className="font-semibold text-slate-700">面试录屏回放（点击下方题目时间戳可直接跳转）</span>
            {review.durationSeconds > 0 && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {Math.floor(review.durationSeconds / 60)}分{Math.round(review.durationSeconds % 60)}秒
              </span>
            )}
          </div>
          {isAudioOnly ? (
            <audio
              ref={(el) => {
                mediaRef.current = el;
              }}
              src={review.mediaUrl}
              controls
              className="w-full"
            />
          ) : (
            <video
              ref={(el) => {
                mediaRef.current = el;
              }}
              src={review.mediaUrl}
              controls
              className="max-h-[420px] w-full rounded-xl bg-black"
            />
          )}
        </div>
      )}

      {/* Status: Analyzing */}
      {review.status === 'analyzing' && (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-indigo-200 bg-indigo-50/70 p-10 text-center">
          <Loader2 className="h-9 w-9 animate-spin text-indigo-600" />
          <h3 className="mt-4 text-base font-bold text-indigo-950">AI 面试教练正在复盘分析中...</h3>
          <p className="mt-1.5 text-sm text-indigo-700">{review.progressMessage || '正在处理音视频...'}</p>
          <p className="mt-2 text-xs text-indigo-500">
            录屏较长时可能需要 30~90 秒，你可以先浏览其他页面，完成后会自动保存。
          </p>
        </div>
      )}

      {/* Status: Failed */}
      {review.status === 'failed' && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-rose-900">分析失败</h3>
              <p className="mt-1 text-sm text-rose-700">{review.errorMessage}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
                >
                  <Settings className="h-3.5 w-3.5" />
                  检查 AI 设置
                </button>
                <button
                  type="button"
                  onClick={handleReanalyze}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  重试分析
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Analysis Result */}
      {analysis && review.status === 'completed' && (
        <>
          {/* Score & Overview */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">综合表现评分</span>
                <Award className="h-5 w-5 text-indigo-500" />
              </div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="text-5xl font-extrabold tracking-tight text-indigo-600">
                  {analysis.overallScore}
                </span>
                <span className="text-sm text-slate-400">/ 100</span>
              </div>

              <div className="mt-5 space-y-3">
                {[
                  { label: '专业深度', val: analysis.dimensions.technicalDepth },
                  { label: '逻辑表达', val: analysis.dimensions.logicAndClarity },
                  { label: '岗位匹配', val: analysis.dimensions.jobFit },
                  { label: '沟通自信', val: analysis.dimensions.communication },
                ].map((dim) => (
                  <div key={dim.label}>
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-slate-600">{dim.label}</span>
                      <span className="font-bold text-slate-800">{dim.val}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all ${barColor(dim.val)}`}
                        style={{ width: `${Math.min(100, Math.max(0, dim.val))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-2">
              <div>
                <div className="rounded-xl bg-indigo-50/70 px-4 py-3 text-sm font-medium text-indigo-950">
                  {analysis.oneLineSummary}
                </div>
                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  {analysis.interviewOverview}
                </p>

                {analysis.topics.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {analysis.topics.map((t) => (
                      <span
                        key={t}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                      >
                        # {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <ThumbsUp className="h-3.5 w-3.5" />
                    本次亮点
                  </div>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-emerald-900">
                    {analysis.strengths.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3.5">
                  <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    核心失分点
                  </div>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-amber-900">
                    {analysis.weaknesses.map((w, i) => (
                      <li key={i}>• {w}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Detail Tabs */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-6 pt-4">
              {[
                {
                  id: 'qa' as const,
                  label: `逐题面经与诊断 (${analysis.qaList.length})`,
                  icon: MessageSquareText,
                },
                {
                  id: 'actions' as const,
                  label: `改进清单 (${analysis.actionPlan.filter((a) => a.done).length}/${analysis.actionPlan.length})`,
                  icon: CheckSquare,
                },
                ...(review.transcript
                  ? [
                      {
                        id: 'transcript' as const,
                        label: '语音转写逐字稿',
                        icon: Clock,
                      },
                    ]
                  : []),
                {
                  id: 'markdown' as const,
                  label: '面经 Markdown 原文',
                  icon: FileText,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 border-b-2 px-3 pb-3 text-sm font-semibold transition ${
                      activeTab === tab.id
                        ? 'border-indigo-600 text-indigo-600'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="p-6">
              {activeTab === 'qa' && (
                <div className="space-y-5">
                  {/* Category filter pills: 八股 + 项目 + 实习 + 算法 */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `全部 (${analysis.qaList.length})` },
                        {
                          id: 'bagu',
                          label: `八股 (${analysis.qaList.filter((q) => classifyQA(q) === 'bagu').length})`,
                        },
                        {
                          id: 'project',
                          label: `项目 (${analysis.qaList.filter((q) => classifyQA(q) === 'project').length})`,
                        },
                        {
                          id: 'internship',
                          label: `实习 (${analysis.qaList.filter((q) => classifyQA(q) === 'internship').length})`,
                        },
                        {
                          id: 'algorithm',
                          label: `算法 (${analysis.qaList.filter((q) => classifyQA(q) === 'algorithm').length})`,
                        },
                        {
                          id: 'other',
                          label: `其他 (${analysis.qaList.filter((q) => classifyQA(q) === 'other').length})`,
                        },
                      ] as Array<{ id: MainCategory; label: string }>
                    ).map((pill) => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setQaFilter(pill.id)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                          qaFilter === pill.id
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  {analysis.qaList
                    .filter((qa) => qaFilter === 'all' || classifyQA(qa) === qaFilter)
                    .map((qa, idx) => (
                    <div
                      key={qa.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/40 p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                              Q{idx + 1}
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-xs font-bold ${CATEGORY_META[classifyQA(qa)].badge}`}
                            >
                              {CATEGORY_META[classifyQA(qa)].short}
                            </span>
                            <span className="rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                              {qa.category}
                            </span>
                            {review.mediaUrl && (
                              <button
                                type="button"
                                onClick={() => seekTo(qa.timestampSeconds)}
                                className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-xs font-medium text-indigo-600 ring-1 ring-indigo-200 transition hover:bg-indigo-50"
                                title="点击跳转到录屏对应时间"
                              >
                                <Play className="h-3 w-3 fill-current" />
                                {qa.timestamp}
                              </button>
                            )}
                          </div>
                          <h3 className="text-base font-bold text-slate-900">{qa.question}</h3>
                        </div>

                        <span
                          className={`rounded-xl border px-3 py-1 text-xs font-bold ${scoreColor(qa.score)}`}
                        >
                          得分 {qa.score}
                        </span>
                      </div>

                      <div className="mt-4 rounded-xl bg-white p-3.5 text-sm text-slate-700 ring-1 ring-slate-100">
                        <span className="font-semibold text-slate-900">我的回答摘要：</span>
                        {qa.candidateAnswerSummary}
                      </div>

                      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3.5">
                          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-rose-700">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            回答暴露的问题
                          </div>
                          <ul className="space-y-1.5 text-xs leading-relaxed text-rose-900">
                            {qa.issues.map((issue, i) => (
                              <li key={i}>• {issue}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5">
                          <div className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-indigo-700">
                            <Lightbulb className="h-3.5 w-3.5" />
                            针对性改进建议
                          </div>
                          <ul className="space-y-1.5 text-xs leading-relaxed text-indigo-950">
                            {qa.improvements.map((imp, i) => (
                              <li key={i}>• {imp}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {(qa.referenceAnswer || editingQaId === qa.id) && (
                        <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4">
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              参考高分示范回答（可直接内化背诵）
                            </span>
                            <div className="flex items-center gap-1.5">
                              {editingQaId === qa.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={savingRef}
                                    onClick={() => handleSaveReferenceAnswer(qa.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                  >
                                    <Save className="h-3 w-3" />
                                    {savingRef ? '保存中...' : '保存'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingQaId(null)}
                                    className="rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
                                  >
                                    取消
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingQaId(qa.id);
                                      setEditingRefText(qa.referenceAnswer);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
                                  >
                                    <Pencil className="h-3 w-3" />
                                    微调话术
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(qa.referenceAnswer, qa.id)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                                  >
                                    {copiedId === qa.id ? (
                                      <>
                                        <Check className="h-3 w-3" />
                                        已复制
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3 w-3" />
                                        复制话术
                                      </>
                                    )}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {editingQaId === qa.id ? (
                            <textarea
                              rows={6}
                              value={editingRefText}
                              onChange={(e) => setEditingRefText(e.target.value)}
                              className="w-full rounded-lg border border-emerald-300 bg-white p-3 text-sm leading-relaxed text-slate-900 focus:border-emerald-500 focus:outline-none"
                            />
                          ) : (
                            <p className="whitespace-pre-line text-sm leading-relaxed text-emerald-950">
                              {qa.referenceAnswer}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {activeTab === 'actions' && (
                <div className="space-y-3">
                  <p className="text-xs text-slate-500">
                    完成一项勾选一项，进度会自动保存到本地，帮助你在下一次面试前逐个击破短板。
                  </p>
                  {analysis.actionPlan.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleToggleAction(item.id)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition ${
                        item.done
                          ? 'border-emerald-200 bg-emerald-50/40 opacity-80'
                          : 'border-slate-200 bg-white hover:border-indigo-300'
                      }`}
                    >
                      <div className="mt-0.5 text-indigo-600">
                        {item.done ? (
                          <CheckSquare className="h-5 w-5 text-emerald-600" />
                        ) : (
                          <Square className="h-5 w-5 text-slate-400" />
                        )}
                      </div>
                      <div className="flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                              item.priority === 'high'
                                ? 'bg-rose-100 text-rose-700'
                                : item.priority === 'medium'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {item.priority === 'high'
                              ? '高优先级'
                              : item.priority === 'medium'
                                ? '中优先级'
                                : '低优先级'}
                          </span>
                          <span
                            className={`text-sm font-semibold ${
                              item.done ? 'text-slate-500 line-through' : 'text-slate-900'
                            }`}
                          >
                            {item.task}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">原因：{item.reason}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {activeTab === 'transcript' && review.transcript && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500">
                      语音转写文本已自动缓存，后续点击「重新分析」将直接复用此逐字稿，无需重复转写。
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopy(review.transcript || '', 'transcript')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === 'transcript' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          复制逐字稿
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs leading-relaxed text-slate-800">
                    {review.transcript}
                  </pre>
                </div>
              )}

              {activeTab === 'markdown' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500">
                      可直接复制到 Notion、Obsidian、飞书文档或牛客网发布面经。
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopy(review.markdownReport || '', 'md')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {copiedId === 'md' ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" />
                            一键复制
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadMarkdown}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <Download className="h-3.5 w-3.5" />
                        下载 .md
                      </button>
                    </div>
                  </div>
                  <pre className="max-h-[560px] overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-5 text-xs leading-relaxed text-slate-100">
                    {review.markdownReport}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
