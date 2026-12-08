// Custom integrated HSV color picker (no native OS / Firefox color dialog)

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function hsvToRgb(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbToHsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = 60 * (((g - b) / d) % 6);
    else if (mx === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  const s = mx === 0 ? 0 : d / mx;
  return [h, s, mx];
}

function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((v) => clamp(v, 0, 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function hexToRgb(hex) {
  const clean = (hex || "").trim().replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

export function mountColorPicker({
  container,
  swatches = [],
  initialHex = "#F59E0B",
  onChange,
}) {
  if (!container) return null;
  let [h, s, v] = rgbToHsv(...(hexToRgb(initialHex) || [245, 158, 11]));

  container.classList.add("cp-root");
  container.innerHTML = `
    <div class="cp-swatches"></div>
    <div class="cp-sv-pad" role="slider" aria-label="Color saturation and brightness" tabindex="0">
      <div class="cp-sv-white"></div>
      <div class="cp-sv-black"></div>
      <div class="cp-sv-thumb"></div>
    </div>
    <div class="cp-hue-bar" role="slider" aria-label="Color hue" tabindex="0">
      <div class="cp-hue-thumb"></div>
    </div>
    <div class="cp-footer">
      <span class="cp-preview-dot"></span>
      <input type="text" class="input-text cp-hex-input" maxlength="7" spellcheck="false" aria-label="Hex color code" />
    </div>
  `;

  const swatchWrap = container.querySelector(".cp-swatches");
  const svPad = container.querySelector(".cp-sv-pad");
  const svThumb = container.querySelector(".cp-sv-thumb");
  const hueBar = container.querySelector(".cp-hue-bar");
  const hueThumb = container.querySelector(".cp-hue-thumb");
  const previewDot = container.querySelector(".cp-preview-dot");
  const hexInput = container.querySelector(".cp-hex-input");

  const swatchBtns = [];
  swatches.forEach((sw) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cp-swatch-btn";
    btn.title = sw.label;
    btn.setAttribute("aria-label", sw.label);
    btn.style.setProperty("--sw", sw.hex);
    btn.dataset.hex = sw.hex.toUpperCase();
    btn.addEventListener("click", () => {
      setHex(sw.hex, true);
    });
    swatchWrap.appendChild(btn);
    swatchBtns.push(btn);
  });

  function currentHex() {
    const [r, g, b] = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
  }

  function renderUI(emit = false) {
    const hex = currentHex();
    svPad.style.backgroundColor = `hsl(${Math.round(h)}, 100%, 50%)`;
    svThumb.style.left = `${(s * 100).toFixed(2)}%`;
    svThumb.style.top = `${((1 - v) * 100).toFixed(2)}%`;
    hueThumb.style.left = `${((h / 360) * 100).toFixed(2)}%`;
    previewDot.style.backgroundColor = hex;
    if (document.activeElement !== hexInput) hexInput.value = hex;
    swatchBtns.forEach((b) => b.classList.toggle("active", b.dataset.hex === hex));
    if (emit && onChange) onChange(hex);
  }

  function setHex(hex, emit = false) {
    const rgb = hexToRgb(hex);
    if (!rgb) return;
    [h, s, v] = rgbToHsv(...rgb);
    renderUI(emit);
  }

  function bindDrag(el, onMove) {
    const handle = (e) => {
      const rect = el.getBoundingClientRect();
      const x = clamp((e.clientX - rect.left) / Math.max(rect.width, 1), 0, 1);
      const y = clamp((e.clientY - rect.top) / Math.max(rect.height, 1), 0, 1);
      onMove(x, y);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      handle(e);
      const move = (ev) => handle(ev);
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", up);
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", up);
    });
  }

  bindDrag(svPad, (x, y) => {
    s = x;
    v = 1 - y;
    renderUI(true);
  });

  bindDrag(hueBar, (x) => {
    h = x * 360;
    renderUI(true);
  });

  hexInput.addEventListener("input", () => {
    const val = hexInput.value.trim();
    const withHash = val.startsWith("#") ? val : `#${val}`;
    if (hexToRgb(withHash)) setHex(withHash, true);
  });

  renderUI(false);
  return { setHex };
}
