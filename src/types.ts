export interface QAItem {
  id: string;
  timestamp: string;
  timestampSeconds: number;
  category: string;
  question: string;
  candidateAnswerSummary: string;
  score: number;
  issues: string[];
  improvements: string[];
  referenceAnswer: string;
}

export interface ActionItem {
  id: string;
  priority: 'high' | 'medium' | 'low';
  task: string;
  reason: string;
  done: boolean;
}

export interface InterviewAnalysis {
  overallScore: number;
  dimensions: {
    technicalDepth: number;
    logicAndClarity: number;
    jobFit: number;
    communication: number;
  };
  oneLineSummary: string;
  interviewOverview: string;
  topics: string[];
  strengths: string[];
  weaknesses: string[];
  qaList: QAItem[];
  actionPlan: ActionItem[];
}

export interface InterviewReview {
  id: string;
  company: string;
  role: string;
  round: string;
  interviewDate: string;
  notes: string;
  transcript: string;
  sourceType: 'upload' | 'record';
  mediaFile: string;
  mediaUrl: string;
  mediaOriginalName: string;
  mediaMimeType: string;
  mediaSize: number;
  durationSeconds: number;
  status: 'analyzing' | 'completed' | 'failed';
  progressMessage: string;
  errorMessage: string;
  providerUsed: 'demo' | 'gemini' | 'openai';
  analysis: InterviewAnalysis | null;
  markdownReport: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  provider: 'demo' | 'gemini' | 'openai';
  geminiApiKeyMasked: string;
  hasGeminiKey: boolean;
  geminiModel: string;
  openaiApiKeyMasked: string;
  hasOpenaiKey: boolean;
  openaiBaseUrl: string;
  openaiModel: string;
  openaiTranscribeModel: string;
  bailianApiKeyMasked: string;
  hasBailianKey: boolean;
  bailianBaseUrl: string;
  bailianAsrModel: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  url: string;
  summary: string;
  highlights: string;
  fetchedContent: string;
}

export interface CandidateProfile {
  resumeFileName: string;
  resumeText: string;
  projects: ProjectItem[];
  updatedAt: string;
}

export interface QuestionCluster {
  id: string;
  canonicalQuestion: string;
  bucket: 'bagu' | 'project' | 'internship' | 'algorithm' | 'other';
  frequency: number;
  avgScore: number;
  companies: string[];
  commonIssues: string[];
  ultimateAnswer: string;
  matchedQuestions: Array<{
    reviewId: string;
    company: string;
    role: string;
    round: string;
    question: string;
    score: number;
  }>;
}

export interface QuestionClusterReport {
  generatedAt: string;
  totalReviews: number;
  totalQuestions: number;
  generatedSummary: string;
  clusters: QuestionCluster[];
}

export interface ProjectUpgradeSuggestion {
  id: string;
  priority: 'high' | 'medium' | 'low';
  title: string;
  sources: string[];
  interviewerConcern: string;
  currentGap: string;
  upgradeSteps: string[];
  resumeUpgradeLine: string;
}

export interface ProjectUpgradeGroup {
  projectName: string;
  mentionedBy: string[];
  suggestions: ProjectUpgradeSuggestion[];
}

export interface ProjectUpgradeReport {
  generatedAt: string;
  totalReviews: number;
  totalProjectQAs: number;
  overallAdvice: string;
  projectGroups: ProjectUpgradeGroup[];
}
