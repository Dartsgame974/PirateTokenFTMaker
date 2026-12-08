import { BannerAnimator } from "./animator.js?v=15";
import { loadBannerFonts } from "./text_texture.js?v=15";
import { WebGLBannerRenderer } from "./renderer.js?v=15";
import { exportClientMov, exportClientWebM } from "./client_exporter.js?v=15";
import { mountColorPicker } from "./color_picker.js?v=15";

const LANGUAGE_PRESETS = {
  en: { title: "YOU FOUND", prize: "PIRATE SHOP ACCESS" },
  fr: { title: "VOUS AVEZ TROUVÉ", prize: "ACCÈS À LA BOUTIQUE PIRATE" },
  es: { title: "HAS ENCONTRADO", prize: "ACCESO A LA TIENDA PIRATA" },
  "es-419": { title: "ENCONTRASTE", prize: "ACCESO A LA TIENDA PIRATA" },
  de: { title: "GEFUNDEN", prize: "ZUGANG ZUM PIRATEN-SHOP" },
  it: { title: "HAI TROVATO", prize: "ACCESSO AL NEGOZIO PIRATA" },
  "pt-BR": { title: "VOCÊ ENCONTROU", prize: "ACESSO À LOJA PIRATA" },
  pl: { title: "ZNALEZIONO", prize: "DOSTĘP DO PIRACKIEGO SKLEPU" },
  ru: { title: "НАЙДЕНО", prize: "ДОСТУП В ПИРАТСКИЙ МАГАЗИН" },
  tr: { title: "BULUNDU", prize: "KORSAN DÜKKANI ERİŞİMİ" },
  ar: { title: "تم العثور على", prize: "الوصول إلى متجر القراصنة" },
  ja: { title: "発見", prize: "パイレーツショップへのアクセス" },
  ko: { title: "발견", prize: "해적 상점 이용권" },
  "zh-Hans": { title: "已发现", prize: "海盗商店访问权限" },
};

const IS_STATIC = document.body?.dataset?.static === "1";
const AUDIO_PIRATE_URL = "./assets/audio/SFX_PirateToken_WithMusic.wav?v=15";
const AUDIO_GOLD_URL = "./assets/audio/SFX_Treasure_Banner_Gold_Tier_NoRamp_V4.wav";
const AUDIO_SILVER_URL = "./assets/audio/Treasure_Banners_SFX_009_007_no_ramp_Silver.wav";
const DEFAULT_REWARD_URL = "./assets/textures/T_UI_Delilah_ItemShop_Token_L.png";
const DEBUG_MODE = new URLSearchParams(window.location.search).get("debug") === "1";

const el = (id) => document.getElementById(id);

const state = {
  playing: false,
  loop: true,
  muted: false,
  skipIntro: false,
  pacing: "reference", // "reference" (~6.8s) | "raw" (16.5s UE curve)
  idleSec: 5.0,        // gentle idle hold at the end (seconds)
  liveIdleDt: 0.0,     // continuous idle elapsed when loop is off
  layerMode: "all",    // "all" | "banner" | "bigprize" | "rays"
  compactFraming: false,
  clientFormat: "mov", // "mov" (Premiere Pro Alpha) | "webm"
  exportBg: "transparent", // "transparent" | "green" | "black"
  prizeColor: "auto",      // "auto" | "#FFFFFF" | custom hex
  themeColor: "default",   // "default" | "#RRGGBB"
  speed: 1.0,
  t: 0.0,
  lastRaf: 0,
  lastDebugSec: -1,
  animName: "Appear_Supreme",
  tier: "auto",
  title: "YOU FOUND",
  prize: "PIRATE SHOP ACCESS",
  imageUrl: DEFAULT_REWARD_URL,
  imageDataUrl: "",
  imageScale: 1.0,
  imageOffsetY: 0.0,
  wingGap: 40.0,
};

// Maps display time (seconds) -> raw UE animation time (seconds)
const REF_PACE_POINTS = [
  [0.0, 0.0],
  [0.5, 2.42],
  [1.45, 3.875],
  [2.0, 5.42],
  [5.0, 13.75],
  [5.85, 14.75],
  [6.8, 16.50008],
];

