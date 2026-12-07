import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  FiActivity,
  FiMaximize,
  FiMic,
  FiMicOff,
  FiMessageSquare,
  FiMonitor,
  FiPhoneOff,
  FiPlayCircle,
  FiSave,
  FiSend,
  FiShield,
  FiVideo,
} from "react-icons/fi";
import { showSweetToast } from "../../utils/sweetAlert.js";
import {
  admitCompanyCandidate,
  companyLeaveInterview,
  companyInterviewAdminMonitorAnswer,
  companyInterviewAdminMonitorCandidate,
  companyInterviewChat,
  companyInterviewCode,
  companyInterviewQuestion,
  companyInterviewQuestionDraft,
  companyInterviewScreenShare,
  companyInterviewWebrtcCandidate,
  companyInterviewWebrtcOffer,
  companyRunInterviewCode,
  endCompanyInterview,
  endCompanyInterviewRound,
  getCompanyInterviewWorkspace,
} from "../../services/interviewsService.js";
import {
  optimizeSpeechStream,
  optimizeVideoSenderForInterview,
  optimizeVideoStream,
  INTERVIEW_CAMERA_VIDEO_CONSTRAINTS,
  SPEECH_AUDIO_CONSTRAINTS,
  toAbsoluteMediaUrl,
} from "../../utils/media.js";
import { getApiOrigin } from "../../utils/apiBaseUrl.js";
import useVirtualBackground from "../../hooks/useVirtualBackground.js";
import { INTERVIEW_ICE_CONFIG } from "../../utils/interviewIceConfig.js";

const TOOL_PANEL_POSITION_KEY = "jobgateway_company_interview_tool_panel_position";

function readToolPanelPosition() {
  try {
    const parsed = JSON.parse(localStorage.getItem(TOOL_PANEL_POSITION_KEY) || "null");
    if (Number.isFinite(parsed?.y)) {
      return {
        x: Number.isFinite(parsed?.x) ? parsed.x : null,
        y: parsed.y,
      };
    }
  } catch {
    // ignore storage failures
  }

  return { x: null, y: 56 };
}

function candidateKey(c) {
  const rawIdx = Number(c?.sdpMLineIndex);
  const idx = Number.isFinite(rawIdx) ? String(rawIdx) : "null";
  return `${String(c?.candidate || "")}|${String(c?.sdpMid || "")}|${idx}`;
}

function buildIceCandidateInit(candidateLike = {}) {
  const mLineIndexNum = Number(candidateLike?.sdpMLineIndex);
  const hasMLineIndex = Number.isFinite(mLineIndexNum);
  const hasMid = String(candidateLike?.sdpMid || "").length > 0;
  return {
    candidate: String(candidateLike?.candidate || ""),
    ...(hasMid ? { sdpMid: String(candidateLike.sdpMid) } : {}),
    ...(hasMLineIndex ? { sdpMLineIndex: mLineIndexNum } : {}),
    ...(candidateLike?.usernameFragment ? { usernameFragment: String(candidateLike.usernameFragment) } : {}),
  };
}

function normalizeRemoteSdp(raw) {
  const text = String(raw || "")
    .replace(/\\r\\n/g, "\r\n")
    .replace(/\\n/g, "\n")
    .trim();
  const lines = text
    .split(/\r?\n/)
    .map((line) => String(line || "").trim())
    .filter(Boolean);
  const startIndex = lines.findIndex((line) => line.startsWith("v=0"));
  if (startIndex < 0) return "";
  const allowed = /^(v|o|s|t|a|m|c|b)=/;
  const cleaned = lines.slice(startIndex).filter((line) => allowed.test(line));
  if (!cleaned.length || !cleaned[0].startsWith("v=0")) return "";
  if (!cleaned.some((line) => line.startsWith("m="))) return "";
  return `${cleaned.join("\r\n")}\r\n`;
}

function buildInterviewWsUrl(interviewId) {
  const u = new URL(getApiOrigin());
  const wsProtocol = u.protocol === "https:" ? "wss:" : "ws:";
  const q = `interviewId=${encodeURIComponent(String(interviewId || ""))}&role=company`;
  return [
    `${wsProtocol}//${u.host}/ws/interviews?${q}`,
    `${wsProtocol}//${u.host}/api/ws/interviews?${q}`,
  ];
}

function Pill({ label, value }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="text-sm font-bold text-[#0F172A]">{value}</p>
    </div>
  );
}

function normalizeExternalUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://${value.replace(/^\/+/, "")}`;
}

