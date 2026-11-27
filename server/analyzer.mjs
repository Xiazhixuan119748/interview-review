import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpegStatic from 'ffmpeg-static';
import { UPLOADS_DIR } from './storage.mjs';

const execFileAsync = promisify(execFile);
const FFMPEG_BIN = ffmpegStatic || 'ffmpeg';

async function extractAudioAsMp3(mediaPath) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-audio-'));
  const outPath = path.join(tmpDir, 'audio.mp3');
  try {
    await execFileAsync(FFMPEG_BIN, [
      '-y',
      '-i',
      mediaPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '32k',
      outPath,
    ]);
    return await fs.readFile(outPath);
  } catch {
    return null;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function prepareDirectAudioPart(mediaPath, mimeType) {
  const lowerMime = (mimeType || '').toLowerCase();
  const ext = path.extname(mediaPath).toLowerCase();
  if (lowerMime.includes('mpeg') || lowerMime.includes('mp3') || ext === '.mp3') {
    const buf = await fs.readFile(mediaPath);
    return { type: 'input_audio', input_audio: { data: buf.toString('base64'), format: 'mp3' } };
  }
  if (lowerMime.includes('wav') || ext === '.wav') {
    const buf = await fs.readFile(mediaPath);
    return { type: 'input_audio', input_audio: { data: buf.toString('base64'), format: 'wav' } };
  }
  // Extract compact mp3 from video/m4a/webm via ffmpeg if available
  const mp3Buf = await extractAudioAsMp3(mediaPath);
  if (mp3Buf) {
    return { type: 'input_audio', input_audio: { data: mp3Buf.toString('base64'), format: 'mp3' } };
  }
  return null;
}

async function probeDurationSeconds(mediaPath) {
  try {
    const { stderr } = await execFileAsync(FFMPEG_BIN, ['-i', mediaPath]).catch((e) => ({
      stderr: e.stderr || '',
    }));
    const m = String(stderr).match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (!m) return 0;
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  } catch {
    return 0;
  }
}

async function extractVideoKeyframes(mediaPath, durationHint = 0, maxFrames = 12) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-frames-'));
  try {
    const totalSec = Math.max(Number(durationHint) || 0, await probeDurationSeconds(mediaPath));
    const frames = [];

    if (totalSec > 20) {
      // Evenly cover the ENTIRE interview (including the second half where silent coding rounds happen!)
      // Use 40% of frames in the first half and 60% in the second half (coding/algorithm heavy)
      const timestamps = [];
      const firstHalfCount = Math.floor(maxFrames * 0.4);
      const secondHalfCount = maxFrames - firstHalfCount;
      for (let i = 0; i < firstHalfCount; i += 1) {
        const ratio = 0.05 + (0.43 * i) / Math.max(firstHalfCount - 1, 1);
        timestamps.push(Math.floor(totalSec * ratio));
      }
      for (let i = 0; i < secondHalfCount; i += 1) {
        const ratio = 0.52 + (0.45 * i) / Math.max(secondHalfCount - 1, 1);
        timestamps.push(Math.floor(totalSec * ratio));
      }

      for (let idx = 0; idx < timestamps.length; idx += 1) {
        const ts = timestamps[idx];
        const outFile = path.join(tmpDir, `frame-${String(idx).padStart(2, '0')}.jpg`);
        try {
          await execFileAsync(FFMPEG_BIN, [
            '-y',
            '-ss',
            String(ts),
            '-i',
            mediaPath,
            '-frames:v',
            '1',
            '-vf',
            'scale=1280:-2',
            '-q:v',
            '4',
            outFile,
          ]);
          const buf = await fs.readFile(outFile);
          frames.push({
            timestampSeconds: ts,
            timestamp: formatMMSS(ts),
            dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
          });
        } catch {
          // skip unreadable frame
        }
      }
      return frames;
    }

    // Fallback for very short clips
    await execFileAsync(FFMPEG_BIN, [
      '-y',
      '-i',
      mediaPath,
      '-vf',
      'fps=1/10,scale=1280:-2',
      '-frames:v',
      String(maxFrames),
      '-q:v',
      '4',
      path.join(tmpDir, 'frame-%02d.jpg'),
    ]);
    const files = (await fs.readdir(tmpDir)).filter((f) => f.endsWith('.jpg')).sort();
    for (let i = 0; i < Math.min(files.length, maxFrames); i += 1) {
      const buf = await fs.readFile(path.join(tmpDir, files[i]));
      const ts = i * 10;
      frames.push({
        timestampSeconds: ts,
        timestamp: formatMMSS(ts),
        dataUrl: `data:image/jpeg;base64,${buf.toString('base64')}`,
      });
    }
    return frames;
  } catch {
    return [];
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

const SYSTEM_PROMPT = `你是一位资深互联网大厂校招面试官与求职复盘教练，专门帮助在校大学生（实习/校招求职者）复盘面试录屏或录音。

你的任务是根据提供的面试录屏/录音（或文字记录）以及面试背景信息，输出一份**客观、犀利、可落地**的面试复盘报告，严格返回合法 JSON（不要包含 markdown 代码块标记）。

返回 JSON 结构必须严格符合以下字段：
{
  "overallScore": 0-100的整数,
  "dimensions": {
    "technicalDepth": 0-100的整数（专业/技术深度）,
    "logicAndClarity": 0-100的整数（逻辑与表达清晰度）,
    "jobFit": 0-100的整数（岗位匹配与项目契合度）,
    "communication": 0-100的整数（沟通自信与临场应变）
  },
  "oneLineSummary": "一句话精准总评本次面试表现",
  "interviewOverview": "200字以内的面试整体流程、氛围与考察重点总结",
  "topics": ["考点标签1", "考点标签2", "..."],
  "strengths": ["具体亮点1", "具体亮点2", "..."],
  "weaknesses": ["核心失分点1", "核心失分点2", "..."],
  "qaList": [
    {
      "id": "q1",
      "timestamp": "MM:SS 格式的时间戳，如 02:15",
      "timestampSeconds": 对应秒数整数如 135,
      "category": "专业八股 | 项目深挖 | 实习深挖 | 算法手撕 | 自我介绍 | 情景与行为 | 反问环节 | 其他",
      "question": "面试官提出的具体问题",
      "candidateAnswerSummary": "求职者当时的回答要点总结",
      "score": 0-100的整数,
      "issues": ["具体指出回答哪里有问题、遗漏了什么关键点或表达冗余在哪里"],
      "improvements": ["给出可执行的改进方向，如用什么框架、补充什么量化数据或底层原理"],
      "referenceAnswer": "一段可直接背诵/参考的高分示范回答（符合校招生口吻，结构清晰，有 STAR 或总分总逻辑）"
    }
  ],
  "actionPlan": [
    {
      "id": "a1",
      "priority": "high | medium | low",
      "task": "具体的复盘/刷题/改简历行动项",
      "reason": "为什么要做这件事（对应本次面试的哪个短板）",
      "done": false
    }
  ]
}

分析要求：
1. 尽量还原面试中的每一个核心问答，标注准确时间戳（如果只有纯文本无时间戳，可按顺序估算或填 00:00）。
2. **特别关注无声/少声的「算法手撕 / 现场编程 / 白板设计」环节**：仔细查看所有带时间戳的录屏画面截图（如在线代码编辑器、牛客/力扣题干、聊天框发题、手写代码）。只要画面中出现算法题或编程题，即使语音里没有念题，也**必须**单独拆成 category 为 "算法手撕" 的题目写入 qaList，还原完整题干、逐行诊断求职者代码中的边界 Bug/时间空间复杂度问题，并在 referenceAnswer 中给出最优解思路与简洁参考代码！
3. **严格基于【求职者真实简历与项目知识库】防幻觉 + 主导者口吻**：如果上下文中提供了求职者的真实简历、项目/论文链接内容和项目事实卡：
   - 知识库里的**所有项目、论文和代码仓库均为求职者本人亲自主导设计与实现**！
   - 所有项目相关的诊断和 referenceAnswer **必须严格引用求职者真实项目中的架构、模块名、技术取舍和真实实验数据**，严禁自行编造不存在的功能、压测数据或技术栈！
   - 如果求职者在面试现场**漏讲了**自己在项目里已经实现的亮点或真实数据，要在 issues 和 improvements 中直接点名提醒！
4. **referenceAnswer（参考高分回答）的实战口语风格要求**：
   - 采用**自信、专业、自然流畅的大厂校招面试口语「总分总」结构**（适合 60~90 秒脱稿口述，可适当分点换行方便记忆）：先 1 句话直接给核心结论或亮眼指标 → 再分 2~3 点讲清底层机制与 Trade-off → 最后一句话自然带过适用边界即可。
   - **禁止**写成学术审稿回复或堆砌免责声明（不要反复说“我只是接触了”、“以论文原型为准”、“具体实现需要核实”等削弱气场的表述），直接以**本人主导者视角**（「我设计了…」「我在项目里通过…解决了…」）自信表达。
   - 若面试官追问项目**尚未实现**的延伸场景，用工程演进视角自然衔接（「目前项目里先通过 X 保证了核心链路，如果要进一步覆盖 Y 场景，我的扩展方案是…」）。
5. 分析问题时不要说空话套话，要直接指出「缺量化指标」「原理停留在 API 层」「没听清面试官追问意图」「口头禅过多/缺乏总分总结构」「边界条件漏判（如空数组/溢出）」等具体问题。`;

function buildUserContext(review, profile = null) {
  const lines = [
    `公司：${review.company || '未填写'}`,
    `岗位：${review.role || '未填写'}`,
    `轮次：${review.round || '一面'}`,
    `面试日期：${review.interviewDate || '未知'}`,
  ];
  if (review.durationSeconds) {
    lines.push(`录屏时长：约 ${Math.round(review.durationSeconds)} 秒`);
  }
  if (profile) {
    const hasResume = Boolean(profile.resumeText && profile.resumeText.trim());
    const hasProjects = Array.isArray(profile.projects) && profile.projects.length > 0;
    if (hasResume || hasProjects) {
      const searchCorpus = `${review.company || ''} ${review.role || ''} ${review.notes || ''} ${review.transcript || ''}`.toLowerCase();
      lines.push('\n========== 【求职者真实简历与项目知识库（事实基准，请严格对齐，禁止编造）】 ==========');
      if (hasResume) {
        lines.push(`【求职者简历全文】\n${profile.resumeText.slice(0, 15000)}`);
      }
      if (hasProjects) {
        lines.push('\n【求职者核心项目、论文/仓库链接与真实实现细节】');
        profile.projects.forEach((p, idx) => {
          lines.push(`\n--- 项目 ${idx + 1}：${p.name || '未命名项目'} ---`);
          if (p.url) lines.push(`项目/论文链接：${p.url}`);
          if (p.summary) lines.push(`项目简介与核心架构：${p.summary}`);
          if (p.highlights) lines.push(`项目重难点/方案权衡/真实指标：\n${p.highlights}`);
          if (p.fetchedContent) {
            // Smart context budgeting so huge 1.6MB repos never blow up LLM context limits
            // Prioritize projects explicitly mentioned in this interview
            const tokens = String(p.name || '')
              .toLowerCase()
              .split(/[\s\-_/]+/)
              .filter((t) => t.length >= 2);
            const mentioned = tokens.some((t) => searchCorpus.includes(t));
            const maxExcerpt = p.summary && p.highlights
              ? mentioned
                ? 8000
                : 2500
              : mentioned
                ? 18000
                : 6000;
            const excerpt = p.fetchedContent.slice(0, maxExcerpt);
            lines.push(
              `项目原始文档/源码摘录${p.fetchedContent.length > maxExcerpt ? `（已智能截取前 ${maxExcerpt} 字，完整文档共 ${p.fetchedContent.length} 字）` : ''}：\n${excerpt}`
            );
          }
        });
      }
      lines.push('========== 【知识库结束】 ==========\n');
    }
  }
  if (review.notes) {
    lines.push(`求职者补充背景（JD/自评）：\n${review.notes}`);
  }
  if (review.transcript) {
    lines.push(`面试对话逐字稿：\n${review.transcript}`);
  }
  return lines.join('\n');
}

function parseJsonResponse(text) {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleaned);
  // Normalize fields defensively
  const toScore = (v, fallback = 75) =>
    typeof v === 'number' && !Number.isNaN(v) ? v : fallback;
  return {
    overallScore: toScore(parsed.overallScore, 75),
    dimensions: {
      technicalDepth: toScore(parsed.dimensions?.technicalDepth, 75),
      logicAndClarity: toScore(parsed.dimensions?.logicAndClarity, 75),
      jobFit: toScore(parsed.dimensions?.jobFit, 75),
      communication: toScore(parsed.dimensions?.communication, 75),
    },
    oneLineSummary: String(parsed.oneLineSummary || '已完成本次面试复盘分析'),
    interviewOverview: String(parsed.interviewOverview || ''),
    topics: Array.isArray(parsed.topics) ? parsed.topics.map(String) : [],
    strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String) : [],
    weaknesses: Array.isArray(parsed.weaknesses) ? parsed.weaknesses.map(String) : [],
    qaList: Array.isArray(parsed.qaList)
      ? parsed.qaList.map((item, i) => ({
          id: String(item.id || `q${i + 1}`),
          timestamp: String(item.timestamp || '00:00'),
          timestampSeconds: Number(item.timestampSeconds) || parseTimestampToSeconds(item.timestamp),
          category: String(item.category || '专业问答'),
          question: String(item.question || ''),
          candidateAnswerSummary: String(item.candidateAnswerSummary || ''),
          score: Number(item.score) || 75,
          issues: Array.isArray(item.issues) ? item.issues.map(String) : [],
          improvements: Array.isArray(item.improvements) ? item.improvements.map(String) : [],
          referenceAnswer: String(item.referenceAnswer || ''),
        }))
      : [],
    actionPlan: Array.isArray(parsed.actionPlan)
      ? parsed.actionPlan.map((item, i) => ({
          id: String(item.id || `a${i + 1}`),
          priority: ['high', 'medium', 'low'].includes(item.priority) ? item.priority : 'medium',
          task: String(item.task || ''),
          reason: String(item.reason || ''),
          done: Boolean(item.done),
        }))
      : [],
  };
}

