const DEFAULT_ICE_SERVERS = [
  { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
];

function configuredIceServers() {
  const raw = String(import.meta.env.VITE_WEBRTC_ICE_SERVERS || "").trim();
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((server) => (
      server
      && (typeof server.urls === "string" || Array.isArray(server.urls))
      && (typeof server.urls === "string" ? server.urls.length > 0 : server.urls.length > 0)
    ));
  } catch (error) {
    console.error("VITE_WEBRTC_ICE_SERVERS must be a JSON array of RTCIceServer objects", error);
    return [];
  }
}

const configuredServers = configuredIceServers();

export const INTERVIEW_ICE_CONFIG = {
  iceServers: configuredServers.length
    ? [...DEFAULT_ICE_SERVERS, ...configuredServers]
    : DEFAULT_ICE_SERVERS,
  iceCandidatePoolSize: 8,
};
