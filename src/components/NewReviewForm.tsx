import { useRef, useState } from 'react';
import {
  FileVideo,
  Loader2,
  Sparkles,
  UploadCloud,
  Video,
  X,
} from 'lucide-react';
import ScreenRecorder from './ScreenRecorder';
import { createReview } from '../api';
import type { InterviewReview } from '../types';

interface NewReviewFormProps {
  onCreated: (review: InterviewReview) => void;
  providerLabel: string;
  onOpenSettings: () => void;
}

const ROUNDS = ['一面', '二面', '三面', '技术终面', 'HR 面', '主管面', '模拟面试'];

const ROLE_KEYWORDS = [
  '前端', '后端', '全栈', '客户端', '安卓', 'Android', 'iOS', '鸿蒙',
  'Java', 'Python', 'Golang', 'Go', 'C\\+\\+', 'Rust', 'Node', 'PHP',
  '大模型', '算法', '机器学习', '深度学习', 'NLP', 'CV', '推荐', '搜索', '风控',
  '测开', '测试开发', '测试', 'QA', '运维', 'SRE', 'DevOps', '安全', '嵌入式', '硬件', 'IC', '芯片',
  '产品经理', '产品', 'PM', '数据分析', '数分', '数仓', '数据开发', '商业分析', '商分',
  '运营', '交互', 'UI', 'UX', '设计', '研发', '开发', '工程师', '架构师', '管培生', '管培', '实习生', '实习',
];

const ROLE_REGEX = new RegExp(`(${ROLE_KEYWORDS.join('|')})`, 'i');