function parseTimestampToSeconds(ts) {
  if (typeof ts !== 'string') return 0;
  const parts = ts.split(':').map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function generateMarkdownReport(review) {
  const a = review.analysis;
  if (!a) return '';
  const lines = [
    `# ${review.company} - ${review.role}（${review.round}）面经复盘`,
    '',
    `- **面试日期**：${review.interviewDate}`,
    `- **综合评分**：${a.overallScore} / 100`,
    `- **维度评分**：专业深度 ${a.dimensions.technicalDepth} ｜ 逻辑表达 ${a.dimensions.logicAndClarity} ｜ 岗位匹配 ${a.dimensions.jobFit} ｜ 沟通自信 ${a.dimensions.communication}`,
    `- **高频考点**：${a.topics.join('、') || '无'}`,
    '',
    `> **一句话总评**：${a.oneLineSummary}`,
    '',
    '## 一、面试整体概览',
    a.interviewOverview,
    '',
    '### 本次亮点',
    ...a.strengths.map((s) => `- ✅ ${s}`),
    '',
    '### 核心待改进点',
    ...a.weaknesses.map((w) => `- ⚠️ ${w}`),
    '',
    '## 二、逐题面经与回答诊断',
    '',
  ];

  a.qaList.forEach((qa, idx) => {
    lines.push(`### Q${idx + 1}. [${qa.category}] ${qa.question}（${qa.timestamp}｜得分 ${qa.score}）`);
    lines.push('');
    lines.push(`**我的回答摘要**：${qa.candidateAnswerSummary}`);
    lines.push('');
    lines.push('**存在的问题**：');
    qa.issues.forEach((issue) => lines.push(`- ❌ ${issue}`));
    lines.push('');
    lines.push('**改进建议**：');
    qa.improvements.forEach((imp) => lines.push(`- 💡 ${imp}`));
    lines.push('');
    lines.push(`**参考高分回答**：\n> ${qa.referenceAnswer.replace(/\n/g, '\n> ')}`);
    lines.push('');
  });

  lines.push('## 三、后续复盘行动清单');
  lines.push('');
  a.actionPlan.forEach((item) => {
    const check = item.done ? 'x' : ' ';
    const tag = item.priority === 'high' ? '🔴 高优' : item.priority === 'medium' ? '🟡 中优' : '🟢 低优';
    lines.push(`- [${check}] 【${tag}】${item.task}（原因：${item.reason}）`);
  });

  return lines.join('\n');
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function analyzeWithVertexExpress(review, settings, onProgress, profile = null) {
  const apiKey = settings.geminiApiKey;
  const model = settings.geminiModel || 'gemini-2.5-flash';
  const contextText = buildUserContext(review, profile);
  const mimeType = review.mediaMimeType || 'video/webm';

  const parts = [];
  if (review.mediaFile) {
    const mediaPath = path.join(UPLOADS_DIR, review.mediaFile);
    const stat = await fs.stat(mediaPath);
    const maxInlineBytes = 18 * 1024 * 1024; // Vertex Express inlineData ~20MB limit
    if (stat.size > maxInlineBytes) {
      onProgress(
        `录屏较大 (${(stat.size / 1024 / 1024).toFixed(1)} MB)，正在自动提取紧凑音频与关键画面帧以适配 Vertex AI Express...`
      );
      const mp3Buf = await extractAudioAsMp3(mediaPath);
      if (!mp3Buf || mp3Buf.length > maxInlineBytes) {
        throw new Error(
          `提取后的音频仍超过 Vertex AI Express 单次 18MB 限制。建议使用 AIza 开头的 AI Studio Key（支持 500MB 大视频直传）。`
        );
      }
      parts.push({
        inlineData: {
          mimeType: 'audio/mpeg',
          data: mp3Buf.toString('base64'),
        },
      });
      const frames = await extractVideoKeyframes(mediaPath, review.durationSeconds, 10);
      for (const f of frames) {
        const b64 = f.dataUrl.replace(/^data:image\/jpeg;base64,/, '');
        parts.push({ text: `[录屏画面 ${f.timestamp}]` });
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: b64,
          },
        });
      }
    } else {
      onProgress('正在通过 Vertex AI Express 模式编码并上传录屏/录音...');
      const buffer = await fs.readFile(mediaPath);
      parts.push({
        inlineData: {
          mimeType,
          data: buffer.toString('base64'),
        },
      });
    }
  }

  onProgress('Vertex AI (Gemini) 面试教练正在逐题拆解并生成面经复盘...');
  parts.push({
    text: `${SYSTEM_PROMPT}\n\n以下是本次面试信息：\n${contextText}\n\n请仔细听取/观看完整面试内容，严格按要求的 JSON 格式返回详细复盘报告。`,
  });

  const genRes = await fetch(
    `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.3,
        },
      }),
    }
  );

  if (!genRes.ok) {
    const errText = await genRes.text();
    throw new Error(`Vertex AI Express 分析失败 (${genRes.status}): ${errText.slice(0, 260)}`);
  }

  const genJson = await genRes.json();
  const rawText = genJson.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error('Vertex AI 返回内容为空，请重试。');
  }

  return parseJsonResponse(rawText);
}

async function analyzeWithGemini(review, settings, onProgress, profile = null) {
  const apiKey = settings.geminiApiKey;
  if (!apiKey) {
    throw new Error('尚未配置 Gemini API Key，请点击右上角「AI 设置」填写，或切换至演示模式。');
  }
  // Automatically route AQ.* keys to Vertex AI Express Mode endpoint
  if (apiKey.startsWith('AQ.')) {
    return analyzeWithVertexExpress(review, settings, onProgress, profile);
  }
  const model = settings.geminiModel || 'gemini-2.5-flash';
  const contextText = buildUserContext(review, profile);

  let uploadedFileName = null;
  let fileUri = null;
  let mimeType = review.mediaMimeType || 'video/webm';

  try {
    if (review.mediaFile) {
      onProgress('正在上传录屏/录音文件到 Gemini 多模态引擎...');
      const mediaPath = path.join(UPLOADS_DIR, review.mediaFile);
      const stat = await fs.stat(mediaPath);
      const buffer = await fs.readFile(mediaPath);

      // Step 1: Start resumable upload
      const startRes = await fetch(
        `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: {
            'X-Goog-Upload-Protocol': 'resumable',
            'X-Goog-Upload-Command': 'start',
            'X-Goog-Upload-Header-Content-Length': String(stat.size),
            'X-Goog-Upload-Header-Content-Type': mimeType,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            file: { display_name: review.mediaOriginalName || review.mediaFile },
          }),
        }
      );

      if (!startRes.ok) {
        const errText = await startRes.text();
        throw new Error(`Gemini 文件上传初始化失败 (${startRes.status}): ${errText.slice(0, 200)}`);
      }

      const uploadUrl = startRes.headers.get('x-goog-upload-url');
      if (!uploadUrl) {
        throw new Error('Gemini 未返回上传地址');
      }

      // Step 2: Upload bytes
      const uploadRes = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          'Content-Length': String(stat.size),
          'X-Goog-Upload-Offset': '0',
          'X-Goog-Upload-Command': 'upload, finalize',
        },
        body: buffer,
      });

      if (!uploadRes.ok) {
        const errText = await uploadRes.text();
        throw new Error(`Gemini 文件上传失败 (${uploadRes.status}): ${errText.slice(0, 200)}`);
      }

      const uploadJson = await uploadRes.json();
      uploadedFileName = uploadJson.file?.name;
      fileUri = uploadJson.file?.uri;
      let fileState = uploadJson.file?.state;

      // Step 3: Poll until file is ACTIVE
      onProgress('Gemini 正在解析音视频轨道...');
      let attempts = 0;
      while (fileState === 'PROCESSING' && attempts < 60) {
        await sleep(2500);
        attempts += 1;
        const statusRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${uploadedFileName}?key=${encodeURIComponent(apiKey)}`
        );
        if (statusRes.ok) {
          const statusJson = await statusRes.json();
          fileState = statusJson.state;
        }
      }

      if (fileState === 'FAILED') {
        throw new Error('Gemini 音视频文件处理失败，请检查录屏格式是否为常见 MP4/WebM/MP3。');
      }
    }

    onProgress('AI 面试教练正在逐题拆解并生成面经复盘...');
    const parts = [];
    if (fileUri) {
      parts.push({
        file_data: {
          mime_type: mimeType,
          file_uri: fileUri,
        },
      });
    }
    parts.push({
      text: `${SYSTEM_PROMPT}\n\n以下是本次面试信息：\n${contextText}\n\n请仔细听取/观看完整面试内容，严格按要求的 JSON 格式返回详细复盘报告。`,
    });

    const genRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.3,
          },
        }),
      }
    );

    if (!genRes.ok) {
      const errText = await genRes.text();
      throw new Error(`Gemini 生成分析失败 (${genRes.status}): ${errText.slice(0, 240)}`);
    }

    const genJson = await genRes.json();
    const rawText = genJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error('Gemini 返回内容为空，请重试。');
    }

    return parseJsonResponse(rawText);
  } finally {
    if (uploadedFileName) {
      fetch(
        `https://generativelanguage.googleapis.com/v1beta/${uploadedFileName}?key=${encodeURIComponent(apiKey)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
  }
}