function mapDisplayToAnimTime(tDisp, animName) {
  if (state.pacing !== "reference" || !animName.includes("Supreme") || animName === "Appear_Supreme_2explosions") {
    return tDisp;
  }
  if (tDisp <= 0) return 0;
  const pts = REF_PACE_POINTS;
  for (let i = 0; i < pts.length - 1; i++) {
    const [d0, a0] = pts[i];
    const [d1, a1] = pts[i + 1];
    if (tDisp <= d1) {
      const u = (tDisp - d0) / (d1 - d0);
      return a0 + (a1 - a0) * u;
    }
  }
  return animator ? animator.duration : 16.50008;
}

function getStartTime(animName) {
  if (!state.skipIntro) return 0.0;
  if (state.pacing === "reference" && animName.includes("Supreme") && animName !== "Appear_Supreme_2explosions") {
    return 0.5;
  }
  if (animName.includes("Supreme")) return 2.3;
  return 0.0;
}

function getEffectiveTier(animName) {
  if (state.tier === "auto") {
    if (animName.includes("Supreme")) return state.pacing === "reference" ? "pirate" : "gold";
    return "silver";
  }
  return state.tier;
}

function getAudioStartOffset(animName) {
  const effective = getEffectiveTier(animName);
  if (effective === "pirate") {
    return 0.0; // Extracted 10.0..21.8s matches 0.0..11.8s reference timing 1:1
  }
  if (state.pacing === "reference" && animName.includes("Supreme") && animName !== "Appear_Supreme_2explosions") {
    return -0.35; // WAV 0.35s starts at t=0 -> explosion peak 1.80s aligns with visual burst at 1.45s
  }
  if (animName === "Appear_Supreme_2explosions") return 1.1;
  if (animName.includes("Supreme")) return 2.08;
  return 0.0;
}

function getBaseEndTime() {
  if (!animator) return 6.8;
  if (state.pacing === "reference" && state.animName.includes("Supreme") && state.animName !== "Appear_Supreme_2explosions") {
    return 6.8;
  }
  return animator.duration;
}

function getEndTime() {
  return getBaseEndTime() + state.idleSec;
}

function applyIdleMotion(evalState, idleDt) {
  if (idleDt <= 0) return;
  const ramp = Math.min(1.0, idleDt / 0.6);
  const breath = 1.0 + Math.sin(idleDt * 2.2) * 0.012 * ramp;
  if (evalState.VBox_Reward) {
    evalState.VBox_Reward.ty += Math.sin(idleDt * 2.2) * 3.5 * ramp;
    evalState.VBox_Reward.sx *= breath;
    evalState.VBox_Reward.sy *= breath;
  }
  if (evalState.Image_Reward) {
    evalState.Image_Reward.ty += Math.sin(idleDt * 2.7 + 0.8) * 2.5 * ramp;
  }
}

