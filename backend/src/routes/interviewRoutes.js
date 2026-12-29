const express = require('express');
const router = express.Router();
const interviewController = require('../controllers/interviewController');
const { requireAuth } = require('../middleware/authMiddleware');
const { requireInterviewRole, requireParticipant } = require('../middleware/roleMiddleware');

router.use(requireAuth);

router.post('/', interviewController.createInterview);
router.get('/', interviewController.getInterviews);

// Participant required for viewing interview details
router.get('/:id', requireParticipant, interviewController.getInterviewById);

// INTERVIEWER role required for management endpoints
const interviewerOnly = requireInterviewRole('INTERVIEWER');

router.post('/:id/participants', interviewerOnly, interviewController.addParticipant);
router.post('/:id/problems', interviewerOnly, interviewController.assignProblem);
router.delete('/:id/problems/:problemId', interviewerOnly, interviewController.removeProblem);
router.patch('/:id/status', interviewerOnly, interviewController.updateStatus);
router.post('/:id/timer/extend', interviewerOnly, interviewController.extendTimer);

router.post('/:id/lock', interviewerOnly, interviewController.setLock);
router.get('/:id/lock', requireParticipant, interviewController.getLock);

router.post('/:id/active-problem', interviewerOnly, interviewController.setActiveProblem);
router.get('/:id/active-problem', requireParticipant, interviewController.getActiveProblem);
router.put('/:id/problems/:problemId/language', requireParticipant, interviewController.setProblemLanguage);

const executionController = require('../controllers/executionController');
const submissionController = require('../controllers/submissionController');
const testCaseController = require('../controllers/testCaseController');
const { executionRateLimiter, submissionRateLimiter, aiDraftRateLimiter } = require('../middleware/rateLimiter');

router.post('/:id/execute', requireParticipant, executionRateLimiter, executionController.executeCode);

// Submission API
router.post('/:id/problems/:problemId/submit', requireParticipant, submissionRateLimiter, submissionController.submitCode);

// Test case APIs
router.get('/:id/problems/:problemId/test-cases', interviewerOnly, testCaseController.getTestCases);
router.post('/:id/problems/:problemId/test-cases', interviewerOnly, testCaseController.createTestCase);
router.delete('/:id/problems/:problemId/test-cases/:testCaseId', interviewerOnly, testCaseController.deleteTestCase);

const reportController = require('../controllers/reportController');
const integrityController = require('../controllers/integrityController');

// Report, Evaluation, Integrity, Playback, & Whiteboard APIs
router.get('/:id/report', interviewerOnly, reportController.getInterviewReport);
router.get('/:id/history', interviewerOnly, reportController.getInterviewReport); // Alias
router.get('/:id/submissions', requireParticipant, submissionController.getSubmissions);
router.get('/:id/snapshots', requireParticipant, reportController.getSnapshots);
router.get('/:id/playback', interviewerOnly, reportController.getPlayback);
router.get('/:id/integrity-events', interviewerOnly, integrityController.getIntegrityEvents);

const whiteboardController = require('../controllers/whiteboardController');
router.get('/:id/whiteboard', requireParticipant, whiteboardController.getWhiteboard);
router.put('/:id/whiteboard', requireParticipant, whiteboardController.upsertWhiteboard);

// Interviewer Evaluation & Notes APIs
router.get('/:id/evaluation', interviewerOnly, reportController.getEvaluation);
router.put('/:id/evaluation', interviewerOnly, reportController.upsertEvaluation);
router.get('/:id/notes', interviewerOnly, reportController.getNotes);
router.put('/:id/notes', interviewerOnly, reportController.upsertNotes);

// Interviewer-only AI Rubric Draft APIs (Groq)
const aiDraftController = require('../controllers/aiDraftController');
router.get('/:id/ai-draft', interviewerOnly, aiDraftController.getAiDraft);
router.post('/:id/ai-draft', interviewerOnly, aiDraftRateLimiter, aiDraftController.generateAiDraft);

module.exports = router;
