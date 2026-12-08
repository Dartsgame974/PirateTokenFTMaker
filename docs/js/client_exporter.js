// Client-side exporters:
// 1. QuickTime .mov (32-bit RGBA PNG-in-MOV + 16-bit PCM audio) — native Premiere Pro / DaVinci / AE Alpha support
// 2. WebM (VP9/VP8 Alpha + Opus) via MediaRecorder

import { muxQuickTimeMov } from "./mov_muxer.js?v=13";

function pickSupportedMimeType(hasAudio, preferMp4 = false) {
  const mp4Candidates = hasAudio
    ? [
        "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
        "video/mp4;codecs=avc1,mp4a.40.2",
        "video/mp4",
      ]
    : [
        "video/mp4;codecs=avc1.42E01E",
        "video/mp4;codecs=avc1",
        "video/mp4",
      ];
  const webmCandidates = hasAudio
    ? [
        "video/webm;codecs=vp9,opus",
        "video/webm;codecs=vp8,opus",
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ]
    : [
        "video/webm;codecs=vp9",
        "video/webm;codecs=vp8",
        "video/webm",
      ];
  const candidates = preferMp4 ? [...mp4Candidates, ...webmCandidates] : webmCandidates;
  for (const mime of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

async function decodeAlignedPcmAudio({ audioUrl, startTime, totalDur, audioStartOffset }) {
  if (!audioUrl) return null;
  try {
    const resp = await fetch(audioUrl);
    if (!resp.ok) return null;
    const buf = await resp.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    try {
      const decoded = await ctx.decodeAudioData(buf);
      const sampleRate = decoded.sampleRate || 48000;
      const channels = Math.min(2, decoded.numberOfChannels || 1);
      const numSamples = Math.max(1, Math.round(totalDur * sampleRate));
      const pcm = new Int16Array(numSamples * channels);

      const relOffset = startTime - audioStartOffset; // >0 means skip into audio, <0 means delay audio
      for (let i = 0; i < numSamples; i++) {
        const srcSec = relOffset + i / sampleRate;
        if (srcSec < 0 || srcSec >= decoded.duration) continue;
        const idx = Math.floor(srcSec * decoded.sampleRate);
        for (let ch = 0; ch < channels; ch++) {
          const chData = decoded.getChannelData(Math.min(ch, decoded.numberOfChannels - 1));
          const s = Math.max(-1, Math.min(1, chData[idx] || 0));
          pcm[i * channels + ch] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
        }
      }
      return {
        sampleRate,
        channels,
        numSamples,
        pcmBytes: new Uint8Array(pcm.buffer),
      };
    } finally {
      await ctx.close().catch(() => {});
    }
  } catch (err) {
    console.warn("[ClientExport] Audio decode skipped:", err);
    return null;
  }
}

function canvasToPngBytes(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) return reject(new Error("Canvas PNG encoding failed."));
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, "image/png");
  });
}

export async function exportClientMov({
  canvas,
  startTime = 0,
  endTime,
  fps = 60,
  renderAtTime,
  audioUrl = "",
  audioStartOffset = 0,
  includeAudio = true,
  filename = "banner_alpha.mov",
  onProgress = null,
}) {
  const totalDur = Math.max(0.1, endTime - startTime);
  const nFrames = Math.max(1, Math.round(totalDur * fps));

  if (onProgress) onProgress(0, startTime, 0, nFrames);

  const pcmPromise = includeAudio
    ? decodeAlignedPcmAudio({ audioUrl, startTime, totalDur, audioStartOffset })
    : Promise.resolve(null);

  const pngFrames = [];
  for (let i = 0; i < nFrames; i++) {
    const t = Math.min(endTime, startTime + i / fps);
    renderAtTime(t);
    const pngBytes = await canvasToPngBytes(canvas);
    pngFrames.push(pngBytes);
    if (onProgress) onProgress((i + 1) / nFrames, t, i + 1, nFrames);
  }

  const pcmAudio = await pcmPromise;
  const movBlob = muxQuickTimeMov({
    width: canvas.width,
    height: canvas.height,
    fps,
    pngFrames,
    pcmAudio,
  });

  triggerDownload(movBlob, filename);
  return {
    filename,
    sizeBytes: movBlob.size,
    mimeType: "video/quicktime",
    duration: totalDur,
  };
}