function hexToRgb01(hex) {
  const clean = (hex || "").replace("#", "");
  if (clean.length !== 6) return null;
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return null;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function bgModeToRgba(bgMode) {
  if (bgMode === "green") return [0, 1, 0, 1];
  if (bgMode === "black") return [0, 0, 0, 1];
  return [0, 0, 0, 0];
}

let animator = null;
let renderer = null;
const audioPirate = new Audio(AUDIO_PIRATE_URL);
const audioGold = new Audio(AUDIO_GOLD_URL);
const audioSilver = new Audio(AUDIO_SILVER_URL);
for (const a of [audioPirate, audioGold, audioSilver]) {
  a.preload = "auto";
}

function getActiveAudioUrl() {
  const effective = getEffectiveTier(state.animName);
  if (effective === "pirate") return AUDIO_PIRATE_URL;
  if (effective === "gold") return AUDIO_GOLD_URL;
  if (effective === "silver") return AUDIO_SILVER_URL;
  return "";
}

function getActiveAudio() {
  const effective = getEffectiveTier(state.animName);
  if (effective === "pirate") return audioPirate;
  if (effective === "gold") return audioGold;
  if (effective === "silver") return audioSilver;
  return null;
}

function stopAllAudio() {
  for (const a of [audioPirate, audioGold, audioSilver]) {
    a.pause();
  }
}

function syncAudioPlay(seekToCurrent = false) {
  stopAllAudio();
  if (!state.playing || state.muted) return;
  const aud = getActiveAudio();
  if (!aud) return;
  const offset = getAudioStartOffset(state.animName);
  const audioT = state.t - offset;
  if (audioT < 0) return;
  aud.playbackRate = state.speed;
  if (seekToCurrent) {
    aud.currentTime = Math.min(audioT, aud.duration || audioT);
  }
  if (audioT < (aud.duration || 999)) {
    aud.play().catch(() => {});
  }
}

function logAnimationSummary() {
  if (!animator) return;
  const keyed = [...new Set(animator.tracks.map((tr) => tr.widget))];
  console.info(
    `[Anim] anim=${animator.animName} duration=${animator.duration.toFixed(2)}s lastKey=${animator.lastKeyTime.toFixed(2)}s tracks=${animator.tracks.length} keyedWidgets=${keyed.join(",")}`
  );
}

function updateIconPreviewCard(srcUrl, displayName, isCustom = false) {
  const img = el("icon-preview-img");
  const nameEl = el("icon-preview-name");
  const metaEl = el("icon-preview-meta");
  const resetBtn = el("btn-reset-icon");
  if (!img) return;
  img.src = srcUrl;
  nameEl.textContent = displayName;
  metaEl.textContent = isCustom ? "Custom file (loading size...)" : "Built-in game icon";
  resetBtn.classList.toggle("hidden", !isCustom);
  img.onload = () => {
    const dims = `${img.naturalWidth} x ${img.naturalHeight} px`;
    metaEl.textContent = isCustom ? `Custom image • ${dims}` : `Built-in icon • ${dims}`;
  };
}

function updateTimeUI() {
  const dur = getEndTime();
  el("scrubber").max = dur.toFixed(3);
  el("scrubber").value = state.t.toFixed(3);
  el("time-current").textContent = `${state.t.toFixed(2).padStart(5, "0")} s`;
  el("time-total").textContent = `${dur.toFixed(2)} s`;
  el("frame-counter").textContent = `Frame ${Math.round(state.t * 60)}`;
}

function renderOnce(clearColorOverride = null) {
  if (!animator || !renderer) return;
  const baseEnd = getBaseEndTime();
  const clampedDisp = Math.min(state.t, baseEnd);
  const animT = mapDisplayToAnimTime(clampedDisp, state.animName);
  const evalState = animator.evaluate(animT);
  const idleDt = Math.max(0, state.t - baseEnd) + state.liveIdleDt;
  if (idleDt > 0) applyIdleMotion(evalState, idleDt);
  renderer.layerMode = state.layerMode;
  renderer.compactFraming = state.compactFraming;
  renderer.wingGap = state.wingGap;
  renderer.prizeColorOverride = state.prizeColor === "auto" ? null : hexToRgb01(state.prizeColor);
  renderer.themeColor = state.themeColor === "default" ? null : hexToRgb01(state.themeColor);
  renderer.clearColor = clearColorOverride || [0, 0, 0, 0];
  renderer.renderFrame(evalState, animT + idleDt);
  updateTimeUI();

  if (DEBUG_MODE) {
    const sec = Math.floor(state.t);
    if (sec !== state.lastDebugSec) {
      state.lastDebugSec = sec;
      const bp = evalState.Text_BigPrize;
      const vb = evalState.VBox_Reward;
      console.debug(
        `[AnimDebug] disp=${state.t.toFixed(2)}s anim=${animT.toFixed(2)}s BigPrize(vis=${bp.visible},tx=${bp.tx.toFixed(1)}) VBox(ty=${vb.ty.toFixed(1)},sy=${vb.sy.toFixed(2)})`
      );
    }
  }
}

function setPlaying(next) {
  state.playing = next;
  el("icon-play").classList.toggle("hidden", next);
  el("icon-pause").classList.toggle("hidden", !next);
  el("label-play").textContent = next ? "Pause" : "Play";
  if (next) {
    if (state.t >= getEndTime() - 0.02) {
      state.t = getStartTime(state.animName);
      state.liveIdleDt = 0.0;
    }
    state.lastRaf = performance.now();
    syncAudioPlay(true);
  } else {
    stopAllAudio();
  }
}

function tick(now) {
  if (animator) {
    const dt = Math.min(0.1, (now - state.lastRaf) / 1000.0) * state.speed;
    state.lastRaf = now;
    if (state.playing) {
      const prevT = state.t;
      state.t += dt;
      state.liveIdleDt = 0.0;
      const endT = getEndTime();
      if (state.t >= endT) {
        if (state.loop) {
          state.t = getStartTime(state.animName);
          state.lastDebugSec = -1;
          syncAudioPlay(true);
        } else {
          state.t = endT;
          setPlaying(false);
        }
      } else {
        const offset = getAudioStartOffset(state.animName);
        if (prevT < offset && state.t >= offset) {
          syncAudioPlay(true);
        }
      }
      renderOnce();
    } else if (!state.loop && state.t >= getEndTime() - 0.02) {
      // Keep gentle live idle breathing/glow alive when playback finishes with Loop OFF
      state.liveIdleDt += dt;
      renderOnce();
    }
  }
  requestAnimationFrame(tick);
}

function setPreviewBackdrop(backdrop) {
  el("viewport-wrap").setAttribute("data-backdrop", backdrop);
  document.querySelectorAll("#backdrop-pills .pill-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.backdrop === backdrop);
  });
}

