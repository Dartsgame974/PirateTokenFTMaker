// Client-side WebM (VP9/VP8 Alpha) exporter using WebGL2 canvas.captureStream + MediaRecorder + Web Audio

function pickSupportedMimeType(hasAudio) {
  const candidates = hasAudio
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
  for (const mime of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "";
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
  filename = "banner_alpha.webm",
  onProgress = null,
}) {
  if (typeof canvas.captureStream !== "function" || typeof MediaRecorder === "undefined") {
    throw new Error("Your browser does not support captureStream / MediaRecorder.");
  }

  const totalDur = Math.max(0.1, endTime - startTime);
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

  const mimeType = pickSupportedMimeType(Boolean(audioTrack));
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
        if (onProgress) onProgress(Math.min(1, elapsed / totalDur), curT);
        if (elapsed >= totalDur) {
          resolve();
          return;
        }
        requestAnimationFrame(step);
      }
      requestAnimationFrame(step);
    });

    // Small settle frame so final frame is flushed
    renderAtTime(endTime);
    await new Promise((r) => setTimeout(r, 80));
    recorder.stop();
    await stoppedPromise;

    const blob = new Blob(chunks, { type: mimeType || "video/webm" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);

    return {
      filename,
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
