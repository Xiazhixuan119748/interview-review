import { useEffect, useRef, useState } from 'react';
import {
  Circle,
  Download,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';

interface ScreenRecorderProps {
  onRecorded: (file: File, durationSeconds: number, previewUrl: string) => void;
  recordedPreviewUrl: string | null;
  onClear: () => void;
}

type RecordState = 'idle' | 'recording' | 'paused' | 'done';

function formatTime(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ScreenRecorder({
  onRecorded,
  recordedPreviewUrl,
  onClear,
}: ScreenRecorderProps) {
  const [state, setState] = useState<RecordState>(recordedPreviewUrl ? 'done' : 'idle');
  const [includeMic, setIncludeMic] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [hasSystemAudio, setHasSystemAudio] = useState(false);
  const [hasMicAudio, setHasMicAudio] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamsRef = useRef<MediaStream[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  useEffect(() => {
    return () => {
      cleanupStreams();
    };
  }, []);

  function cleanupStreams() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamsRef.current.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    streamsRef.current = [];
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }

  async function startRecording() {
    setError('');
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsed(0);

    try {
      if (!navigator.mediaDevices?.getDisplayMedia) {
        throw new Error('当前浏览器不支持在线录屏，请使用最新版 Chrome 或 Edge 浏览器。');
      }

      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 24, max: 30 },
        },
        audio: true,
      });
      streamsRef.current.push(displayStream);

      const sysAudioTracks = displayStream.getAudioTracks();
      setHasSystemAudio(sysAudioTracks.length > 0);

      let micStream: MediaStream | null = null;
      if (includeMic) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
            },
          });
          streamsRef.current.push(micStream);
          setHasMicAudio(micStream.getAudioTracks().length > 0);
        } catch {
          setHasMicAudio(false);
          setError('未获取到麦克风权限，本次将仅录制屏幕内容（可在浏览器地址栏开启麦克风权限）。');
        }
      } else {
        setHasMicAudio(false);
      }

      // Mix system audio and microphone audio via Web Audio API
      const videoTrack = displayStream.getVideoTracks()[0];
      const tracks: MediaStreamTrack[] = [videoTrack];

      const hasSys = sysAudioTracks.length > 0;
      const hasMic = Boolean(micStream && micStream.getAudioTracks().length > 0);

      if (hasSys && hasMic && micStream) {
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const dest = audioCtx.createMediaStreamDestination();
        audioCtx.createMediaStreamSource(new MediaStream(sysAudioTracks)).connect(dest);
        audioCtx.createMediaStreamSource(micStream).connect(dest);
        dest.stream.getAudioTracks().forEach((t) => tracks.push(t));
      } else if (hasSys) {
        sysAudioTracks.forEach((t) => tracks.push(t));
      } else if (hasMic && micStream) {
        micStream.getAudioTracks().forEach((t) => tracks.push(t));
      }

      const combinedStream = new MediaStream(tracks);

      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = displayStream;
        liveVideoRef.current.play().catch(() => {});
      }

      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
      ];
      const supportedMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

      const recorder = new MediaRecorder(
        combinedStream,
        supportedMime ? { mimeType: supportedMime } : undefined
      );
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const file = new File([blob], `interview-${timestamp}.webm`, { type: mime });
        const previewUrl = URL.createObjectURL(blob);
        cleanupStreams();
        setState('done');
        onRecorded(file, elapsedRef.current, previewUrl);
      };

      // Stop cleanly if user clicks browser's native "Stop sharing" button
      videoTrack.onended = () => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      };

      recorder.start(1000);
      setState('recording');

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
      }, 1000);
    } catch (err) {
      cleanupStreams();
      setState('idle');
      if (err instanceof Error && err.name !== 'NotAllowedError') {
        setError(err.message);
      } else if (err instanceof Error && err.name === 'NotAllowedError') {
        setError('已取消屏幕共享授权。');
      }
    }
  }

  function togglePause() {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setState('paused');
    } else if (rec.state === 'paused') {
      rec.resume();
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsed(elapsedRef.current);
      }, 1000);
      setState('recording');
    }
  }

  function stopRecording() {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  }

  function resetRecording() {
    cleanupStreams();
    setState('idle');
    setElapsed(0);
    elapsedRef.current = 0;
    onClear();
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5">
      {state === 'idle' && (
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
            <Monitor className="h-7 w-7" />
          </div>
          <h3 className="text-base font-semibold text-slate-900">浏览器在线面试录屏</h3>
          <p className="mt-1.5 max-w-md text-sm text-slate-500">
            无需安装额外录屏软件，直接录制面试窗口/屏幕画面，同时混合录制面试官声音与你的麦克风。
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => setIncludeMic((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
                includeMic
                  ? 'border-indigo-200 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              {includeMic ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
              {includeMic ? '已开启麦克风录音' : '已关闭麦克风'}
            </button>

            <button
              type="button"
              onClick={startRecording}
              className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700"
            >
              <Circle className="h-3.5 w-3.5 fill-current" />
              开始在线录屏
            </button>
          </div>

          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            小贴士：弹窗选择面试所在的「标签页」或「整个屏幕」时，记得勾选底部的
            <strong>「同时共享音频」</strong>，即可清晰录下面试官的提问！
          </p>
        </div>
      )}

      {(state === 'recording' || state === 'paused') && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`h-3 w-3 rounded-full ${
                  state === 'recording' ? 'animate-pulse bg-rose-500' : 'bg-amber-400'
                }`}
              />
              <span className="font-mono text-lg font-bold text-slate-900">
                {formatTime(elapsed)}
              </span>
              <span className="rounded-full bg-slate-200/80 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {state === 'recording' ? '正在录制面试' : '已暂停'}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                  hasSystemAudio ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <Volume2 className="h-3.5 w-3.5" />
                {hasSystemAudio ? '系统音频已接入' : '未共享系统音频'}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                  hasMicAudio ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
                }`}
              >
                <Mic className="h-3.5 w-3.5" />
                {hasMicAudio ? '麦克风已接入' : '无麦克风'}
              </span>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-black">
            <video
              ref={liveVideoRef}
              muted
              playsInline
              className="max-h-64 w-full object-contain"
            />
          </div>

          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={togglePause}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              {state === 'recording' ? (
                <>
                  <Pause className="h-4 w-4" />
                  暂停录制
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" />
                  继续录制
                </>
              )}
            </button>

            <button
              type="button"
              onClick={stopRecording}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              <Square className="h-4 w-4 fill-current" />
              结束录制并生成预览
            </button>
          </div>
        </div>
      )}

      {state === 'done' && recordedPreviewUrl && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-emerald-700">
              录制完成（时长 {formatTime(elapsed)}）— 可直接点击下方「开始 AI 复盘」
            </div>
            <div className="flex items-center gap-2">
              <a
                href={recordedPreviewUrl}
                download={`interview-recording-${Date.now()}.webm`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                备份到本地
              </a>
              <button
                type="button"
                onClick={resetRecording}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                重新录制
              </button>
            </div>
          </div>

          <video
            src={recordedPreviewUrl}
            controls
            className="max-h-72 w-full rounded-xl border border-slate-200 bg-black"
          />
        </div>
      )}

      {error && (
        <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p>
      )}
    </div>
  );
}
