import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  DatabaseBackup,
  FolderGit2,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Video,
} from 'lucide-react';
import type { AppSettings, CandidateProfile, InterviewReview } from './types';
import {
  deleteReview,
  fetchProfile,
  fetchReviews,
  fetchSettings,
  retryAllFailedReviews,
} from './api';
import NewReviewForm from './components/NewReviewForm';
import ReviewDetail from './components/ReviewDetail';
import SettingsModal from './components/SettingsModal';
import ProfileView from './components/ProfileView';
import QuestionBankView from './components/QuestionBankView';
import BackupModal from './components/BackupModal';

export default function App() {
  const [reviews, setReviews] = useState<InterviewReview[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState<'new' | 'profile' | 'bank' | 'detail'>('new');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [profile, setProfile] = useState<CandidateProfile>({
    resumeFileName: '',
    resumeText: '',
    projects: [],
    updatedAt: '',
  });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [list, cfg, prof] = await Promise.all([
        fetchReviews(),
        fetchSettings(),
        fetchProfile(),
      ]);
      setReviews(list);
      setSettings(cfg);
      setProfile(prof);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Auto-refresh sidebar statuses every 4s while any background review is still analyzing
  const hasAnalyzing = useMemo(
    () => reviews.some((r) => r.status === 'analyzing'),
    [reviews]
  );
  useEffect(() => {
    if (!hasAnalyzing) return;
    const timer = window.setInterval(() => {
      fetchReviews()
        .then((list) => setReviews(list))
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(timer);
  }, [hasAnalyzing]);

  const failedCount = useMemo(
    () => reviews.filter((r) => r.status === 'failed').length,
    [reviews]
  );

  const handleRetryAllFailed = useCallback(async () => {
    await retryAllFailedReviews();
    const list = await fetchReviews();
    setReviews(list);
  }, []);

  const filteredReviews = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return reviews;
    return reviews.filter(
      (r) =>
        r.company.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        r.round.toLowerCase().includes(q)
    );
  }, [reviews, search]);

  const selectedReview = useMemo(
    () => reviews.find((r) => r.id === selectedId) || null,
    [reviews, selectedId]
  );

  const handleCreated = useCallback((created: InterviewReview, selectNow = true) => {
    setReviews((prev) => {
      if (prev.some((r) => r.id === created.id)) return prev;
      return [created, ...prev];
    });
    if (selectNow) {
      setSelectedId(created.id);
      setActivePage('detail');
    }
  }, []);

  const handleUpdated = useCallback((updated: InterviewReview) => {
    setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  }, []);

  const handleDeleted = useCallback(async (id: string) => {
    if (!window.confirm('确定要删除这条面试复盘记录（及对应录屏文件）吗？')) return;
    await deleteReview(id);
    setReviews((prev) => prev.filter((r) => r.id !== id));
    setSelectedId((curr) => {
      if (curr === id) {
        setActivePage('new');
        return null;
      }
      return curr;
    });
  }, []);

  const providerLabel =
    settings?.provider === 'gemini'
      ? `Gemini (${settings.geminiModel})`
      : settings?.provider === 'openai'
        ? `OpenAI 兼容 (${settings.openaiModel})`
        : '演示模式（免 Key）';

  const avgScore = useMemo(() => {
    const scored = reviews.filter((r) => r.analysis?.overallScore);
    if (scored.length === 0) return null;
    const sum = scored.reduce((acc, r) => acc + (r.analysis?.overallScore || 0), 0);
    return Math.round(sum / scored.length);
  }, [reviews]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 lg:flex-row">
      {/* Left Sidebar */}
      <aside className="flex w-full flex-col border-b border-slate-200 bg-white lg:h-screen lg:sticky lg:top-0 lg:w-80 lg:shrink-0 lg:border-r lg:border-b-0">
        {/* Brand */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-slate-900">面复盘</div>
              <div className="text-[11px] text-slate-500">校招面试录屏与 AI 复盘助手</div>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBackupOpen(true)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
              title="数据备份：导出 / 导入"
            >
              <DatabaseBackup className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-indigo-600"
              title="AI 引擎设置"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* New Review Button & Quick Stats */}
        <div className="space-y-2.5 p-4">
          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setActivePage('new');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            新建面试复盘
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setActivePage('bank');
            }}
            className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePage === 'bank'
                ? 'border-violet-300 bg-violet-50 text-violet-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-violet-600" />
              题库分类总结
            </span>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {reviews.reduce((sum, r) => sum + (r.analysis?.qaList?.length || 0), 0)} 题
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedId(null);
              setActivePage('profile');
            }}
            className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              activePage === 'profile'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <FolderGit2 className="h-4 w-4 text-emerald-600" />
              简历与项目知识库
            </span>
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
              {profile.resumeText ? '已传简历' : '未传'} · {profile.projects.length}项目
            </span>
          </button>

          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 text-center">
            <div>
              <div className="text-lg font-bold text-slate-900">{reviews.length}</div>
              <div className="text-[11px] text-slate-500">累计复盘场次</div>
            </div>
            <div className="border-l border-slate-200">
              <div className="text-lg font-bold text-indigo-600">{avgScore ?? '--'}</div>
              <div className="text-[11px] text-slate-500">平均表现分</div>
            </div>
          </div>

          {failedCount > 0 && (
            <button
              type="button"
              onClick={handleRetryAllFailed}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              一键重试全部失败（{failedCount} 场，自动排队）
            </button>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索公司 / 岗位 / 轮次..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-3 pl-9 text-xs focus:border-indigo-500 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* History List */}
        <div className="flex-1 overflow-y-auto px-3 pb-4">
          {loading ? (
            <div className="flex items-center justify-center py-10 text-slate-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : filteredReviews.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
              {reviews.length === 0
                ? '还没有面试记录，上传录屏或在线录屏开启第一次复盘吧！'
                : '没有匹配的面试记录'}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredReviews.map((item) => {
                const active = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setActivePage('detail');
                    }}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active && activePage === 'detail'
                        ? 'border-indigo-200 bg-indigo-50/80 ring-1 ring-indigo-200'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {item.company}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {item.role} · {item.round}
                        </div>
                      </div>
                      {item.status === 'analyzing' ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-500" />
                      ) : item.status === 'failed' ? (
                        <span className="shrink-0 rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                          失败
                        </span>
                      ) : item.analysis ? (
                        <span className="shrink-0 rounded-md bg-indigo-100 px-1.5 py-0.5 text-xs font-bold text-indigo-700">
                          {item.analysis.overallScore}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{item.interviewDate}</span>
                      {item.sourceType === 'record' && (
                        <span className="inline-flex items-center gap-0.5 text-rose-500">
                          <Video className="h-3 w-3" />
                          在线录屏
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-5 sm:p-8">
        {activePage === 'bank' ? (
          <QuestionBankView
            reviews={reviews}
            onOpenReview={(id) => {
              setSelectedId(id);
              setActivePage('detail');
            }}
          />
        ) : activePage === 'profile' ? (
          <ProfileView profile={profile} onUpdated={setProfile} />
        ) : activePage === 'detail' && selectedReview ? (
          <ReviewDetail
            review={selectedReview}
            onUpdated={handleUpdated}
            onDeleted={handleDeleted}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : (
          <NewReviewForm
            onCreated={handleCreated}
            providerLabel={providerLabel}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </main>

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => setSettings(next)}
      />

      <BackupModal
        open={backupOpen}
        reviews={reviews}
        onClose={() => setBackupOpen(false)}
        onImported={() => {
          loadAll();
        }}
      />
    </div>
  );
}
