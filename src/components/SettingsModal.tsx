import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Sparkles, X } from 'lucide-react';
import type { AppSettings } from '../types';
import { saveSettings } from '../api';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings | null;
  onClose: () => void;
  onSaved: (next: AppSettings) => void;
}

export default function SettingsModal({ open, settings, onClose, onSaved }: SettingsModalProps) {
  const [provider, setProvider] = useState<'demo' | 'gemini' | 'openai'>('demo');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState('https://api.openai.com/v1');
  const [openaiModel, setOpenaiModel] = useState('gpt-6.2-sol');
  const [openaiTranscribeModel, setOpenaiTranscribeModel] = useState('gpt-transcribe');
  const [bailianApiKey, setBailianApiKey] = useState('');
  const [bailianBaseUrl, setBailianBaseUrl] = useState(
    'https://dashscope.aliyuncs.com/compatible-mode/v1'
  );
  const [bailianAsrModel, setBailianAsrModel] = useState('qwen3-asr-flash');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (settings && open) {
      setProvider(settings.provider);
      setGeminiApiKey('');
      setGeminiModel(settings.geminiModel || 'gemini-2.5-flash');
      setOpenaiApiKey('');
      setOpenaiBaseUrl(settings.openaiBaseUrl || 'https://api.openai.com/v1');
      setOpenaiModel(settings.openaiModel || 'gpt-6.2-sol');
      setOpenaiTranscribeModel(settings.openaiTranscribeModel || 'gpt-transcribe');
      setBailianApiKey('');
      setBailianBaseUrl(
        settings.bailianBaseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1'
      );
      setBailianAsrModel(settings.bailianAsrModel || 'qwen3-asr-flash');
      setMsg('');
    }
  }, [settings, open]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg('');
    try {
      const updated = await saveSettings({
        provider,
        geminiApiKey: geminiApiKey.trim() || undefined,
        geminiModel,
        openaiApiKey: openaiApiKey.trim() || undefined,
        openaiBaseUrl,
        openaiModel,
        openaiTranscribeModel,
        bailianApiKey: bailianApiKey.trim() || undefined,
        bailianBaseUrl,
        bailianAsrModel,
      });
      onSaved(updated);
      setMsg('保存成功！');
      setTimeout(() => onClose(), 600);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">AI 复盘引擎设置</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-5 overflow-y-auto p-6">
          <div>
            <label className="mb-2 block text-sm font-semibold text-slate-700">选择分析引擎</label>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                {
                  id: 'gemini' as const,
                  title: 'Gemini 多模态',
                  desc: '推荐：直传录屏分析',
                },
                {
                  id: 'openai' as const,
                  title: 'OpenAI 多模态',
                  desc: 'GPT-6 + 画面/语音分析',
                },
                {
                  id: 'demo' as const,
                  title: '演示模式',
                  desc: '免 Key 立即体验',
                },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setProvider(opt.id)}
                  className={`rounded-xl border p-3 text-left transition ${
                    provider === opt.id
                      ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-500'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900">{opt.title}</div>
                  <div className="mt-0.5 text-xs text-slate-500">{opt.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {provider === 'gemini' && (
            <div className="space-y-3 rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-700">
                <Sparkles className="h-3.5 w-3.5" />
                支持 AI Studio Key（AIza 开头，支持大视频直传）及 Vertex AI Express Key（AQ. 开头，自动适配）。
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Gemini API Key {settings?.hasGeminiKey && `(已配置: ${settings.geminiApiKeyMasked})`}
                </label>
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder={settings?.hasGeminiKey ? '留空则保持当前 Key 不变' : 'AIza... 或 AQ....'}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">模型名称</label>
                <input
                  type="text"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {provider === 'openai' && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-700">
                <Sparkles className="h-3.5 w-3.5" />
                支持最新 GPT-6 / GPT-5 多模态模型，自动结合语音转写与录屏关键帧画面进行复盘（也兼容中转站 / DeepSeek）。
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  API Key {settings?.hasOpenaiKey && `(已配置: ${settings.openaiApiKeyMasked})`}
                </label>
                <input
                  type="password"
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                  placeholder={settings?.hasOpenaiKey ? '留空则保持当前 Key 不变' : 'sk-...'}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Base URL</label>
                <input
                  type="text"
                  value={openaiBaseUrl}
                  onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">对话 / 多模态模型</label>
                <input
                  type="text"
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5', 'gpt-4.1'].map(
                    (m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setOpenaiModel(m)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                          openaiModel === m
                            ? 'bg-indigo-600 text-white'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {m}
                      </button>
                    )
                  )}
                </div>
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">语音转写模型</label>
                <input
                  type="text"
                  value={openaiTranscribeModel}
                  onChange={(e) => setOpenaiTranscribeModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'bailian-asr', label: '阿里云百炼免费转写 (推荐)' },
                    { id: 'gemini-transcribe', label: '用 Gemini Key 转写' },
                    { id: 'gpt-transcribe', label: 'gpt-transcribe' },
                    { id: 'whisper-1', label: 'whisper-1' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setOpenaiTranscribeModel(m.id)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        openaiTranscribeModel === m.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                {openaiTranscribeModel === 'bailian-asr' && (
                  <div className="mt-2 space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3">
                    <div className="text-[11px] font-medium text-indigo-800">
                      独立接入阿里云百炼语音转写（自动把长视频切分为 4 分钟片段并带时间戳拼接，国内直连无需代理）：
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-slate-700">
                        百炼 API Key{' '}
                        {settings?.hasBailianKey && `(已配置: ${settings.bailianApiKeyMasked})`}
                      </label>
                      <input
                        type="password"
                        value={bailianApiKey}
                        onChange={(e) => setBailianApiKey(e.target.value)}
                        placeholder={
                          settings?.hasBailianKey ? '留空则保持当前 Key 不变' : 'sk-...'
                        }
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-700">
                          百炼转写模型
                        </label>
                        <input
                          type="text"
                          value={bailianAsrModel}
                          onChange={(e) => setBailianAsrModel(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-slate-700">
                          百炼 Base URL
                        </label>
                        <input
                          type="text"
                          value={bailianBaseUrl}
                          onChange={(e) => setBailianBaseUrl(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {['qwen3-asr-flash', 'qwen-omni-turbo', 'qwen-audio-turbo'].map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setBailianAsrModel(m)}
                          className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                            bailianAsrModel === m
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white text-slate-600 ring-1 ring-slate-200'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {openaiTranscribeModel === 'gemini-transcribe' && !settings?.hasGeminiKey && (
                  <p className="text-[11px] text-amber-700">
                    提示：请先点上方「Gemini 多模态」填一次你的 AQ. 或 AIza Key 并保存，再切回这里即可联动使用。
                  </p>
                )}
              </div>
            </div>
          )}

          {provider === 'demo' && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 text-xs leading-relaxed text-emerald-800">
              当前为<strong>演示模式</strong>：无需任何 API Key，即可体验在线录屏、上传录屏、时间戳回放联动、逐题诊断报告、行动清单打卡与 Markdown 面经导出。随时可切换为真实 API 并对历史录屏点击「重新分析」。
            </div>
          )}

          {msg && (
            <div className="flex items-center gap-1.5 text-sm font-medium text-emerald-600">
              <CheckCircle2 className="h-4 w-4" />
              {msg}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? '保存中...' : '保存设置'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