export default function InterviewWorkspace() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const nav = useNavigate();
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [decision, setDecision] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  useEffect(() => {
    if (!msg) return;
    void showSweetToast(msg, "info", { timer: 1800 });
  }, [msg]);
  const [sharing, setSharing] = useState(false);
  const [cameraErr, setCameraErr] = useState("");
  const [remoteReady, setRemoteReady] = useState(false);
  const [remoteScreenReady, setRemoteScreenReady] = useState(false);
  const [focusLocal, setFocusLocal] = useState(false);
  const [joined, setJoined] = useState(false);
  const [meetingActive, setMeetingActive] = useState(false);
  const [activeTool, setActiveTool] = useState("chat");
  const [toolPanelPosition, setToolPanelPosition] = useState(readToolPanelPosition);
  const toolPanelDragRef = useRef(null);
  const [chatText, setChatText] = useState("");
  const [questionText, setQuestionText] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [codeNote, setCodeNote] = useState("");
  const [codeLanguage, setCodeLanguage] = useState("javascript");
  const [codeOutputView, setCodeOutputView] = useState("console");
  const [codeDirty, setCodeDirty] = useState(false);
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteScreenVideoRef = useRef(null);
  const videoShellRef = useRef(null);
  const streamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const remoteScreenStreamRef = useRef(null);
  const peerRef = useRef(null);
  const adminMonitorPeerRef = useRef(null);
  const adminMonitorVideoSenderRef = useRef(null);
  const socketRef = useRef(null);
  const appliedStudentCandidatesRef = useRef(new Set());
  const pendingStudentCandidatesRef = useRef([]);
  const appliedAnswerSdpRef = useRef("");
  const appliedAdminMonitorCandidatesRef = useRef(new Set());
  const pendingAdminMonitorCandidatesRef = useRef([]);
  const appliedAdminMonitorOfferSdpRef = useRef("");
  const suppressQuestionDraftSyncRef = useRef(false);
  const suppressCodeSyncRef = useRef(false);
  const {
    bindStream: bindVirtualBackgroundStream,
    bindVideoSender,
    removeSender,
    getOutgoingVideoTrack,
    reset: resetVirtualBackground,
    syncVideoEnabled,
  } = useVirtualBackground(localVideoRef);
  const [scorecard, setScorecard] = useState({
    technicalKnowledge: 0,
    problemSolving: 0,
    communication: 0,
    confidence: 0,
    cultureFit: 0,
    overall: 0,
  });

  useEffect(() => {
    try {
      localStorage.setItem(TOOL_PANEL_POSITION_KEY, JSON.stringify(toolPanelPosition));
    } catch {
      // ignore storage failures
    }
  }, [toolPanelPosition]);

  const startToolPanelDrag = useCallback((event) => {
    const shell = videoShellRef.current;
    if (!shell) return;
    const pointer = event.touches?.[0] || event;
    const shellRect = shell.getBoundingClientRect();
    const panelEl = event.currentTarget.closest("[data-interview-tool-panel]");
    const panelRect = panelEl?.getBoundingClientRect();
    const originX = panelRect ? panelRect.left - shellRect.left : (toolPanelPosition.x ?? 12);
    const originY = panelRect ? panelRect.top - shellRect.top : toolPanelPosition.y;

    toolPanelDragRef.current = {
      startX: pointer.clientX,
      startY: pointer.clientY,
      originX,
      originY,
    };

    const move = (moveEvent) => {
      if (!toolPanelDragRef.current) return;
      const nextPointer = moveEvent.touches?.[0] || moveEvent;
      const panelWidth = panelEl?.offsetWidth || 390;
      const panelHeight = panelEl?.offsetHeight || 150;
      const maxX = Math.max(12, shell.clientWidth - panelWidth - 12);
      const maxY = Math.max(12, shell.clientHeight - panelHeight - 12);
      const nextX = toolPanelDragRef.current.originX + (nextPointer.clientX - toolPanelDragRef.current.startX);
      const nextY = toolPanelDragRef.current.originY + (nextPointer.clientY - toolPanelDragRef.current.startY);
      setToolPanelPosition({
        x: Math.min(maxX, Math.max(12, nextX)),
        y: Math.min(maxY, Math.max(12, nextY)),
      });
    };

    const stop = () => {
      toolPanelDragRef.current = null;
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", stop);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", stop);
    };

    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", stop);
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", stop);
  }, [toolPanelPosition]);

  const load = useCallback(async () => {
    try {
      const res = await getCompanyInterviewWorkspace(id);
      const next = res?.interview || null;
      setItem(next);
      if (next?.collaboration?.code && !codeDirty) {
        suppressCodeSyncRef.current = true;
        setCodeLanguage(String(next.collaboration.code.language || "javascript"));
        setCodeOutputView(String(next.collaboration.code.outputMode || "console"));
        setCodeInput(String(next.collaboration.code.content || ""));
        setCodeNote(String(next.collaboration.code.note || ""));
      }
    } catch (e) {
      setMsg(e?.response?.data?.message || "Failed to load workspace");
    } finally {
      setLoading(false);
    }
  }, [id, codeDirty]);

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    const refreshMs = joined || remoteReady || remoteScreenReady ? 5000 : 2500;

    const run = async () => {
      await load();
      if (cancelled) return;
      timer = setTimeout(run, refreshMs);
    };

    run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [joined, load, remoteReady, remoteScreenReady]);

  const applyStudentCandidate = useCallback(async (candidateLike) => {
    const pc = peerRef.current;
    if (!pc || !candidateLike?.candidate) return;
    const key = candidateKey(candidateLike);
    if (appliedStudentCandidatesRef.current.has(key)) return;

    if (!pc.remoteDescription) {
      if (!pendingStudentCandidatesRef.current.find((c) => candidateKey(c) === key)) {
        pendingStudentCandidatesRef.current.push(candidateLike);
      }
      return;
    }

    try {
      const init = buildIceCandidateInit(candidateLike);
      await pc.addIceCandidate(new RTCIceCandidate(init));
      appliedStudentCandidatesRef.current.add(key);
    } catch {
      // keep candidate for next retry
      if (!pendingStudentCandidatesRef.current.find((c) => candidateKey(c) === key)) {
        pendingStudentCandidatesRef.current.push(candidateLike);
      }
    }
  }, []);

  const applyRemoteAnswer = useCallback(async (answerLike) => {
    const pc = peerRef.current;
    if (!pc) return;
    const answerSdp = normalizeRemoteSdp(answerLike?.sdp);
    if (!answerSdp || !/^v=0(?:\r?\n|$)/.test(answerSdp)) return;
    if (appliedAnswerSdpRef.current === answerSdp) return;
    if (!pc.localDescription) return;

    try {
      await pc.setRemoteDescription(new RTCSessionDescription({ type: answerLike?.type || "answer", sdp: answerSdp }));
      appliedAnswerSdpRef.current = answerSdp;
      const pending = [...pendingStudentCandidatesRef.current];
      pendingStudentCandidatesRef.current = [];
      for (const c of pending) {
        await applyStudentCandidate(c);
      }
    } catch (e) {
      console.debug("company setRemoteDescription retry:", e?.message || e);
    }
  }, [applyStudentCandidate]);

  const closeAdminMonitorConnection = useCallback(() => {
    if (adminMonitorVideoSenderRef.current) {
      removeSender(adminMonitorVideoSenderRef.current);
      adminMonitorVideoSenderRef.current = null;
    }
    if (adminMonitorPeerRef.current) {
      adminMonitorPeerRef.current.onicecandidate = null;
      adminMonitorPeerRef.current.onconnectionstatechange = null;
      try {
        adminMonitorPeerRef.current.close();
      } catch {
        // ignore close races
      }
      adminMonitorPeerRef.current = null;
    }
    appliedAdminMonitorCandidatesRef.current = new Set();
    pendingAdminMonitorCandidatesRef.current = [];
    appliedAdminMonitorOfferSdpRef.current = "";
  }, [removeSender]);

  const ensureAdminMonitorPeer = useCallback(async () => {
    if (adminMonitorPeerRef.current) return adminMonitorPeerRef.current;
    const localStream = streamRef.current;
    if (!localStream) return null;

    const peer = new RTCPeerConnection(INTERVIEW_ICE_CONFIG);
    adminMonitorPeerRef.current = peer;
    const audioTracks = localStream.getAudioTracks();
    const outgoingVideoTrack = await getOutgoingVideoTrack(localStream);
    const outgoingStream = new MediaStream([...audioTracks, ...(outgoingVideoTrack ? [outgoingVideoTrack] : [])]);

    audioTracks.forEach((track) => peer.addTrack(track, outgoingStream));
    if (outgoingVideoTrack) {
      const videoSender = peer.addTrack(outgoingVideoTrack, outgoingStream);
      adminMonitorVideoSenderRef.current = videoSender;
      await bindVideoSender(videoSender);
      await optimizeVideoSenderForInterview(videoSender);
    }

    peer.onicecandidate = async (event) => {
      if (!event.candidate) return;
      try {
        await companyInterviewAdminMonitorCandidate(id, event.candidate.toJSON());
      } catch {
        // ignore intermittent signaling writes
      }
    };

    peer.onconnectionstatechange = () => {
      if (["failed", "closed"].includes(peer.connectionState)) {
        closeAdminMonitorConnection();
      }
    };

    return peer;
  }, [bindVideoSender, closeAdminMonitorConnection, getOutgoingVideoTrack, id]);

  const applyAdminMonitorCandidate = useCallback(async (candidateLike) => {
    const peer = adminMonitorPeerRef.current;
    if (!peer || !candidateLike?.candidate) return;
    const key = candidateKey(candidateLike);
    if (appliedAdminMonitorCandidatesRef.current.has(key)) return;

    if (!peer.remoteDescription) {
      if (!pendingAdminMonitorCandidatesRef.current.find((row) => candidateKey(row) === key)) {
        pendingAdminMonitorCandidatesRef.current.push(candidateLike);
      }
      return;
    }

    try {
      await peer.addIceCandidate(new RTCIceCandidate(buildIceCandidateInit(candidateLike)));
      appliedAdminMonitorCandidatesRef.current.add(key);
    } catch {
      if (!pendingAdminMonitorCandidatesRef.current.find((row) => candidateKey(row) === key)) {
        pendingAdminMonitorCandidatesRef.current.push(candidateLike);
      }
    }
  }, []);

  const applyAdminMonitorOffer = useCallback(async (offerLike) => {
    const offerSdp = normalizeRemoteSdp(offerLike?.sdp);
    if (!offerSdp || !/^v=0(?:\r?\n|$)/.test(offerSdp)) return;
    if (appliedAdminMonitorOfferSdpRef.current === offerSdp) return;
    const peer = await ensureAdminMonitorPeer();
    if (!peer || peer.signalingState !== "stable") return;

    try {
      await peer.setRemoteDescription(new RTCSessionDescription({ type: offerLike?.type || "offer", sdp: offerSdp }));
      appliedAdminMonitorOfferSdpRef.current = offerSdp;
      const answer = await peer.createAnswer();
      await peer.setLocalDescription(answer);
      await companyInterviewAdminMonitorAnswer(id, { type: answer.type, sdp: answer.sdp });

      const pending = [...pendingAdminMonitorCandidatesRef.current];
      pendingAdminMonitorCandidatesRef.current = [];
      for (const candidate of pending) {
        await applyAdminMonitorCandidate(candidate);
      }
    } catch (e) {
      console.debug("company admin monitor retry:", e?.message || e);
    }
  }, [applyAdminMonitorCandidate, ensureAdminMonitorPeer, id]);

  useEffect(() => {
    if (!id) return undefined;
    const urls = buildInterviewWsUrl(id);
    let triedFallback = false;
    let localClosed = false;
    let ws = null;
    let reconnectTimer = null;

    const openSocket = (url) => {
      ws = new WebSocket(url);
      socketRef.current = ws;

      ws.onopen = () => {
        if (localClosed) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          return;
        }
        triedFallback = false;
      };

      ws.onerror = () => {
        // browser already reports handshake/runtime errors
      };

      ws.onclose = () => {
        if (localClosed) return;
        if (!triedFallback) {
          triedFallback = true;
          openSocket(urls[1]);
          return;
        }
        reconnectTimer = setTimeout(() => {
          if (localClosed) return;
          triedFallback = false;
          openSocket(urls[0]);
        }, 1500);
      };

      ws.onmessage = (evt) => {
        let payload = null;
        try {
          payload = JSON.parse(String(evt.data || "{}"));
        } catch {
          return;
        }
        if (!payload?.event) return;
        if (payload.event === "webrtc_answer") {
          const answer = payload?.data?.answer || null;
          if (!answer?.sdp) return;
          applyRemoteAnswer(answer);
          setItem((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                webrtc: {
                  ...((prev.collaboration || {}).webrtc || {}),
                  answer,
                },
              },
            };
          });
        } else if (payload.event === "webrtc_candidate" && payload?.data?.from === "student") {
          const candidate = payload?.data?.candidate;
          if (!candidate?.candidate) return;
          applyStudentCandidate(candidate);
          setItem((prev) => {
            if (!prev) return prev;
            const rtc = ((prev.collaboration || {}).webrtc || {});
            const list = Array.isArray(rtc.studentCandidates) ? rtc.studentCandidates : [];
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                webrtc: {
                  ...rtc,
                  studentCandidates: [...list, candidate].slice(-150),
                },
              },
            };
          });
        } else if (payload.event === "admin_monitor_offer" && payload?.data?.target === "company") {
          const offer = payload?.data?.offer || null;
          if (!offer?.sdp) return;
          if (streamRef.current) {
            void applyAdminMonitorOffer(offer);
          }
          setItem((prev) => {
            if (!prev) return prev;
            const rtc = ((prev.collaboration || {}).webrtc || {});
            const monitor = (rtc.adminMonitor || {});
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                webrtc: {
                  ...rtc,
                  adminMonitor: {
                    company: {
                      ...(monitor.company || {}),
                      sessionId: payload?.data?.sessionId || monitor?.company?.sessionId || "",
                      offer,
                    },
                    student: monitor.student || {},
                  },
                },
              },
            };
          });
        } else if (
          payload.event === "admin_monitor_candidate"
          && payload?.data?.from === "admin"
          && payload?.data?.target === "company"
        ) {
          const candidate = payload?.data?.candidate;
          if (!candidate?.candidate) return;
          if (streamRef.current) {
            void applyAdminMonitorCandidate(candidate);
          }
          setItem((prev) => {
            if (!prev) return prev;
            const rtc = ((prev.collaboration || {}).webrtc || {});
            const monitor = (rtc.adminMonitor || {});
            const current = monitor.company || {};
            const list = Array.isArray(current.adminCandidates) ? current.adminCandidates : [];
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                webrtc: {
                  ...rtc,
                  adminMonitor: {
                    company: {
                      ...current,
                      adminCandidates: [...list, candidate].slice(-150),
                    },
                    student: monitor.student || {},
                  },
                },
              },
            };
          });
        } else if (payload.event === "collab_chat") {
          const row = payload?.data || null;
          if (!row?.text) return;
          setItem((prev) => {
            if (!prev) return prev;
            const chat = Array.isArray(prev?.collaboration?.chat) ? prev.collaboration.chat : [];
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                chat: [...chat, row].slice(-300),
              },
            };
          });
        } else if (payload.event === "collab_question") {
          const row = payload?.data || null;
          if (!row?.text) return;
          setItem((prev) => {
            if (!prev) return prev;
            const questions = Array.isArray(prev?.collaboration?.questions) ? prev.collaboration.questions : [];
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                questions: [...questions, row].slice(-300),
                liveQuestionDraft: { text: "", by: row?.senderRole || "student", updatedAt: row?.createdAt || new Date().toISOString() },
              },
            };
          });
        } else if (payload.event === "collab_question_draft") {
          const draft = payload?.data || null;
          suppressQuestionDraftSyncRef.current = true;
          setQuestionText(String(draft?.text || ""));
          setItem((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                liveQuestionDraft: {
                  text: String(draft?.text || ""),
                  by: String(draft?.by || "student"),
                  updatedAt: draft?.updatedAt || new Date().toISOString(),
                },
              },
            };
          });
        } else if (payload.event === "collab_code") {
          const code = payload?.data || null;
          suppressCodeSyncRef.current = true;
          setCodeLanguage(String(code?.language || "javascript"));
          setCodeInput(String(code?.content || ""));
          setCodeNote(String(code?.note || ""));
          setCodeDirty(false);
          setItem((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                code: {
                  ...((prev.collaboration || {}).code || {}),
                  language: String(code?.language || "javascript"),
                  content: String(code?.content || ""),
                  note: String(code?.note || ""),
                  lastUpdatedBy: String(code?.lastUpdatedBy || "student"),
                  outputMode: String(code?.outputMode || "console"),
                  output: String(code?.output || ""),
                  error: String(code?.error || ""),
                  serverOutput: String(code?.serverOutput || ""),
                  serverError: String(code?.serverError || ""),
                  previewHtml: String(code?.previewHtml || ""),
                  updatedAt: code?.updatedAt || new Date().toISOString(),
                },
              },
            };
          });
        } else if (payload.event === "collab_code_result") {
          const code = payload?.data || null;
          if (!code) return;
          setCodeOutputView(String(code?.outputMode || "console"));
          setItem((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              collaboration: {
                ...(prev.collaboration || {}),
                code: {
                  ...((prev.collaboration || {}).code || {}),
                  outputMode: String(code?.outputMode || "console"),
                  output: String(code?.output || ""),
                  error: String(code?.error || ""),
                  serverOutput: String(code?.serverOutput || ""),
                  serverError: String(code?.serverError || ""),
                  previewHtml: String(code?.previewHtml || ""),
                  updatedAt: code?.updatedAt || new Date().toISOString(),
                },
              },
            };
          });
        }
      };
    };
    openSocket(urls[0]);

    return () => {
      localClosed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try {
        if (ws && ws.readyState === WebSocket.OPEN) ws.close();
      } catch {
        // ignore
      }
      if (socketRef.current === ws) {
        socketRef.current = null;
      }
    };
  }, [id, applyAdminMonitorCandidate, applyAdminMonitorOffer, applyRemoteAnswer, applyStudentCandidate]);

  useEffect(() => {
    if (!id) return undefined;
    if (suppressQuestionDraftSyncRef.current) {
      suppressQuestionDraftSyncRef.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      companyInterviewQuestionDraft(id, questionText).catch(() => {});
      setItem((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          collaboration: {
            ...(prev.collaboration || {}),
            liveQuestionDraft: {
              text: String(questionText || ""),
              by: "company",
              updatedAt: new Date().toISOString(),
            },
          },
        };
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [id, questionText]);

  useEffect(() => {
    if (!id) return undefined;
    if (suppressCodeSyncRef.current) {
      suppressCodeSyncRef.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      companyInterviewCode(id, { language: codeLanguage, content: codeInput, note: codeNote }).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [id, codeInput, codeNote, codeLanguage]);

  const ensureLocalMedia = useCallback(async () => {
    try {
      setCameraErr("");
      if (streamRef.current) return streamRef.current;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: INTERVIEW_CAMERA_VIDEO_CONSTRAINTS,
        audio: SPEECH_AUDIO_CONSTRAINTS,
      });
      await optimizeVideoStream(stream);
      await optimizeSpeechStream(stream);
      streamRef.current = stream;
      await bindVirtualBackgroundStream(stream);
      setCameraOn(Boolean(stream.getVideoTracks()?.[0]?.enabled));
      setMicOn(Boolean(stream.getAudioTracks()?.[0]?.enabled));
      return stream;
    } catch (e) {
      setCameraErr(e?.message || "Unable to access camera/microphone");
      throw e;
    }
  }, [bindVirtualBackgroundStream]);

  const leaveMeeting = useCallback(() => {
    closeAdminMonitorConnection();
    if (peerRef.current) {
      peerRef.current.ontrack = null;
      peerRef.current.onicecandidate = null;
      peerRef.current.close();
      peerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    if (remoteScreenStreamRef.current) {
      remoteScreenStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteScreenStreamRef.current = null;
    }
    resetVirtualBackground();
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteScreenVideoRef.current) remoteScreenVideoRef.current.srcObject = null;
    appliedStudentCandidatesRef.current = new Set();
    appliedAnswerSdpRef.current = "";
    setCameraOn(false);
    setMicOn(false);
    setSharing(false);
    setRemoteReady(false);
    setRemoteScreenReady(false);
    setJoined(false);
    setMeetingActive(false);
  }, [closeAdminMonitorConnection, resetVirtualBackground]);

  const joinMeeting = useCallback(async () => {
    try {
      if (peerRef.current) {
        setJoined(true);
        setMeetingActive(true);
        return;
      }
      const localStream = await ensureLocalMedia();
      setJoined(true);
      setMeetingActive(true);
      const pc = new RTCPeerConnection(INTERVIEW_ICE_CONFIG);
      peerRef.current = pc;

      const audioTracks = localStream.getAudioTracks();
      const outgoingVideoTrack = await getOutgoingVideoTrack(localStream);
      const outgoingStream = new MediaStream([...audioTracks, ...(outgoingVideoTrack ? [outgoingVideoTrack] : [])]);

      audioTracks.forEach((track) => pc.addTrack(track, outgoingStream));
      if (outgoingVideoTrack) {
        const videoSender = pc.addTrack(outgoingVideoTrack, outgoingStream);
        await bindVideoSender(videoSender);
        await optimizeVideoSenderForInterview(videoSender);
      }
      pc.addTransceiver("video", { direction: "recvonly" });
      pc.addTransceiver("video", { direction: "recvonly" });

      pc.ontrack = (event) => {
        setJoined(true);
        setMeetingActive(true);
        const track = event.track;
        const isVideo = track?.kind === "video";
        const hasCameraTrack = Boolean(remoteStreamRef.current?.getVideoTracks().length);
        const shouldUseScreenStream = isVideo && hasCameraTrack;
        const targetRef = shouldUseScreenStream ? remoteScreenStreamRef : remoteStreamRef;
        if (!targetRef.current) targetRef.current = new MediaStream();

        if (track && !targetRef.current.getTracks().find((t) => t.id === track.id)) {
          targetRef.current.addTrack(track);
        }

        if (shouldUseScreenStream) {
          if (remoteScreenVideoRef.current) {
            remoteScreenVideoRef.current.srcObject = remoteScreenStreamRef.current;
            remoteScreenVideoRef.current.play?.().catch(() => {});
          }
        } else if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = remoteStreamRef.current;
          remoteVideoRef.current.play?.().catch(() => {});
        }

        const hasCameraVideo = Boolean(remoteStreamRef.current?.getVideoTracks().length);
        const hasScreenVideo = Boolean(remoteScreenStreamRef.current?.getVideoTracks().length);
        setRemoteReady(hasCameraVideo || hasScreenVideo);
        setRemoteScreenReady(hasScreenVideo);

        if (track) {
          track.onunmute = () => {
            const cameraActive = Boolean(remoteStreamRef.current?.getVideoTracks().length);
            const screenActive = Boolean(remoteScreenStreamRef.current?.getVideoTracks().length);
            setRemoteReady(cameraActive || screenActive);
            setRemoteScreenReady(screenActive);
          };
          track.onended = () => {
            try {
              remoteStreamRef.current?.removeTrack(track);
              remoteScreenStreamRef.current?.removeTrack(track);
            } catch {
              // ignore
            }
            const cameraActive = Boolean(remoteStreamRef.current?.getVideoTracks().length);
            const screenActive = Boolean(remoteScreenStreamRef.current?.getVideoTracks().length);
            setRemoteReady(cameraActive || screenActive);
            setRemoteScreenReady(screenActive);
          };
        }
      };

      pc.onicecandidate = async (event) => {
        if (!event.candidate) return;
        try {
          await companyInterviewWebrtcCandidate(id, event.candidate.toJSON());
        } catch {
          // ignore intermittent signaling writes
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (["new", "connecting", "connected"].includes(st)) {
          setJoined(true);
          setMeetingActive(true);
        }
        if (st === "connected") setMsg("Meeting connected");
        if (["disconnected", "failed", "closed"].includes(st)) {
          setRemoteReady(false);
          setRemoteScreenReady(false);
        }
        if (["failed", "closed"].includes(st)) {
          setMeetingActive(false);
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === "failed") {
          setMsg("Video could not connect. Confirm both people opened the same interview and add TURN server settings for mobile or restricted networks.");
          try {
            pc.restartIce?.();
          } catch {
            // ignore unsupported browsers
          }
        }
      };

      const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true });
      await pc.setLocalDescription(offer);
      await companyInterviewWebrtcOffer(id, { type: offer.type, sdp: offer.sdp });
      setJoined(true);
      setMsg("Waiting for candidate to connect...");
    } catch (e) {
      setMeetingActive(false);
      setJoined(false);
      setMsg(e?.response?.data?.message || e?.message || "Unable to join meeting");
    }
  }, [bindVideoSender, ensureLocalMedia, getOutgoingVideoTrack, id]);

  useEffect(() => () => leaveMeeting(), [leaveMeeting]);

  useEffect(() => {
    if (!remoteVideoRef.current || !remoteStreamRef.current) return;
    if (remoteVideoRef.current.srcObject !== remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    remoteVideoRef.current.play?.().catch(() => {});
  }, [remoteReady]);

  useEffect(() => {
    if (!remoteScreenVideoRef.current || !remoteScreenStreamRef.current) return;
    if (remoteScreenVideoRef.current.srcObject !== remoteScreenStreamRef.current) {
      remoteScreenVideoRef.current.srcObject = remoteScreenStreamRef.current;
    }
    remoteScreenVideoRef.current.play?.().catch(() => {});
  }, [remoteScreenReady]);

  useEffect(() => {
    if (!item || !peerRef.current) return;
    const rtc = item?.collaboration?.webrtc || {};
    const answer = rtc?.answer;
    const studentCandidates = Array.isArray(rtc?.studentCandidates) ? rtc.studentCandidates : [];

    const applyRemote = async () => {
      try {
        await applyRemoteAnswer(answer);
        for (const c of studentCandidates) {
          if (!c?.candidate) continue;
          await applyStudentCandidate(c);
        }
      } catch (e) {
        console.debug("company signaling retry:", e?.message || e);
      }
    };

    applyRemote();
  }, [item, applyRemoteAnswer, applyStudentCandidate]);

  useEffect(() => {
    if (!item || !joined || !streamRef.current) return;
    const companyMonitor = item?.collaboration?.webrtc?.adminMonitor?.company || {};
    const offer = companyMonitor?.offer || null;
    const adminCandidates = Array.isArray(companyMonitor?.adminCandidates) ? companyMonitor.adminCandidates : [];

    const syncAdminMonitor = async () => {
      try {
        if (offer?.sdp) {
          await applyAdminMonitorOffer(offer);
        }
        for (const candidate of adminCandidates) {
          if (!candidate?.candidate) continue;
          await applyAdminMonitorCandidate(candidate);
        }
      } catch (e) {
        console.debug("company admin monitor sync retry:", e?.message || e);
      }
    };

    syncAdminMonitor();
  }, [item, joined, applyAdminMonitorCandidate, applyAdminMonitorOffer]);

  useEffect(() => {
    if (!item) return;
    if (searchParams.get("autocam") === "1") joinMeeting();
  }, [item, searchParams, joinMeeting]);

  useEffect(() => {
    const active = Boolean(item?.collaboration?.screenShare?.active && item?.collaboration?.screenShare?.by === "company");
    setSharing(active);
  }, [item]);

  const admit = async () => {
    try {
      const res = await admitCompanyCandidate(id);
      setItem(res?.interview || item);
      setMsg("Candidate admitted. Interview is live.");
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to admit candidate");
    }
  };

  const endRound = async () => {
    try {
      const res = await endCompanyInterviewRound(id, { scorecard, summary: note, moveToNextRound: false });
      setItem(res?.interview || item);
      setMsg("Round data saved");
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to end round");
    }
  };

  const isMeetingJoined =
    meetingActive
    || joined
    || Boolean(peerRef.current)
    || Boolean(streamRef.current)
    || remoteReady
    || remoteScreenReady;

  const exitMeeting = async () => {
    try {
      const res = await companyLeaveInterview(id);
      setItem(res?.interview || item);
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to exit meeting");
    } finally {
      leaveMeeting();
    }
  };

  const finishInterviewAndClose = async (destination = "/company/interviews") => {
    try {
      const terminalStatuses = ["Review Ready", "Completed", "Cancelled", "No Show"];
      const res = terminalStatuses.includes(String(item?.status || ""))
        ? { interview: item }
        : await endCompanyInterview(id, { decision, scorecard, notes: note });
      const nextInterview = res?.interview || item;
      setItem(nextInterview);
      leaveMeeting();
      nav(destination, { replace: true });
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to end interview");
    }
  };

  const endInterviewNow = async () => {
    await finishInterviewAndClose("/company/interviews");
  };

  const goBackToHub = async () => {
    await finishInterviewAndClose("/company/interviews");
  };

  const toggleCamera = async () => {
    try {
      const stream = await ensureLocalMedia();
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      track.enabled = !track.enabled;
      syncVideoEnabled(track.enabled);
      setCameraOn(track.enabled);
    } catch {
      // handled in ensureLocalMedia
    }
  };

  const toggleMic = async () => {
    try {
      const stream = await ensureLocalMedia();
      const track = stream.getAudioTracks()[0];
      if (!track) return;
      track.enabled = !track.enabled;
      setMicOn(track.enabled);
    } catch {
      // handled in ensureLocalMedia
    }
  };

  const toggleScreenShare = async () => {
    try {
      const next = !sharing;
      await companyInterviewScreenShare(id, next);
      setSharing(next);
    } catch {
      setMsg("Unable to update screen share");
    }
  };

  const toggleFullscreen = async () => {
    try {
      const el = videoShellRef.current;
      if (!el) return;
      if (!document.fullscreenElement) {
        await el.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const sendChat = async () => {
    if (!chatText.trim()) return;
    try {
      const res = await companyInterviewChat(id, chatText.trim());
      setItem(res?.interview || item);
      setChatText("");
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to send message");
    }
  };

  const sendQuestion = async () => {
    if (!questionText.trim()) return;
    try {
      const res = await companyInterviewQuestion(id, questionText.trim());
      setItem(res?.interview || item);
      setQuestionText("");
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to send question");
    }
  };

  const saveCode = async () => {
    try {
      const res = await companyInterviewCode(id, { language: codeLanguage, content: codeInput, note: codeNote });
      setItem(res?.interview || item);
      setCodeDirty(false);
      setMsg("Code synced to student");
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to sync code");
    }
  };

  const runCode = async () => {
    try {
      await companyInterviewCode(id, { language: codeLanguage, content: codeInput, note: codeNote });
      setCodeDirty(false);
      const res = await companyRunInterviewCode(id, codeOutputView);
      setItem(res?.interview || item);
    } catch (e) {
      setMsg(e?.response?.data?.message || "Unable to run code");
    }
  };

  const chatRows = useMemo(() => item?.collaboration?.chat || [], [item]);
  const questionRows = useMemo(() => item?.collaboration?.questions || [], [item]);
  const codeState = item?.collaboration?.code || {};
  const studentProfile = item?.studentProfileCard || {};
  const studentSkills = Array.isArray(studentProfile?.topSkills) ? studentProfile.topSkills : [];
  const educationHighlights = Array.isArray(studentProfile?.educationHighlights) ? studentProfile.educationHighlights : [];
  const experienceHighlights = Array.isArray(studentProfile?.experienceHighlights) ? studentProfile.experienceHighlights : [];
  const preferredLocations = Array.isArray(studentProfile?.preferredLocations) ? studentProfile.preferredLocations : [];
  const studentResumeUrl = studentProfile?.resumeUrl ? toAbsoluteMediaUrl(studentProfile.resumeUrl) : "";
  const linkedinUrl = normalizeExternalUrl(studentProfile?.linkedin);
  const portfolioUrl = normalizeExternalUrl(studentProfile?.portfolio);
  const githubUrl = normalizeExternalUrl(studentProfile?.github);
  const liveQuestionText = String(item?.collaboration?.liveQuestionDraft?.text || "").trim()
    || String(questionRows[questionRows.length - 1]?.text || "").trim();
  const sharedCodeValue = String(codeInput || codeState?.content || "");
  const liveCodePreview = sharedCodeValue
    .split("\n")
    .slice(0, 2)
    .join("\n")
    .trim();
  const liveChatRows = chatRows.slice(-6);
  const liveQuestionRows = questionRows.slice(-5);
  const studentScreenShareActive = item?.collaboration?.screenShare?.active && item?.collaboration?.screenShare?.by === "student";
  const screenAsMain = remoteScreenReady && studentScreenShareActive;

  if (loading) return <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">Loading workspace...</div>;
  if (!item) return <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">Interview not found.</div>;

  return (
    <div className="space-y-4 pb-12">
      <header className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#0F172A]">Interview Workspace</h1>
            <p className="text-sm text-slate-500">{item.candidate} - {item.job}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={endRound} className="rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-[#2563EB]">End Round</button>
            <button onClick={endInterviewNow} className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white">End Interview</button>
            <button onClick={goBackToHub} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">Back to Hub</button>
          </div>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)_360px]">
        <aside className="space-y-3 rounded-xl border border-slate-200 bg-white p-3 lg:max-h-[calc(100vh-120px)] lg:overflow-auto">
          <Pill label="Status" value={item.status} />
          <Pill label="Round" value={item.currentRound || item.stage} />
          <Pill label="Timer" value={`${item.duration || "30 mins"}`} />
          <Pill label="Candidate Online" value={item.candidateReadiness?.online ? "Yes" : "No"} />
          <Pill label="Camera Ready" value={item.candidateReadiness?.cameraReady ? "Yes" : "No"} />
          <Pill label="Mic Ready" value={item.candidateReadiness?.microphoneReady ? "Yes" : "No"} />
          <Pill label="Student Screen Share" value={item?.collaboration?.screenShare?.active && item?.collaboration?.screenShare?.by === "student" ? "Active" : "Not Active"} />
          <button disabled={item.status === "Live"} onClick={admit} className="w-full rounded-lg border border-green-200 px-3 py-2 text-sm font-semibold text-green-700 disabled:opacity-50">
            Admit Candidate
          </button>
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 gap-2.5">
                {studentProfile?.avatarUrl ? (
                  <img src={studentProfile.avatarUrl} alt={studentProfile?.name || item.candidate || "Student"} className="h-10 w-10 rounded-full border border-slate-200 object-cover" />
                ) : null}
                <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Student Profile</p>
                <h2 className="mt-1 truncate text-sm font-bold text-slate-900">{studentProfile?.name || item.candidate}</h2>
                {studentProfile?.summary ? (
                  <p className="mt-1 text-xs leading-5 text-slate-600">{studentProfile.summary}</p>
                ) : null}
                </div>
              </div>
              <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#2563EB]">
                {Number(studentProfile?.profileCompletion || 0)}%
              </span>
            </div>

            <div className="mt-3 space-y-2 text-xs text-slate-600">
              <div>
                <span className="font-semibold text-slate-900">Email:</span> {studentProfile?.email || item.email || "-"}
              </div>
              <div>
                <span className="font-semibold text-slate-900">Phone:</span> {studentProfile?.phone || "-"}
              </div>
              <div>
                <span className="font-semibold text-slate-900">Location:</span> {studentProfile?.location || "-"}
              </div>
              <div>
                <span className="font-semibold text-slate-900">Preferred Role:</span> {studentProfile?.preferredRole || "-"}
              </div>
              <div>
                <span className="font-semibold text-slate-900">Work Mode:</span> {studentProfile?.workMode || "-"}
              </div>
              <div>
                <span className="font-semibold text-slate-900">Preferred Cities:</span> {preferredLocations.length ? preferredLocations.join(", ") : "-"}
              </div>
            </div>

            {studentSkills.length ? (
              <div className="mt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Top Skills</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {studentSkills.map((skill) => (
                    <span key={skill} className="rounded-full border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2563EB]">
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {educationHighlights.length ? (
              <div className="mt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Education</p>
                <div className="mt-2 space-y-2">
                  {educationHighlights.map((row) => (
                    <div key={row} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                      {row}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {experienceHighlights.length ? (
              <div className="mt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Experience</p>
                <div className="mt-2 space-y-2">
                  {experienceHighlights.map((row) => (
                    <div key={row} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
                      {row}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap gap-2">
              {studentResumeUrl ? (
                <a href={studentResumeUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                  Open Resume
                </a>
              ) : null}
              {linkedinUrl ? (
                <a href={linkedinUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                  LinkedIn
                </a>
              ) : null}
              {portfolioUrl ? (
                <a href={portfolioUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                  Portfolio
                </a>
              ) : null}
              {githubUrl ? (
                <a href={githubUrl} target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                  GitHub
                </a>
              ) : null}
            </div>
          </section>
        </aside>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="grid grid-cols-2 gap-2">
            <Pill label="Interview Date" value={`${item.date} ${item.time}`} />
            <Pill label="Recording" value={item.status === "Live" ? "Active" : "Standby"} />
          </div>

          <div ref={videoShellRef} className="relative h-[420px] overflow-hidden rounded-xl border border-slate-300 bg-black">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              onClick={() => focusLocal && setFocusLocal(false)}
              className={screenAsMain
                ? "absolute bottom-3 left-3 z-20 h-28 w-40 cursor-pointer rounded-lg border border-white/20 bg-slate-700 object-cover"
                : focusLocal
                ? "absolute bottom-3 right-3 z-20 h-28 w-40 cursor-pointer rounded-lg border border-white/20 bg-slate-700 object-cover"
                : "h-full w-full object-cover"}
            />
            {!remoteReady && !focusLocal ? (
              <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/70 text-slate-200">
                <div className="text-center">
                  <FiVideo className="mx-auto text-3xl" />
                  <p className="mt-2 text-sm font-semibold">Waiting for candidate video...</p>
                </div>
              </div>
            ) : null}
            {remoteScreenReady ? (
              <div className={screenAsMain && !focusLocal ? "absolute inset-0 z-10" : "hidden"}>
                <video
                  ref={remoteScreenVideoRef}
                  autoPlay
                  playsInline
                  className="h-full w-full bg-slate-900 object-cover"
                />
                <p className="absolute left-3 top-12 z-20 rounded bg-black/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">Candidate Screen Share</p>
              </div>
            ) : null}
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              onClick={() => !focusLocal && setFocusLocal(true)}
              className={focusLocal
                ? "absolute inset-0 z-10 h-full w-full object-cover"
                : "absolute bottom-3 right-3 z-20 h-28 w-40 cursor-pointer rounded-lg border border-white/20 bg-slate-700 object-cover"}
            />
            <button
              onClick={() => setFocusLocal((v) => !v)}
              className="absolute left-3 top-3 z-30 rounded-md bg-black/50 px-2 py-1 text-[11px] font-semibold text-white"
            >
              {focusLocal ? (screenAsMain ? "Show Screen Large" : "Show Candidate Large") : "Show My Video Large"}
            </button>
            <div
              data-interview-tool-panel
              className="absolute z-30 w-[min(390px,calc(100%-24px))] rounded-2xl border border-white/15 bg-slate-950/75 text-white shadow-2xl backdrop-blur"
              style={toolPanelPosition.x == null ? { right: 12, top: toolPanelPosition.y } : { left: toolPanelPosition.x, top: toolPanelPosition.y }}
            >
              <div
                className="flex cursor-move flex-wrap items-center justify-between gap-2 border-b border-white/10 px-3 py-3"
                onMouseDown={startToolPanelDrag}
                onTouchStart={startToolPanelDrag}
              >
                <div className="flex gap-2">
                  <button onClick={() => setActiveTool("chat")} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${activeTool === "chat" ? "bg-blue-500 text-white" : "bg-white/10 text-slate-200"}`}>Chat</button>
                  <button onClick={() => setActiveTool("questions")} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${activeTool === "questions" ? "bg-blue-500 text-white" : "bg-white/10 text-slate-200"}`}>Question</button>
                  <button onClick={() => setActiveTool("coding")} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${activeTool === "coding" ? "bg-blue-500 text-white" : "bg-white/10 text-slate-200"}`}>Code</button>
                </div>
                {activeTool === "coding" ? (
                  <div className="flex gap-1">
                    <button onClick={() => setCodeOutputView("console")} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${codeOutputView === "console" ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200"}`}>Normal Output</button>
                    <button onClick={() => setCodeOutputView("server")} className={`rounded-full px-3 py-1 text-[11px] font-semibold ${codeOutputView === "server" ? "bg-emerald-500 text-white" : "bg-white/10 text-slate-200"}`}>Server Output</button>
                  </div>
                ) : null}
              </div>

              <div className="max-h-[310px] overflow-auto px-3 py-3">
                {activeTool === "chat" ? (
                  <div className="space-y-2">
                    {liveChatRows.length ? liveChatRows.map((row, index) => (
                      <div key={`${row.createdAt || index}_${row.text || ""}`} className="rounded-xl bg-white/8 px-3 py-2 text-sm leading-6">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-200">{row.senderRole}</p>
                        <p className="mt-1 whitespace-pre-wrap text-slate-100">{row.text}</p>
                      </div>
                    )) : <p className="text-sm text-slate-300">No chat yet.</p>}
                  </div>
                ) : null}

                {activeTool === "questions" ? (
                  <div className="space-y-2">
                    {liveQuestionText ? (
                      <div className="rounded-xl border border-amber-300/30 bg-amber-500/10 px-3 py-2 text-sm leading-6 text-amber-50">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-200">Live Draft</p>
                        <p className="mt-1 whitespace-pre-wrap">{liveQuestionText}</p>
                      </div>
                    ) : null}
                    {liveQuestionRows.length ? liveQuestionRows.map((row, index) => (
                      <div key={`${row.createdAt || index}_${row.text || ""}`} className="rounded-xl bg-white/8 px-3 py-2 text-sm leading-6">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-200">{row.senderRole}</p>
                        <p className="mt-1 whitespace-pre-wrap text-slate-100">{row.text}</p>
                      </div>
                    )) : <p className="text-sm text-slate-300">No questions yet.</p>}
                  </div>
                ) : null}

                {activeTool === "coding" ? (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-white/8 p-3">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-blue-200">
                        <span>{codeLanguage}</span>
                        <span>{codeState?.lastUpdatedBy || "shared"}</span>
                      </div>
                      <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap rounded-lg bg-black/35 p-3 text-[11px] leading-5 text-slate-100">
                        {sharedCodeValue || "// Shared code appears here"}
                      </pre>
                    </div>

                    {codeOutputView === "console" ? (
                      <div className="rounded-xl bg-white/8 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-200">Normal Output</p>
                        <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-black/35 p-3 text-[11px] leading-5 text-slate-100">
                          {codeState?.output || codeState?.error || "Run code to see output."}
                        </pre>
                      </div>
                    ) : (
                      <div className="rounded-xl bg-white/8 p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-200">Server Output</p>
                        {codeState?.previewHtml ? (
                          <iframe
                            title="Interview code preview"
                            srcDoc={codeState.previewHtml}
                            sandbox="allow-scripts"
                            className="mt-2 h-44 w-full rounded-lg border border-white/10 bg-white"
                          />
                        ) : null}
                        <div className="mt-2 space-y-2 text-xs leading-5 text-slate-200">
                          {codeState?.serverOutput ? <p>{codeState.serverOutput}</p> : null}
                          {codeState?.serverError ? <p className="text-rose-200">{codeState.serverError}</p> : null}
                          {!codeState?.previewHtml && !codeState?.serverOutput && !codeState?.serverError ? <p>Run server output to see browser preview details.</p> : null}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="absolute bottom-3 left-3 z-30 max-w-[55%] rounded-md bg-black/50 px-2 py-1 text-[11px] text-white">
              {liveQuestionText ? <p className="truncate"><b>Q:</b> {liveQuestionText}</p> : null}
              {liveCodePreview ? <p className="mt-1 truncate"><b>Code:</b> {liveCodePreview}</p> : null}
            </div>
            <div className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/55 px-3 py-2 text-white">
              <button onClick={toggleMic} className={`grid h-9 w-9 place-items-center rounded-full ${micOn ? "bg-slate-700" : "bg-red-600"}`} title={micOn ? "Mute microphone" : "Unmute microphone"}>
                {micOn ? <FiMic /> : <FiMicOff />}
              </button>
              <button onClick={toggleCamera} className={`grid h-9 w-9 place-items-center rounded-full ${cameraOn ? "bg-slate-700" : "bg-red-600"}`} title={cameraOn ? "Turn off camera" : "Turn on camera"}>
                <FiVideo />
              </button>
              <button onClick={toggleScreenShare} className={`grid h-9 w-9 place-items-center rounded-full ${sharing ? "bg-green-600" : "bg-slate-700"}`} title={sharing ? "Stop screen share" : "Share screen"}>
                <FiMonitor />
              </button>
              <button onClick={isMeetingJoined ? exitMeeting : joinMeeting} className="grid h-9 w-9 place-items-center rounded-full bg-red-600" title={isMeetingJoined ? "Exit meeting" : "Join meeting"}>
                <FiPhoneOff />
              </button>
              <button onClick={toggleFullscreen} className="grid h-9 w-9 place-items-center rounded-full bg-slate-700" title="Toggle fullscreen">
                <FiMaximize />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-2 md:grid-cols-[190px_minmax(0,1fr)]">
            <div className="space-y-2">
              <button onClick={isMeetingJoined ? exitMeeting : joinMeeting} className="w-full rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-[#2563EB]">
                {isMeetingJoined ? "Exit Meeting" : "Join Meeting"}
              </button>
              <button onClick={toggleCamera} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                {cameraOn ? "Stop Camera" : "Start Camera"}
              </button>
              <p className="text-[11px] text-slate-500">Room ID: {item.roomId || "-"}</p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <p className="text-xs text-slate-600">Click the small preview or toggle button on video to swap large view.</p>
              {cameraErr ? <p className="mt-1 text-xs text-red-600">{cameraErr}</p> : null}
            </div>
          </div>
        </div>

        <aside className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-bold text-[#0F172A]">AI Live</p>
            <p className="mt-1 text-xs text-slate-600">Transcript, live summary, bookmarks are available during the interview.</p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="grid grid-cols-3 gap-2">
              <button onClick={() => setActiveTool("chat")} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${activeTool === "chat" ? "border-blue-200 bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"}`}><FiMessageSquare className="mr-1 inline" />Chat</button>
              <button onClick={() => setActiveTool("questions")} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${activeTool === "questions" ? "border-blue-200 bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"}`}><FiPlayCircle className="mr-1 inline" />Questions</button>
              <button onClick={() => setActiveTool("coding")} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${activeTool === "coding" ? "border-blue-200 bg-blue-50 text-[#2563EB]" : "border-slate-200 text-slate-700"}`}><FiActivity className="mr-1 inline" />Coding</button>
            </div>

            {activeTool === "chat" ? (
              <div className="mt-3">
                <div className="max-h-40 space-y-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                  {chatRows.map((x, i) => <p key={`${i}_${x.createdAt || ""}`}><b>{x.senderRole}:</b> {x.text}</p>)}
                  {!chatRows.length ? <p className="text-slate-500">No chat yet.</p> : null}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={chatText}
                    onChange={(e) => setChatText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        sendChat();
                      }
                    }}
                    className="h-9 flex-1 rounded-lg border border-slate-200 px-2 text-sm"
                    placeholder="Type message..."
                  />
                  <button onClick={sendChat} className="rounded-lg border border-blue-200 px-3 text-xs font-semibold text-[#2563EB]"><FiSend /></button>
                </div>
              </div>
            ) : null}

            {activeTool === "questions" ? (
              <div className="mt-3">
                <div className="max-h-40 space-y-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                  {questionRows.map((x, i) => <p key={`${i}_${x.createdAt || ""}`}><b>{x.senderRole}:</b> {x.text}</p>)}
                  {!questionRows.length ? <p className="text-slate-500">No questions yet.</p> : null}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        sendQuestion();
                      }
                    }}
                    className="h-9 flex-1 rounded-lg border border-slate-200 px-2 text-sm"
                    placeholder="Type question..."
                  />
                  <button onClick={sendQuestion} className="rounded-lg border border-blue-200 px-3 text-xs font-semibold text-[#2563EB]"><FiSend /></button>
                </div>
              </div>
            ) : null}

            {activeTool === "coding" ? (
              <div className="mt-3">
                <div className="flex flex-wrap gap-2">
                  <select value={codeLanguage} onChange={(e) => { setCodeLanguage(e.target.value); setCodeDirty(true); }} className="h-9 rounded-lg border border-slate-200 px-3 text-sm">
                    <option value="javascript">JavaScript</option>
                    <option value="html">HTML / Browser Preview</option>
                  </select>
                  <button onClick={() => setCodeOutputView("console")} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${codeOutputView === "console" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-700"}`}>Normal Output</button>
                  <button onClick={() => setCodeOutputView("server")} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${codeOutputView === "server" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-700"}`}>Server Output</button>
                </div>
                <textarea value={codeInput} onChange={(e) => { setCodeInput(e.target.value); setCodeDirty(true); }} rows={8} className="mt-2 w-full rounded-lg border border-slate-200 px-2 py-2 font-mono text-xs" placeholder={codeLanguage === "html" ? "<div>Hello candidate</div>" : "// Shared JavaScript code"} />
                <input value={codeNote} onChange={(e) => { setCodeNote(e.target.value); setCodeDirty(true); }} className="mt-2 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" placeholder="Code note/instruction..." />
                <div className="mt-2 flex gap-2">
                  <button onClick={saveCode} className="rounded-lg border border-blue-200 px-3 py-1.5 text-xs font-semibold text-[#2563EB]">Sync</button>
                  <button onClick={runCode} className="rounded-lg border border-green-200 px-3 py-1.5 text-xs font-semibold text-green-700">Run</button>
                </div>
                <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                  <p><b>{codeOutputView === "console" ? "Output" : "Server Output"}:</b></p>
                  {codeOutputView === "console" ? (
                    <>
                      <pre className="whitespace-pre-wrap">{codeState.output || "-"}</pre>
                      {codeState.error ? <p className="text-red-600"><b>Error:</b> {codeState.error}</p> : null}
                    </>
                  ) : (
                    <>
                      {codeState.previewHtml ? <iframe title="Company code output preview" srcDoc={codeState.previewHtml} sandbox="allow-scripts" className="mt-2 h-40 w-full rounded-lg border border-slate-200 bg-white" /> : null}
                      {codeState.serverOutput ? <p className="mt-2 whitespace-pre-wrap text-slate-700">{codeState.serverOutput}</p> : null}
                      {codeState.serverError ? <p className="mt-2 whitespace-pre-wrap text-red-600"><b>Error:</b> {codeState.serverError}</p> : null}
                      {!codeState.previewHtml && !codeState.serverOutput && !codeState.serverError ? <p>-</p> : null}
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="text-sm font-bold text-[#0F172A]"><FiShield className="mr-1 inline" />Proctoring</p>
            <p className="mt-1 text-xs text-slate-600">Risk: {item.proctoring?.riskLevel || "Low"}</p>
            <p className="text-xs text-slate-600">Alerts: {item.proctoring?.alerts?.length || 0}</p>
          </div>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} placeholder="Round notes / summary..." className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-2">
            {Object.keys(scorecard).map((key) => (
              <label key={key} className="text-xs font-semibold text-slate-600">
                {key}
                <input type="number" min="0" max="10" value={scorecard[key]} onChange={(e) => setScorecard((s) => ({ ...s, [key]: Number(e.target.value || 0) }))} className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm" />
              </label>
            ))}
          </div>
          <select value={decision} onChange={(e) => setDecision(e.target.value)} className="h-10 w-full rounded-lg border border-slate-200 px-3 text-sm">
            <option value="">Final Decision</option>
            <option value="Strong Hire">Strong Hire</option>
            <option value="Hire">Hire</option>
            <option value="Hold">Hold</option>
            <option value="Reject">Reject</option>
          </select>
          <button onClick={endRound} className="w-full rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-[#2563EB]"><FiSave className="mr-1 inline" />Save Round</button>
        </aside>
      </section>

    </div>
  );
}