async function splitAudioIntoChunks(mediaPath, chunkSeconds = 240) {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'interview-chunks-'));
  const pattern = path.join(tmpDir, 'chunk-%03d.mp3');
  try {
    await execFileAsync(FFMPEG_BIN, [
      '-y',
      '-i',
      mediaPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-b:a',
      '32k',
      '-f',
      'segment',
      '-segment_time',
      String(chunkSeconds),
      '-reset_timestamps',
      '1',
      pattern,
    ]);
    const files = (await fs.readdir(tmpDir))
      .filter((f) => f.endsWith('.mp3'))
      .sort();
    const chunks = [];
    for (let i = 0; i < files.length; i += 1) {
      const buf = await fs.readFile(path.join(tmpDir, files[i]));
      chunks.push({
        index: i,
        startSeconds: i * chunkSeconds,
        buffer: buf,
      });
    }
    return chunks;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

function formatMMSS(totalSec) {
  const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const ss = String(Math.floor(totalSec % 60)).padStart(2, '0');
  return `${mm}:${ss}`;
}

async function callBailianAsrChunk(baseUrl, apiKey, asrModel, mp3Buf) {
  const b64 = mp3Buf.toString('base64');
  // DashScope's MIME parser expects "audio/mp3" (not "audio/mpeg", which triggers "format is empty")
  const dataUri = `data:audio/mp3;base64,${b64}`;

  let host = 'dashscope.aliyuncs.com';
  try {
    host = new URL(baseUrl).host || host;
  } catch {
    // keep default
  }

  const parseNativeContent = (json) => {
    if (typeof json.output?.text === 'string' && json.output.text.trim()) {
      return json.output.text.trim();
    }
    if (typeof json.output?.sentence?.text === 'string' && json.output.sentence.text.trim()) {
      return json.output.sentence.text.trim();
    }
    const content = json.output?.choices?.[0]?.message?.content;
    if (typeof content === 'string') return content.trim();
    if (Array.isArray(content)) {
      return content
        .map((c) => (typeof c === 'string' ? c : c.text || ''))
        .join('')
        .trim();
    }
    return '';
  };

  const makeNativeCall = (targetHost) => async () => {
    const res = await fetch(
      `https://${targetHost}/api/v1/services/aigc/multimodal-generation/generation`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(90_000),
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: asrModel,
          input: {
            messages: [
              {
                role: 'user',
                content: [{ audio: dataUri }],
              },
            ],
          },
          parameters: {
            format: 'mp3',
            sample_rate: 16000,
            asr_options: { enable_itn: true },
          },
        }),
      }
    );
    const text = await res.text();
    if (!res.ok) {
      // Silent / non-speech audio segment — gracefully skip instead of failing the whole interview
      if (text.includes('ASR_RESPONSE_HAVE_NO_WORDS')) return '';
      throw new Error(`[native:${targetHost} ${res.status}] ${text.slice(0, 220)}`);
    }
    return parseNativeContent(JSON.parse(text));
  };

  const makeCompatCall = (compatUrl) => async () => {
    const res = await fetch(`${compatUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: asrModel,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'input_audio',
                input_audio: { data: dataUri, format: 'mp3' },
              },
            ],
          },
        ],
      }),
    });
    const text = await res.text();
    if (!res.ok) {
      if (text.includes('ASR_RESPONSE_HAVE_NO_WORDS')) return '';
      throw new Error(`[compat ${res.status}] ${text.slice(0, 220)}`);
    }
    const json = JSON.parse(text);
    return json.choices?.[0]?.message?.content?.trim() || '';
  };

  // Prefer native DashScope endpoint first (fastest & directly supports qwen-audio-*-asr-flash)
  const attempts = [
    makeNativeCall('dashscope.aliyuncs.com'),
    makeCompatCall(baseUrl),
  ];
  if (host !== 'dashscope.aliyuncs.com') {
    attempts.push(makeNativeCall(host));
    attempts.push(makeCompatCall('https://dashscope.aliyuncs.com/compatible-mode/v1'));
  }

  let lastErr = null;
  for (const fn of attempts) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

async function transcribeWithBailian(mediaPath, settings, onProgress) {
  const apiKey = settings.bailianApiKey;
  if (!apiKey) {
    throw new Error('请先在设置中填写阿里云百炼 API Key (sk-...)，才能使用百炼免费语音转写。');
  }
  const baseUrl = (
    settings.bailianBaseUrl || 'https://dashscope.aliyuncs.com/compatible-mode/v1'
  ).replace(/\/+$/, '');
  const asrModel = settings.bailianAsrModel || 'qwen3-asr-flash';

  const chunkSec = 180;
  onProgress(`正在切分录屏音频为 3 分钟片段，准备调用阿里云百炼 (${asrModel}) 转写...`);
  const chunks = await splitAudioIntoChunks(mediaPath, chunkSec);
  if (chunks.length === 0) {
    throw new Error('未能从该视频中提取到音轨，请确认录屏文件本身包含声音。');
  }

  const results = new Array(chunks.length).fill('');
  let completed = 0;
  const concurrency = 3;

  for (let i = 0; i < chunks.length; i += concurrency) {
    const batch = chunks.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (chunk) => {
        const startTag = formatMMSS(chunk.startSeconds);
        const text = await callBailianAsrChunk(baseUrl, apiKey, asrModel, chunk.buffer);
        completed += 1;
        onProgress(
          `阿里云百炼 (${asrModel}) 已完成 ${completed}/${chunks.length} 段语音转写...`
        );
        if (text) {
          results[chunk.index] = `[${startTag}] ${text}`;
        }
      })
    );
  }

  const joined = results.filter(Boolean).join('\n\n');
  if (!joined) {
    throw new Error('阿里云百炼未在音频中识别到有效人声，请检查录屏是否录到了声音。');
  }
  return joined;
}

async function transcribeWithGemini(mediaPath, settings, onProgress) {
  const apiKey = settings.geminiApiKey;
  if (!apiKey) {
    throw new Error('选择「用 Gemini 转写音频」需要先在 Gemini 设置中填入你的 Gemini API Key（AIza 或 AQ. 开头）。');
  }
  const model = settings.geminiModel || 'gemini-2.5-flash';
  onProgress('正在提取压缩音频并用 Gemini 转写完整面试对话（带时间戳与角色区分）...');
  const mp3Buf = await extractAudioAsMp3(mediaPath);
  if (!mp3Buf) {
    throw new Error('音频提取失败，请检查录屏文件是否包含音轨。');
  }

  const prompt =
    '请将这段面试录音完整、准确地转写为中文逐字稿（保留英文技术术语）。请严格按以下格式输出每一段对话：\n[MM:SS] 面试官：...\n[MM:SS] 候选人：...\n不要省略面试官的提问和追问，不要输出多余解释。';

  if (apiKey.startsWith('AQ.')) {
    const res = await fetch(
      `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { inlineData: { mimeType: 'audio/mpeg', data: mp3Buf.toString('base64') } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
      }
    );
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini 语音转写失败 (${res.status}): ${errText.slice(0, 220)}`);
    }
    const json = await res.json();
    return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
  }

  // Standard AI Studio key (inlineData works up to 20MB; 50min 32kbps mp3 is ~11MB)
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { inline_data: { mime_type: 'audio/mpeg', data: mp3Buf.toString('base64') } },
              { text: prompt },
            ],
          },
        ],
        generationConfig: { temperature: 0.1 },
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini 语音转写失败 (${res.status}): ${errText.slice(0, 220)}`);
  }
  const json = await res.json();
  return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

