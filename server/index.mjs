import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { extractText } from 'unpdf';

const execFileAsync = promisify(execFile);
import {
  UPLOADS_DIR,
  ensureDirs,
  loadReviews,
  saveReviews,
  getReviewById,
  upsertReview,
  updateReviewFields,
  deleteReviewById,
  loadSettings,
  saveSettings,
  sanitizeSettingsForClient,
  loadProfile,
  saveProfile,
  loadQuestionClusters,
  saveQuestionClusters,
  loadProjectUpgrades,
  saveProjectUpgrades,
} from './storage.mjs';
import {
  analyzeInterview,
  generateMarkdownReport,
  summarizeProjectWithAI,
  clusterQuestionsWithAI,
  analyzeProjectUpgradesWithAI,
} from './analyzer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

// Load .env file if present (zero external dependencies)
const envPath = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

await ensureDirs();

// Recover any stale "analyzing" jobs left over from a previous server restart
const existingReviews = await loadReviews();
for (const item of existingReviews) {
  if (item.status === 'analyzing') {
    await updateReviewFields(item.id, () => ({
      status: 'failed',
      progressMessage: '上次分析因服务重启中断',
      errorMessage: '服务重启中断了上次分析，请点击「重试分析」继续。',
      updatedAt: new Date().toISOString(),
    }));
  }
}

const app = express();
app.use(express.json({ limit: '50mb' }));

// Configure multer for screen recordings & audio files (up to 500MB)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '') || guessExt(file.mimetype);
    cb(null, `${Date.now()}-${crypto.randomUUID().slice(0, 8)}${ext}`);
  },
});

function guessExt(mime) {
  if (!mime) return '.webm';
  if (mime.includes('mp4')) return '.mp4';
  if (mime.includes('quicktime')) return '.mov';
  if (mime.includes('mpeg') || mime.includes('mp3')) return '.mp3';
  if (mime.includes('wav')) return '.wav';
  if (mime.includes('m4a') || mime.includes('aac')) return '.m4a';
  if (mime.includes('ogg')) return '.ogg';
  return '.webm';
}

const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 }, // 2GB max for long 1080p screen recordings
});

const resumeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 }, // 20MB max for PDF/MD/TXT resume
});

const backupArchiveUpload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: 10 * 1024 * 1024 * 1024 }, // 10GB max for full backup .tar with videos
});

// Serve uploaded media with range support for video seeking
app.use('/uploads', express.static(UPLOADS_DIR));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/settings', async (_req, res) => {
  const settings = await loadSettings();
  res.json(sanitizeSettingsForClient(settings));
});

app.put('/api/settings', async (req, res) => {
  try {
    const updated = await saveSettings(req.body || {});
    res.json(sanitizeSettingsForClient(updated));
  } catch (err) {
    res.status(400).json({ error: err.message || '保存设置失败' });
  }
});

app.get('/api/profile', async (_req, res) => {
  const profile = await loadProfile();
  res.json(profile);
});

app.put('/api/profile', async (req, res) => {
  try {
    const updated = await saveProfile(req.body || {});
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message || '保存简历与项目库失败' });
  }
});