async function boot() {
  const badge = el("status-badge");
  if (IS_STATIC) {
    document.querySelectorAll('[data-server-only="1"]').forEach((node) => {
      node.style.display = "none";
    });
  }
  const apiUrls = IS_STATIC
    ? ["./data/shaders.json?v=14", "./data/animations.json?v=14", "./data/default_state.json?v=14", "./data/layout.json?v=14", "./data/presets.json?v=14"]
    : ["./api/shaders", "./api/animations", "./api/default_state", "./api/layout", "./api/presets"];
  try {
    const [shadersResp, animsResp, defResp, layoutResp, presetsResp] = await Promise.all([
      fetch(apiUrls[0]),
      fetch(apiUrls[1]),
      fetch(apiUrls[2]),
      fetch(apiUrls[3]),
      fetch(apiUrls[4]),
      loadBannerFonts(),
    ]);

    const [shaderBundle, allAnims, defaultState, layoutSpec, presets] = await Promise.all([
      shadersResp.json(),
      animsResp.json(),
      defResp.json(),
      layoutResp.json(),
      presetsResp.json(),
    ]);

    const imgSel = el("select-image");
    for (const p of presets) {
      const opt = document.createElement("option");
      const presetUrl = p.url.startsWith("/") ? `.${p.url}` : p.url;
      opt.value = presetUrl;
      opt.textContent = p.name;
      if (presetUrl === DEFAULT_REWARD_URL || presetUrl.endsWith("T_UI_Delilah_ItemShop_Token_L.png")) {
        opt.selected = true;
      }
      imgSel.appendChild(opt);
    }

    animator = new BannerAnimator(allAnims, defaultState, state.animName);
    logAnimationSummary();

    renderer = new WebGLBannerRenderer(el("gl-canvas"), shaderBundle, layoutSpec);
    await renderer.initAssets(DEFAULT_REWARD_URL);
    renderer.setTexts(state.title, state.prize);

    const selOpt = imgSel.options[imgSel.selectedIndex];
    updateIconPreviewCard(DEFAULT_REWARD_URL, selOpt ? selOpt.textContent : "Default Token", false);

    badge.textContent = IS_STATIC ? "Static Web (Client GPU)" : "WebGL2 Ready";
    badge.className = "badge badge-ready";

    state.t = getStartTime(state.animName);
    setPlaying(true);
    renderOnce();
    requestAnimationFrame(tick);
  } catch (err) {
    console.error(err);
    badge.textContent = "Error";
    badge.className = "badge badge-error";
    el("export-status").textContent = err.message;
  }
}