export async function exportClientWebM({
  canvas,
  startTime = 0,
  endTime,
  fps = 60,
  renderAtTime,
  audioUrl = "",
  audioStartOffset = 0,
  includeAudio = true,
  preferMp4 = false,
  filename = "banner_alpha.webm",
  onProgress = null,
}) {
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    throw new Error("Your browser does not support captureStream / MediaRecorder.");
  }

  const totalDur = Math.max(0.1, endTime - startTime);
  const nFrames = Math.max(1, Math.round(totalDur * fps));
  let audioCtx = null;
  let audioSrc = null;
  let audioTrack = null;

  if (includeAudio && audioUrl) {
    try {
      const resp = await fetch(audioUrl);
      if (resp.ok) {
        const buf = await resp.arrayBuffer();
        const Ctx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new Ctx();
        const decoded = await audioCtx.decodeAudioData(buf);
        const dest = audioCtx.createMediaStreamDestination();
        audioSrc = audioCtx.createBufferSource();
        audioSrc.buffer = decoded;
        audioSrc.connect(dest);

        const relOffset = startTime - audioStartOffset;
        if (relOffset >= 0) {
          if (relOffset < decoded.duration) {
            audioSrc.start(audioCtx.currentTime, relOffset);
          }
        } else {
          audioSrc.start(audioCtx.currentTime + (-relOffset), 0);
        }
        audioTrack = dest.stream.getAudioTracks()[0] || null;
      }
    } catch (err) {
      console.warn("[ClientExport] Audio mix skipped:", err);
    }
  }

  const videoStream = canvas.captureStream(fps);
  const tracks = [...videoStream.getVideoTracks()];
  if (audioTrack) tracks.push(audioTrack);
  const combinedStream = new MediaStream(tracks);

  const mimeType = pickSupportedMimeType(Boolean(audioTrack), preferMp4);
  const actualFilename = (preferMp4 && mimeType.startsWith("video/mp4"))
    ? filename.replace(/\.(webm|mov)$/i, ".mp4")
    : filename.replace(/\.mp4$/i, ".webm");
  const options = {
    videoBitsPerSecond: 16_000_000,
    ...(mimeType ? { mimeType } : {}),
  };

  const chunks = [];
  const recorder = new MediaRecorder(combinedStream, options);
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stoppedPromise = new Promise((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = (e) => reject(e.error || new Error("MediaRecorder error"));
  });

  try {
    renderAtTime(startTime);
    recorder.start(200);
    const t0 = performance.now();

    await new Promise((resolve) => {
      function step(now) {
        const elapsed = (now - t0) / 1000.0;
        const curT = Math.min(endTime, startTime + elapsed);
        renderAtTime(curT);
        const pct = Math.min(1, elapsed / totalDur);
        if (onProgress) onProgress(pct, curT, Math.round(pct * nFrames), nFrames);
        if (elapsed >= totalDur) {
          resolve();
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    renderAtTime(endTime);
    await new Promise((r) => setTimeout(r, 80));
    recorder.stop();
    await stoppedPromise;

    const blob = new Blob(chunks, { type: mimeType || "video/webm" });
    triggerDownload(blob, actualFilename);

    return {
      filename: actualFilename,
      sizeBytes: blob.size,
      mimeType: blob.type || mimeType || "video/webm",
      duration: totalDur,
    };
  } finally {
    if (audioSrc) {
      try { audioSrc.stop(); } catch (_) {}
    }
    if (audioCtx) {
      try { await audioCtx.close(); } catch (_) {}
    }
    combinedStream.getTracks().forEach((tr) => tr.stop());
  }
}
