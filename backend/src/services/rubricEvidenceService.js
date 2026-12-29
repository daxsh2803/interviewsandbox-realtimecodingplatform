const crypto = require('crypto');
const db = require('../db');

const MAX_DESC_CHARS = 400;
const MAX_CODE_CHARS = 1200;
const MAX_ERROR_CHARS = 300;
const MAX_NOTES_CHARS = 1500;
const MAX_SUBMISSIONS_DETAIL = 12;
const MAX_INTEGRITY_EVENTS = 25;

const truncateText = (val, maxLen) => {
  if (typeof val !== 'string') return '';
  const cleaned = val.replace(/\r\n/g, '\n').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen)}\n... [truncated]`;
};

const slugify = (str) => {
  const s = String(str || 'problem')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return s || 'problem';
};

const countLines = (code) => {
  if (typeof code !== 'string' || code.length === 0) return 0;
  return code.replace(/\r\n/g, '\n').split('\n').length;
};

const computeLineDiffStats = (beforeCode, afterCode) => {
  const beforeLines = typeof beforeCode === 'string' && beforeCode.length > 0
    ? beforeCode.replace(/\r\n/g, '\n').split('\n')
    : [];
  const afterLines = typeof afterCode === 'string' && afterCode.length > 0
    ? afterCode.replace(/\r\n/g, '\n').split('\n')
    : [];

  const beforeSet = new Map();
  for (const line of beforeLines) {
    const k = line.trim();
    if (!k) continue;
    beforeSet.set(k, (beforeSet.get(k) || 0) + 1);
  }

  let matched = 0;
  for (const line of afterLines) {
    const k = line.trim();
    if (!k) continue;
    const count = beforeSet.get(k) || 0;
    if (count > 0) {
      matched++;
      beforeSet.set(k, count - 1);
    }
  }

  const nonEmptyBefore = beforeLines.filter((l) => l.trim().length > 0).length;
  const nonEmptyAfter = afterLines.filter((l) => l.trim().length > 0).length;
  return {
    initialLines: countLines(beforeCode),
    finalLines: countLines(afterCode),
    addedLines: Math.max(0, nonEmptyAfter - matched),
    removedLines: Math.max(0, nonEmptyBefore - matched),
    changed: (beforeCode || '') !== (afterCode || ''),
  };
};

/**
 * Aggregates strictly persisted, redacted, token-budgeted session evidence for an interview.
 * Never includes driver_code or hidden test case inputs/expected outputs/outputs.
 */
async function buildRubricEvidence(interviewId, interviewerId = null) {
  const interviewRes = await db.query(
    `SELECT id, title, status, duration_minutes, started_at, ended_at
     FROM interviews WHERE id = $1`,
    [interviewId]
  );

  if (!interviewRes?.rows?.length) {
    const err = new Error('Interview not found');
    err.status = 404;
    throw err;
  }

  const interview = interviewRes.rows[0];
  let elapsedMinutes = null;
  if (interview.started_at && interview.ended_at) {
    const diffMs = new Date(interview.ended_at).getTime() - new Date(interview.started_at).getTime();
    if (Number.isFinite(diffMs) && diffMs >= 0) {
      elapsedMinutes = Math.round((diffMs / 60000) * 10) / 10;
    }
  }

  // Problems (explicitly excluding driver_code)
  const problemsRes = await db.query(
    `SELECT p.id, p.title, p.difficulty, p.description, ip.language
     FROM interview_problems ip
     JOIN problems p ON ip.problem_id = p.id
     WHERE ip.interview_id = $1
     ORDER BY p.title ASC`,
    [interviewId]
  );
  const problems = problemsRes?.rows || [];
  const problemById = new Map(problems.map((p) => [p.id, p]));

  // Execution runs summary (no hidden test data exists in code_executions)
  let execRows = [];
  try {
    const execRes = await db.query(
      `SELECT id, problem_id, language, status, stderr, execution_time_ms, memory_bytes, created_at
       FROM code_executions
       WHERE interview_id = $1
       ORDER BY created_at ASC`,
      [interviewId]
    );
    execRows = execRes?.rows || [];
  } catch (_) {}

  // Submissions summary (redacting ALL is_hidden = true inputs/expected/outputs)
  let subRows = [];
  try {
    const subRes = await db.query(
      `SELECT s.id, s.problem_id, s.language, s.status, s.source_code, s.created_at,
              COUNT(sr.id)::int AS total_count,
              COUNT(sr.id) FILTER (WHERE sr.status = 'Accepted')::int AS passed_count,
              MAX(sr.execution_time_ms)::int AS max_time_ms,
              MAX(sr.memory_bytes)::int AS max_memory_bytes
       FROM submissions s
       LEFT JOIN submission_results sr ON sr.submission_id = s.id
       WHERE s.interview_id = $1
       GROUP BY s.id
       ORDER BY s.created_at ASC`,
      [interviewId]
    );
    subRows = subRes?.rows || [];
  } catch (_) {}

  // Code snapshots for initial vs final evolution
  let snapRows = [];
  try {
    const snapRes = await db.query(
      `SELECT id, problem_id, code, language, trigger_type, created_at
       FROM interview_code_snapshots
       WHERE interview_id = $1
       ORDER BY created_at ASC, id ASC`,
      [interviewId]
    );
    snapRows = snapRes?.rows || [];
  } catch (_) {}

  // Integrity telemetry events
  let integrityRows = [];
  try {
    const intRes = await db.query(
      `SELECT id, event_type, metadata, created_at
       FROM interview_integrity_events
       WHERE interview_id = $1
       ORDER BY created_at ASC, id ASC`,
      [interviewId]
    );
    integrityRows = intRes?.rows || [];
  } catch (_) {}

  // Interviewer-authored notes (strictly private context)
  let interviewerNotes = '';
  try {
    const evalNotesRes = await db.query(
      'SELECT summary_notes FROM interview_evaluations WHERE interview_id = $1 LIMIT 1',
      [interviewId]
    );
    if (evalNotesRes?.rows?.[0]?.summary_notes) {
      interviewerNotes = evalNotesRes.rows[0].summary_notes;
    } else if (interviewerId) {
      const legacyNotesRes = await db.query(
        'SELECT notes FROM interviewer_notes WHERE interview_id = $1 AND interviewer_id = $2',
        [interviewId, interviewerId]
      );
      if (legacyNotesRes?.rows?.[0]?.notes) {
        interviewerNotes = legacyNotesRes.rows[0].notes;
      }
    }
  } catch (_) {}

  const validRefIds = new Set();

  // Build execution error class counts per problem
  const errorCountsByProblem = new Map();
  const runCountByProblem = new Map();
  const languagesUsedSet = new Set();

  for (const ex of execRows) {
    if (ex.language) languagesUsedSet.add(ex.language);
    runCountByProblem.set(ex.problem_id, (runCountByProblem.get(ex.problem_id) || 0) + 1);
    if (ex.status && ex.status !== 'Accepted' && ex.status !== 'Processing') {
      const map = errorCountsByProblem.get(ex.problem_id) || {};
      map[ex.status] = (map[ex.status] || 0) + 1;
      errorCountsByProblem.set(ex.problem_id, map);
    }
  }

  // Assign deterministic compact IDs to submissions
  const submissionSummaries = subRows.map((sub, idx) => {
    const refId = `SUB-${idx + 1}`;
    validRefIds.add(refId);
    if (sub.language) languagesUsedSet.add(sub.language);

    const prob = problemById.get(sub.problem_id);
    if (sub.status && sub.status !== 'Accepted' && sub.status !== 'Processing') {
      const map = errorCountsByProblem.get(sub.problem_id) || {};
      map[sub.status] = (map[sub.status] || 0) + 1;
      errorCountsByProblem.set(sub.problem_id, map);
    }

    return {
      refId,
      problemId: sub.problem_id,
      problemTitle: prob?.title || 'Unknown Problem',
      language: sub.language || 'javascript',
      status: sub.status,
      passedRatio: `${sub.passed_count ?? 0}/${sub.total_count ?? 0}`,
      passedCount: sub.passed_count ?? 0,
      totalCount: sub.total_count ?? 0,
      maxTimeMs: sub.max_time_ms ?? null,
      maxMemoryKb: sub.max_memory_bytes ?? null,
      createdAt: sub.created_at,
    };
  });

  // Keep only the most recent N detailed submissions to stay inside token budget
  const recentSubmissions = submissionSummaries.slice(-MAX_SUBMISSIONS_DETAIL);

  // Build per-problem summaries + code evolution
  const problemSummaries = problems.map((prob) => {
    if (prob.language) languagesUsedSet.add(prob.language);
    const slug = slugify(prob.title);
    const probSubs = submissionSummaries.filter((s) => s.problemId === prob.id);
    const latestSub = probSubs[probSubs.length - 1] || null;
    const bestSub = probSubs.reduce((best, cur) => {
      if (!best) return cur;
      if (cur.status === 'Accepted' && best.status !== 'Accepted') return cur;
      if (cur.passedCount > best.passedCount) return cur;
      return best;
    }, null);

    const probSnaps = snapRows.filter((s) => s.problem_id === prob.id);
    const initialSnap = probSnaps[0] || null;
    const finalSnap = probSnaps[probSnaps.length - 1] || null;

    let initialSnapRef = null;
    let finalSnapRef = null;
    if (initialSnap) {
      initialSnapRef = `SNAP-initial-${slug}`;
      validRefIds.add(initialSnapRef);
    }
    if (finalSnap) {
      finalSnapRef = `SNAP-final-${slug}`;
      validRefIds.add(finalSnapRef);
    }

    const latestRunWithErr = execRows
      .filter((e) => e.problem_id === prob.id && e.stderr && String(e.stderr).trim())
      .slice(-1)[0];

    const finalCodeRaw = finalSnap?.code ?? subRows.filter((s) => s.problem_id === prob.id).slice(-1)[0]?.source_code ?? '';
    const initialCodeRaw = initialSnap?.code ?? '';

    const diffStats = computeLineDiffStats(initialCodeRaw, finalCodeRaw);

    return {
      problemId: prob.id,
      title: prob.title,
      difficulty: prob.difficulty,
      language: finalSnap?.language || latestSub?.language || prob.language || 'javascript',
      descriptionExcerpt: truncateText(prob.description, MAX_DESC_CHARS),
      runCount: runCountByProblem.get(prob.id) || 0,
      submitCount: probSubs.length,
      finalStatus: latestSub?.status || (runCountByProblem.get(prob.id) ? 'RUN_ONLY' : 'NO_ATTEMPT'),
      bestStatus: bestSub?.status || null,
      bestPassRatio: bestSub?.passedRatio || null,
      bestRuntimeMs: bestSub?.maxTimeMs ?? null,
      bestMemoryKb: bestSub?.maxMemoryKb ?? null,
      errorClassCounts: errorCountsByProblem.get(prob.id) || {},
      latestStderrExcerpt: latestRunWithErr ? truncateText(latestRunWithErr.stderr, MAX_ERROR_CHARS) : null,
      codeEvolution: {
        snapshotCount: probSnaps.length,
        initialRefId: initialSnapRef,
        finalRefId: finalSnapRef,
        ...diffStats,
        initialCodeExcerpt: initialSnap ? truncateText(initialCodeRaw, Math.min(600, MAX_CODE_CHARS)) : null,
        finalCodeExcerpt: finalCodeRaw ? truncateText(finalCodeRaw, MAX_CODE_CHARS) : null,
      },
    };
  });

  // Integrity telemetry summary
  let tabSwitches = 0;
  let windowBlurs = 0;
  let largePastes = 0;
  let totalAwayMs = 0;
  const integrityTimeline = [];

  integrityRows.forEach((ev, idx) => {
    const type = ev.event_type;
    const dur = Number(ev.metadata?.durationMs) || 0;
    if (type === 'TAB_HIDDEN') {
      tabSwitches++;
      validRefIds.add('INT-tab-switch');
    } else if (type === 'TAB_RETURNED') {
      totalAwayMs += dur;
    } else if (type === 'WINDOW_BLUR') {
      windowBlurs++;
      totalAwayMs += dur;
      validRefIds.add('INT-window-blur');
    } else if (type === 'LARGE_PASTE') {
      largePastes++;
      validRefIds.add('INT-large-paste');
    }

    if (idx < MAX_INTEGRITY_EVENTS) {
      const refId = `INT-${idx + 1}`;
      validRefIds.add(refId);
      integrityTimeline.push({
        refId,
        type,
        durationMs: dur || null,
        charCount: ev.metadata?.charCount ?? null,
        lineCount: ev.metadata?.lineCount ?? null,
        createdAt: ev.created_at,
      });
    }
  });

  const truncatedNotes = truncateText(interviewerNotes, MAX_NOTES_CHARS);
  if (truncatedNotes) {
    validRefIds.add('NOTE-interviewer');
  }

  // Canonical evidence object (strictly deterministic for SHA-256 hash)
  const evidence = {
    session: {
      interviewId: interview.id,
      title: interview.title,
      status: interview.status,
      durationMinutes: Number(interview.duration_minutes) || 45,
      elapsedMinutes,
      languagesUsed: Array.from(languagesUsedSet).sort(),
      totalRuns: execRows.length,
      totalSubmissions: subRows.length,
      totalSnapshots: snapRows.length,
    },
    problems: problemSummaries,
    recentSubmissions,
    integrity: {
      summary: {
        tabSwitches,
        windowBlurs,
        largePastes,
        totalAwayMs,
        totalEvents: integrityRows.length,
      },
      events: integrityTimeline,
    },
    interviewerNotes: truncatedNotes
      ? { refId: 'NOTE-interviewer', text: truncatedNotes }
      : null,
  };

  const canonicalString = JSON.stringify(evidence);
  const evidenceHash = crypto
    .createHash('sha256')
    .update(canonicalString)
    .digest('hex');

  return {
    evidence,
    evidenceHash,
    validRefIds: Array.from(validRefIds).sort(),
    hasSubmissions: subRows.length > 0,
    hasCode: snapRows.length > 0 || subRows.length > 0,
  };
}

module.exports = {
  buildRubricEvidence,
  computeLineDiffStats,
  truncateText,
};
