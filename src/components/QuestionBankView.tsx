import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Flame,
  FolderKanban,
  Layers,
  Lightbulb,
  Loader2,
  MessageCircle,
  Rocket,
  Search,
  Sparkles,
} from 'lucide-react';
import type {
  InterviewReview,
  ProjectUpgradeReport,
  QAItem,
  QuestionClusterReport,
} from '../types';
import {
  fetchProjectUpgrades,
  fetchQuestionClusters,
  generateProjectUpgrades,
  generateQuestionClusters,
} from '../api';
import { downloadAllInterviewsMarkdown } from '../utils/exportMarkdown';

export type MainCategory = 'all' | 'bagu' | 'project' | 'internship' | 'algorithm' | 'other';

export interface CategorizedQA {
  qa: QAItem;
  reviewId: string;
  company: string;
  role: string;
  round: string;
  interviewDate: string;
  bucket: Exclude<MainCategory, 'all'>;
}

export function classifyQA(qa: QAItem): Exclude<MainCategory, 'all'> {
  const cat = (qa.category || '').toLowerCase();
  const text = `${qa.category} ${qa.question}`.toLowerCase();

  if (/算法|手撕|leetcode|力扣|编程题|代码题|复杂度|动态规划|dp|二叉树|链表|图论/.test(cat) || /算法手撕|手撕代码/.test(text)) {
    return 'algorithm';
  }
  if (/实习/.test(cat) || (/实习/.test(qa.question) && /项目|经历|深挖/.test(cat))) {
    return 'internship';
  }
  if (/项目/.test(cat)) {
    return 'project';
  }
  if (/八股|基础|原理|专业|系统设计|网络|数据库|操作系统|框架/.test(cat)) {
    return 'bagu';
  }
  if (/自我介绍|反问|行为|情景|hr/.test(cat)) {
    return 'other';
  }
  // Fallback heuristics on question text
  if (/实习/.test(qa.question)) return 'internship';
  if (/项目|架构|模块/.test(qa.question)) return 'project';
  return 'bagu';
}

export const CATEGORY_META: Record<
  Exclude<MainCategory, 'all'>,
  { label: string; short: string; color: string; badge: string; icon: typeof BookOpen }
> = {
  bagu: {
    label: '八股 · 专业基础',
    short: '八股',
    color: 'text-indigo-700 bg-indigo-50 border-indigo-200',
    badge: 'bg-indigo-100 text-indigo-700',
    icon: BookOpen,
  },
  project: {
    label: '项目 · 项目深挖',
    short: '项目',
    color: 'text-emerald-700 bg-emerald-50 border-emerald-200',
    badge: 'bg-emerald-100 text-emerald-700',
    icon: FolderKanban,
  },
  internship: {
    label: '实习 · 实习深挖',
    short: '实习',
    color: 'text-amber-700 bg-amber-50 border-amber-200',
    badge: 'bg-amber-100 text-amber-700',
    icon: Briefcase,
  },
  algorithm: {
    label: '算法 · 算法手撕',
    short: '算法',
    color: 'text-rose-700 bg-rose-50 border-rose-200',
    badge: 'bg-rose-100 text-rose-700',
    icon: Code2,
  },
  other: {
    label: '其他 · 自我介绍/行为/反问',
    short: '其他',
    color: 'text-slate-700 bg-slate-100 border-slate-200',
    badge: 'bg-slate-200 text-slate-700',
    icon: MessageCircle,
  },
};

interface QuestionBankViewProps {
  reviews: InterviewReview[];
  onOpenReview: (reviewId: string) => void;
}