async function analyzeWithOpenAI(
  review,
  settings,
  onProgress,
  onTranscript = () => {},
  profile = null
) {
  const apiKey = settings.openaiApiKey;
  if (!apiKey) {
    throw new Error('尚未配置 OpenAI 兼容 API Key，请点击右上角「AI 设置」填写，或切换至演示模式。');
  }
  const baseUrl = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = settings.openaiModel || 'gpt-6.2-sol';
  const transcribeModel = settings.openaiTranscribeModel || 'gpt-transcribe';

  let transcriptText = review.transcript || '';
  let keyframes = [];
  let directAudioPart = null;

  if (review.mediaFile) {
    const mediaPath = path.join(UPLOADS_DIR, review.mediaFile);
    const isVideo = (review.mediaMimeType || '').startsWith('video/');

    if (isVideo) {
      onProgress('正在按全片时间轴提取 20 张高清关键帧（覆盖简历、白板与后半程无声算法手撕）...');
      keyframes = await extractVideoKeyframes(mediaPath, review.durationSeconds, 20);
    }

    if (!transcriptText) {
      const wantBailianAsr = transcribeModel === 'bailian-asr';
      const wantGeminiTranscribe = transcribeModel === 'gemini-transcribe';
      const wantDirectAudio =
        !transcribeModel || transcribeModel === 'direct-audio' || transcribeModel === 'none';

      if (wantBailianAsr) {
        transcriptText = await transcribeWithBailian(mediaPath, settings, onProgress);
      } else if (wantGeminiTranscribe) {
        transcriptText = await transcribeWithGemini(mediaPath, settings, onProgress);
      } else if (!wantDirectAudio) {
        onProgress(`正在提取压缩音频并通过 ${transcribeModel} 转写面试对话...`);
        const stat = await fs.stat(mediaPath);
        let uploadBuf = null;
        let uploadMime = review.mediaMimeType || 'audio/mpeg';
        let uploadName = review.mediaOriginalName || review.mediaFile;

        // Always extract compact MP3 for video files or files > 20MB (OpenAI transcription limit is 25MB)
        if (isVideo || stat.size > 20 * 1024 * 1024) {
          const mp3Buf = await extractAudioAsMp3(mediaPath);
          if (mp3Buf) {
            uploadBuf = mp3Buf;
            uploadMime = 'audio/mpeg';
            uploadName = 'interview-audio.mp3';
          }
        }
        if (!uploadBuf) {
          uploadBuf = await fs.readFile(mediaPath);
        }

        const formData = new FormData();
        const blob = new Blob([uploadBuf], { type: uploadMime });
        formData.append('file', blob, uploadName);
        formData.append('model', transcribeModel);
        // Only whisper-1 supports verbose_json; newer gpt-transcribe / gpt-4o-transcribe use json
        formData.append('response_format', transcribeModel === 'whisper-1' ? 'verbose_json' : 'json');

        const transRes = await fetch(`${baseUrl}/audio/transcriptions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: formData,
        });

        const rawBody = await transRes.text();
        let transJson = null;
        try {
          transJson = JSON.parse(rawBody);
        } catch {
          transJson = null;
        }

        if (transRes.ok && transJson && (transJson.text || transJson.segments)) {
          if (Array.isArray(transJson.segments) && transJson.segments.length > 0) {
            transcriptText = transJson.segments
              .map((seg) => {
                const sec = Math.floor(seg.start || 0);
                const mm = String(Math.floor(sec / 60)).padStart(2, '0');
                const ss = String(sec % 60).padStart(2, '0');
                return `[${mm}:${ss}] ${seg.text?.trim() || ''}`;
              })
              .join('\n');
          } else {
            transcriptText = transJson.text || '';
          }
        } else if (settings.bailianApiKey) {
          onProgress('当前中转不支持语音转写接口，已自动切换到阿里云百炼转写音频...');
          transcriptText = await transcribeWithBailian(mediaPath, settings, onProgress);
        } else if (settings.geminiApiKey) {
          // Relay does not support /audio/transcriptions — auto fallback to Gemini transcription!
          onProgress('当前中转不支持语音转写接口，已自动切换到你的 Gemini Key 转写音频...');
          transcriptText = await transcribeWithGemini(mediaPath, settings, onProgress);
        } else {
          throw new Error(
            `当前中转站不支持语音转写接口 (/audio/transcriptions 返回非 JSON 内容)。推荐解决方法：1) 在设置里填上你的 Gemini Key（AQ. 或 AIza 开头），将转写模型选为「用 Gemini 转写音频」，即可用 Gemini 听音频 + GPT 深度复盘；2) 或直接切换引擎为「Gemini 多模态」；3) 或在下方粘贴面试文字记录后点重新分析。`
          );
        }
      } else {
        onProgress('已跳过转写接口，正在准备直传多模态音频...');
        directAudioPart = await prepareDirectAudioPart(mediaPath, review.mediaMimeType);
        if (!directAudioPart) {
          throw new Error(
            '无法提取音频直传。请在设置里填上 Gemini Key 选择「用 Gemini 转写音频」，或粘贴面试文字记录。'
          );
        }
      }
      if (transcriptText) {
        onTranscript(transcriptText);
      }
    }
  }

  onProgress(
    directAudioPart
      ? `AI 面试教练 (${model}) 正在直接听取音频${keyframes.length > 0 ? `并结合 ${keyframes.length} 张录屏画面` : ''}进行多模态复盘...`
      : keyframes.length > 0
        ? `AI 面试教练 (${model}) 正在结合 ${keyframes.length} 张录屏画面与对话进行多模态复盘...`
        : `AI 面试教练 (${model}) 正在根据对话内容生成面经复盘...`
  );
  const userText = `${buildUserContext({ ...review, transcript: transcriptText }, profile)}\n\n请严格返回符合要求的 JSON。`;

  const multimodalParts = [{ type: 'text', text: userText }];
  if (directAudioPart) {
    multimodalParts.push(directAudioPart);
  }
  for (const frame of keyframes) {
    multimodalParts.push({
      type: 'text',
      text: `[录屏画面截图 ${frame.timestamp}]`,
    });
    multimodalParts.push({
      type: 'image_url',
      image_url: { url: frame.dataUrl, detail: 'auto' },
    });
  }
  const userContent = multimodalParts.length > 1 ? multimodalParts : userText;

  // Newer GPT-5 / GPT-6 / o-series reasoning models reject custom temperature values
  const omitTemperature = /^(gpt-[56]|o[1-9])/i.test(model);
  const chatPayload = {
    model,
    stream: true,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
    ],
  };
  if (!omitTemperature) {
    chatPayload.temperature = 0.3;
  }

  const runChatRequest = async () => {
    const chatRes = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(chatPayload),
    });

    if (!chatRes.ok) {
      const errText = await chatRes.text();
      throw new Error(`大模型分析失败 (${chatRes.status}): ${errText.slice(0, 240)}`);
    }

    const contentType = (chatRes.headers.get('content-type') || '').toLowerCase();
    let text = '';

    if (contentType.includes('text/event-stream') && chatRes.body) {
      // Parse SSE stream so Cloudflare never hits 100s 524 timeout
      const reader = chatRes.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let lastReportedLen = 0;

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const dataStr = line.slice(5).trim();
          if (!dataStr || dataStr === '[DONE]') continue;
          try {
            const chunk = JSON.parse(dataStr);
            const delta = chunk.choices?.[0]?.delta?.content;
            if (typeof delta === 'string') {
              text += delta;
              if (text.length - lastReportedLen >= 400) {
                lastReportedLen = text.length;
                onProgress(`AI 面试教练 (${model}) 正在实时撰写复盘报告（已生成 ${text.length} 字）...`);
              }
            }
          } catch {
            // ignore keep-alive or partial lines
          }
        }
      }
    } else {
      const chatJson = await chatRes.json();
      text = chatJson.choices?.[0]?.message?.content || '';
    }

    if (!text.trim()) {
      throw new Error('模型返回为空，请重试。');
    }
    return parseJsonResponse(text);
  };

  // Automatic 1-time retry on transient relay drops (empty stream / terminated / 5xx)
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      return await runChatRequest();
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        onProgress(`中转流意外中断（${err.message.slice(0, 40)}），4 秒后自动重试第 ${attempt + 1} 次...`);
        await sleep(4000);
      }
    }
  }
  throw lastErr;
}

async function analyzeWithDemo(review, onProgress) {
  onProgress('演示模式：正在解析录屏元信息并模拟生成校招复盘报告...');
  await sleep(1200);

  const company = review.company || '目标公司';
  const role = review.role || '校招研发/产品岗位';
  const round = review.round || '一面';
  const duration = Math.max(review.durationSeconds || 600, 60);

  const t1 = Math.min(25, Math.floor(duration * 0.05));
  const t2 = Math.min(185, Math.floor(duration * 0.28));
  const t3 = Math.min(410, Math.floor(duration * 0.56));
  const t4 = Math.min(620, Math.floor(duration * 0.82));

  const fmt = (sec) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return {
    overallScore: 76,
    dimensions: {
      technicalDepth: 72,
      logicAndClarity: 79,
      jobFit: 78,
      communication: 75,
    },
    oneLineSummary: `【演示报告】${company} ${role}（${round}）基础扎实、项目真实，但在追问底层原理与结果量化上仍有明显提分空间。配置真实 API Key 后即可对你的真实录屏逐句分析！`,
    interviewOverview: `本次 ${company} ${role} ${round} 整体节奏紧凑，依次覆盖了自我介绍、核心项目深挖、专业基础追问以及反问环节。求职者态度诚恳、项目经历具备一定亮点，但部分回答缺少「先给结论再展开」的结构，面对边界场景追问时略显紧张。`,
    topics: ['自我介绍与岗位匹配', '核心项目架构与难点', '基础原理追问', '边界场景与优化', '高质量反问'],
    strengths: [
      '项目经历真实，能讲清自己在团队中的具体分工，没有过度包装。',
      '沟通态度积极，遇到不会的问题没有强行编造，而是尝试给出推导思路。',
      '对目标岗位的基本业务方向有一定提前调研。',
    ],
    weaknesses: [
      '项目介绍偏向「流水账」，缺少可量化的指标对比（如性能提升百分比、耗时降低多少）。',
      '原理题停留在「怎么用」，被追问「为什么这样设计 / 有哪些替代方案」时深度不足。',
      '口头禅（“然后”、“就是”）偏多，回答超过 2 分钟时容易偏离核心问题。',
    ],
    qaList: [
      {
        id: 'q1',
        timestamp: fmt(t1),
        timestampSeconds: t1,
        category: '自我介绍',
        question: `请先做一个 1-2 分钟的自我介绍，重点讲一下和 ${role} 相关的经历。`,
        candidateAnswerSummary:
          '按时间顺序介绍了学校、专业、两段课程/实习项目以及掌握的技能栈，整体时长约 2 分半钟。',
        score: 78,
        issues: [
          '平铺直叙成分较多，前 30 秒没有亮出和本岗位最匹配的核心标签。',
          '提到的技能列表太泛，没有和具体项目成果绑定，面试官很难抓到追问锚点。',
        ],
        improvements: [
          '采用「教育背景 + 2 个强相关标签 + 1 个最有含金量的项目成果 + 求职动机」的 60~90 秒结构。',
          '刻意在自我介绍末尾埋下 1~2 个你最擅长的“钩子”，引导面试官往你准备充分的领域追问。',
        ],
        referenceAnswer: `面试官您好，我是 XXX，目前就读于 XX 大学 XX 专业。这次应聘 ${company} 的 ${role}，我的优势可以概括为两点：一是扎实的基础与工程落地能力，二是有完整的从 0 到 1 项目迭代经验。最近在 XX 项目中，我负责了核心模块的设计与优化，通过 XXX 方案将关键指标提升了 XX%。我对贵团队的业务非常认可，希望能有机会加入并快速贡献价值。`,
      },
      {
        id: 'q2',
        timestamp: fmt(t2),
        timestampSeconds: t2,
        category: '项目深挖',
        question: '你简历上第一个项目里提到的核心难点，当时是怎么定位并解决的？有没有对比过其他方案？',
        candidateAnswerSummary:
          '描述了当时的业务背景和最终采用的实现方式，但对备选方案的权衡过程一笔带过，也没有给出优化前后的具体指标。',
        score: 71,
        issues: [
          '只讲了“我做了什么”，没有讲清“为什么选方案 A 而不是方案 B”（缺少 Trade-off 思考）。',
          '缺少压测数据、线上效果或复盘反思，难以体现校招生稀缺的工程成熟度。',
        ],
        improvements: [
          '严格套用 STAR+R（Situation, Task, Action, Result, Reflection）结构回答项目深挖题。',
          '提前为简历上的每个核心项目准备一张「方案对比表」：列出方案 A/B 的优缺点、适用前提以及最终指标提升。',
        ],
        referenceAnswer:
          '当时我们遇到的核心瓶颈是高并发/复杂场景下响应耗时达到 1.2s（S/T）。我们排查后发现瓶颈主要集中在 XXX。当时评估了两种方案：方案 A 实现简单但扩展性差；方案 B 改造成本略高但能根治问题（Trade-off）。综合排期和后续迭代，我落地了方案 B，具体做了三件事：1… 2… 3…（A）。上线后 P99 耗时降到了 240ms，错误率归零（R）。复盘来看，如果重做一次，我会在前期就加上监控告警以便更早发现退化（Reflection）。',
      },
      {
        id: 'q3',
        timestamp: fmt(t3),
        timestampSeconds: t3,
        category: '专业八股',
        question: '针对你刚才提到的技术/方法论，底层机制是什么？在极端边界情况下会出现什么问题？',
        candidateAnswerSummary:
          '答出了基本概念和常见使用方式，但在极端并发/边界异常场景下的处理策略回答比较模糊。',
        score: 69,
        issues: [
          '停留在“背诵定义”层面，缺乏从底层原理到业务场景的串联。',
          '面对边界追问时直接停顿较久，没有把思考过程“说出来”（Think Aloud）。',
        ],
        improvements: [
          '复习高频考点时，按「是什么 -> 为什么需要 -> 底层怎么实现 -> 边界/坑点 -> 项目里怎么用」五步法整理笔记。',
          '遇到没背过的追问，先拆解假设条件，边推导边和面试官确认思路，展现解决未知问题的能力。',
        ],
        referenceAnswer:
          '它的核心目标是解决 XXX 问题。在底层实现上，它主要通过 YYY 机制来平衡效率与一致性。如果遇到您说的极端边界情况，可能会引发 ZZZ 风险；常规的兜底策略有两层：一是事前通过限流/校验拦截，二是事后通过重试/降级保证核心链路可用。',
      },
      {
        id: 'q4',
        timestamp: fmt(t4),
        timestampSeconds: t4,
        category: '反问环节',
        question: '你这边有什么问题想问我的吗？',
        candidateAnswerSummary: '询问了团队大致人数以及什么时候出面试结果。',
        score: 82,
        issues: [
          '问题偏常规，没有借反问环节展示自己对业务的思考深度和强烈求职意愿。',
        ],
        improvements: [
          '准备 2~3 个有深度的反问，例如：团队当前半年最核心的技术/业务挑战是什么？校招生入职前三个月通常如何培养与考核？',
        ],
        referenceAnswer:
          '谢谢面试官！我有两个问题想请教：第一，如果我有幸加入团队，针对刚才您提到的业务方向，您在校招生入职前三个月最看重哪方面的成长？第二，基于我今天面试的表现，您觉得我目前在哪些知识或能力上还可以重点加强？',
      },
    ],
    actionPlan: [
      {
        id: 'a1',
        priority: 'high',
        task: '重写简历第一项目的「STAR+R」深挖逐字稿，补齐量化指标与方案对比',
        reason: '项目深挖是校招拉分核心，本次在方案权衡和量化数据上失分较多',
        done: false,
      },
      {
        id: 'a2',
        priority: 'high',
        task: '针对本次被追问的底层原理与边界场景，整理 1 页思维导图并脱稿口述 2 遍',
        reason: '避免下次遇到同类追问时只停留在概念层',
        done: false,
      },
      {
        id: 'a3',
        priority: 'medium',
        task: '录制一段 75 秒的新版自我介绍并回听，刻意删掉“然后/就是”等口头禅',
        reason: '提升开场第一印象和表达紧凑度',
        done: false,
      },
      {
        id: 'a4',
        priority: 'low',
        task: '在右上角「AI 设置」填入 Gemini API Key，对真实面试录屏重新点击「重新分析」',
        reason: '开启真实多模态分析后，AI 会直接看懂并听懂你的完整录屏内容',
        done: false,
      },
    ],
  };
}

// Generic helper to call configured LLM (OpenAI streaming or Gemini) returning JSON
async function callConfiguredJsonLLM(settings, systemPrompt, userPrompt) {
  if (settings.provider === 'gemini' && settings.geminiApiKey) {
    const apiKey = settings.geminiApiKey;
    const model = settings.geminiModel || 'gemini-2.5-flash';
    const endpoint = apiKey.startsWith('AQ.')
      ? `https://aiplatform.googleapis.com/v1/publishers/google/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini 调用失败 (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const json = await res.json();
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleaned);
  }

  if (settings.provider === 'openai' && settings.openaiApiKey) {
    const baseUrl = (settings.openaiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const model = settings.openaiModel || 'gpt-6.2-sol';
    const omitTemp = /^(gpt-[56]|o[1-9])/i.test(model);
    const payload = {
      model,
      stream: true,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };
    if (!omitTemp) payload.temperature = 0.2;

    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.openaiApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`大模型调用失败 (${res.status}): ${(await res.text()).slice(0, 200)}`);

    const ct = (res.headers.get('content-type') || '').toLowerCase();
    let text = '';
    if (ct.includes('text/event-stream') && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const rl of lines) {
          const line = rl.trim();
          if (!line.startsWith('data:')) continue;
          const ds = line.slice(5).trim();
          if (!ds || ds === '[DONE]') continue;
          try {
            const c = JSON.parse(ds);
            const d = c.choices?.[0]?.delta?.content;
            if (typeof d === 'string') text += d;
          } catch {
            // ignore
          }
        }
      }
    } else {
      const j = await res.json();
      text = j.choices?.[0]?.message?.content || '';
    }
    const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
    return JSON.parse(cleaned);
  }

  throw new Error('请先在设置中配置真实的 OpenAI 或 Gemini API Key。');
}