app.get('/api/backup/export', async (req, res) => {
  try {
    const includeSettings = req.query.includeSettings === '1';
    const [reviews, profile, settings] = await Promise.all([
      loadReviews(),
      loadProfile(),
      includeSettings ? loadSettings() : Promise.resolve(null),
    ]);
    const payload = {
      version: 1,
      app: 'interview-review',
      exportedAt: new Date().toISOString(),
      reviews,
      profile,
      ...(includeSettings && settings ? { settings } : {}),
    };
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="interview-review-backup-${dateStr}.json"`
    );
    res.send(JSON.stringify(payload, null, 2));
  } catch (err) {
    res.status(500).json({ error: err.message || '导出备份失败' });
  }
});

async function applyBackupData(data, mode = 'merge') {
  let importedReviewsCount = 0;
  if (Array.isArray(data.reviews)) {
    if (mode === 'replace') {
      await saveReviews(data.reviews);
      importedReviewsCount = data.reviews.length;
    } else {
      const current = await loadReviews();
      const byId = new Map(current.map((r) => [r.id, r]));
      for (const item of data.reviews) {
        if (item && item.id) {
          byId.set(item.id, item);
          importedReviewsCount += 1;
        }
      }
      const merged = Array.from(byId.values()).sort((a, b) =>
        String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
      );
      await saveReviews(merged);
    }
  }

  let importedProfile = false;
  if (data.profile && typeof data.profile === 'object') {
    if (mode === 'replace') {
      await saveProfile({
        resumeFileName: data.profile.resumeFileName || '',
        resumeText: data.profile.resumeText || '',
        projects: Array.isArray(data.profile.projects) ? data.profile.projects : [],
      });
    } else {
      const currProfile = await loadProfile();
      const existingProjIds = new Set(currProfile.projects.map((p) => p.id));
      const incomingProjects = Array.isArray(data.profile.projects) ? data.profile.projects : [];
      const mergedProjects = [
        ...currProfile.projects,
        ...incomingProjects.filter((p) => p && !existingProjIds.has(p.id)),
      ];
      await saveProfile({
        resumeFileName: currProfile.resumeFileName || data.profile.resumeFileName || '',
        resumeText: currProfile.resumeText || data.profile.resumeText || '',
        projects: mergedProjects,
      });
    }
    importedProfile = true;
  }

  let importedSettings = false;
  if (data.settings && typeof data.settings === 'object') {
    await saveSettings(data.settings);
    importedSettings = true;
  }

  return { importedReviewsCount, importedProfile, importedSettings };
}

app.get('/api/backup/export-full', async (req, res) => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'interview-export-'));
  try {
    const includeSettings = req.query.includeSettings === '1';
    const [reviews, profile, settings] = await Promise.all([
      loadReviews(),
      loadProfile(),
      includeSettings ? loadSettings() : Promise.resolve(null),
    ]);
    const payload = {
      version: 1,
      app: 'interview-review',
      exportedAt: new Date().toISOString(),
      reviews,
      profile,
      ...(includeSettings && settings ? { settings } : {}),
    };
    await fsp.writeFile(path.join(tmpDir, 'backup.json'), JSON.stringify(payload, null, 2), 'utf-8');

    // Collect existing uploaded media files referenced by reviews (or all files in UPLOADS_DIR)
    const uploadEntries = (await fsp.readdir(UPLOADS_DIR).catch(() => [])).filter(
      (f) => f && f !== '.gitkeep' && !f.startsWith('.')
    );

    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/x-tar');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="interview-review-full-backup-${dateStr}.tar"`
    );

    const tarArgs = ['-cf', '-', '-C', tmpDir, 'backup.json'];
    if (uploadEntries.length > 0) {
      tarArgs.push('-C', path.dirname(UPLOADS_DIR), 'uploads');
    }

    const tarProc = spawn('tar', tarArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
    tarProc.stdout.pipe(res);

    let errOut = '';
    tarProc.stderr.on('data', (chunk) => {
      errOut += chunk.toString();
    });

    const cleanup = () => {
      fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    };
    tarProc.on('close', (code) => {
      cleanup();
      if (code !== 0 && !res.headersSent) {
        res.status(500).json({ error: `打包失败：${errOut.slice(0, 200)}` });
      }
    });
    tarProc.on('error', (err) => {
      cleanup();
      if (!res.headersSent) {
        res.status(500).json({ error: `打包失败：${err.message}` });
      }
    });
    req.on('close', () => {
      if (!tarProc.killed) tarProc.kill();
      cleanup();
    });
  } catch (err) {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || '导出完整备份失败' });
    }
  }
});