// Sidebar tabs
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => {
      const active = b.dataset.tab === target;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.dataset.tabPanel === target);
    });
  });
});

// Preview backdrop pills
document.querySelectorAll("#backdrop-pills .pill-btn").forEach((btn) => {
  btn.addEventListener("click", () => setPreviewBackdrop(btn.dataset.backdrop));
});

// Transport controls
el("btn-play").addEventListener("click", () => setPlaying(!state.playing));
el("btn-restart").addEventListener("click", () => {
  state.t = getStartTime(state.animName);
  state.lastDebugSec = -1;
  setPlaying(true);
  renderOnce();
});
el("btn-loop").addEventListener("click", () => {
  state.loop = !state.loop;
  el("btn-loop").classList.toggle("active", state.loop);
});
el("btn-mute").addEventListener("click", () => {
  state.muted = !state.muted;
  el("icon-vol").classList.toggle("hidden", state.muted);
  el("icon-mute").classList.toggle("hidden", !state.muted);
  if (state.muted) stopAllAudio();
  else syncAudioPlay(true);
});

el("scrubber").addEventListener("input", (e) => {
  state.t = parseFloat(e.target.value);
  if (state.playing) syncAudioPlay(true);
  renderOnce();
});

el("select-speed").addEventListener("change", (e) => {
  state.speed = parseFloat(e.target.value);
  syncAudioPlay(true);
});

el("select-anim").addEventListener("change", (e) => {
  state.animName = e.target.value;
  animator.setAnimation(state.animName);
  logAnimationSummary();
  state.t = getStartTime(state.animName);
  state.lastDebugSec = -1;
  setPlaying(true);
  renderOnce();
});

el("select-tier").addEventListener("change", (e) => {
  state.tier = e.target.value;
  syncAudioPlay(true);
});

el("select-pacing").addEventListener("change", (e) => {
  state.pacing = e.target.value;
  state.t = getStartTime(state.animName);
  state.liveIdleDt = 0.0;
  state.lastDebugSec = -1;
  if (state.playing) syncAudioPlay(true);
  renderOnce();
});

el("select-idle").addEventListener("change", (e) => {
  state.idleSec = parseFloat(e.target.value) || 0.0;
  state.liveIdleDt = 0.0;
  if (state.t > getEndTime()) state.t = getEndTime();
  renderOnce();
});

el("select-layer").addEventListener("change", (e) => {
  state.layerMode = e.target.value;
  renderOnce();
});

el("select-export-bg").addEventListener("change", (e) => {
  state.exportBg = e.target.value;
  if (state.exportBg === "green") setPreviewBackdrop("green");
  else if (state.exportBg === "black") setPreviewBackdrop("dark");
  else setPreviewBackdrop("checker");
});

// Main Title color selector (integrated picker, no native OS dialog)
const prizeCustomPicker = mountColorPicker({
  container: el("prize-custom-picker"),
  swatches: [
    { label: "White", hex: "#FFFFFF" },
    { label: "Gold", hex: "#FFE624" },
    { label: "Sky Blue", hex: "#38BDF8" },
    { label: "Pink", hex: "#F472B6" },
    { label: "Mint Green", hex: "#4ADE80" },
    { label: "Violet", hex: "#C084FC" },
  ],
  initialHex: "#FFFFFF",
  onChange: (hex) => {
    el("input-prize-color").value = hex;
    if (el("select-prize-color").value === "custom") {
      state.prizeColor = hex;
      renderOnce();
    }
  },
});

el("select-prize-color").addEventListener("change", (e) => {
  const val = e.target.value;
  const pickerWrap = el("prize-custom-picker");
  if (val === "custom") {
    pickerWrap.classList.remove("hidden");
    state.prizeColor = el("input-prize-color").value || "#FFFFFF";
  } else {
    pickerWrap.classList.add("hidden");
    state.prizeColor = val;
  }
  renderOnce();
});