export default function QuestionBankView({ reviews, onOpenReview }: QuestionBankViewProps) {
  const [viewMode, setViewMode] = useState<'clusters' | 'upgrades' | 'all'>('clusters');
  const [activeCat, setActiveCat] = useState<MainCategory>('all');
  const [weakOnly, setWeakOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [clusterReport, setClusterReport] = useState<QuestionClusterReport | null>(null);
  const [clustering, setClustering] = useState(false);
  const [clusterError, setClusterError] = useState('');
  const [upgradeReport, setUpgradeReport] = useState<ProjectUpgradeReport | null>(null);
  const [analyzingUpgrades, setAnalyzingUpgrades] = useState(false);
  const [upgradeError, setUpgradeError] = useState('');

  useEffect(() => {
    fetchQuestionClusters()
      .then((res) => {
        if (res) setClusterReport(res);
      })
      .catch(() => {});
    fetchProjectUpgrades()
      .then((res) => {
        if (res) setUpgradeReport(res);
      })
      .catch(() => {});
  }, []);

  async function handleRunUpgrades() {
    setAnalyzingUpgrades(true);
    setUpgradeError('');
    try {
      const report = await generateProjectUpgrades();
      setUpgradeReport(report);
      setViewMode('upgrades');
    } catch (err) {
      setUpgradeError(err instanceof Error ? err.message : 'AI 提炼项目升级建议失败');
    } finally {
      setAnalyzingUpgrades(false);
    }
  }

  function handleExportUpgradesMd() {
    if (!upgradeReport) return;
    const lines = [
      '# 面试官反馈驱动：个人项目迭代升级路线图',
      '',
      `- **统计范围**：${upgradeReport.totalReviews} 场面试，共 ${upgradeReport.totalProjectQAs} 条项目/实习深挖记录`,
      `- **生成日期**：${upgradeReport.generatedAt.slice(0, 10)}`,
      '',
      `> **全局升级建议**：${upgradeReport.overallAdvice}`,
      '',
    ];
    for (const g of upgradeReport.projectGroups) {
      lines.push(`## 项目：${g.projectName}（涉及公司：${g.mentionedBy.join('、') || '多场面试'}）`);
      lines.push('');
      g.suggestions.forEach((s, i) => {
        const tag = s.priority === 'high' ? '🔴 高优' : s.priority === 'medium' ? '🟡 中优' : '🟢 低优';
        lines.push(`### ${i + 1}. 【${tag}】${s.title}`);
        lines.push(`- **来源场次**：${s.sources.join('、')}`);
        lines.push(`- **面试官质疑/建议**：${s.interviewerConcern}`);
        lines.push(`- **当前项目差距**：${s.currentGap}`);
        lines.push('- **具体改造步骤**：');
        s.upgradeSteps.forEach((st) => lines.push(`  - ${st}`));
        if (s.resumeUpgradeLine) {
          lines.push(`- **改完可写进简历的成果话术**：\n> ${s.resumeUpgradeLine}`);
        }
        lines.push('');
      });
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `项目迭代升级路线图-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRunClustering() {
    setClustering(true);
    setClusterError('');
    try {
      const report = await generateQuestionClusters();
      setClusterReport(report);
      setViewMode('clusters');
    } catch (err) {
      setClusterError(err instanceof Error ? err.message : 'AI 合并高频考题失败');
    } finally {
      setClustering(false);
    }
  }

  const filteredClusters = useMemo(() => {
    if (!clusterReport) return [];
    const q = search.trim().toLowerCase();
    return clusterReport.clusters.filter((c) => {
      if (activeCat !== 'all' && c.bucket !== activeCat) return false;
      if (weakOnly && c.avgScore >= 75) return false;
      if (!q) return true;
      return (
        c.canonicalQuestion.toLowerCase().includes(q) ||
        c.ultimateAnswer.toLowerCase().includes(q) ||
        c.companies.some((comp) => comp.toLowerCase().includes(q)) ||
        c.matchedQuestions.some((mq) => mq.question.toLowerCase().includes(q))
      );
    });
  }, [clusterReport, activeCat, weakOnly, search]);

  function handleExportClustersMd() {
    if (!clusterReport || filteredClusters.length === 0) return;
    const lines = [
      '# 高频面试考题排行与终极参考答案（基于真实项目与论文）',
      '',
      `- **统计范围**：${clusterReport.totalReviews} 场面试，共 ${clusterReport.totalQuestions} 道真题`,
      `- **生成时间**：${clusterReport.generatedAt.slice(0, 10)}`,
      '',
      `> **全局复盘洞察**：${clusterReport.generatedSummary}`,
      '',
    ];
    filteredClusters.forEach((c, idx) => {
      lines.push(
        `## TOP ${idx + 1}. [${CATEGORY_META[c.bucket].short}] ${c.canonicalQuestion}（被问 ${c.frequency} 次｜均分 ${c.avgScore}）`
      );
      lines.push(`- **考察公司**：${c.companies.join('、')}`);
      if (c.commonIssues.length > 0) {
        lines.push(`- **历次共性失分点**：${c.commonIssues.join('；')}`);
      }
      lines.push('');
      lines.push('**终极满分参考答案（对齐真实项目/论文）**：');
      lines.push(`> ${c.ultimateAnswer.replace(/\n/g, '\n> ')}`);
      lines.push('');
      if (c.matchedQuestions.length > 0) {
        lines.push('**合并的历次原题**：');
        c.matchedQuestions.forEach((mq) => {
          lines.push(`- ${mq.company}·${mq.role}·${mq.round}（得分 ${mq.score}）：${mq.question}`);
        });
        lines.push('');
      }
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `高频面试必背题单-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const allItems = useMemo<CategorizedQA[]>(() => {
    const list: CategorizedQA[] = [];
    for (const r of reviews) {
      if (!r.analysis?.qaList) continue;
      for (const qa of r.analysis.qaList) {
        list.push({
          qa,
          reviewId: r.id,
          company: r.company,
          role: r.role,
          round: r.round,
          interviewDate: r.interviewDate,
          bucket: classifyQA(qa),
        });
      }
    }
    return list;
  }, [reviews]);

  const stats = useMemo(() => {
    const keys: Array<Exclude<MainCategory, 'all'>> = [
      'bagu',
      'project',
      'internship',
      'algorithm',
      'other',
    ];
    return keys.map((k) => {
      const subset = allItems.filter((x) => x.bucket === k);
      const avg =
        subset.length > 0
          ? Math.round(subset.reduce((acc, x) => acc + (x.qa.score || 0), 0) / subset.length)
          : null;
      const weak = subset.filter((x) => (x.qa.score || 0) < 75).length;
      return { key: k, count: subset.length, avg, weak };
    });
  }, [allItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (activeCat !== 'all' && item.bucket !== activeCat) return false;
      if (weakOnly && (item.qa.score || 0) >= 75) return false;
      if (!q) return true;
      return (
        item.qa.question.toLowerCase().includes(q) ||
        item.company.toLowerCase().includes(q) ||
        item.role.toLowerCase().includes(q) ||
        item.qa.referenceAnswer.toLowerCase().includes(q) ||
        item.qa.issues.some((i) => i.toLowerCase().includes(q))
      );
    });
  }, [allItems, activeCat, weakOnly, search]);

  function buildCategoryMarkdown() {
    const buckets: Array<Exclude<MainCategory, 'all'>> =
      activeCat === 'all' ? ['bagu', 'project', 'internship', 'algorithm', 'other'] : [activeCat];
    const lines = [
      `# 面试题库分类总结（八股 / 项目 / 实习 / 算法）`,
      '',
      `- **统计范围**：${reviews.filter((r) => r.analysis).length} 场面试，共 ${filtered.length} 道题${weakOnly ? '（仅薄弱题 <75 分）' : ''}`,
      `- **导出日期**：${new Date().toISOString().slice(0, 10)}`,
      '',
    ];

    for (const b of buckets) {
      const items = filtered.filter((x) => x.bucket === b);
      if (items.length === 0) continue;
      lines.push(`## ${CATEGORY_META[b].label}（${items.length} 题）`);
      lines.push('');
      items.forEach((item, idx) => {
        lines.push(
          `### ${idx + 1}. ${item.qa.question}（${item.company}·${item.role}·${item.round}｜得分 ${item.qa.score}）`
        );
        lines.push(`- **我的回答**：${item.qa.candidateAnswerSummary}`);
        if (item.qa.issues.length > 0) {
          lines.push(`- **暴露问题**：${item.qa.issues.join('；')}`);
        }
        if (item.qa.improvements.length > 0) {
          lines.push(`- **改进建议**：${item.qa.improvements.join('；')}`);
        }
        if (item.qa.referenceAnswer) {
          lines.push(`- **参考高分回答**：\n> ${item.qa.referenceAnswer.replace(/\n/g, '\n> ')}`);
        }
        lines.push('');
      });
    }
    return lines.join('\n');
  }

  function handleExportMd() {
    const md = buildCategoryMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `面试分类题库总结-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopy(text: string, key: string) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 p-6 text-white shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5" />
            <h1 className="text-xl font-bold">面试题库分类总结（八股 + 项目 + 实习 + 算法）</h1>
          </div>
          <p className="mt-1 text-sm text-indigo-100">
            自动汇总你所有面试中的高频真题，按八股、项目、实习、算法四大核心板块归类复盘与专项刷题。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadAllInterviewsMarkdown(reviews)}
            disabled={reviews.filter((r) => r.analysis).length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-indigo-700 shadow-xs hover:bg-indigo-50 disabled:opacity-50"
          >
            <FileText className="h-3.5 w-3.5" />
            一键导出全部面经 .md
          </button>
          <button
            type="button"
            onClick={handleExportMd}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white backdrop-blur-xs hover:bg-white/25 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            导出分类题库 .md
          </button>
        </div>
      </div>

      {/* 4 Core Category Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.slice(0, 4).map((s) => {
          const meta = CATEGORY_META[s.key];
          const Icon = meta.icon;
          const active = activeCat === s.key;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setActiveCat(active ? 'all' : s.key)}
              className={`rounded-2xl border p-4 text-left transition ${
                active
                  ? 'border-indigo-500 bg-indigo-50/70 ring-2 ring-indigo-200'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-bold ${meta.badge}`}>
                  <Icon className="h-3.5 w-3.5" />
                  {meta.short}
                </span>
                <span className="text-xs text-slate-400">
                  均分 <strong className="text-slate-700">{s.avg ?? '--'}</strong>
                </span>
              </div>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-2xl font-extrabold text-slate-900">{s.count} 题</span>
                {s.weak > 0 && (
                  <span className="text-xs font-medium text-rose-600">{s.weak} 题待补强</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* View Mode Switcher + AI Clustering Trigger */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4">
        <div className="inline-flex rounded-xl bg-white p-1 shadow-2xs ring-1 ring-slate-200">
          <button
            type="button"
            onClick={() => setViewMode('clusters')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              viewMode === 'clusters'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            高频合并排行 {clusterReport ? `(${clusterReport.clusters.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('upgrades')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              viewMode === 'upgrades'
                ? 'bg-emerald-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Rocket className="h-3.5 w-3.5" />
            项目升级建议 {upgradeReport ? `(${upgradeReport.projectGroups.reduce((s, g) => s + g.suggestions.length, 0)})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('all')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
              viewMode === 'all'
                ? 'bg-indigo-600 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            全部单题明细 ({allItems.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'upgrades' ? (
            <>
              {upgradeReport && (
                <button
                  type="button"
                  onClick={handleExportUpgradesMd}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出升级路线图 .md
                </button>
              )}
              <button
                type="button"
                disabled={analyzingUpgrades || allItems.length === 0}
                onClick={handleRunUpgrades}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
              >
                {analyzingUpgrades ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    AI 正在汇总面试官的项目提升建议...
                  </>
                ) : (
                  <>
                    <Rocket className="h-3.5 w-3.5" />
                    {upgradeReport ? '重新提炼项目升级建议' : '一键提炼面试官项目建议'}
                  </>
                )}
              </button>
            </>
          ) : (
            <>
              {clusterReport && viewMode === 'clusters' && (
                <button
                  type="button"
                  onClick={handleExportClustersMd}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出高频必背题单 .md
                </button>
              )}
              <button
                type="button"
                disabled={clustering || allItems.length === 0}
                onClick={handleRunClustering}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-60"
              >
                {clustering ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    AI 正在合并相似题并结合真实项目写终极答案...
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    {clusterReport ? '重新 AI 合并高频题' : '一键 AI 合并相似题 & 排行'}
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {(clusterError || upgradeError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          {clusterError || upgradeError}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as const, label: `全部 (${allItems.length})` },
            { id: 'bagu' as const, label: `八股 (${stats[0].count})` },
            { id: 'project' as const, label: `项目 (${stats[1].count})` },
            { id: 'internship' as const, label: `实习 (${stats[2].count})` },
            { id: 'algorithm' as const, label: `算法 (${stats[3].count})` },
            { id: 'other' as const, label: `其他 (${stats[4].count})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveCat(tab.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                activeCat === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWeakOnly((v) => !v)}
            className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              weakOnly
                ? 'border-rose-300 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            只看薄弱题 (&lt;75分)
          </button>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索题目关键词 / 公司..."
              className="w-48 rounded-xl border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Question List, Project Upgrades, or High-Frequency Merged Ranking */}
      {viewMode === 'upgrades' ? (
        !upgradeReport ? (
          <div className="rounded-2xl border border-dashed border-emerald-200 bg-white p-10 text-center">
            <Rocket className="mx-auto h-10 w-10 text-emerald-500" />
            <h3 className="mt-3 text-base font-bold text-slate-900">
              从所有面试官的追问与质疑中，提炼你的「项目迭代升级路线图」
            </h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500">
              AI 会扫描全部 {reviews.filter((r) => r.analysis).length} 场面试中各位面试官对你项目的质疑、边界追问和优化建议，对照你真实的项目架构，按项目分组输出**可直接动手改造的工程步骤**与**改完后的简历升级话术**！
            </p>
            <button
              type="button"
              disabled={analyzingUpgrades || allItems.length === 0}
              onClick={handleRunUpgrades}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
            >
              {analyzingUpgrades ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在深度提炼中（约 30~60 秒）...
                </>
              ) : (
                <>
                  <Rocket className="h-4 w-4" />
                  立即生成项目升级建议
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {upgradeReport.overallAdvice && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm font-medium text-emerald-950">
                <span className="mr-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  全局改造重点
                </span>
                {upgradeReport.overallAdvice}
              </div>
            )}

            {upgradeReport.projectGroups.map((group, gIdx) => (
              <div
                key={`${group.projectName}-${gIdx}`}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <FolderKanban className="h-5 w-5 text-emerald-600" />
                    <h3 className="text-base font-bold text-slate-900">{group.projectName}</h3>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {group.mentionedBy.map((c) => (
                      <span
                        key={c}
                        className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  {group.suggestions.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                              s.priority === 'high'
                                ? 'bg-rose-100 text-rose-700'
                                : s.priority === 'medium'
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {s.priority === 'high'
                              ? '高优改造'
                              : s.priority === 'medium'
                                ? '中优改造'
                                : '低优改造'}
                          </span>
                          <h4 className="text-sm font-bold text-slate-900">{s.title}</h4>
                        </div>
                        <span className="text-[11px] text-slate-500">
                          来源：{s.sources.join('、')}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                        <div className="rounded-lg border border-amber-100 bg-amber-50/60 p-3 text-xs text-amber-950">
                          <div className="mb-1 font-bold text-amber-800">面试官质疑 / 建议</div>
                          {s.interviewerConcern}
                        </div>
                        <div className="rounded-lg border border-rose-100 bg-rose-50/60 p-3 text-xs text-rose-950">
                          <div className="mb-1 font-bold text-rose-800">当前实现差距</div>
                          {s.currentGap}
                        </div>
                      </div>

                      {s.upgradeSteps.length > 0 && (
                        <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 p-3 text-xs text-indigo-950">
                          <div className="mb-1 font-bold text-indigo-800">具体工程改造步骤</div>
                          <ul className="space-y-1">
                            {s.upgradeSteps.map((step, i) => (
                              <li key={i}>
                                {i + 1}. {step}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {s.resumeUpgradeLine && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-950">
                          <div className="mb-1 flex items-center justify-between">
                            <span className="font-bold text-emerald-800">
                              改完后可直接写进简历的成果话术
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(s.resumeUpgradeLine, `upg-${s.id}`)}
                              className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200"
                            >
                              {copiedKey === `upg-${s.id}` ? '已复制' : '复制'}
                            </button>
                          </div>
                          {s.resumeUpgradeLine}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )
      ) : viewMode === 'clusters' ? (
        !clusterReport ? (
          <div className="rounded-2xl border border-dashed border-indigo-200 bg-white p-10 text-center">
            <Flame className="mx-auto h-10 w-10 text-indigo-500" />
            <h3 className="mt-3 text-base font-bold text-slate-900">
              一键合并相似题，生成你的「高频必背考题排行」
            </h3>
            <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-slate-500">
              AI 会扫描你全部 {reviews.filter((r) => r.analysis).length} 场面试的 {allItems.length} 道真题，自动把不同公司问的相似问题合并排序，并严格结合你的<strong>真实简历、论文和 GitHub 项目源码</strong>写出终极满分参考答案！
            </p>
            <button
              type="button"
              disabled={clustering || allItems.length === 0}
              onClick={handleRunClustering}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              {clustering ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在合并与生成中（约 30~60 秒）...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  立即生成高频考题排行
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {clusterReport.generatedSummary && (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 text-sm font-medium text-indigo-950">
                <span className="mr-1.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
                  全局洞察
                </span>
                {clusterReport.generatedSummary}
              </div>
            )}

            {filteredClusters.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
                当前筛选条件下暂无高频题簇。
              </div>
            ) : (
              filteredClusters.map((c, idx) => {
                const meta = CATEGORY_META[c.bucket];
                const copyId = `cluster-${c.id}`;
                return (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
                            <Flame className="h-3 w-3" />
                            TOP {idx + 1} · 被问 {c.frequency} 次
                          </span>
                          <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${meta.badge}`}>
                            {meta.short}
                          </span>
                          {c.companies.map((comp) => (
                            <span
                              key={comp}
                              className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
                            >
                              {comp}
                            </span>
                          ))}
                        </div>
                        <h3 className="text-base font-bold text-slate-900">{c.canonicalQuestion}</h3>
                      </div>

                      <span
                        className={`shrink-0 rounded-xl border px-3 py-1 text-xs font-bold ${
                          c.avgScore >= 85
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : c.avgScore >= 70
                              ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                              : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        历次均分 {c.avgScore}
                      </span>
                    </div>

                    {c.commonIssues.length > 0 && (
                      <div className="mt-3 rounded-xl border border-rose-100 bg-rose-50/50 p-3">
                        <div className="mb-1 flex items-center gap-1 text-xs font-bold text-rose-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          历次反复暴露的共性失分点
                        </div>
                        <ul className="space-y-1 text-xs leading-relaxed text-rose-900">
                          {c.commonIssues.map((issue, i) => (
                            <li key={i}>• {issue}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {c.ultimateAnswer && (
                      <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4">
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            终极满分参考答案（严格对齐你的真实项目/论文）
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(c.ultimateAnswer, copyId)}
                            className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                          >
                            {copiedKey === copyId ? (
                              <>
                                <Check className="h-3 w-3" />
                                已复制
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                复制答案
                              </>
                            )}
                          </button>
                        </div>
                        <p className="whitespace-pre-line text-xs leading-relaxed text-emerald-950">
                          {c.ultimateAnswer}
                        </p>
                      </div>
                    )}

                    {c.matchedQuestions.length > 0 && (
                      <details className="mt-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3">
                        <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                          查看合并的 {c.matchedQuestions.length} 道历次原题（可跳转回看录屏）
                        </summary>
                        <ul className="mt-2 space-y-1.5 text-xs text-slate-600">
                          {c.matchedQuestions.map((mq, i) => (
                            <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                <strong>{mq.company}</strong>·{mq.role}·{mq.round}（{mq.score}分）：
                                {mq.question}
                              </span>
                              {mq.reviewId && (
                                <button
                                  type="button"
                                  onClick={() => onOpenReview(mq.reviewId)}
                                  className="inline-flex shrink-0 items-center gap-0.5 text-indigo-600 hover:underline"
                                >
                                  原场
                                  <ExternalLink className="h-3 w-3" />
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-12 text-center text-sm text-slate-400">
          当前筛选条件下暂无题目。
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item, idx) => {
            const meta = CATEGORY_META[item.bucket];
            const copyId = `${item.reviewId}-${item.qa.id}`;
            return (
              <div
                key={`${item.reviewId}-${item.qa.id}-${idx}`}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${meta.badge}`}>
                        {meta.short}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {item.company} · {item.role} · {item.round}
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenReview(item.reviewId)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
                      >
                        查看原场复盘
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{item.qa.question}</h3>
                  </div>

                  <span
                    className={`shrink-0 rounded-xl border px-3 py-1 text-xs font-bold ${
                      item.qa.score >= 85
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : item.qa.score >= 70
                          ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                          : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    得分 {item.qa.score}
                  </span>
                </div>

                <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                  <span className="font-semibold text-slate-900">我的回答摘要：</span>
                  {item.qa.candidateAnswerSummary}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {item.qa.issues.length > 0 && (
                    <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
                      <div className="mb-1 flex items-center gap-1 text-xs font-bold text-rose-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        暴露的问题
                      </div>
                      <ul className="space-y-1 text-xs leading-relaxed text-rose-900">
                        {item.qa.issues.map((issue, i) => (
                          <li key={i}>• {issue}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {item.qa.improvements.length > 0 && (
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                      <div className="mb-1 flex items-center gap-1 text-xs font-bold text-indigo-700">
                        <Lightbulb className="h-3.5 w-3.5" />
                        改进建议
                      </div>
                      <ul className="space-y-1 text-xs leading-relaxed text-indigo-950">
                        {item.qa.improvements.map((imp, i) => (
                          <li key={i}>• {imp}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {item.qa.referenceAnswer && (
                  <div className="mt-3 rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-3.5">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        参考高分回答
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(item.qa.referenceAnswer, copyId)}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                      >
                        {copiedKey === copyId ? (
                          <>
                            <Check className="h-3 w-3" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            复制
                          </>
                        )}
                      </button>
                    </div>
                    <p className="whitespace-pre-line text-xs leading-relaxed text-emerald-950">
                      {item.qa.referenceAnswer}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
