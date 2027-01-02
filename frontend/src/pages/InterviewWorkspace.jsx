import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Copy, Check, X } from 'lucide-react';
import { interviewApi } from '../api/interviewApi';
import { apiClient } from '../api/client';
import { getSocket } from '../api/socketClient';
import { WorkspaceHeader } from '../components/WorkspaceHeader';
import { ProblemPanel } from '../components/ProblemPanel';
import { CodeEditor } from '../components/CodeEditor';
import { ExecutionPanel } from '../components/ExecutionPanel';
import { InviteParticipantModal } from '../components/InviteParticipantModal';
import { InterviewerNotesDrawer } from '../components/InterviewerNotesDrawer';
import { IntegrityDrawer } from '../components/IntegrityDrawer';
import { CodePlayback } from '../components/CodePlayback';
import { TestCaseManagerModal } from '../components/TestCaseManagerModal';
import { VideoCallOverlay } from '../components/VideoCallOverlay';
import { useWebRTC } from '../hooks/useWebRTC';
import { useYjsProvider } from '../api/useYjsProvider';
import { useAuth } from '../context/AuthContext';

const WhiteboardPanel = lazy(() => import('../components/WhiteboardPanel'));

const SPLIT_LEFT_STORAGE_KEY = 'interviewsandbox:workspaceLeftPct';
const SPLIT_CONSOLE_STORAGE_KEY = 'interviewsandbox:workspaceConsolePct';
const DEFAULT_LEFT_PCT = 40;
const DEFAULT_CONSOLE_PCT = 34;

const clampNumber = (val, min, max, fallback) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

const loadStoredNumber = (key, min, max, fallback) => {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return clampNumber(raw, min, max, fallback);
  } catch (_) {
    return fallback;
  }
};

const getStoredLanguage = (interviewId, problemId) => {
  if (!interviewId || !problemId) return null;
  try {
    return window.localStorage.getItem(`interview_lang:${interviewId}:${problemId}`);
  } catch (_) {
    return null;
  }
};

const saveStoredLanguage = (interviewId, problemId, lang) => {
  if (!interviewId || !problemId || !lang) return;
  try {
    window.localStorage.setItem(`interview_lang:${interviewId}:${problemId}`, lang);
  } catch (_) {}
};

