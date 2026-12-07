import { getApiOrigin } from "./apiBaseUrl.js";

export function toAbsoluteMediaUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value) || value.startsWith("data:")) return value;

  const origin = getApiOrigin();

  if (value.startsWith("/")) return `${origin}${value}`;
  return `${origin}/${value.replace(/^\/+/, "")}`;
}

export const SPEECH_AUDIO_CONSTRAINTS = {
  echoCancellation: { ideal: true },
  noiseSuppression: { ideal: true },
  autoGainControl: { ideal: true },
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
  sampleSize: { ideal: 16 },
  latency: { ideal: 0.01 },
  voiceIsolation: { ideal: true },
  suppressLocalAudioPlayback: { ideal: true },
  googEchoCancellation: true,
  googAutoGainControl: true,
  googNoiseSuppression: true,
  googHighpassFilter: true,
  googTypingNoiseDetection: true,
  googAudioMirroring: false,
};

export const INTERVIEW_CAMERA_VIDEO_CONSTRAINTS = {
  facingMode: "user",
  width: { ideal: 1280, max: 1920 },
  height: { ideal: 720, max: 1080 },
  aspectRatio: { ideal: 16 / 9 },
  frameRate: { ideal: 24, max: 30 },
  resizeMode: "crop-and-scale",
};

export const ULTRA_HD_VIDEO_CONSTRAINTS = INTERVIEW_CAMERA_VIDEO_CONSTRAINTS;

export async function optimizeSpeechTrack(track) {
  if (!track || track.kind !== "audio") return;

  try {
    track.contentHint = "speech";
  } catch {
    // ignore unsupported browsers
  }

  const capabilities = typeof track.getCapabilities === "function" ? track.getCapabilities() || {} : {};
  const nextConstraints = {};

  if ("echoCancellation" in capabilities) nextConstraints.echoCancellation = true;
  if ("noiseSuppression" in capabilities) nextConstraints.noiseSuppression = true;
  if ("autoGainControl" in capabilities) nextConstraints.autoGainControl = true;
  if ("channelCount" in capabilities) nextConstraints.channelCount = 1;
  if ("sampleRate" in capabilities) nextConstraints.sampleRate = 48000;
  if ("sampleSize" in capabilities) nextConstraints.sampleSize = 16;
  if ("latency" in capabilities) nextConstraints.latency = 0.01;
  if ("voiceIsolation" in capabilities) nextConstraints.voiceIsolation = true;
  if ("suppressLocalAudioPlayback" in capabilities) nextConstraints.suppressLocalAudioPlayback = true;

  if (!Object.keys(nextConstraints).length || typeof track.applyConstraints !== "function") return;

  try {
    await track.applyConstraints(nextConstraints);
  } catch {
    // ignore partial browser support failures
  }
}

export async function optimizeSpeechStream(stream) {
  if (!stream) return stream;
  const tasks = stream.getAudioTracks().map((track) => optimizeSpeechTrack(track));
  await Promise.allSettled(tasks);
  return stream;
}

export async function optimizeVideoTrack(track) {
  if (!track || track.kind !== "video") return;

  try {
    track.contentHint = "motion";
  } catch {
    // ignore unsupported browsers
  }

  const capabilities = typeof track.getCapabilities === "function" ? track.getCapabilities() || {} : {};
  const nextConstraints = {};

  if (capabilities.width) {
    const maxWidth = Math.min(Number(capabilities.width.max || 1920), 1920);
    nextConstraints.width = { ideal: Math.min(maxWidth, 1280), max: maxWidth };
  }
  if (capabilities.height) {
    const maxHeight = Math.min(Number(capabilities.height.max || 1080), 1080);
    nextConstraints.height = { ideal: Math.min(maxHeight, 720), max: maxHeight };
  }
  if (capabilities.frameRate) {
    const maxFrameRate = Math.min(Number(capabilities.frameRate.max || 30), 30);
    nextConstraints.frameRate = { ideal: Math.min(maxFrameRate, 24), max: maxFrameRate };
  }
  if (capabilities.aspectRatio) {
    nextConstraints.aspectRatio = 16 / 9;
  }
  if (capabilities.resizeMode) {
    const modes = Array.isArray(capabilities.resizeMode) ? capabilities.resizeMode : [capabilities.resizeMode];
    if (modes.includes("crop-and-scale")) nextConstraints.resizeMode = "crop-and-scale";
    else if (modes.includes("none")) nextConstraints.resizeMode = "none";
  }

  if (!Object.keys(nextConstraints).length || typeof track.applyConstraints !== "function") return;

  try {
    await track.applyConstraints(nextConstraints);
  } catch {
    // ignore browsers/cameras that cannot reach requested quality
  }
}

export async function optimizeVideoStream(stream) {
  if (!stream) return stream;
  const tasks = stream.getVideoTracks().map((track) => optimizeVideoTrack(track));
  await Promise.allSettled(tasks);
  return stream;
}

export async function optimizeVideoSenderForInterview(sender) {
  if (!sender?.track || sender.track.kind !== "video") return;
  if (typeof sender.getParameters !== "function" || typeof sender.setParameters !== "function") return;

  try {
    const parameters = sender.getParameters() || {};
    const encodings = Array.isArray(parameters.encodings) && parameters.encodings.length
      ? parameters.encodings
      : [{}];

    parameters.degradationPreference = "maintain-framerate";
    parameters.encodings = encodings.map((encoding) => {
      const currentBitrate = Number(encoding?.maxBitrate);
      return {
        ...encoding,
        maxBitrate: Number.isFinite(currentBitrate) && currentBitrate > 0 ? Math.min(currentBitrate, 1800000) : 1800000,
        maxFramerate: 30,
      };
    });

    await sender.setParameters(parameters);
  } catch {
    // ignore browser implementations that do not support sender tuning
  }
}
