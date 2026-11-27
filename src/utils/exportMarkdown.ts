import type { InterviewReview } from '../types';

export function buildAllInterviewsMarkdown(reviews: InterviewReview[]): string {
  const completed = reviews.filter((r) => r.analysis && r.markdownReport);
  const dateStr = new Date().toISOString().slice(0, 10);
  const avgScore =
    completed.length > 0
      ? Math.round(
          completed.reduce((sum, r) => sum + (r.analysis?.overallScore || 0), 0) / completed.length
        )
      : 0;
  const totalQuestions = completed.reduce((sum, r) => sum + (r.analysis?.qaList?.length || 0), 0);

  const lines: string[] = [
    '# 个人校招面试复盘面经总集',
    '',
    `- **导出日期**：${dateStr}`,
    `- **收录场次**：共 ${completed.length} 场已完成复盘`,
    `- **累计题目**：共 ${totalQuestions} 道真题`,
    `- **平均表现分**：${avgScore} / 100`,
    '',
    '## 目录一览',
    '',
    '| 序号 | 公司 | 岗位 | 轮次 | 面试日期 | 综合评分 | 题目数 |',
    '| :---: | :--- | :--- | :---: | :---: | :---: | :---: |',
  ];

  completed.forEach((r, idx) => {
    lines.push(
      `| ${idx + 1} | ${r.company} | ${r.role} | ${r.round} | ${r.interviewDate} | ${r.analysis?.overallScore ?? '--'} | ${r.analysis?.qaList?.length ?? 0} |`
    );
  });

  lines.push('');

  completed.forEach((r, idx) => {
    lines.push('---');
    lines.push('');
    lines.push(`<!-- 第 ${idx + 1} 场：${r.company} ${r.role} ${r.round} -->`);
    lines.push(r.markdownReport.trim());
    lines.push('');
  });

  return lines.join('\n');
}

export function downloadAllInterviewsMarkdown(reviews: InterviewReview[]): number {
  const completed = reviews.filter((r) => r.analysis && r.markdownReport);
  if (completed.length === 0) return 0;
  const md = buildAllInterviewsMarkdown(completed);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `全部面经总集-${completed.length}场-${new Date().toISOString().slice(0, 10)}.md`;
  a.click();
  URL.revokeObjectURL(url);
  return completed.length;
}