function parseInterviewFilename(filename: string): {
  company?: string;
  role?: string;
  round?: string;
  interviewDate?: string;
} {
  // Strip file extension
  let stem = filename.replace(/\.[^.]+$/, '').trim();
  const result: { company?: string; role?: string; round?: string; interviewDate?: string } = {};

  // 1. Extract date (YYYY-MM-DD / YYYY.MM.DD / YYYY_MM_DD / YYYYMMDD)
  const dateDash = stem.match(/(20\d{2})[-_.年](\d{1,2})[-_.月](\d{1,2})日?/);
  if (dateDash) {
    result.interviewDate = `${dateDash[1]}-${dateDash[2].padStart(2, '0')}-${dateDash[3].padStart(2, '0')}`;
    stem = stem.replace(dateDash[0], ' ');
  } else {
    const dateCompact = stem.match(/(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/);
    if (dateCompact) {
      result.interviewDate = `${dateCompact[1]}-${dateCompact[2]}-${dateCompact[3]}`;
      stem = stem.replace(dateCompact[0], ' ');
    }
  }

  // 2. Extract interview round
  const roundPatterns: Array<[RegExp, string]> = [
    [/技术终面|终面|final/i, '技术终面'],
    [/hr\s*面|人事面|\bhr\b/i, 'HR 面'],
    [/主管面|leader\s*面|总监面|老板面|boss\s*面/i, '主管面'],
    [/模拟面试|模面/i, '模拟面试'],
    [/三面|3面|第三轮|第3轮/i, '三面'],
    [/二面|2面|第二轮|第2轮|复试/i, '二面'],
    [/一面|1面|第一轮|第1轮|初面|初试/i, '一面'],
  ];
  for (const [pattern, label] of roundPatterns) {
    if (pattern.test(stem)) {
      result.round = label;
      stem = stem.replace(pattern, ' ');
      break;
    }
  }

  // 3. Remove common recording noise words
  stem = stem
    .replace(/面试录屏|屏幕录制|会议录制|面试录音|面试视频|录屏|录音|复盘|面试|screen\s*recording|recording|interview/gi, ' ')
    .trim();

  // 4. Split by common separators
  const tokens = stem
    .split(/[-_—–\s|｜·+/,，、()（）【】[\]]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !/^\d+$/.test(t));

  if (tokens.length >= 2) {
    const firstIsRole = ROLE_REGEX.test(tokens[0]);
    const secondIsRole = ROLE_REGEX.test(tokens[1]);
    if (firstIsRole && !secondIsRole) {
      result.company = tokens[1];
      result.role = [tokens[0], ...tokens.slice(2)].join(' ');
    } else {
      result.company = tokens[0];
      result.role = tokens.slice(1).join(' ');
    }
  } else if (tokens.length === 1) {
    const single = tokens[0];
    const match = single.match(ROLE_REGEX);
    if (match && typeof match.index === 'number' && match.index > 0) {
      result.company = single.slice(0, match.index).trim();
      result.role = single.slice(match.index).trim();
    } else if (match) {
      result.role = single;
    } else {
      result.company = single;
    }
  }

  return result;
}

export default function NewReviewForm({
  onCreated,
  providerLabel,
  onOpenSettings,
}: NewReviewFormProps) {
  const [mode, setMode] = useState<'upload' | 'record'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [dragging, setDragging] = useState(false);

  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [round, setRound] = useState('一面');
  const [interviewDate, setInterviewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [transcript, setTranscript] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [autoParsedHint, setAutoParsedHint] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function selectFile(nextFile: File) {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const url = URL.createObjectURL(nextFile);
    setFile(nextFile);
    setPreviewUrl(url);
    setDurationSeconds(0);
    setError('');

    const parsed = parseInterviewFilename(nextFile.name);
    const detectedParts: string[] = [];
    if (parsed.company) {
      setCompany(parsed.company);
      detectedParts.push(`公司「${parsed.company}」`);
    }
    if (parsed.role) {
      setRole(parsed.role);
      detectedParts.push(`岗位「${parsed.role}」`);
    }
    if (parsed.round) {
      setRound(parsed.round);
      detectedParts.push(`轮次「${parsed.round}」`);
    }
    if (parsed.interviewDate) {
      setInterviewDate(parsed.interviewDate);
      detectedParts.push(`日期「${parsed.interviewDate}」`);
    }
    setAutoParsedHint(
      detectedParts.length > 0 ? `已根据文件名自动填充：${detectedParts.join(' · ')}` : ''
    );
  }

  function clearMedia() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    setDurationSeconds(0);
    setAutoParsedHint('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      selectFile(dropped);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!file && !transcript.trim()) {
      setError('请先上传录屏/录音文件，或完成在线录屏（也可以直接粘贴面试文字记录）。');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new FormData();
      if (file) formData.append('media', file);
      formData.append('company', company.trim() || '未命名公司');
      formData.append('role', role.trim() || '求职岗位');
      formData.append('round', round);
      formData.append('interviewDate', interviewDate);
      formData.append('notes', notes);
      formData.append('transcript', transcript);
      formData.append('durationSeconds', String(Math.round(durationSeconds)));
      formData.append('sourceType', mode);

      const created = await createReview(formData);
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请检查后端服务是否运行。');
    } finally {
      setSubmitting(false);
    }
  }

  const isAudioOnly = file?.type.startsWith('audio/');

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-violet-600 p-6 text-white shadow-sm">
        <div>
          <h1 className="text-xl font-bold">新建面试复盘</h1>
          <p className="mt-1 text-sm text-indigo-100">
            上传本地录屏或直接在线录屏，面试结束后自动提炼面经、逐题诊断问题并给出高分改进方案。
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-xs transition hover:bg-white/25"
        >
          <Sparkles className="h-3.5 w-3.5" />
          当前引擎：{providerLabel}
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Step 1: Source Selection */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">1. 获取面试录屏 / 录音</h2>
            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  clearMedia();
                  setMode('upload');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                  mode === 'upload'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UploadCloud className="h-4 w-4" />
                上传录屏/录音
              </button>
              <button
                type="button"
                onClick={() => {
                  clearMedia();
                  setMode('record');
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
                  mode === 'record'
                    ? 'bg-white text-rose-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Video className="h-4 w-4" />
                在线录屏
              </button>
            </div>
          </div>

          {mode === 'upload' ? (
            !file ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition ${
                  dragging
                    ? 'border-indigo-500 bg-indigo-50/70'
                    : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-indigo-50/30'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) selectFile(f);
                  }}
                />
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="text-sm font-semibold text-slate-800">
                  点击选择或拖拽面试录屏 / 录音到此处
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  支持 MP4、WebM、MOV、MP3、WAV、M4A（最大 2GB）
                </p>
              </div>
            ) : (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileVideo className="h-5 w-5 shrink-0 text-indigo-600" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{file.name}</p>
                      <p className="text-xs text-slate-500">
                        {(file.size / 1024 / 1024).toFixed(2)} MB
                        {durationSeconds > 0
                          ? ` · 时长 ${Math.floor(durationSeconds / 60)}分${Math.round(durationSeconds % 60)}秒`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearMedia}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700"
                    title="移除文件"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {previewUrl &&
                  (isAudioOnly ? (
                    <audio
                      src={previewUrl}
                      controls
                      onLoadedMetadata={(e) => setDurationSeconds(e.currentTarget.duration || 0)}
                      className="w-full"
                    />
                  ) : (
                    <video
                      src={previewUrl}
                      controls
                      onLoadedMetadata={(e) => setDurationSeconds(e.currentTarget.duration || 0)}
                      className="max-h-72 w-full rounded-xl bg-black"
                    />
                  ))}
              </div>
            )
          ) : (
            <ScreenRecorder
              recordedPreviewUrl={previewUrl}
              onRecorded={(recordedFile, dur, url) => {
                setFile(recordedFile);
                setDurationSeconds(dur);
                setPreviewUrl(url);
                setError('');
              }}
              onClear={clearMedia}
            />
          )}
        </section>

        {/* Step 2: Interview Metadata */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">2. 填写面试基本信息</h2>
            {autoParsedHint && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
                <Sparkles className="h-3 w-3" />
                {autoParsedHint}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                公司名称 *
              </label>
              <input
                type="text"
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="例如：字节跳动 / 腾讯 / 美团 / 蚂蚁"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                投递岗位 *
              </label>
              <input
                type="text"
                required
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="例如：前端开发实习生 / Java 校招 / 产品经理"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">面试轮次</label>
              <div className="flex flex-wrap gap-1.5">
                {ROUNDS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRound(r)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      round === r
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">面试日期</label>
              <input
                type="date"
                value={interviewDate}
                onChange={(e) => setInterviewDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                补充背景（可选：贴入岗位 JD、简历核心项目或你觉得最卡壳的地方）
              </label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="例如：这是我第一次面大厂，项目深挖被问到高并发缓存一致性时答得不好，希望重点分析..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <details className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                没有录屏？也可以直接粘贴面试文字记录 / 语音转写稿（可选）
              </summary>
              <textarea
                rows={4}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="可直接粘贴会议字幕或自己回忆的问答对话，AI 同样可以帮你整理面经与逐题诊断..."
                className="mt-3 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </details>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                正在上传并启动 AI 复盘...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                生成面经与 AI 深度复盘
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