app.post('/api/backup/import-full', backupArchiveUpload.single('archive'), async (req, res) => {
  const archivePath = req.file?.path;
  const extractDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'interview-import-'));
  try {
    if (!archivePath) {
      return res.status(400).json({ error: '请选择 .tar 完整备份文件' });
    }
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    await execFileAsync('tar', ['-xf', archivePath, '-C', extractDir]);

    const backupJsonPath = path.join(extractDir, 'backup.json');
    const raw = await fsp.readFile(backupJsonPath, 'utf-8');
    const data = JSON.parse(raw);

    // Copy extracted uploads safely into UPLOADS_DIR
    let importedMediaCount = 0;
    const extractedUploads = path.join(extractDir, 'uploads');
    if (fs.existsSync(extractedUploads)) {
      const files = await fsp.readdir(extractedUploads);
      for (const f of files) {
        const safeName = path.basename(f);
        if (!safeName || safeName === '.gitkeep' || safeName.startsWith('.')) continue;
        const src = path.join(extractedUploads, safeName);
        const st = await fsp.stat(src).catch(() => null);
        if (!st || !st.isFile()) continue;
        const dest = path.join(UPLOADS_DIR, safeName);
        await fsp.copyFile(src, dest);
        importedMediaCount += 1;
      }
    }

    const result = await applyBackupData(data, mode);
    res.json({ ok: true, ...result, importedMediaCount });
  } catch (err) {
    res.status(500).json({ error: `导入完整备份失败：${err.message || '未知错误'}` });
  } finally {
    if (archivePath) await fsp.unlink(archivePath).catch(() => {});
    await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
  }
});

app.post('/api/backup/import', async (req, res) => {
  try {
    const { data, mode = 'merge' } = req.body || {};
    if (!data || typeof data !== 'object') {
      return res.status(400).json({ error: '无效的备份文件格式' });
    }
    const result = await applyBackupData(data, mode);
    res.json({ ok: true, ...result, importedMediaCount: 0 });
  } catch (err) {
    res.status(500).json({ error: `导入备份失败：${err.message || '未知错误'}` });
  }
});

app.post('/api/profile/resume', resumeUpload.single('resume'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: '请选择简历文件（支持 PDF / MD / TXT）' });
    const fileName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const lower = fileName.toLowerCase();
    let text = '';

    if (lower.endsWith('.pdf') || req.file.mimetype === 'application/pdf') {
      const result = await extractText(new Uint8Array(req.file.buffer), { mergePages: true });
      text = Array.isArray(result.text) ? result.text.join('\n') : String(result.text || '');
    } else {
      text = req.file.buffer.toString('utf-8');
    }

    text = text.trim();
    if (!text) {
      return res.status(400).json({
        error: '未能从该文件提取到文字（如果是纯图片扫描版 PDF，请直接复制简历文字粘贴到文本框）。',
      });
    }

    await saveProfile({ resumeFileName: fileName, resumeText: text });
    res.json({ fileName, text });
  } catch (err) {
    res.status(500).json({ error: `解析简历失败：${err.message || '未知错误'}` });
  }
});