export async function summarizeProjectWithAI(project, settings) {
  const sourceText = String(project.fetchedContent || '').slice(0, 45000);
  if (!sourceText.trim()) {
    throw new Error(`项目「${project.name}」还没有抓取内容或上传代码，请先点击「抓取内容」或「上传项目文件夹」。`);
  }
  const sys = `你是资深技术架构师与大厂面试官。请严格根据提供的真实论文/仓库源码内容，为求职者提炼一份**100%忠于原文、零编造**的面试项目事实卡。严格返回 JSON：
{
  "summary": "200-400字：清晰概括项目背景、核心架构、关键模块名称与技术栈（只写原文真实存在的内容）",
  "highlights": "500-900字：分点列出 1) 核心技术重难点与实现原理；2) 关键方案权衡（Trade-off，为什么这么设计）；3) 原文中的真实实验数据/性能指标/评测结果（若原文未提及某指标则不要编造）；4) 面试官最常追问的3-5个深度问题及基于真实源码/论文的回答要点"
}`;
  const usr = `项目名称：${project.name || '未命名项目'}\n项目链接：${project.url || '无'}\n\n以下是抓回的真实论文/仓库文档与源码：\n${sourceText}`;
  const res = await callConfiguredJsonLLM(settings, sys, usr);
  return {
    summary: String(res.summary || '').trim(),
    highlights: String(res.highlights || '').trim(),
  };
}