// Ambience / Theme color selector (integrated picker + Reset to default)
const themePicker = mountColorPicker({
  container: el("theme-color-picker"),
  swatches: [
    { label: "Default Gold", hex: "#F59E0B" },
    { label: "Blue", hex: "#3B82F6" },
    { label: "Pink", hex: "#EC4899" },
    { label: "Yellow", hex: "#FACC15" },
    { label: "Green", hex: "#22C55E" },
    { label: "Purple", hex: "#A855F7" },
    { label: "Cyan", hex: "#06B6D4" },
    { label: "Red", hex: "#EF4444" },
  ],
  initialHex: "#F59E0B",
  onChange: (hex) => {
    state.themeColor = hex;
    el("btn-reset-theme")?.classList.remove("hidden");
    renderOnce();
  },
});

el("btn-reset-theme")?.addEventListener("click", () => {
  state.themeColor = "default";
  if (themePicker) themePicker.setHex("#F59E0B", false);
  el("btn-reset-theme")?.classList.add("hidden");
  renderOnce();
});

el("select-language").addEventListener("change", (e) => {
  const preset = LANGUAGE_PRESETS[e.target.value];
  if (!preset) return;
  state.title = preset.title;
  state.prize = preset.prize;
  el("input-title").value = preset.title;
  el("input-prize").value = preset.prize;
  if (renderer) {
    renderer.setTexts(state.title, state.prize);
    renderOnce();
  }
});

// Text inputs & presets
let textTimer = null;
function onTextChange() {
  state.title = el("input-title").value;
  state.prize = el("input-prize").value;
  clearTimeout(textTimer);
  textTimer = setTimeout(() => {
    renderer.setTexts(state.title, state.prize);
    renderOnce();
  }, 40);
}
el("input-title").addEventListener("input", onTextChange);
el("input-prize").addEventListener("input", onTextChange);

document.querySelectorAll(".chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const anim = btn.dataset.anim;
    const title = btn.dataset.title;
    const prize = btn.dataset.prize;
    el("select-anim").value = anim;
    el("input-title").value = title;
    el("input-prize").value = prize;
    state.animName = anim;
    state.title = title;
    state.prize = prize;
    animator.setAnimation(anim);
    logAnimationSummary();
    renderer.setTexts(title, prize);
    state.t = getStartTime(anim);
    state.lastDebugSec = -1;
    setPlaying(true);
    renderOnce();
  });
});

el("slider-img-scale").addEventListener("input", (e) => {
  state.imageScale = parseFloat(e.target.value);
  el("val-img-scale").textContent = `${Math.round(state.imageScale * 100)}%`;
  if (renderer) {
    renderer.imageScale = state.imageScale;
    renderOnce();
  }
});

el("slider-img-offset-y").addEventListener("input", (e) => {
  state.imageOffsetY = parseFloat(e.target.value);
  el("val-img-offset-y").textContent = `${Math.round(state.imageOffsetY)} px`;
  if (renderer) {
    renderer.imageOffsetY = state.imageOffsetY;
    renderOnce();
  }
});

el("slider-wing-gap").addEventListener("input", (e) => {
  state.wingGap = parseFloat(e.target.value);
  el("val-wing-gap").textContent = `${Math.round(state.wingGap)} px`;
  if (renderer) {
    renderer.wingGap = state.wingGap;
    renderOnce();
  }
});

el("chk-skip-intro").addEventListener("change", (e) => {
  state.skipIntro = e.target.checked;
  if (state.skipIntro && state.t < getStartTime(state.animName)) {
    state.t = getStartTime(state.animName);
    if (state.playing) syncAudioPlay(true);
    renderOnce();
  }
});

el("chk-compact-framing").addEventListener("change", (e) => {
  state.compactFraming = e.target.checked;
  renderOnce();
});

el("select-client-format").addEventListener("change", (e) => {
  state.clientFormat = e.target.value;
});