app.post('/api/profile/fetch-link', async (req, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      return res.status(400).json({ error: '请输入以 http:// 或 https:// 开头的有效项目链接' });
    }

    // Special smart handling for GitHub repo links -> fetch directory tree + README + key docs/source files
    const ghMatch = rawUrl.match(/^https?:\/\/github\.com\/([^/]+)\/([^/?#]+)(?:\/|$)/i);
    if (ghMatch) {
      const owner = ghMatch[1];
      const repo = ghMatch[2].replace(/\.git$/i, '');
      const ghHeaders = { 'User-Agent': 'InterviewReviewBot/1.0', Accept: 'application/vnd.github+json' };

      // 1. Discover default branch & full file tree
      let defaultBranch = 'main';
      let treeItems = [];
      const repoMeta = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(12_000),
      }).catch(() => null);
      if (repoMeta && repoMeta.ok) {
        const metaJson = await repoMeta.json();
        if (metaJson.default_branch) defaultBranch = metaJson.default_branch;
      }

      const treeRes = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`,
        { headers: ghHeaders, signal: AbortSignal.timeout(15_000) }
      ).catch(() => null);
      if (treeRes && treeRes.ok) {
        const treeJson = await treeRes.json();
        if (Array.isArray(treeJson.tree)) {
          treeItems = treeJson.tree.filter((item) => item.type === 'blob' && item.path);
        }
      }

      if (treeItems.length > 0) {
        const ignoredDirs = /(^|\/)(node_modules|\.git|dist|build|\.next|__pycache__|\.venv|venv|target|vendor|coverage|\.idea|\.vscode)\//i;
        const ignoredFiles = /(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|cargo\.lock|go\.sum|\.min\.(js|css))$/i;
        const textExts = /\.(md|markdown|txt|ts|tsx|js|jsx|mjs|py|go|java|kt|rs|c|cpp|h|hpp|yaml|yml|json|toml|sql|proto|sh|vue)$/i;

        const cleanFiles = treeItems.filter(
          (f) => !ignoredDirs.test(f.path) && !ignoredFiles.test(f.path)
        );
        const treeText = cleanFiles.map((f) => `- ${f.path}`).join('\n');

        // Prioritize README, docs, manifests, then key source files (up to 25 files)
        const scoreFile = (p) => {
          const lower = p.toLowerCase();
          if (lower === 'readme.md' || lower === 'readme') return 0;
          if (/\.md$/i.test(lower)) return 1;
          if (/^(package\.json|pyproject\.toml|go\.mod|cargo\.toml|pom\.xml|requirements\.txt|dockerfile)$/i.test(lower)) return 2;
          if (/^(src|app|server|core|pkg|cmd|agent|internal|lib)\//i.test(lower)) return 3;
          return 4;
        };

        const readable = cleanFiles
          .filter((f) => textExts.test(f.path) && (f.size || 0) < 300_000)
          .sort((a, b) => scoreFile(a.path) - scoreFile(b.path) || a.path.localeCompare(b.path))
          .slice(0, 25);

        const sections = [
          `【GitHub 仓库：${owner}/${repo}（分支：${defaultBranch}，共 ${cleanFiles.length} 个文件）】`,
          treeText,
          '',
          `【自动拉取的 README、文档与核心源码（${readable.length} 个文件）】`,
        ];

        // Fetch raw files in parallel batches of 5
        for (let i = 0; i < readable.length; i += 5) {
          const batch = readable.slice(i, i + 5);
          const fetched = await Promise.all(
            batch.map(async (f) => {
              const rawFileUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(defaultBranch)}/${f.path}`;
              const r = await fetch(rawFileUrl, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
              if (!r || !r.ok) return null;
              const txt = (await r.text()).trim();
              return txt ? `\n===== 文件: ${f.path} =====\n${txt}` : null;
            })
          );
          for (const block of fetched) {
            if (block) sections.push(block);
          }
        }

        return res.json({
          source: `GitHub 仓库 ${owner}/${repo}（目录树 + ${readable.length} 个核心文件）`,
          content: sections.join('\n'),
        });
      }

      // Fallback to raw README.md if GitHub Tree API is rate-limited
      const candidates = [
        `https://raw.githubusercontent.com/${owner}/${repo}/main/README.md`,
        `https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`,
        `https://raw.githubusercontent.com/${owner}/${repo}/main/readme.md`,
        `https://raw.githubusercontent.com/${owner}/${repo}/master/readme.md`,
      ];
      for (const candidate of candidates) {
        const r = await fetch(candidate, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
        if (r && r.ok) {
          const md = (await r.text()).trim();
          if (md) {
            return res.json({
              source: `GitHub README (${owner}/${repo})`,
              content: md,
            });
          }
        }
      }
    }

    // Generic webpage text extraction
    const resp = await fetch(rawUrl, {
      signal: AbortSignal.timeout(15_000),
      headers: { 'User-Agent': 'InterviewReviewBot/1.0' },
    });
    if (!resp.ok) {
      return res.status(400).json({ error: `抓取链接失败 (HTTP ${resp.status})，请确认链接可公开访问。` });
    }
    const html = await resp.text();
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleaned) {
      return res.status(400).json({ error: '未能从该页面提取到有效文本内容。' });
    }
    res.json({ source: rawUrl, content: cleaned });
  } catch (err) {
    res.status(500).json({ error: `抓取项目链接失败：${err.message || '网络超时'}` });
  }
});

app.post('/api/profile/summarize-project', async (req, res) => {
  try {
    const { project } = req.body || {};
    if (!project || typeof project !== 'object') {
      return res.status(400).json({ error: '缺少项目数据' });
    }
    const settings = await loadSettings();
    const distilled = await summarizeProjectWithAI(project, settings);
    res.json(distilled);
  } catch (err) {
    res.status(500).json({ error: err.message || 'AI 提炼项目失败' });
  }
});

app.get('/api/question-bank/clusters', async (_req, res) => {
  const saved = await loadQuestionClusters();
  res.json(saved);
});