export async function clusterQuestionsWithAI(reviews, profile, settings) {
  const rawQuestions = [];
  for (const r of reviews) {
    if (!r.analysis?.qaList?.length) continue;
    for (const qa of r.analysis.qaList) {
      rawQuestions.push({
        qid: `${r.id.slice(0, 8)}:${qa.id}`,
        reviewId: r.id,
        company: r.company,
        role: r.role,
        round: r.round,
        category: qa.category,
        question: qa.question,
        score: qa.score,
        issues: qa.issues?.slice(0, 2) || [],
      });
    }
  }
  if (rawQuestions.length === 0) {
    throw new Error('当前还没有已分析完成的面试题目，请先完成至少一场面试复盘。');
  }

  // Build compact grounded project knowledge summary so ultimate answers are 100% faithful to user's real repos/papers
  const profileLines = [];
  if (profile?.resumeText) {
    profileLines.push(`【简历摘要】\n${profile.resumeText.slice(0, 4000)}`);
  }
  if (Array.isArray(profile?.projects) && profile.projects.length > 0) {
    for (const p of profile.projects) {
      profileLines.push(
        `\n【真实项目：${p.name} (${p.url || ''})】\n简介：${p.summary || '(未提炼)'}\n重难点与真实数据：${p.highlights || p.fetchedContent?.slice(0, 3500) || ''}`
      );
    }
  }

  const sys = `你是资深大厂校招面试教练。用户给你提供了他在多场真实面试中被问到的全部题目列表，以及他自己的真实简历与项目/论文资料。
请你把语义相似、考察同一知识点的题目**合并聚类**，按「被问频次从高到低」排序，并为每个高频考点生成一份**严格基于求职者真实项目与论文（绝不编造虚假数据/模块）的终极满分参考答案**。

严格返回如下 JSON：
{
  "generatedSummary": "100字以内总结求职者跨多场面试最高频被考到的核心方向与最急需补强的共性短板",
  "clusters": [
    {
      "id": "c1",
      "canonicalQuestion": "合并后的标准高频题目表述",
      "bucket": "bagu | project | internship | algorithm | other",
      "frequency": 合并的题目数量整数,
      "avgScore": 这些题目的平均得分整数,
      "companies": ["快手", "阿里"],
      "commonIssues": ["求职者在这类题上反复暴露的共性问题1", "共性问题2"],
      "ultimateAnswer": "严格结合求职者真实简历/项目/论文写出的终极高分示范回答（结构清晰，可直接背诵；如是算法题请给出最优思路与复杂度）",
      "matchedQuestions": [
        {
          "reviewId": "原 reviewId",
          "company": "公司",
          "role": "岗位",
          "round": "轮次",
          "question": "原题干",
          "score": 原得分
        }
      ]
    }
  ]
}

要求：
1. 尽量把语义相近的题合并到同一个 cluster（例如不同公司问的同一项目的同一模块、或同一八股知识点、或同一类算法题）。
2. clusters 必须按 frequency 从高到低排序，输出 Top 30 个最有价值的高频/核心考点（优先覆盖所有被问 >=2 次的题和低分高频题）。
3. 知识库里的所有项目、论文和代码仓库均为**求职者本人亲自主导设计与实现**！写 ultimateAnswer 时请严格引用真实架构、模块和实验数据（绝不胡编），并采用**自信流畅的面试实战口语「总分总」风格**（第一人称主导者口吻，分点清晰易背诵，不要堆砌“以论文原型为准/需要核实”等免责声明）。`;

  const usr = `${profileLines.join('\n')}\n\n========== 【全部面试真题列表（共 ${rawQuestions.length} 题）】 ==========\n${JSON.stringify(rawQuestions)}`;
  const parsed = await callConfiguredJsonLLM(settings, sys, usr);
  const clusters = Array.isArray(parsed.clusters)
    ? parsed.clusters
        .map((c, idx) => ({
          id: String(c.id || `c${idx + 1}`),
          canonicalQuestion: String(c.canonicalQuestion || ''),
          bucket: ['bagu', 'project', 'internship', 'algorithm', 'other'].includes(c.bucket)
            ? c.bucket
            : 'bagu',
          frequency: Number(c.frequency) || (Array.isArray(c.matchedQuestions) ? c.matchedQuestions.length : 1),
          avgScore: Number(c.avgScore) || 0,
          companies: Array.isArray(c.companies) ? c.companies.map(String) : [],
          commonIssues: Array.isArray(c.commonIssues) ? c.commonIssues.map(String) : [],
          ultimateAnswer: String(c.ultimateAnswer || ''),
          matchedQuestions: Array.isArray(c.matchedQuestions) ? c.matchedQuestions : [],
        }))
        .sort((a, b) => b.frequency - a.frequency || a.avgScore - b.avgScore)
    : [];

  return {
    generatedAt: new Date().toISOString(),
    totalReviews: reviews.filter((r) => r.analysis?.qaList?.length).length,
    totalQuestions: rawQuestions.length,
    generatedSummary: String(parsed.generatedSummary || ''),
    clusters,
  };
}

