import type {
  AppSettings,
  CandidateProfile,
  InterviewReview,
  ProjectItem,
  ProjectUpgradeReport,
  QuestionClusterReport,
} from './types';

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function fetchReviews(): Promise<InterviewReview[]> {
  const res = await fetch('/api/reviews');
  return handleResponse<InterviewReview[]>(res);
}

export async function fetchReview(id: string): Promise<InterviewReview> {
  const res = await fetch(`/api/reviews/${encodeURIComponent(id)}`);
  return handleResponse<InterviewReview>(res);
}

export async function createReview(formData: FormData): Promise<InterviewReview> {
  const res = await fetch('/api/reviews', {
    method: 'POST',
    body: formData,
  });
  return handleResponse<InterviewReview>(res);
}

export async function reanalyzeReview(id: string): Promise<InterviewReview> {
  const res = await fetch(`/api/reviews/${encodeURIComponent(id)}/reanalyze`, {
    method: 'POST',
  });
  return handleResponse<InterviewReview>(res);
}

export async function retryAllFailedReviews(): Promise<{ ok: boolean; count: number }> {
  const res = await fetch('/api/reviews/retry-failed', {
    method: 'POST',
  });
  return handleResponse<{ ok: boolean; count: number }>(res);
}

export async function updateReview(
  id: string,
  patch: Partial<Pick<InterviewReview, 'company' | 'role' | 'round' | 'interviewDate' | 'notes'>> & {
    actionPlan?: NonNullable<InterviewReview['analysis']>['actionPlan'];
    qaList?: NonNullable<InterviewReview['analysis']>['qaList'];
  }
): Promise<InterviewReview> {
  const res = await fetch(`/api/reviews/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleResponse<InterviewReview>(res);
}

export async function deleteReview(id: string): Promise<void> {
  const res = await fetch(`/api/reviews/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await handleResponse(res);
}

export async function fetchSettings(): Promise<AppSettings> {
  const res = await fetch('/api/settings');
  return handleResponse<AppSettings>(res);
}

export async function saveSettings(patch: {
  provider?: 'demo' | 'gemini' | 'openai';
  geminiApiKey?: string;
  geminiModel?: string;
  openaiApiKey?: string;
  openaiBaseUrl?: string;
  openaiModel?: string;
  openaiTranscribeModel?: string;
  bailianApiKey?: string;
  bailianBaseUrl?: string;
  bailianAsrModel?: string;
}): Promise<AppSettings> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleResponse<AppSettings>(res);
}

export async function fetchProfile(): Promise<CandidateProfile> {
  const res = await fetch('/api/profile');
  return handleResponse<CandidateProfile>(res);
}

export async function saveProfile(
  patch: Partial<Pick<CandidateProfile, 'resumeFileName' | 'resumeText' | 'projects'>>
): Promise<CandidateProfile> {
  const res = await fetch('/api/profile', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return handleResponse<CandidateProfile>(res);
}

export async function uploadResumeFile(file: File): Promise<{ fileName: string; text: string }> {
  const formData = new FormData();
  formData.append('resume', file);
  const res = await fetch('/api/profile/resume', {
    method: 'POST',
    body: formData,
  });
  return handleResponse<{ fileName: string; text: string }>(res);
}

export async function fetchProjectLink(url: string): Promise<{ content: string; source: string }> {
  const res = await fetch('/api/profile/fetch-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return handleResponse<{ content: string; source: string }>(res);
}

export async function summarizeProjectWithAI(
  project: ProjectItem
): Promise<{ summary: string; highlights: string }> {
  const res = await fetch('/api/profile/summarize-project', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ project }),
  });
  return handleResponse<{ summary: string; highlights: string }>(res);
}

export async function fetchQuestionClusters(): Promise<QuestionClusterReport | null> {
  const res = await fetch('/api/question-bank/clusters');
  return handleResponse<QuestionClusterReport | null>(res);
}

export async function generateQuestionClusters(): Promise<QuestionClusterReport> {
  const res = await fetch('/api/question-bank/clusters', {
    method: 'POST',
  });
  return handleResponse<QuestionClusterReport>(res);
}

export async function fetchProjectUpgrades(): Promise<ProjectUpgradeReport | null> {
  const res = await fetch('/api/question-bank/project-upgrades');
  return handleResponse<ProjectUpgradeReport | null>(res);
}

export async function generateProjectUpgrades(): Promise<ProjectUpgradeReport> {
  const res = await fetch('/api/question-bank/project-upgrades', {
    method: 'POST',
  });
  return handleResponse<ProjectUpgradeReport>(res);
}

export async function importBackup(
  data: unknown,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  ok: boolean;
  importedReviewsCount: number;
  importedProfile: boolean;
  importedSettings: boolean;
  importedMediaCount: number;
}> {
  const res = await fetch('/api/backup/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data, mode }),
  });
  return handleResponse(res);
}

export async function importFullBackupArchive(
  file: File,
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  ok: boolean;
  importedReviewsCount: number;
  importedProfile: boolean;
  importedSettings: boolean;
  importedMediaCount: number;
}> {
  const formData = new FormData();
  formData.append('archive', file);
  formData.append('mode', mode);
  const res = await fetch('/api/backup/import-full', {
    method: 'POST',
    body: formData,
  });
  return handleResponse(res);
}
