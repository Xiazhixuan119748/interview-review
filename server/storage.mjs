import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, 'data');
export const UPLOADS_DIR = path.join(__dirname, 'uploads');
const REVIEWS_FILE = path.join(DATA_DIR, 'reviews.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
const PROFILE_FILE = path.join(DATA_DIR, 'profile.json');
const CLUSTERS_FILE = path.join(DATA_DIR, 'question_clusters.json');
const UPGRADES_FILE = path.join(DATA_DIR, 'project_upgrades.json');

// Serialize all mutations to reviews.json to prevent concurrent write/rename races
let reviewsWriteChain = Promise.resolve();
function withReviewsLock(fn) {
  const next = reviewsWriteChain.then(fn, fn);
  reviewsWriteChain = next.catch(() => {});
  return next;
}

export async function ensureDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(UPLOADS_DIR, { recursive: true });
}

export async function loadReviews() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(REVIEWS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveReviews(reviews) {
  await ensureDirs();
  const tmp = `${REVIEWS_FILE}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(reviews, null, 2), 'utf-8');
  await fs.rename(tmp, REVIEWS_FILE);
}

export async function getReviewById(id) {
  const reviews = await loadReviews();
  return reviews.find((r) => r.id === id) || null;
}

export async function upsertReview(review) {
  return withReviewsLock(async () => {
    const reviews = await loadReviews();
    const idx = reviews.findIndex((r) => r.id === review.id);
    if (idx >= 0) {
      reviews[idx] = review;
    } else {
      reviews.unshift(review);
    }
    await saveReviews(reviews);
    return review;
  });
}

export async function updateReviewFields(id, updater) {
  return withReviewsLock(async () => {
    const reviews = await loadReviews();
    const idx = reviews.findIndex((r) => r.id === id);
    if (idx < 0) return null;
    const next = { ...reviews[idx], ...updater(reviews[idx]) };
    reviews[idx] = next;
    await saveReviews(reviews);
    return next;
  });
}

export async function deleteReviewById(id) {
  return withReviewsLock(async () => {
    const reviews = await loadReviews();
    const target = reviews.find((r) => r.id === id);
    if (!target) return null;
    const remaining = reviews.filter((r) => r.id !== id);
    await saveReviews(remaining);
    if (target.mediaFile) {
      const mediaPath = path.join(UPLOADS_DIR, target.mediaFile);
      await fs.unlink(mediaPath).catch(() => {});
    }
    return target;
  });
}

export async function loadSettings() {
  await ensureDirs();
  const defaults = {
    provider: process.env.GEMINI_API_KEY
      ? 'gemini'
      : process.env.OPENAI_API_KEY
        ? 'openai'
        : 'demo',
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-6.2-sol',
    openaiTranscribeModel: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-transcribe',
    bailianApiKey: process.env.DASHSCOPE_API_KEY || '',
    bailianBaseUrl:
      process.env.DASHSCOPE_BASE_URL || 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    bailianAsrModel: process.env.DASHSCOPE_ASR_MODEL || 'qwen3-asr-flash',
  };
  try {
    const raw = await fs.readFile(SETTINGS_FILE, 'utf-8');
    const saved = JSON.parse(raw);
    return { ...defaults, ...saved };
  } catch {
    return defaults;
  }
}

export async function saveSettings(patch) {
  const current = await loadSettings();
  const next = { ...current };
  if (typeof patch.provider === 'string' && ['demo', 'gemini', 'openai'].includes(patch.provider)) {
    next.provider = patch.provider;
  }
  if (typeof patch.geminiApiKey === 'string' && !patch.geminiApiKey.includes('••••')) {
    next.geminiApiKey = patch.geminiApiKey.trim();
  }
  if (typeof patch.geminiModel === 'string' && patch.geminiModel.trim()) {
    next.geminiModel = patch.geminiModel.trim();
  }
  if (typeof patch.openaiApiKey === 'string' && !patch.openaiApiKey.includes('••••')) {
    next.openaiApiKey = patch.openaiApiKey.trim();
  }
  if (typeof patch.openaiBaseUrl === 'string' && patch.openaiBaseUrl.trim()) {
    next.openaiBaseUrl = patch.openaiBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof patch.openaiModel === 'string' && patch.openaiModel.trim()) {
    next.openaiModel = patch.openaiModel.trim();
  }
  if (typeof patch.openaiTranscribeModel === 'string' && patch.openaiTranscribeModel.trim()) {
    next.openaiTranscribeModel = patch.openaiTranscribeModel.trim();
  }
  if (typeof patch.bailianApiKey === 'string' && !patch.bailianApiKey.includes('••••')) {
    next.bailianApiKey = patch.bailianApiKey.trim();
  }
  if (typeof patch.bailianBaseUrl === 'string' && patch.bailianBaseUrl.trim()) {
    next.bailianBaseUrl = patch.bailianBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof patch.bailianAsrModel === 'string' && patch.bailianAsrModel.trim()) {
    next.bailianAsrModel = patch.bailianAsrModel.trim();
  }
  await ensureDirs();
  await fs.writeFile(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

export function sanitizeSettingsForClient(settings) {
  const mask = (key) => {
    if (!key) return '';
    if (key.length <= 8) return '••••••••';
    return `${key.slice(0, 4)}••••${key.slice(-4)}`;
  };
  return {
    provider: settings.provider,
    geminiApiKeyMasked: mask(settings.geminiApiKey),
    hasGeminiKey: Boolean(settings.geminiApiKey),
    geminiModel: settings.geminiModel,
    openaiApiKeyMasked: mask(settings.openaiApiKey),
    hasOpenaiKey: Boolean(settings.openaiApiKey),
    openaiBaseUrl: settings.openaiBaseUrl,
    openaiModel: settings.openaiModel,
    openaiTranscribeModel: settings.openaiTranscribeModel,
    bailianApiKeyMasked: mask(settings.bailianApiKey),
    hasBailianKey: Boolean(settings.bailianApiKey),
    bailianBaseUrl: settings.bailianBaseUrl,
    bailianAsrModel: settings.bailianAsrModel,
  };
}

export async function loadProfile() {
  await ensureDirs();
  const defaults = {
    resumeFileName: '',
    resumeText: '',
    projects: [],
    updatedAt: '',
  };
  try {
    const raw = await fs.readFile(PROFILE_FILE, 'utf-8');
    const saved = JSON.parse(raw);
    return {
      ...defaults,
      ...saved,
      projects: Array.isArray(saved.projects) ? saved.projects : [],
    };
  } catch {
    return defaults;
  }
}

export async function saveProfile(patch) {
  const current = await loadProfile();
  const next = {
    resumeFileName:
      typeof patch.resumeFileName === 'string' ? patch.resumeFileName : current.resumeFileName,
    resumeText: typeof patch.resumeText === 'string' ? patch.resumeText : current.resumeText,
    projects: Array.isArray(patch.projects)
      ? patch.projects.map((p, idx) => ({
          id: String(p.id || `proj-${Date.now()}-${idx}`),
          name: String(p.name || '').trim(),
          url: String(p.url || '').trim(),
          summary: String(p.summary || '').trim(),
          highlights: String(p.highlights || '').trim(),
          fetchedContent: String(p.fetchedContent || '').trim(),
        }))
      : current.projects,
    updatedAt: new Date().toISOString(),
  };
  await ensureDirs();
  const tmp = `${PROFILE_FILE}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(next, null, 2), 'utf-8');
  await fs.rename(tmp, PROFILE_FILE);
  return next;
}

export async function loadQuestionClusters() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(CLUSTERS_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveQuestionClusters(data) {
  await ensureDirs();
  const tmp = `${CLUSTERS_FILE}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, CLUSTERS_FILE);
  return data;
}

export async function loadProjectUpgrades() {
  await ensureDirs();
  try {
    const raw = await fs.readFile(UPGRADES_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function saveProjectUpgrades(data) {
  await ensureDirs();
  const tmp = `${UPGRADES_FILE}.${crypto.randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf-8');
  await fs.rename(tmp, UPGRADES_FILE);
  return data;
}
