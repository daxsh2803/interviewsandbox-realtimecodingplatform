import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { interviewApi } from '../api/interviewApi';
import { apiClient } from '../api/client';
import { getSocket } from '../api/socketClient';
import { WorkspaceHeader } from '../components/WorkspaceHeader';
import { ProblemPanel } from '../components/ProblemPanel';
import { CodeEditor } from '../components/CodeEditor';
import { ExecutionPanel } from '../components/ExecutionPanel';
import { InviteParticipantModal } from '../components/InviteParticipantModal';
import { InterviewerNotesDrawer } from '../components/InterviewerNotesDrawer';
import { TestCaseManagerModal } from '../components/TestCaseManagerModal';
import { useYjsProvider } from '../api/useYjsProvider';
import { useAuth } from '../context/AuthContext';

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
  const [showTestCasesModal, setShowTestCasesModal] = useState(false);
  
  // Socket and Presence state
  const [socketStatus, setSocketStatus] = useState('Disconnected');
  const [isInterviewJoined, setIsInterviewJoined] = useState(false);
  const [participants, setParticipants] = useState([]);

  const [activeProblemId, setActiveProblemId] = useState(null);
  
  // Editor state (backend PG + Redis is source of truth per problem)
  const [problemLanguages, setProblemLanguages] = useState({});
  const [language, setLanguage] = useState('javascript');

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

    const handleInterviewJoined = (payload) => {
      if (!isMounted) return;
      console.log(payload?.message);
      setIsInterviewJoined(true);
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

    const handleProblemPushed = (payload) => {
      if (!isMounted || !payload?.problemId) return;
      setLanguage(resolveLanguageForProblem(payload.problemId));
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
    activeSocket.on('problem:pushed', handleProblemPushed);
    activeSocket.on('interview:language-updated', handleLanguageUpdated);
    activeSocket.on('interview:ended', handleInterviewEnded);
    activeSocket.on('interview:activity', handleActivity);
    activeSocket.on('interview:error', handleError);

    const fetchInterviewAndConnect = async () => {
      try {
        const [data, meData] = await Promise.all([
          interviewApi.getInterviewById(id),
          apiClient('/auth/me')
        ]);
        if (!isMounted) return;
        const fetchedInterview = data.interview;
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
      activeSocket.off('problem:pushed', handleProblemPushed);
      activeSocket.off('interview:language-updated', handleLanguageUpdated);
      activeSocket.off('interview:ended', handleInterviewEnded);
      activeSocket.off('interview:activity', handleActivity);
      activeSocket.off('interview:error', handleError);
      activeSocket.disconnect();
      setIsInterviewJoined(false);
    };
  }, [id]);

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
    if (userRole === 'INTERVIEWER') {
      try {
        await interviewApi.setActiveProblem(id, probId);
        const targetLang =
          problemLanguagesRef.current[probId] ||
          interviewRef.current?.problems?.find((p) => p.id === probId)?.language ||
          getStoredLanguage(id, probId) ||
          'javascript';
        setLanguage(targetLang);
        setActiveProblemId(probId);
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
      setInterview(prev => ({ ...prev, status: res.interview.status }));
    } catch (err) {
      console.error('Failed to update status:', err);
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
      <div className="loader-container">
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
          <button className="btn btn-primary" onClick={() => navigate('/dashboard')}>
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const isCompleted = interview?.status === 'COMPLETED' || interview?.status === 'CANCELLED';

  return (
    <div className="workspace-layout" data-joined={isInterviewJoined}>
      <WorkspaceHeader 
        interview={interview} 
        userRole={userRole} 
        socketStatus={socketStatus}
        participants={participants}
      />
      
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
            onClick={() => setShowNotesDrawer(prev => !prev)}
            style={{
              border: '1px solid',
              borderColor: showNotesDrawer ? 'var(--primary, #6366f1)' : 'var(--border-color)',
              backgroundColor: showNotesDrawer ? 'rgba(99, 102, 241, 0.18)' : 'rgba(255, 255, 255, 0.05)',
              color: showNotesDrawer ? '#a5b4fc' : 'var(--text-main)',
              cursor: 'pointer'
            }}
          >
            Notes
          </button>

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
          <TestCaseManagerModal
            isOpen={showTestCasesModal}
            onClose={() => setShowTestCasesModal(false)}
            interviewId={id}
            problem={interview?.problems?.find((p) => p.id === activeProblemId) || null}
            isCompleted={isCompleted}
            currentUserId={user?.id}
          />
        </>
      )}

      {isCompleted && (
        <div style={{ padding: '0.5rem 1rem', background: 'var(--error-color)', color: 'white', textAlign: 'center', fontWeight: 'bold' }}>
          This interview has ended.
        </div>
      )}
      
      <div className="workspace-main">
        <div className="workspace-left">
          <ProblemPanel 
            problems={interview.problems} 
            activeProblemId={activeProblemId}
            onProblemChange={handleProblemChange}
            isInterviewer={userRole === 'INTERVIEWER'}
            interviewId={id}
            onProblemAssigned={handleProblemAssigned}
          />
        </div>
        
        <div className="workspace-right">
          <CodeEditor 
            language={language}
            setLanguage={handleUserLanguageChange}
            yDoc={yDoc}
            awareness={awareness}
            remoteUsers={remoteUsers}
            readOnly={(userRole !== 'INTERVIEWER' && editorLocked) || isCompleted}
            activeProblem={interview?.problems?.find(p => p.id === activeProblemId)}
          />
          <ExecutionPanel 
            yDoc={yDoc}
            language={language}
            interviewId={interview.id}
            problemId={activeProblemId}
            disabled={isCompleted}
          />
        </div>
      </div>
    </div>
  );
}