app.post('/api/question-bank/clusters', async (_req, res) => {
  try {
    const [reviews, profile, settings] = await Promise.all([
      loadReviews(),
      loadProfile(),
      loadSettings(),
    ]);
    const result = await clusterQuestionsWithAI(reviews, profile, settings);
    await saveQuestionClusters(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'AI 合并高频考题失败' });
  }
});

app.get('/api/question-bank/project-upgrades', async (_req, res) => {
  const saved = await loadProjectUpgrades();
  res.json(saved);
});

app.post('/api/question-bank/project-upgrades', async (_req, res) => {
  try {
    const [reviews, profile, settings] = await Promise.all([
      loadReviews(),
      loadProfile(),
      loadSettings(),
    ]);
    const result = await analyzeProjectUpgradesWithAI(reviews, profile, settings);
    await saveProjectUpgrades(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'AI 分析项目升级建议失败' });
  }
});

app.get('/api/reviews', async (_req, res) => {
  const reviews = await loadReviews();
  res.json(reviews);
});

app.get('/api/reviews/:id', async (req, res) => {
  const review = await getReviewById(req.params.id);
  if (!review) return res.status(404).json({ error: '未找到该复盘记录' });
  res.json(review);
});

// Bounded concurrency queue so batch-uploading 10+ videos never overwhelms ffmpeg or LLM relays
const MAX_CONCURRENT_JOBS = 2;
const activeJobs = new Set();
const pendingQueue = [];

async function enqueueAnalysisJob(reviewId) {
  if (activeJobs.has(reviewId) || pendingQueue.includes(reviewId)) return;
  pendingQueue.push(reviewId);
  const queuePos = pendingQueue.length;
  if (activeJobs.size >= MAX_CONCURRENT_JOBS) {
    await updateReviewFields(reviewId, () => ({
      status: 'analyzing',
      progressMessage: `排队等待中（同时最多处理 ${MAX_CONCURRENT_JOBS} 场，当前排第 ${queuePos} 位）...`,
      errorMessage: '',
    }));
  }
  drainAnalysisQueue();
}

function drainAnalysisQueue() {
  while (activeJobs.size < MAX_CONCURRENT_JOBS && pendingQueue.length > 0) {
    const nextId = pendingQueue.shift();
    if (!nextId || activeJobs.has(nextId)) continue;
    activeJobs.add(nextId);
    runAnalysisJob(nextId)
      .catch((err) => console.error('Analysis job error:', err))
      .finally(() => {
        activeJobs.delete(nextId);
        drainAnalysisQueue();
      });
  }
}

async function runAnalysisJob(reviewId) {
  const review = await getReviewById(reviewId);
  if (!review) return;
  const [settings, profile] = await Promise.all([loadSettings(), loadProfile()]);

  const updateProgress = async (msg) => {
    await updateReviewFields(reviewId, () => ({
      status: 'analyzing',
      progressMessage: msg,
      errorMessage: '',
      providerUsed: settings.provider,
    }));
  };

  const saveTranscript = async (transcriptText) => {
    await updateReviewFields(reviewId, () => ({
      transcript: transcriptText,
      updatedAt: new Date().toISOString(),
    }));
  };

  try {
    await updateProgress('已提交分析任务，正在准备模型...');
    const analysis = await analyzeInterview(
      review,
      settings,
      (msg) => {
        updateProgress(msg).catch(() => {});
      },
      (text) => {
        saveTranscript(text).catch(() => {});
      },
      profile
    );

    await updateReviewFields(reviewId, (curr) => {
      const next = {
        ...curr,
        status: 'completed',
        progressMessage: '分析完成',
        errorMessage: '',
        providerUsed: settings.provider,
        analysis,
        updatedAt: new Date().toISOString(),
      };
      return {
        ...next,
        markdownReport: generateMarkdownReport(next),
      };
    });
  } catch (err) {
    await updateReviewFields(reviewId, () => ({
      status: 'failed',
      progressMessage: '分析失败',
      errorMessage: err.message || '未知错误',
      updatedAt: new Date().toISOString(),
    }));
  }
}