export async function analyzeProjectUpgradesWithAI(reviews, profile, settings) {
  const projectQAs = [];
  for (const r of reviews) {
    if (!r.analysis?.qaList?.length) continue;
    for (const qa of r.analysis.qaList) {
      if (/项目|实习|架构|系统/.test(`${qa.category} ${qa.question}`)) {
        projectQAs.push({
          reviewId: r.id,
          company: r.company,
          role: r.role,
          round: r.round,
          question: qa.question,
          score: qa.score,
          issues: qa.issues || [],
          improvements: qa.improvements || [],
        });
      }
    }
  }

  if (projectQAs.length === 0) {
    throw new Error('当前还没有包含项目/实习深挖的面试记录，请先完成至少一场面试复盘。');
  }

  const profileLines = [];
  if (Array.isArray(profile?.projects) && profile.projects.length > 0) {
    for (const p of profile.projects) {
      profileLines.push(
        `【项目：${p.name} (${p.url || ''})】\n简介：${p.summary || ''}\n重难点与现状：${p.highlights || p.fetchedContent?.slice(0, 3000) || ''}`
      );
    }
  } else if (profile?.resumeText) {
    profileLines.push(`【简历】\n${profile.resumeText.slice(0, 4000)}`);
  }

  const sys = `你是资深互联网大厂技术架构师与校招导师。
用户在多场真实大厂面试中，被各位面试官针对他的个人项目提出了很多质疑、边界追问和工程提升建议。
请你结合用户的【真实项目现状】和【所有面试官的项目追问与扣分点】，按项目分组提炼出一份**可落地的项目迭代升级路线图**！

严格返回如下 JSON：
{
  "overallAdvice": "120字以内总结：纵观所有面试官反馈，你的项目目前最共性、最值得优先投入时间改造的工程短板是什么",
  "projectGroups": [
    {
      "projectName": "项目名称（与知识库中的项目名对齐，如 Cordon 语义事务 / SkillSmith / diet-agent / petal / 秒杀系统）",
      "mentionedBy": ["快手", "阿里"],
      "suggestions": [
        {
          "id": "u1",
          "priority": "high | medium | low",
          "title": "具体的项目改造/升级方向标题",
          "sources": ["快手一面", "阿里一面"],
          "interviewerConcern": "面试官当时提出了什么质疑、边界场景或优化建议",
          "currentGap": "对照当前项目真实实现，现状卡在哪里/缺什么",
          "upgradeSteps": [
            "具体可落地的改造步骤1（明确改哪个模块、用什么技术方案）",
            "具体可落地的改造步骤2（怎么构造对比实验/压测指标验证效果）"
          ],
          "resumeUpgradeLine": "完成这项改造后，可以直接写进简历或下次面试脱稿讲的 1 句话硬核成果模板（用 [实测数据] 占位，不编造假数据）"
        }
      ]
    }
  ]
}

要求：
1. 只提炼**真正能帮项目加分、解决面试官高频质疑**的工程升级点，不要泛泛而谈。
2. 优先把多家公司都质疑到的痛点标为 high 优先级，排在最前面。
3. 严格基于用户提供的真实项目架构给改造方案，具备可直接动手写代码的可执行性。`;

  const usr = `${profileLines.join('\n\n')}\n\n========== 【历次面试官针对项目的追问、质疑与失分记录（共 ${projectQAs.length} 条）】 ==========\n${JSON.stringify(projectQAs)}`;
  const parsed = await callConfiguredJsonLLM(settings, sys, usr);

  const projectGroups = Array.isArray(parsed.projectGroups)
    ? parsed.projectGroups.map((g) => ({
        projectName: String(g.projectName || '未分类项目'),
        mentionedBy: Array.isArray(g.mentionedBy) ? g.mentionedBy.map(String) : [],
        suggestions: Array.isArray(g.suggestions)
          ? g.suggestions.map((s, idx) => ({
              id: String(s.id || `u-${idx + 1}`),
              priority: ['high', 'medium', 'low'].includes(s.priority) ? s.priority : 'medium',
              title: String(s.title || ''),
              sources: Array.isArray(s.sources) ? s.sources.map(String) : [],
              interviewerConcern: String(s.interviewerConcern || ''),
              currentGap: String(s.currentGap || ''),
              upgradeSteps: Array.isArray(s.upgradeSteps) ? s.upgradeSteps.map(String) : [],
              resumeUpgradeLine: String(s.resumeUpgradeLine || ''),
            }))
          : [],
      }))
    : [];

  return {
    generatedAt: new Date().toISOString(),
    totalReviews: reviews.filter((r) => r.analysis?.qaList?.length).length,
    totalProjectQAs: projectQAs.length,
    overallAdvice: String(parsed.overallAdvice || ''),
    projectGroups,
  };
}

export async function analyzeInterview(
  review,
  settings,
  onProgress = () => {},
  onTranscript = () => {},
  profile = null
) {
  if (settings.provider === 'gemini') {
    return analyzeWithGemini(review, settings, onProgress, profile);
  }
  if (settings.provider === 'openai') {
    return analyzeWithOpenAI(review, settings, onProgress, onTranscript, profile);
  }
  return analyzeWithDemo(review, onProgress);
}