export const InterviewWorkspace = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const [interview, setInterview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [editorLocked, setEditorLocked] = useState(false);
  const [activities, setActivities] = useState([]);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showNotesDrawer, setShowNotesDrawer] = useState(false);
  const [showIntegrityDrawer, setShowIntegrityDrawer] = useState(false);
  const [showPlaybackModal, setShowPlaybackModal] = useState(false);
  const [playbackAvailable, setPlaybackAvailable] = useState(false);
  const [showTestCasesModal, setShowTestCasesModal] = useState(false);
  const [integrityEvents, setIntegrityEvents] = useState([]);
  const [integritySummary, setIntegritySummary] = useState({
    tabSwitches: 0,
    windowBlurs: 0,
    largePastes: 0,
    totalAwayMs: 0,
    totalEvents: 0
  });
  
  // Socket and Presence state
  const [socketStatus, setSocketStatus] = useState('Disconnected');
  const [isInterviewJoined, setIsInterviewJoined] = useState(false);
  const [participants, setParticipants] = useState([]);

  const [activeProblemId, setActiveProblemId] = useState(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [extendingTimer, setExtendingTimer] = useState(false);

  // Resizable split pane layout state (persisted in localStorage)
  const [leftWidthPct, setLeftWidthPct] = useState(() =>
    loadStoredNumber(SPLIT_LEFT_STORAGE_KEY, 22, 65, DEFAULT_LEFT_PCT)
  );
  const [consoleHeightPct, setConsoleHeightPct] = useState(() =>
    loadStoredNumber(SPLIT_CONSOLE_STORAGE_KEY, 20, 68, DEFAULT_CONSOLE_PCT)
  );
  const [draggingPane, setDraggingPane] = useState(null); // 'horizontal' | 'vertical' | null

  // Demo banner state
  const [demoBannerDismissed, setDemoBannerDismissed] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Editor & Whiteboard mode state (backend PG + Redis is source of truth per problem)
  const [workspaceMode, setWorkspaceMode] = useState('code'); // 'code' | 'whiteboard'
  const [whiteboardOpened, setWhiteboardOpened] = useState(false);
  const [problemLanguages, setProblemLanguages] = useState({});
  const [language, setLanguage] = useState('javascript');

  const handleChangeWorkspaceMode = useCallback((mode) => {
    setWorkspaceMode(mode);
    if (mode === 'whiteboard') {
      setWhiteboardOpened(true);
    }
  }, []);

  const webrtc = useWebRTC({
    interviewId: id,
    displayName: user?.name || user?.email || 'Participant',
    isJoined: isInterviewJoined,
  });

  const workspaceMainRef = useRef(null);
  const workspaceRightRef = useRef(null);
  const activeProblemIdRef = useRef(activeProblemId);
  activeProblemIdRef.current = activeProblemId;
  const problemLanguagesRef = useRef(problemLanguages);
  problemLanguagesRef.current = problemLanguages;
  const interviewRef = useRef(interview);
  interviewRef.current = interview;

  useEffect(() => {
    let isMounted = true;
    const activeSocket = getSocket();

    const handleConnect = () => {
      if (!isMounted) return;
      setSocketStatus('Connected');
      setIsInterviewJoined(false);
      activeSocket.emit('interview:join', { interviewId: id });
    };

    const handleDisconnect = () => {
      if (!isMounted) return;
      setSocketStatus('Disconnected');
      setIsInterviewJoined(false);
    };

    const syncClockOffset = (serverNow) => {
      if (!serverNow) return;
      const serverMs = new Date(serverNow).getTime();
      if (Number.isFinite(serverMs)) {
        setClockOffsetMs(serverMs - Date.now());
      }
    };

    const handleInterviewJoined = (payload) => {
      if (!isMounted) return;
      console.log(payload?.message);
      setIsInterviewJoined(true);
      if (payload?.serverNow) syncClockOffset(payload.serverNow);
      if (payload?.timer_ends_at !== undefined || payload?.started_at !== undefined) {
        setInterview((prev) => prev ? {
          ...prev,
          status: payload.status || prev.status,
          started_at: payload.started_at ?? prev.started_at,
          timer_ends_at: payload.timer_ends_at ?? prev.timer_ends_at,
          duration_minutes: payload.duration_minutes ?? prev.duration_minutes
        } : prev);
      }
    };

    const handleTimerUpdated = (payload) => {
      if (!isMounted || !payload) return;
      if (payload.serverNow) syncClockOffset(payload.serverNow);
      setInterview((prev) => prev ? {
        ...prev,
        status: payload.status || prev.status,
        started_at: payload.started_at ?? prev.started_at,
        timer_ends_at: payload.timer_ends_at ?? prev.timer_ends_at,
        duration_minutes: payload.duration_minutes ?? prev.duration_minutes
      } : prev);
    };

    const handlePresence = (payload) => {
      if (!isMounted) return;
      setParticipants(prev => {
        if (payload.connected) {
          const existing = prev.find(p => p.userId === payload.userId);
          if (existing) return prev;
          return [...prev, payload];
        } else {
          return prev.filter(p => p.userId !== payload.userId);
        }
      });
    };

    const handleEditorLock = () => isMounted && setEditorLocked(true);
    const handleEditorUnlock = () => isMounted && setEditorLocked(false);
    const resolveLanguageForProblem = (probId, problemsList) => {
      if (!probId) return 'javascript';
      const fromMap = problemLanguagesRef.current[probId];
      if (fromMap) return fromMap;
      const probObj = (problemsList || interviewRef.current?.problems || []).find((p) => p.id === probId);
      if (probObj?.language) return probObj.language;
      return getStoredLanguage(id, probId) || 'javascript';
    };

    const mergeAssignedProblem = (incomingProblem) => {
      if (!incomingProblem) return null;
      const normalizedId = incomingProblem.id || incomingProblem.problem_id;
      if (!normalizedId) return null;
      const normalizedProblem = {
        ...incomingProblem,
        id: normalizedId,
        language: incomingProblem.language || 'javascript'
      };
      setInterview((prev) => {
        if (!prev) return prev;
        const existingList = prev.problems || [];
        const idx = existingList.findIndex((p) => p.id === normalizedId);
        if (idx >= 0) {
          const updatedList = [...existingList];
          updatedList[idx] = { ...updatedList[idx], ...normalizedProblem };
          return { ...prev, problems: updatedList };
        }
        return { ...prev, problems: [...existingList, normalizedProblem] };
      });
      setProblemLanguages((prev) => ({
        ...prev,
        [normalizedId]: prev[normalizedId] || normalizedProblem.language
      }));
      return normalizedProblem;
    };

    const handleProblemAssignedSocket = (payload) => {
      if (!isMounted || !payload?.problem) return;
      mergeAssignedProblem(payload.problem);
    };

    const handleProblemPushed = (payload) => {
      if (!isMounted || !payload?.problemId) return;
      const merged = payload.problem ? mergeAssignedProblem(payload.problem) : null;
      const known = merged || interviewRef.current?.problems?.find((p) => p.id === payload.problemId);
      if (!known) {
        interviewApi.getInterviewById(id)
          .then((res) => {
            if (!isMounted || !res?.interview) return;
            setInterview(res.interview);
            const found = res.interview.problems?.find((p) => p.id === payload.problemId);
            if (found?.language) {
              setProblemLanguages((prev) => ({ ...prev, [payload.problemId]: found.language }));
              setLanguage(found.language);
            }
          })
          .catch(() => {});
      }
      setLanguage(
        merged?.language || resolveLanguageForProblem(payload.problemId)
      );
      setActiveProblemId(payload.problemId);
    };
    const handleLanguageUpdated = (payload) => {
      if (!isMounted || !payload?.problemId || !payload?.language) return;
      setProblemLanguages((prev) => ({ ...prev, [payload.problemId]: payload.language }));
      saveStoredLanguage(id, payload.problemId, payload.language);
      if (payload.problemId === activeProblemIdRef.current) {
        setLanguage(payload.language);
      }
    };
    const handleInterviewEnded = () => {
      if (!isMounted) return;
      setInterview(prev => ({ ...prev, status: 'COMPLETED' }));
      setEditorLocked(true);
    };
    const handleActivity = (payload) => {
      if (!isMounted) return;
      setActivities(prev => [payload, ...prev].slice(0, 50));
    };
    const handleIntegrityLogged = (ev) => {
      if (!isMounted || !ev) return;
      setIntegrityEvents((prev) => [...prev, ev]);
      setIntegritySummary((prev) => {
        const dur = Number(ev.metadata?.durationMs) || 0;
        return {
          tabSwitches: prev.tabSwitches + (ev.event_type === 'TAB_HIDDEN' ? 1 : 0),
          windowBlurs: prev.windowBlurs + (ev.event_type === 'WINDOW_BLUR' ? 1 : 0),
          largePastes: prev.largePastes + (ev.event_type === 'LARGE_PASTE' ? 1 : 0),
          totalAwayMs: prev.totalAwayMs + ((ev.event_type === 'TAB_RETURNED' || ev.event_type === 'WINDOW_BLUR') ? dur : 0),
          totalEvents: prev.totalEvents + 1
        };
      });
    };
    const handlePlaybackUpdated = () => {
      if (!isMounted) return;
      setPlaybackAvailable(true);
    };
    const handleError = (payload) => {
      if (!isMounted) return;
      setError(payload?.message);
      setIsInterviewJoined(false);
      activeSocket.disconnect();
    };

    activeSocket.on('connect', handleConnect);
    activeSocket.on('disconnect', handleDisconnect);
    activeSocket.on('interview:joined', handleInterviewJoined);
    activeSocket.on('interview:presence', handlePresence);
    activeSocket.on('interview:editor-lock', handleEditorLock);
    activeSocket.on('interview:editor-unlock', handleEditorUnlock);
    activeSocket.on('interview:problem-assigned', handleProblemAssignedSocket);
    activeSocket.on('problem:pushed', handleProblemPushed);
    activeSocket.on('interview:language-updated', handleLanguageUpdated);
    activeSocket.on('interview:timer-updated', handleTimerUpdated);
    activeSocket.on('interview:ended', handleInterviewEnded);
    activeSocket.on('interview:activity', handleActivity);
    activeSocket.on('interview:integrity-logged', handleIntegrityLogged);
    activeSocket.on('interview:playback-updated', handlePlaybackUpdated);
    activeSocket.on('interview:error', handleError);

    const fetchInterviewAndConnect = async () => {
      try {
        const [data, meData] = await Promise.all([
          interviewApi.getInterviewById(id),
          apiClient('/auth/me')
        ]);
        if (!isMounted) return;
        const fetchedInterview = data.interview;
        if (data?.serverNow) syncClockOffset(data.serverNow);
        setInterview(fetchedInterview);

        const serverLangMap = {};
        for (const prob of fetchedInterview.problems || []) {
          if (prob?.id && prob?.language) {
            serverLangMap[prob.id] = prob.language;
            saveStoredLanguage(id, prob.id, prob.language);
          }
        }
        setProblemLanguages((prev) => ({ ...prev, ...serverLangMap }));
        
        const participant = fetchedInterview.participants?.find(p => p.id === meData?.user?.id);
        if (participant) {
          setUserRole(participant.role);
          if (participant.role === 'INTERVIEWER') {
            interviewApi.getIntegrityEvents(id)
              .then((intData) => {
                if (!isMounted) return;
                setIntegrityEvents(intData?.events || []);
                if (intData?.summary) setIntegritySummary(intData.summary);
              })
              .catch(() => {});
            interviewApi.getPlayback(id)
              .then((pbData) => {
                if (!isMounted) return;
                if ((pbData?.snapshots || []).length > 0) {
                  setPlaybackAvailable(true);
                }
              })
              .catch(() => {});
          }
        }
        
        try {
          const lockData = await interviewApi.getLock(id);
          if (isMounted) setEditorLocked(lockData.locked);
        } catch (e) {}

        let resolvedProblemId = null;
        try {
          const activeProbData = await interviewApi.getActiveProblem(id);
          if (!isMounted) return;
          if (activeProbData.problemId) {
            resolvedProblemId = activeProbData.problemId;
          } else if (fetchedInterview.problems && fetchedInterview.problems.length > 0) {
            resolvedProblemId = fetchedInterview.problems[0].id;
          }
        } catch (e) {
          if (isMounted && fetchedInterview.problems && fetchedInterview.problems.length > 0) {
            resolvedProblemId = fetchedInterview.problems[0].id;
          }
        }

        if (isMounted && resolvedProblemId) {
          const hydratedLang =
            serverLangMap[resolvedProblemId] ||
            getStoredLanguage(id, resolvedProblemId) ||
            'javascript';
          setLanguage(hydratedLang);
          setActiveProblemId(resolvedProblemId);
        }

        if (activeSocket.connected) {
          handleConnect();
        } else {
          activeSocket.connect();
        }

      } catch (err) {
        if (isMounted) setError(err.message || 'Failed to load interview');
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    
    fetchInterviewAndConnect();

    return () => {
      isMounted = false;
      activeSocket.emit('interview:leave');
      activeSocket.off('connect', handleConnect);
      activeSocket.off('disconnect', handleDisconnect);
      activeSocket.off('interview:joined', handleInterviewJoined);
      activeSocket.off('interview:presence', handlePresence);
      activeSocket.off('interview:editor-lock', handleEditorLock);
      activeSocket.off('interview:editor-unlock', handleEditorUnlock);
      activeSocket.off('interview:problem-assigned', handleProblemAssignedSocket);
      activeSocket.off('problem:pushed', handleProblemPushed);
      activeSocket.off('interview:language-updated', handleLanguageUpdated);
      activeSocket.off('interview:timer-updated', handleTimerUpdated);
      activeSocket.off('interview:ended', handleInterviewEnded);
      activeSocket.off('interview:activity', handleActivity);
      activeSocket.off('interview:integrity-logged', handleIntegrityLogged);
      activeSocket.off('interview:playback-updated', handlePlaybackUpdated);
      activeSocket.off('interview:error', handleError);
      activeSocket.disconnect();
      setIsInterviewJoined(false);
    };
  }, [id]);

  // Silent candidate integrity telemetry (active strictly for CANDIDATE while IN_PROGRESS)
  const hiddenStartRef = useRef(null);
  const lastVisibilityChangeRef = useRef(0);
  const blurStartRef = useRef(null);
  const lastPasteEmitRef = useRef(0);

  useEffect(() => {
    if (userRole !== 'CANDIDATE' || interview?.status !== 'IN_PROGRESS' || !isInterviewJoined) {
      return;
    }

    const socket = getSocket();
    if (!socket) return;

    const handleVisibilityChange = () => {
      const now = Date.now();
      lastVisibilityChangeRef.current = now;
      if (document.visibilityState === 'hidden') {
        hiddenStartRef.current = now;
        blurStartRef.current = null;
        socket.emit('interview:integrity-event', {
          eventType: 'TAB_HIDDEN',
          metadata: {}
        });
      } else if (document.visibilityState === 'visible') {
        const started = hiddenStartRef.current;
        hiddenStartRef.current = null;
        if (started) {
          const durationMs = Math.max(0, now - started);
          socket.emit('interview:integrity-event', {
            eventType: 'TAB_RETURNED',
            metadata: { durationMs }
          });
        }
      }
    };

    const handleWindowBlur = () => {
      const now = Date.now();
      if (now - lastVisibilityChangeRef.current < 1000) return;
      blurStartRef.current = now;
    };

    const handleWindowFocus = () => {
      const now = Date.now();
      if (now - lastVisibilityChangeRef.current < 1000) {
        blurStartRef.current = null;
        return;
      }
      const started = blurStartRef.current;
      blurStartRef.current = null;
      if (started) {
        const durationMs = now - started;
        if (durationMs >= 2000) {
          socket.emit('interview:integrity-event', {
            eventType: 'WINDOW_BLUR',
            metadata: { durationMs }
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [userRole, interview?.status, isInterviewJoined]);

  const handleCandidateLargePaste = useCallback((pasteMeta) => {
    if (userRole !== 'CANDIDATE' || interviewRef.current?.status !== 'IN_PROGRESS' || !isInterviewJoined) {
      return;
    }
    const now = Date.now();
    if (now - lastPasteEmitRef.current < 1000) return;
    lastPasteEmitRef.current = now;
    const socket = getSocket();
    if (socket) {
      socket.emit('interview:integrity-event', {
        eventType: 'LARGE_PASTE',
        metadata: pasteMeta
      });
    }
  }, [userRole, isInterviewJoined]);

  const handleLanguageHydrated = useCallback((hydratedLang, probId) => {
    if (!hydratedLang || !probId) return;
    setProblemLanguages((prev) => ({ ...prev, [probId]: hydratedLang }));
    saveStoredLanguage(id, probId, hydratedLang);
    if (probId === activeProblemIdRef.current) {
      setLanguage(hydratedLang);
    }
  }, [id]);

  const handleUserLanguageChange = useCallback((newLang) => {
    const currentProbId = activeProblemIdRef.current;
    setLanguage(newLang);
    if (!currentProbId) return;

    setProblemLanguages((prev) => ({ ...prev, [currentProbId]: newLang }));
    saveStoredLanguage(id, currentProbId, newLang);

    interviewApi.setProblemLanguage(id, currentProbId, newLang).catch((err) => {
      console.error('Failed to persist language:', err);
    });
  }, [id]);

  const { yDoc, awareness, remoteUsers } = useYjsProvider(
    id,
    activeProblemId,
    socketStatus,
    isInterviewJoined,
    {
      id: user?.id,
      name: user?.name || user?.email,
      email: user?.email,
      role: userRole
    },
    handleLanguageHydrated
  );

  const handleProblemChange = async (probId) => {
    if (!probId) return;
    const targetLang =
      problemLanguagesRef.current[probId] ||
      interviewRef.current?.problems?.find((p) => p.id === probId)?.language ||
      getStoredLanguage(id, probId) ||
      'javascript';

    setLanguage(targetLang);
    setActiveProblemId(probId);

    if (userRole === 'INTERVIEWER') {
      try {
        await interviewApi.setActiveProblem(id, probId);
      } catch (err) {
        console.error('Failed to set active problem:', err);
      }
    }
  };

  const handleProblemAssigned = async (assignedProblemId) => {
    try {
      const data = await interviewApi.getInterviewById(id);
      if (data?.interview) {
        setInterview(data.interview);
        const assignedProb = data.interview.problems?.find((p) => p.id === assignedProblemId);
        const nextLang = assignedProb?.language || getStoredLanguage(id, assignedProblemId) || 'javascript';
        setProblemLanguages((prev) => ({ ...prev, [assignedProblemId]: nextLang }));
        setLanguage(nextLang);
        setActiveProblemId(assignedProblemId);
      }
    } catch (err) {
      console.error('Failed to reload interview after problem assignment:', err);
    }
  };

  const toggleLock = async () => {
    try {
      await interviewApi.setLock(id, !editorLocked);
    } catch (err) {
      console.error('Failed to toggle lock:', err);
    }
  };

  const updateStatus = async (status) => {
    try {
      const res = await interviewApi.updateStatus(id, status);
      if (res?.serverNow) {
        const serverMs = new Date(res.serverNow).getTime();
        if (Number.isFinite(serverMs)) setClockOffsetMs(serverMs - Date.now());
      }
      if (res?.interview) {
        setInterview((prev) => ({ ...prev, ...res.interview }));
      }
    } catch (err) {
      console.error('Failed to update status:', err);
    }
  };

  const handleExtendTimer = async (minutes = 5) => {
    if (extendingTimer) return;
    setExtendingTimer(true);
    try {
      const res = await interviewApi.extendTimer(id, minutes);
      if (res?.serverNow) {
        const serverMs = new Date(res.serverNow).getTime();
        if (Number.isFinite(serverMs)) setClockOffsetMs(serverMs - Date.now());
      }
      if (res?.interview) {
        setInterview((prev) => ({ ...prev, ...res.interview }));
      }
    } catch (err) {
      console.error('Failed to extend timer:', err);
    } finally {
      setExtendingTimer(false);
    }
  };

  const updateLeftPct = useCallback((pct) => {
    const clamped = Math.round(clampNumber(pct, 22, 65, DEFAULT_LEFT_PCT) * 10) / 10;
    setLeftWidthPct(clamped);
    try {
      window.localStorage.setItem(SPLIT_LEFT_STORAGE_KEY, String(clamped));
    } catch (_) {}
  }, []);

  const updateConsolePct = useCallback((pct) => {
    const clamped = Math.round(clampNumber(pct, 20, 68, DEFAULT_CONSOLE_PCT) * 10) / 10;
    setConsoleHeightPct(clamped);
    try {
      window.localStorage.setItem(SPLIT_CONSOLE_STORAGE_KEY, String(clamped));
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (!draggingPane) return;

    const handlePointerMove = (e) => {
      if (draggingPane === 'horizontal' && workspaceMainRef.current) {
        const rect = workspaceMainRef.current.getBoundingClientRect();
        if (rect.width > 0) {
          const pct = ((e.clientX - rect.left) / rect.width) * 100;
          updateLeftPct(pct);
        }
      } else if (draggingPane === 'vertical' && workspaceRightRef.current) {
        const rect = workspaceRightRef.current.getBoundingClientRect();
        if (rect.height > 0) {
          const pct = ((rect.bottom - e.clientY) / rect.height) * 100;
          updateConsolePct(pct);
        }
      }
    };

    const handlePointerUp = () => {
      setDraggingPane(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [draggingPane, updateLeftPct, updateConsolePct]);

  const handleCopyDemoInvite = async () => {
    const inviteUrl = `${window.location.origin}/interviews/${id}?demoInvite=1`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = inviteUrl;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2500);
    } catch (err) {
      console.error('Failed to copy invite link:', err);
    }
  };

  const refreshInterviewParticipants = async () => {
    try {
      const data = await interviewApi.getInterviewById(id);
      if (data?.interview) {
        setInterview(data.interview);
      }
    } catch (err) {
      console.error('Failed to refresh interview:', err);
    }
  };

  if (loading) {
    return (
      <div className="loader-container" data-surface="workspace">
        <div className="spinner"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex-center min-h-screen">
        <div className="glass-card" style={{ textAlign: 'center' }}>
          <h2>Access Error</h2>
          <div className="alert alert-error">{error}</div>
          <div style={{ display: 'flex', gap: '0.65rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn"
              style={{
                width: 'auto',
                padding: '0.5rem 1.1rem',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: 'var(--text-main)'
              }}
              onClick={() => window.location.reload()}
            >
              Retry
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: 'auto', padding: '0.5rem 1.1rem' }}
              onClick={() => navigate('/dashboard')}
            >
              Return to Dashboard
            </button>
            <button
              type="button"
              className="btn"
              style={{
                width: 'auto',
                padding: '0.5rem 1.1rem',
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                color: 'var(--text-main)'
              }}
              onClick={() => navigate('/login')}
            >
              Go to Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isCompleted = interview?.status === 'COMPLETED' || interview?.status === 'CANCELLED';
  const showDemoHelper = user?.email === 'demo@interviewsandbox.dev' && userRole === 'INTERVIEWER' && !isCompleted && !demoBannerDismissed;

  return (
    <div className="workspace-layout" data-surface="workspace" data-joined={isInterviewJoined}>
      {draggingPane && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            cursor: draggingPane === 'horizontal' ? 'col-resize' : 'row-resize',
            userSelect: 'none'
          }}
        />
      )}

      <WorkspaceHeader 
        interview={interview} 
        userRole={userRole} 
        socketStatus={socketStatus}
        participants={participants}
        clockOffsetMs={clockOffsetMs}
        onExtendTimer={handleExtendTimer}
        extendingTimer={extendingTimer}
        workspaceMode={workspaceMode}
        onChangeWorkspaceMode={handleChangeWorkspaceMode}
        callActive={webrtc.callActive}
        callConnecting={webrtc.callConnecting}
        onToggleCall={webrtc.toggleCall}
        callPeerCount={webrtc.remotePeers.length}
      />

      {showDemoHelper && (
        <div className="demo-helper-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            <span
              style={{
                padding: '0.12rem 0.45rem',
                borderRadius: '4px',
                backgroundColor: 'rgba(99, 102, 241, 0.35)',
                fontWeight: 700,
                fontSize: '0.72rem',
                letterSpacing: '0.03em'
              }}
            >
              LIVE DEMO
            </span>
            <span>Open in an Incognito window to test real-time collaborative editing &amp; live cursors.</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
            <button
              type="button"
              onClick={handleCopyDemoInvite}
              style={{
                width: 'auto',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.24rem 0.65rem',
                fontSize: '0.76rem',
                fontWeight: 600,
                borderRadius: '5px',
                border: '1px solid rgba(165, 180, 252, 0.4)',
                backgroundColor: copiedInvite ? 'rgba(34, 197, 94, 0.25)' : 'rgba(99, 102, 241, 0.28)',
                color: copiedInvite ? '#86efac' : '#e0e7ff',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              {copiedInvite ? <Check size={13} /> : <Copy size={13} />}
              <span>{copiedInvite ? 'Copied Invite Link!' : 'Copy Candidate Invite Link'}</span>
            </button>

            <button
              type="button"
              onClick={() => setDemoBannerDismissed(true)}
              aria-label="Dismiss demo banner"
              title="Dismiss"
              style={{
                width: 'auto',
                background: 'transparent',
                border: 'none',
                color: '#cbd5e1',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                padding: '0.15rem'
              }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
      
      {userRole === 'INTERVIEWER' && (
        <div className="interviewer-controls-bar">
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-muted)', marginRight: '0.25rem' }}>
            Controls
          </span>

          <button
            type="button"
            onClick={() => setShowInviteModal(true)}
            style={{
              border: '1px solid var(--border-color)',
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              color: 'var(--text-main)',
              cursor: 'pointer'
            }}
          >
            + Invite
          </button>

          <button
            type="button"
            onClick={() => {
              setShowIntegrityDrawer(false);
              setShowNotesDrawer(prev => !prev);
            }}
            style={{
              border: '1px solid',
              borderColor: showNotesDrawer ? 'var(--primary, #6366f1)' : 'var(--border-color)',
              backgroundColor: showNotesDrawer ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.05)',
              color: showNotesDrawer ? '#a5b4fc' : 'var(--text-main)',
              cursor: 'pointer'
            }}
          >
            Scorecard &amp; Notes
          </button>

          {(() => {
            const flagCount = (integritySummary.tabSwitches || 0) + (integritySummary.windowBlurs || 0) + (integritySummary.largePastes || 0);
            return (
              <button
                type="button"
                onClick={() => {
                  setShowNotesDrawer(false);
                  setShowIntegrityDrawer(prev => !prev);
                }}
                style={{
                  border: '1px solid',
                  borderColor: showIntegrityDrawer
                    ? 'var(--primary, #6366f1)'
                    : (flagCount > 0 ? 'rgba(245, 158, 11, 0.45)' : 'var(--border-color)'),
                  backgroundColor: showIntegrityDrawer
                    ? 'rgba(99, 102, 241, 0.18)'
                    : 'rgba(255, 255, 255, 0.05)',
                  color: showIntegrityDrawer ? '#a5b4fc' : 'var(--text-main)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem'
                }}
                title="View silent proctoring and integrity telemetry"
              >
                <span>Integrity</span>
                <span
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    padding: '0.05rem 0.4rem',
                    borderRadius: '9999px',
                    backgroundColor: flagCount > 0 ? 'rgba(245, 158, 11, 0.22)' : 'rgba(148, 163, 184, 0.18)',
                    color: flagCount > 0 ? '#fbbf24' : '#cbd5e1'
                  }}
                >
                  {flagCount}
                </span>
              </button>
            );
          })()}

          {playbackAvailable && (
            <button
              type="button"
              onClick={() => setShowPlaybackModal(true)}
              style={{
                border: '1px solid',
                borderColor: showPlaybackModal ? 'var(--primary, #6366f1)' : 'var(--border-color)',
                backgroundColor: showPlaybackModal ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.05)',
                color: showPlaybackModal ? '#a5b4fc' : 'var(--text-main)',
                cursor: 'pointer'
              }}
              title="Open Code Timeline Playback"
            >
              Playback
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowTestCasesModal(true)}
            disabled={!activeProblemId}
            title={!activeProblemId ? 'Assign or select a problem first' : 'Manage test cases for active problem'}
            style={{
              border: '1px solid',
              borderColor: showTestCasesModal ? 'var(--primary, #6366f1)' : 'var(--border-color)',
              backgroundColor: showTestCasesModal ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.05)',
              color: showTestCasesModal ? '#a5b4fc' : 'var(--text-main)',
              cursor: !activeProblemId ? 'not-allowed' : 'pointer',
              opacity: !activeProblemId ? 0.5 : 1
            }}
          >
            Test Cases
          </button>

          <button
            type="button"
            className={`btn ${editorLocked ? 'btn-primary' : ''}`}
            onClick={toggleLock}
            disabled={isCompleted}
            style={{
              border: '1px solid',
              borderColor: editorLocked ? 'rgba(251, 191, 36, 0.45)' : 'var(--border-color)',
              backgroundColor: editorLocked ? 'rgba(251, 191, 36, 0.15)' : 'rgba(255, 255, 255, 0.05)',
              color: editorLocked ? '#fbbf24' : 'var(--text-main)',
              cursor: isCompleted ? 'not-allowed' : 'pointer'
            }}
          >
            {editorLocked ? 'Unlock Editor' : 'Lock Editor'}
          </button>

          {interview.status === 'SCHEDULED' && (
            <button
              type="button"
              onClick={() => updateStatus('IN_PROGRESS')}
              style={{
                border: '1px solid rgba(34, 197, 94, 0.4)',
                backgroundColor: 'rgba(34, 197, 94, 0.18)',
                color: '#4ade80',
                cursor: 'pointer'
              }}
            >
              Start Interview
            </button>
          )}

          {interview.status === 'IN_PROGRESS' && (
            <button
              type="button"
              onClick={() => updateStatus('COMPLETED')}
              style={{
                border: '1px solid rgba(239, 68, 68, 0.45)',
                backgroundColor: 'rgba(239, 68, 68, 0.18)',
                color: '#f87171',
                cursor: 'pointer'
              }}
            >
              End Interview
            </button>
          )}

          {isCompleted && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate(`/interviews/${id}/report`)}
            >
              View Report
            </button>
          )}

          <div
            style={{
              marginLeft: 'auto',
              fontSize: '0.78rem',
              color: 'var(--text-muted)',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            }}
          >
            {activities.length > 0
              ? `Latest: ${activities[0].type} (${new Date(activities[0].timestamp).toLocaleTimeString()})`
              : 'No recent activity'}
          </div>
        </div>
      )}

      {userRole === 'INTERVIEWER' && (
        <>
          <InviteParticipantModal
            isOpen={showInviteModal}
            onClose={() => setShowInviteModal(false)}
            interviewId={id}
            participants={interview?.participants || []}
            isCompleted={isCompleted}
            onParticipantAdded={refreshInterviewParticipants}
          />
          <InterviewerNotesDrawer
            isOpen={showNotesDrawer}
            onClose={() => setShowNotesDrawer(false)}
            interviewId={id}
          />
          <IntegrityDrawer
            isOpen={showIntegrityDrawer}
            onClose={() => setShowIntegrityDrawer(false)}
            events={integrityEvents}
            summary={integritySummary}
          />
          <TestCaseManagerModal
            isOpen={showTestCasesModal}
            onClose={() => setShowTestCasesModal(false)}
            interviewId={id}
            problem={interview?.problems?.find((p) => p.id === activeProblemId) || null}
            isCompleted={isCompleted}
            currentUserId={user?.id}
          />
          {showPlaybackModal && (
            <div
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(0, 0, 0, 0.72)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 1000,
                padding: '1.25rem'
              }}
              onClick={(e) => {
                if (e.target === e.currentTarget) setShowPlaybackModal(false);
              }}
            >
              <div
                className="glass-card"
                style={{
                  width: '100%',
                  maxWidth: '920px',
                  maxHeight: '90vh',
                  display: 'flex',
                  flexDirection: 'column',
                  padding: '1.25rem',
                  gap: '0.9rem',
                  overflowY: 'auto'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Code Timeline Playback</h3>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                      {interview?.problems?.find((p) => p.id === activeProblemId)?.title || 'Active Problem'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPlaybackModal(false)}
                    aria-label="Close playback modal"
                    style={{
                      width: 'auto',
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: '0.2rem'
                    }}
                  >
                    <X size={18} />
                  </button>
                </div>

                <CodePlayback interviewId={id} problemId={activeProblemId} height="380px" />
              </div>
            </div>
          )}
        </>
      )}

      {isCompleted && (
        <div
          style={{
            padding: '0.5rem 1rem',
            background: 'var(--error-color, #991b1b)',
            color: 'white',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            fontWeight: 'bold'
          }}
        >
          <span>This interview has ended.</span>
          {userRole === 'INTERVIEWER' && (
            <button
              type="button"
              onClick={() => navigate(`/interviews/${id}/report`)}
              style={{
                width: 'auto',
                padding: '0.2rem 0.65rem',
                fontSize: '0.78rem',
                fontWeight: 600,
                borderRadius: '5px',
                border: '1px solid rgba(255, 255, 255, 0.35)',
                backgroundColor: 'rgba(255, 255, 255, 0.14)',
                color: '#ffffff',
                cursor: 'pointer'
              }}
            >
              View Report
            </button>
          )}
        </div>
      )}
      
      <div
        ref={workspaceMainRef}
        className="workspace-main"
        style={{ display: workspaceMode === 'code' ? 'flex' : 'none' }}
      >
        <div
          className="workspace-left"
          style={{ width: `${leftWidthPct}%` }}
        >
          <ProblemPanel 
            problems={interview.problems} 
            activeProblemId={activeProblemId}
            onProblemChange={handleProblemChange}
            isInterviewer={userRole === 'INTERVIEWER'}
            interviewId={id}
            onProblemAssigned={handleProblemAssigned}
          />
        </div>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize problem panel and editor"
          title="Drag to resize • Double-click to reset"
          className={`split-handle split-handle-horizontal ${draggingPane === 'horizontal' ? 'active' : ''}`}
          onPointerDown={(e) => {
            e.preventDefault();
            setDraggingPane('horizontal');
          }}
          onDoubleClick={() => updateLeftPct(DEFAULT_LEFT_PCT)}
        >
          <div className="split-handle-grip" />
        </div>
        
        <div ref={workspaceRightRef} className="workspace-right">
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <CodeEditor 
              language={language}
              setLanguage={handleUserLanguageChange}
              yDoc={yDoc}
              awareness={awareness}
              remoteUsers={remoteUsers}
              readOnly={(userRole !== 'INTERVIEWER' && editorLocked) || isCompleted}
              activeProblem={interview?.problems?.find(p => p.id === activeProblemId)}
              onLargePaste={handleCandidateLargePaste}
            />
          </div>

          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize code editor and execution console"
            title="Drag to resize • Double-click to reset"
            className={`split-handle split-handle-vertical ${draggingPane === 'vertical' ? 'active' : ''}`}
            onPointerDown={(e) => {
              e.preventDefault();
              setDraggingPane('vertical');
            }}
            onDoubleClick={() => updateConsolePct(DEFAULT_CONSOLE_PCT)}
          >
            <div className="split-handle-grip" />
          </div>

          <ExecutionPanel 
            yDoc={yDoc}
            language={language}
            interviewId={interview.id}
            problemId={activeProblemId}
            disabled={isCompleted}
            editorLocked={userRole !== 'INTERVIEWER' && editorLocked}
            consoleHeight={`${consoleHeightPct}%`}
            isExpanded={consoleHeightPct >= 52}
            onToggleExpand={() => updateConsolePct(consoleHeightPct >= 52 ? DEFAULT_CONSOLE_PCT : 58)}
          />
        </div>
      </div>

      {whiteboardOpened && (
        <div
          style={{
            display: workspaceMode === 'whiteboard' ? 'flex' : 'none',
            flex: 1,
            minHeight: 0,
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          <Suspense
            fallback={
              <div className="loader-container" style={{ flex: 1 }}>
                <div className="spinner"></div>
              </div>
            }
          >
            <WhiteboardPanel
              interviewId={id}
              readOnly={isCompleted || (userRole !== 'INTERVIEWER' && editorLocked)}
            />
          </Suspense>
        </div>
      )}

      <VideoCallOverlay
        callActive={webrtc.callActive}
        localStream={webrtc.localStream}
        remotePeers={webrtc.remotePeers}
        localLabel={user?.name || user?.email || 'You'}
        audioEnabled={webrtc.audioEnabled}
        videoEnabled={webrtc.videoEnabled}
        screenSharing={webrtc.screenSharing}
        callError={webrtc.callError}
        callNotice={webrtc.callNotice}
        onDismissError={webrtc.dismissCallError}
        onToggleAudio={webrtc.toggleAudio}
        onToggleVideo={webrtc.toggleVideo}
        onToggleScreenShare={webrtc.toggleScreenShare}
        onLeaveCall={webrtc.leaveCall}
      />
    </div>
  );
}