async function resetToBuiltInIcon() {
  const imgSel = el("select-image");
  state.imageUrl = imgSel.value || DEFAULT_REWARD_URL;
  state.imageDataUrl = "";
  el("input-file").value = "";
  el("dropzone-label").textContent = "Choose or drop an image...";
  await renderer.setRewardImage(state.imageUrl);
  const opt = imgSel.options[imgSel.selectedIndex];
  updateIconPreviewCard(state.imageUrl, opt ? opt.textContent : "Built-in icon", false);
  renderOnce();
}

el("select-image").addEventListener("change", resetToBuiltInIcon);
el("btn-reset-icon").addEventListener("click", resetToBuiltInIcon);

async function handleCustomFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    state.imageDataUrl = reader.result;
    el("dropzone-label").textContent = file.name;
    await renderer.setRewardImage(state.imageDataUrl);
    updateIconPreviewCard(state.imageDataUrl, file.name, true);
    renderOnce();
  };
  reader.readAsDataURL(file);
}

el("input-file").addEventListener("change", (e) => handleCustomFile(e.target.files[0]));
const dz = el("dropzone");
dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
dz.addEventListener("drop", (e) => {
  e.preventDefault();
  dz.classList.remove("dragover");
  handleCustomFile(e.dataTransfer.files[0]);
});

el("btn-export-png").addEventListener("click", () => {
  renderOnce(bgModeToRgba(state.exportBg));
  const a = document.createElement("a");
  const slug = `${state.animName}_${state.prize}_${state.exportBg}`.replace(/[^a-z0-9]+/gi, "_");
  a.download = `${slug}_f${Math.round(state.t * 60)}.png`;
  a.href = el("gl-canvas").toDataURL("image/png");
  a.click();
  renderOnce();
});

function setExportButtonsDisabled(disabled) {
  for (const id of [
    "btn-export-png", "btn-export-mp4", "btn-export-mov", "btn-export-bigprize-mov",
    "btn-export-webm", "btn-export-bigprize-webm", "btn-export-layers-sep",
  ]) {
    const b = el(id);
    if (b) b.disabled = disabled;
  }
}

function setExportProgress(visible, pct = 0) {
  const wrap = el("export-progress-wrap");
  const bar = el("export-progress-bar");
  const pctEl = el("export-progress-pct");
  if (!wrap || !bar || !pctEl) return;
  wrap.classList.toggle("hidden", !visible);
  const clamped = Math.max(0, Math.min(100, Math.round(pct * 100)));
  bar.style.width = `${clamped}%`;
  pctEl.textContent = `${clamped}%`;
}

async function runServerExport(format, layerOverride = null) {
  const status = el("export-status");
  setExportButtonsDisabled(true);
  const exportLayer = layerOverride || state.layerMode;
  status.textContent = `Rendering ${format.toUpperCase()} (${exportLayer}, ${state.exportBg}) at 60 fps via FFmpeg...`;
  try {
    const resp = await fetch("./api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        anim: state.animName,
        title: state.title,
        prize: state.prize,
        tier: state.tier,
        pacing: state.pacing,
        idleSec: state.idleSec,
        layer: exportLayer,
        bg: state.exportBg,
        prizeColor: state.prizeColor,
        themeColor: state.themeColor,
        format,
        imageUrl: state.imageUrl,
        imageDataUrl: state.imageDataUrl,
        imageScale: state.imageScale,
        imageOffsetY: state.imageOffsetY,
        wingGap: state.wingGap,
      }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) throw new Error(data.error || "Export failed");
    status.innerHTML = `Exported: <a href="${data.url}" download="${data.filename}">${data.filename}</a>`;
  } catch (err) {
    status.textContent = `Export error: ${err.message}`;
  } finally {
    setExportButtonsDisabled(false);
  }
}

