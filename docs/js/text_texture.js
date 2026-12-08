// Loads UE5 Burbank fonts and rasterizes outlined text / BigPrize masks to WebGL2 textures,
// returning separated Slate layout metrics (layoutW, layoutH) vs padded texture metrics (texW, texH, padX, padY).

export async function loadBannerFonts() {
  const reg = new FontFace("BurbankBigRegularBlack", "url(./assets/fonts/BurbankBigRegular-Black.ttf)");
  const cond = new FontFace("BurbankBigCondensedBlack", "url(./assets/fonts/BurbankBigCondensed-Black.ttf)");
  await Promise.all([reg.load(), cond.load()]);
  document.fonts.add(reg);
  document.fonts.add(cond);
}

export function ueFontPx(ueSize, dpiScale = 96.0 / 72.0) {
  return Math.max(8, Math.round(ueSize * dpiScale));
}

export function wrapTextLines(measureWidthFn, text, wrapAt) {
  if (!wrapAt || wrapAt <= 0) return [text];
  const words = text.split(" ");
  const lines = [];
  let cur = "";
  for (const w of words) {
    const cand = cur.length === 0 ? w : `${cur} ${w}`;
    if (cur.length > 0 && measureWidthFn(cand) > wrapAt) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cand;
    }
  }
  if (cur.length > 0 || lines.length === 0) {
    lines.push(cur);
  }
  return lines;
}

export function computeTextBlockMetrics(lineAdvances, px, fontSpec, textSpec) {
  const ascent = Math.round(px * fontSpec.ascentRatio);
  const descent = Math.round(px * fontSpec.descentRatio);
  const fontH = ascent + descent;
  const strokePx = textSpec.strokeRadiusPx;
  const outlineUmg = textSpec.outlineSizeUmg;
  const maxAdv = Math.max(1.0, ...lineAdvances);

  // Slate FSlateTextLayout with ApplyLineHeightToBottomLine = false
  const baseLineH = fontH + outlineUmg;
  const stepY = (fontH + 2.0 * outlineUmg) * textSpec.lineHeightPct;
  const layoutW = maxAdv + 2.0 * outlineUmg;
  const layoutH = baseLineH + Math.max(0, lineAdvances.length - 1) * stepY;

  const shadowOff = textSpec.shadowOffset || [0, 2];
  const padX = strokePx + Math.ceil(Math.abs(shadowOff[0])) + 8;
  const padY = strokePx + Math.ceil(Math.abs(shadowOff[1])) + 8;
  const texW = Math.max(1, Math.ceil(layoutW + padX * 2));
  const texH = Math.max(1, Math.ceil(layoutH + padY * 2));

  return { ascent, descent, fontH, stepY, layoutW, layoutH, padX, padY, texW, texH };
}

export function renderOutlinedTextCanvas(text, fontSpec, textSpec, {
  fill = "rgba(255,255,255,1)",
  outlineColor = "rgba(0,0,0,0.78)",
  shadowColor = "rgba(0,0,0,0.55)",
  fontFamily = "BurbankBigRegularBlack",
} = {}) {
  const raw = text && text.trim().length > 0 ? text : " ";
  const safeText = textSpec.toUpper ? raw.toUpperCase() : raw;
  const px = ueFontPx(textSpec.ueFontSize, fontSpec.dpiScale);
  const cssFont = `900 ${px}px "${fontFamily}", sans-serif`;

  const probe = document.createElement("canvas");
  const pctx = probe.getContext("2d");
  pctx.font = cssFont;

  const measureFn = (s) => pctx.measureText(s).width;
  const lines = wrapTextLines(measureFn, safeText, textSpec.wrapTextAt);
  const advances = lines.map(measureFn);
  const m = computeTextBlockMetrics(advances, px, fontSpec, textSpec);

  const c = document.createElement("canvas");
  c.width = m.texW;
  c.height = m.texH;
  const ctx = c.getContext("2d");
  ctx.font = cssFont;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const strokePx = textSpec.strokeRadiusPx;
  const shadowOff = textSpec.shadowOffset || [0, 2];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const adv = advances[i];
    const drawX = m.padX + (m.layoutW - adv) * 0.5;
    const drawY = m.padY + textSpec.outlineSizeUmg * 0.5 + m.ascent + i * m.stepY;

    // MI_UI_Font_SoftShadow_SmallText_Black: soft blurred shadow halo (no hard black comic outline)
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.58)";
    ctx.shadowBlur = Math.max(4, strokePx * 1.4);
    ctx.shadowOffsetX = shadowOff[0];
    ctx.shadowOffsetY = shadowOff[1];
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillText(line, drawX, drawY);
    ctx.fillText(line, drawX, drawY);
    ctx.restore();

    // Crisp fill
    ctx.fillStyle = fill;
    ctx.fillText(line, drawX, drawY);
  }

  return {
    canvas: c,
    layoutW: m.layoutW,
    layoutH: m.layoutH,
    texW: m.texW,
    texH: m.texH,
    padX: m.padX,
    padY: m.padY,
  };
}

export function renderBigPrizeMaskCanvas(text, fontSpec, bigSpec, fontFamily = "BurbankBigRegularBlack") {
  const raw = text && text.trim().length > 0 ? text : " ";
  const safeText = bigSpec.toUpper ? raw.toUpperCase() : raw;
  const px = ueFontPx(bigSpec.ueFontSize, fontSpec.dpiScale);
  const cssFont = `900 ${px}px "${fontFamily}", sans-serif`;

  const probe = document.createElement("canvas");
  const pctx = probe.getContext("2d");
  pctx.font = cssFont;
  const adv = Math.max(1.0, pctx.measureText(safeText).width);

  const ascent = Math.round(px * fontSpec.ascentRatio);
  const descent = Math.round(px * fontSpec.descentRatio);
  const fontH = ascent + descent;

  const shadowOffY = Math.abs((bigSpec.shadowOffset || [0, 0])[1]);
  const layoutW = adv;
  const layoutH = fontH + shadowOffY;

  // Tight glyph mask around fontH so BigPrizeFont vertical UV gradient (0..1) maps across the glyphs
  const pad = 8;
  const texW = Math.max(1, Math.ceil(adv + pad * 2));
  const texH = Math.max(1, Math.ceil(fontH + pad * 2));

  const c = document.createElement("canvas");
  c.width = texW;
  c.height = texH;
  const ctx = c.getContext("2d");
  ctx.font = cssFont;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.fillText(safeText, pad, pad + ascent);

  return {
    canvas: c,
    layoutW,
    layoutH,
    texW,
    texH,
    padX: pad,
    padY: pad,
  };
}