app.post('/api/reviews', upload.single('media'), async (req, res) => {
  try {
    const {
      company = '',
      role = '',
      round = '一面',
      interviewDate = new Date().toISOString().slice(0, 10),
      notes = '',
      transcript = '',
      durationSeconds = '0',
      sourceType = 'upload',
    } = req.body || {};

    if (!req.file && !transcript.trim()) {
      return res.status(400).json({ error: '请上传面试录屏/录音文件，或至少填写面试文字记录。' });
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const settings = await loadSettings();

    const originalName = req.file
      ? Buffer.from(req.file.originalname, 'latin1').toString('utf8')
      : '';

    const review = {
      id,
      company: String(company).trim() || '未命名公司',
      role: String(role).trim() || '求职岗位',
      round: String(round).trim() || '一面',
      interviewDate: String(interviewDate).trim() || now.slice(0, 10),
      notes: String(notes).trim(),
      transcript: String(transcript).trim(),
      sourceType: sourceType === 'record' ? 'record' : 'upload',
      mediaFile: req.file ? req.file.filename : '',
      mediaUrl: req.file ? `/uploads/${req.file.filename}` : '',
      mediaOriginalName: originalName,
      mediaMimeType: req.file ? req.file.mimetype : '',
      mediaSize: req.file ? req.file.size : 0,
      durationSeconds: Number(durationSeconds) || 0,
      status: 'analyzing',
      progressMessage: '文件已保存，正在启动 AI 复盘分析...',
      errorMessage: '',
      providerUsed: settings.provider,
      analysis: null,
      markdownReport: '',
      createdAt: now,
      updatedAt: now,
    };

    await upsertReview(review);

    // Enqueue into bounded concurrency queue (max 2 simultaneous jobs)
    await enqueueAnalysisJob(id);

    const latest = (await getReviewById(id)) || review;
    res.status(201).json(latest);
  } catch (err) {
    res.status(500).json({ error: err.message || '创建复盘失败' });
  }
});

app.post('/api/reviews/retry-failed', async (_req, res) => {
  const reviews = await loadReviews();
  const failed = reviews.filter((r) => r.status === 'failed');
  for (const r of failed) {
    await updateReviewFields(r.id, () => ({
      status: 'analyzing',
      progressMessage: '已加入重试队列...',
      errorMessage: '',
      updatedAt: new Date().toISOString(),
    }));
    await enqueueAnalysisJob(r.id);
  }
  res.json({ ok: true, count: failed.length });
});

app.post('/api/reviews/:id/reanalyze', async (req, res) => {
  const review = await getReviewById(req.params.id);
  if (!review) return res.status(404).json({ error: '未找到该复盘记录' });

  await updateReviewFields(review.id, () => ({
    status: 'analyzing',
    progressMessage: '正在重新启动 AI 复盘分析...',
    errorMessage: '',
    updatedAt: new Date().toISOString(),
  }));

  await enqueueAnalysisJob(review.id);

  const latest = (await getReviewById(review.id)) || review;
  res.json(latest);
});

app.patch('/api/reviews/:id', async (req, res) => {
  const review = await getReviewById(req.params.id);
  if (!review) return res.status(404).json({ error: '未找到该复盘记录' });

  const { company, role, round, interviewDate, notes, actionPlan, qaList } = req.body || {};
  if (typeof company === 'string') review.company = company.trim() || review.company;
  if (typeof role === 'string') review.role = role.trim() || review.role;
  if (typeof round === 'string') review.round = round.trim() || review.round;
  if (typeof interviewDate === 'string') review.interviewDate = interviewDate;
  if (typeof notes === 'string') review.notes = notes;
  if (Array.isArray(actionPlan) && review.analysis) {
    review.analysis.actionPlan = actionPlan;
    review.markdownReport = generateMarkdownReport(review);
  }
  if (Array.isArray(qaList) && review.analysis) {
    review.analysis.qaList = qaList;
    review.markdownReport = generateMarkdownReport(review);
  }
  review.updatedAt = new Date().toISOString();
  await upsertReview(review);
  res.json(review);
});

app.delete('/api/reviews/:id', async (req, res) => {
  const deleted = await deleteReviewById(req.params.id);
  if (!deleted) return res.status(404).json({ error: '未找到该复盘记录' });
  res.json({ ok: true, id: deleted.id });
});

// Serve frontend static build in production
const distDir = path.join(ROOT_DIR, 'dist');
if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 3001;
app.listen(PORT, () => {
  console.log(`面复盘 API 服务已启动: http://localhost:${PORT}`);
});