async function runSingleClientExport(exportLayer, { prefix = "" } = {}) {
  const status = el("export-status");
  const isOpaqueBg = state.exportBg === "green" || state.exportBg === "black";
  const fmt = isOpaqueBg ? "mp4" : state.clientFormat;
  const bgTag = state.exportBg === "transparent" ? "alpha" : state.exportBg;
  const slug = `${state.animName}_${state.prize}_${exportLayer}_${bgTag}`.replace(/[^a-z0-9]+/gi, "_");
  const filename = `${slug}.${fmt}`;
  const startT = getStartTime(state.animName);
  const endT = getEndTime();
  const clearRgba = bgModeToRgba(state.exportBg);

  state.layerMode = exportLayer;
  const exporter = fmt === "mov" ? exportClientMov : exportClientWebM;
  const fmtLabel = fmt === "mov" ? "MOV Alpha" : (isOpaqueBg ? "MP4" : "WebM");

  const res = await exporter({
    canvas: el("gl-canvas"),
    startTime: startT,
    endTime: endT,
    fps: 60,
    renderAtTime: (tDisp) => {
      state.t = tDisp;
      renderOnce(clearRgba);
    },
    audioUrl: getActiveAudioUrl(),
    audioStartOffset: getAudioStartOffset(state.animName),
    includeAudio: !state.muted && exportLayer !== "bigprize" && exportLayer !== "rays",
    preferMp4: isOpaqueBg,
    filename,
    onProgress: (pct, curT, frameIdx, totalFrames) => {
      setExportProgress(true, pct);
      const frameInfo = totalFrames ? ` • Frame ${frameIdx}/${totalFrames}` : "";
      status.textContent = `${prefix}Exporting ${fmtLabel} (${exportLayer}, ${bgTag}): ${Math.round(pct * 100)}%${frameInfo}`;
    },
  });
  return res;
}

async function runClientExport(layerOverride = null) {
  const status = el("export-status");
  setExportButtonsDisabled(true);
  setExportProgress(true, 0);
  const exportLayer = layerOverride || state.layerMode;
  const prevPlaying = state.playing;
  const prevT = state.t;
  const prevLayerMode = state.layerMode;
  const prevLayerSelect = el("select-layer")?.value;

  setPlaying(false);

  try {
    const res = await runSingleClientExport(exportLayer);
    setExportProgress(true, 1);
    const mb = (res.sizeBytes / (1024 * 1024)).toFixed(2);
    status.textContent = `Exported on your PC: ${res.filename} (${mb} MB)`;
  } catch (err) {
    setExportProgress(false, 0);
    status.textContent = `Client export error: ${err.message}`;
  } finally {
    state.layerMode = prevLayerMode;
    if (el("select-layer") && prevLayerSelect) el("select-layer").value = prevLayerSelect;
    state.t = prevT;
    renderOnce();
    if (prevPlaying) setPlaying(true);
    setExportButtonsDisabled(false);
  }
}

async function runSeparateLayersExport() {
  const status = el("export-status");
  setExportButtonsDisabled(true);
  setExportProgress(true, 0);
  const prevPlaying = state.playing;
  const prevT = state.t;
  const prevLayerMode = state.layerMode;
  const prevLayerSelect = el("select-layer")?.value;

  setPlaying(false);
  const layers = ["banner", "bigprize", "rays"];
  const results = [];

  try {
    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i];
      const res = await runSingleClientExport(layer, { prefix: `[${i + 1}/3] ` });
      results.push(res.filename);
    }
    setExportProgress(true, 1);
    status.textContent = `Exported 3 separate layers: ${results.join(", ")}`;
  } catch (err) {
    setExportProgress(false, 0);
    status.textContent = `Separate export error: ${err.message}`;
  } finally {
    state.layerMode = prevLayerMode;
    if (el("select-layer") && prevLayerSelect) el("select-layer").value = prevLayerSelect;
    state.t = prevT;
    renderOnce();
    if (prevPlaying) setPlaying(true);
    setExportButtonsDisabled(false);
  }
}

el("btn-export-mp4").addEventListener("click", () => runServerExport("mp4"));
el("btn-export-mov").addEventListener("click", () => runServerExport("mov"));
el("btn-export-bigprize-mov").addEventListener("click", () => runServerExport("mov", "bigprize"));
el("btn-export-webm").addEventListener("click", () => runClientExport(null));
el("btn-export-bigprize-webm").addEventListener("click", () => runClientExport("bigprize"));
el("btn-export-layers-sep").addEventListener("click", () => runSeparateLayersExport());

boot();
