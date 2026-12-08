// 1:1 WebGL2 port of BannerRenderer/render_banner.py using DXBC-decompiled shaders + shared layout_spec.json

import { renderOutlinedTextCanvas, renderBigPrizeMaskCanvas } from "./text_texture.js?v=11";
import { solveLayout } from "./layout.js?v=11";

function mat3Mul(a, b) {
  const out = new Float32Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3 + 0] * b[0 * 3 + c] +
        a[r * 3 + 1] * b[1 * 3 + c] +
        a[r * 3 + 2] * b[2 * 3 + c];
    }
  }
  return out;
}

function mat3Transpose(m) {
  return new Float32Array([
    m[0], m[3], m[6],
    m[1], m[4], m[7],
    m[2], m[5], m[8],
  ]);
}

function mat3Identity() {
  return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
}

function mat3Translate(tx, ty) {
  return new Float32Array([1, 0, tx, 0, 1, ty, 0, 0, 1]);
}

function mat3Scale(sx, sy) {
  return new Float32Array([sx, 0, 0, 0, sy, 0, 0, 0, 1]);
}

function mat3RotateDeg(deg) {
  const r = (deg * Math.PI) / 180.0;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return new Float32Array([c, -s, 0, s, c, 0, 0, 0, 1]);
}

function mat3ShearDeg(shxDeg, shyDeg) {
  const kx = Math.abs(shxDeg) < 89.0 ? Math.tan((shxDeg * Math.PI) / 180.0) : 0.0;
  const ky = Math.abs(shyDeg) < 89.0 ? Math.tan((shyDeg * Math.PI) / 180.0) : 0.0;
  return new Float32Array([1, kx, 0, ky, 1, 0, 0, 0, 1]);
}

function uTransform(ws, w, h, parentMat, baseX, baseY) {
  const cx = w * 0.5;
  const cy = h * 0.5;
  let m = mat3Translate(baseX + (ws.tx || 0) + cx, baseY + (ws.ty || 0) + cy);
  m = mat3Mul(m, mat3RotateDeg(ws.rot || 0));
  m = mat3Mul(m, mat3ShearDeg(ws.shx || 0, ws.shy || 0));
  m = mat3Mul(m, mat3Scale(ws.sx ?? 1, ws.sy ?? 1));
  m = mat3Mul(m, mat3Translate(-cx, -cy));
  return mat3Mul(parentMat, m);
}

function compileShader(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    throw new Error(`Shader compile error [${label}]:\n${log}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, `${label}.vs`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, `${label}.fs`);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(`Program link error [${label}]: ${gl.getProgramInfoLog(prog)}`);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  const uniforms = {};
  const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(prog, i);
    uniforms[info.name] = { loc: gl.getUniformLocation(prog, info.name), type: info.type };
  }
  return { prog, uniforms };
}

function setUniforms(gl, progObj, values) {
  const { uniforms } = progObj;
  for (const [k, v] of Object.entries(values)) {
    const u = uniforms[k];
    if (!u) continue;
    if (typeof v === "number") {
      if (u.type === gl.INT || u.type === gl.SAMPLER_2D) gl.uniform1i(u.loc, v);
      else gl.uniform1f(u.loc, v);
    } else if (v.length === 2) {
      gl.uniform2f(u.loc, v[0], v[1]);
    } else if (v.length === 4) {
      if (u.type === gl.INT_VEC4) gl.uniform4i(u.loc, v[0], v[1], v[2], v[3]);
      else gl.uniform4f(u.loc, v[0], v[1], v[2], v[3]);
    } else if (v.length === 9) {
      gl.uniformMatrix3fv(u.loc, false, v);
    }
  }
}

function createTextureFromSource(gl, source, { repeat = false, srgb = false } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  const internalFmt = srgb ? gl.SRGB8_ALPHA8 : gl.RGBA;
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFmt, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return { tex, width: source.width, height: source.height };
}

function recolorRgba(rgba, themeRgb) {
  if (!themeRgb) return rgba;
  const [r, g, b, a = 1.0] = rgba;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const sat = mx > 1e-4 ? (mx - mn) / mx : 0.0;
  if (sat < 0.08) return rgba;
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const [tr, tg, tb] = themeRgb;
  const tLuma = Math.max(0.14, 0.2126 * tr + 0.7152 * tg + 0.0722 * tb);
  const scale = luma / tLuma;
  const blend = Math.min(1.0, sat * 1.35);
  return [
    r * (1 - blend) + tr * scale * blend,
    g * (1 - blend) + tg * scale * blend,
    b * (1 - blend) + tb * scale * blend,
    a,
  ];
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

export class WebGLBannerRenderer {
  constructor(canvas, shaderBundle, layoutSpec) {
    this.canvas = canvas;
    this.layoutSpec = layoutSpec;
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error("WebGL2 is not supported in this browser.");
    this.gl = gl;
    this.imageScale = 1.0;
    this.imageOffsetY = 0.0;
    this.layerMode = "all"; // "all" | "banner" | "bigprize"

    // Fullscreen unit quad (0..1)
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    this.progs = {};
    for (const [key, spec] of Object.entries(shaderBundle)) {
      this.progs[key] = createProgram(gl, spec.vs, spec.fs, key);
    }

    this.textures = {};
    this.textMetrics = {};
    this.clearColor = [0, 0, 0, 0];
    this.prizeColorOverride = null;
    this.themeColor = null; // null = default gold, or [r, g, b] in 0..1
    this.compactFraming = false;
    this.wingGap = 40.0;
  }

  async initAssets(defaultRewardUrl) {
    const [blurred, particles, thunder64, thunderLine, rewardImg] = await Promise.all([
      loadImage("./assets/textures/LowResBlurredNoise.png"),
      loadImage("./assets/textures/T_UI_DelilahTreasureHuntUI_Noise_ParticlesRGB.png"),
      loadImage("./assets/textures/T_UI_DelilahTreasureHuntUI_Bracket_Thunder_64.png"),
      loadImage("./assets/textures/T_UI_DelilahTreasureHuntUI_ThunderLine.png"),
      loadImage(defaultRewardUrl),
    ]);
    // UE5 material textures: noise maps sampled in linear shader math -> hardware sRGB decode; MSDFs have SRGB=false
    this.textures.noiseBlurred = createTextureFromSource(this.gl, blurred, { repeat: true, srgb: true });
    this.textures.noiseParticles = createTextureFromSource(this.gl, particles, { repeat: true, srgb: true });
    this.textures.bracketThunder = createTextureFromSource(this.gl, thunder64, { repeat: false, srgb: false });
    this.textures.thunderLine = createTextureFromSource(this.gl, thunderLine, { repeat: false, srgb: false });
    this.textures.reward = createTextureFromSource(this.gl, rewardImg, { repeat: false, srgb: false });
  }

  async setRewardImage(urlOrDataUrl) {
    const img = await loadImage(urlOrDataUrl);
    if (this.textures.reward) this.gl.deleteTexture(this.textures.reward.tex);
    this.textures.reward = createTextureFromSource(this.gl, img, { repeat: false, srgb: false });
  }

  setTexts(title, prizeName) {
    const fSpec = this.layoutSpec.fontBurbankRegularBlack;
    const mWon = renderOutlinedTextCanvas(title, fSpec, this.layoutSpec.textPrizeWon);
    const mName = renderOutlinedTextCanvas(prizeName, fSpec, this.layoutSpec.textPrizeName);
    const mBig = renderBigPrizeMaskCanvas(prizeName, fSpec, this.layoutSpec.textBigPrize);

    for (const k of ["prizeWon", "prizeName", "bigPrize"]) {
      if (this.textures[k]) this.gl.deleteTexture(this.textures[k].tex);
    }
    this.textures.prizeWon = createTextureFromSource(this.gl, mWon.canvas, { repeat: false, srgb: false });
    this.textures.prizeName = createTextureFromSource(this.gl, mName.canvas, { repeat: false, srgb: false });
    this.textures.bigPrize = createTextureFromSource(this.gl, mBig.canvas, { repeat: false, srgb: false });

    this.textMetrics.prizeWon = mWon;
    this.textMetrics.prizeName = mName;
    this.textMetrics.bigPrize = mBig;
  }

  _bindTex(unit, texObj) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texObj.tex);
  }

  _drawQuad(progKey, xform, size, color = [1, 1, 1, 1], {
    bracketsScale = 0.0,
    worldOffset = [0.0, 0.0],
    additive = false,
    extraUniforms = {},
  } = {}) {
    const gl = this.gl;
    const p = this.progs[progKey];
    const vp = this.layoutSpec.viewport;
    gl.useProgram(p.prog);
    gl.enable(gl.BLEND);
    if (additive) {
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    } else {
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    setUniforms(gl, p, {
      u_Transform: mat3Transpose(xform),
      u_Size: size,
      u_Viewport: [vp.width, vp.height],
      u_BracketsScale: bracketsScale,
      u_WorldOffset: worldOffset,
      u_LocalSize: size,
      u_Color: color,
      u_Slate0: [1.0, 0.0, 0.0, 1.0],
      u_Slate3: [0, 0, 0, 0],
      ...extraUniforms,
    });
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  renderFrame(state, t) {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(this.clearColor[0], this.clearColor[1], this.clearColor[2], this.clearColor[3]);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const rootSt = state.Overlay_Root;
    const rootOp = rootSt.opacity;
    if (!rootSt.visible || rootOp <= 0.001 || !this.textures.reward || !this.textMetrics.prizeName) return;

    const L = solveLayout(
      this.layoutSpec,
      state,
      {
        reward: { width: this.textures.reward.width, height: this.textures.reward.height },
        prizeWon: this.textMetrics.prizeWon,
        prizeName: this.textMetrics.prizeName,
        bigPrize: this.textMetrics.bigPrize,
      },
      this.imageScale,
      this.imageOffsetY,
      this.wingGap
    );

    const mRoot = uTransform(rootSt, L.root.w, L.root.h, mat3Identity(), L.root.x, L.root.y);
    const drawRays = this.layerMode === "all" || this.layerMode === "banner" || this.layerMode === "rays";
    const drawBanner = this.layerMode === "all" || this.layerMode === "banner";
    const drawBigPrize = this.layerMode === "all" || this.layerMode === "bigprize";

    // Layer 0: Image_GodRays (Overlay_Root.OverlaySlot_0) — never tightened so sunburst stays continuous
    // DXBC t0 = Noise_ParticlesRGB, t1 = LowResBlurredNoise
    const gr = state.Image_GodRays;
    if (drawRays && gr.visible && gr.opacity * rootOp > 0.001) {
      const mGr = uTransform(gr, L.godRays.w, L.godRays.h, mRoot, L.godRays.x, L.godRays.y);
      this._bindTex(0, this.textures.noiseParticles);
      this._bindTex(1, this.textures.noiseBlurred);
      const sc = gr.scalars;
      const co = gr.colors;
      const th = this.themeColor;
      this._drawQuad("GoldenRaysParticles", mGr, [L.godRays.w, L.godRays.h], [1, 1, 1, gr.opacity * rootOp], {
        extraUniforms: {
          u_Time: t, t0: 0, t1: 1,
          BackColorOuter: recolorRgba(co.BackColorOuter, th), BackRadius: sc.BackRadius,
          BackColorInner: recolorRgba(co.BackColorInner, th), BackDensity: sc.BackDensity,
          RayColorEdge: recolorRgba(co.RayColorEdge, th), BackOpacity: sc.BackOpacity,
          RayColorCenter: recolorRgba(co.RayColorCenter, th), AnimSpeed: sc.AnimSpeed,
          RaysPosX: sc.RaysPosX, RaysPosY: sc.RaysPosY,
          ShineRadius: sc.ShineRadius, ShineDensity: sc.ShineDensity,
          ParticleColor: recolorRgba(co.ParticleColor, th), AnimSpeedParticles: sc.AnimSpeedParticles,
          Density: sc.Density, GlowParticles: sc.GlowParticles,
          ShardsMovement: sc.ShardsMovement, ScaleParticles: sc.ScaleParticles,
          ShardsColor1: recolorRgba(co.ShardsColor1, th), ShardsSize: sc.ShardsSize,
          ShardsColor2: recolorRgba(co.ShardsColor2, th), ShardsGrowth: sc.ShardsGrowth,
          ShardsDeath: -sc.ShardsDeath, ShardsSharpness: -sc.ShardsSharpness,
          ShardsBirth: sc.ShardsBirth, Intesity: sc.Intesity,
          BackScaleX: sc.BackScaleX, BackScaleY: sc.BackScaleY,
          ShardsAmount: sc.ShardsAmount, SelectionColor: [0, 0, 0, 0],
        },
      });
    }

    // Layer 1: Text_BigPrize (Overlay_Root.OverlaySlot_2, drawn behind VBox_Reward)
    const bp = state.Text_BigPrize;
    if (drawBigPrize && bp.visible && bp.opacity * rootOp > 0.001) {
      const bpState = this.compactFraming ? { ...bp, tx: bp.tx * 0.65, sx: (bp.sx ?? 1) * 0.85 } : bp;
      const mBpBox = uTransform(bpState, L.bigPrize.w, L.bigPrize.h, mRoot, L.bigPrize.x, L.bigPrize.y);
      const mBpTex = mat3Mul(mBpBox, mat3Translate(L.bigPrize.texOffsetX, L.bigPrize.texOffsetY));
      this._bindTex(0, this.textures.bigPrize);
      const bc = bp.color;
      this._drawQuad(
        "BigPrizeFont",
        mBpTex,
        [L.bigPrize.texW, L.bigPrize.texH],
        [bc[0], bc[1], bc[2], bc[3] * bp.opacity * rootOp],
        {
          extraUniforms: {
            u_Tex: 0,
            SelectionColor: [0, 0, 0, 0],
            u_ThemeColor: this.themeColor ? [this.themeColor[0], this.themeColor[1], this.themeColor[2], 1.0] : [0, 0, 0, 0],
          },
        }
      );
    }

    // Layer 2: VBox_Reward (Overlay_Root.OverlaySlot_1, Fill)
    const vb = state.VBox_Reward;
    const vbOp = rootOp * vb.opacity;
    if (drawBanner && vb.visible && vbOp > 0.001) {
      const mVb = uTransform(vb, L.vbox.w, L.vbox.h, mRoot, L.vbox.x, L.vbox.y);

      // OverlayPrize
      const opz = state.OverlayPrize;
      const mOpz = uTransform(opz, L.overlayPrize.w, L.overlayPrize.h, mVb, L.overlayPrize.x, L.overlayPrize.y);

      // Image_RewardBG (DXBC t0 = Noise_ParticlesRGB, t1 = LowResBlurredNoise)
      const rbg = state.Image_RewardBG;
      if (rbg.visible && rbg.opacity * vbOp > 0.001) {
        const mRbg = uTransform(rbg, L.rewardBG.w, L.rewardBG.h, mOpz, L.rewardBG.x, L.rewardBG.y);
        this._bindTex(0, this.textures.noiseParticles);
        this._bindTex(1, this.textures.noiseBlurred);
        const sc = rbg.scalars;
        this._drawQuad("BasePrize", mRbg, [L.rewardBG.w, L.rewardBG.h], [1, 1, 1, rbg.opacity * vbOp], {
          extraUniforms: {
            u_Time: t, t0: 0, t1: 1,
            VibrationAmplitude: sc.VibrationAmplitude, Rotation: sc.Rotation,
            Scale: sc.Scale, VibrationFrequency: sc.VibrationFrequency,
            Inflation: sc.Inflation, Density: sc.Density,
            AlphaExpansion: sc.AlphaExpansion, SelectionColor: [0, 0, 0, 0],
            u_ThemeColor: this.themeColor ? [this.themeColor[0], this.themeColor[1], this.themeColor[2], 1.0] : [0, 0, 0, 0],
          },
        });
      }

      // Image_Reward
      const ir = state.Image_Reward;
      if (ir.visible && ir.opacity * vbOp > 0.001) {
        const mIr = uTransform(ir, L.reward.w, L.reward.h, mOpz, L.reward.x, L.reward.y);
        this._bindTex(0, this.textures.reward);
        this._drawQuad("Sprite", mIr, [L.reward.w, L.reward.h], [1, 1, 1, ir.opacity * vbOp], {
          extraUniforms: { u_Tex: 0 },
        });
      }

      // Image_Circles
      const ic = state.Image_Circles;
      if (ic.visible && ic.opacity * vbOp > 0.001) {
        const mIc = uTransform(ic, L.circles.w, L.circles.h, mOpz, L.circles.x, L.circles.y);
        const sc = ic.scalars;
        const co = ic.colors;
        this._drawQuad("LevelupBrst_Rift", mIc, [L.circles.w, L.circles.h], [1, 1, 1, ic.opacity * vbOp], {
          additive: true,
          extraUniforms: {
            Color_1: recolorRgba(co.Color_1, this.themeColor), Radius: sc.Radius,
            Color_2: recolorRgba(co.Color_2, this.themeColor), RadialDensity: sc.RadialDensity,
            FlareAlpha: sc.FlareAlpha, Grow: sc.Grow,
            RingSize: sc.RingSize, Flare: sc.Flare,
            RingAlpha: sc.RingAlpha, Alpha: sc.Alpha,
            RingThicc: sc.RingThicc, SelectionColor: [0, 0, 0, 0],
          },
        });
      }

      // HorizontalBox_2
      const hb = state.HorizontalBox_2;
      const mHb = uTransform(hb, L.hbox2.w, L.hbox2.h, mVb, L.hbox2.x, L.hbox2.y);
      const accumScaleX = (rootSt.sx ?? 1.0) * (vb.sx ?? 1.0) * (hb.sx ?? 1.0);

      // Left & Right side wings (4 wing elements: Big Line + Small Line on each side)
      for (const [sideName, box] of [["Image_LeftSide", L.leftSide], ["Image_RightSide", L.rightSide]]) {
        const ss = state[sideName];
        if (ss.visible && ss.opacity * vbOp > 0.001) {
          const ssEff = this.compactFraming ? { ...ss, sx: (ss.sx ?? 1.0) * 0.78 } : ss;
          const mSide = uTransform(ssEff, box.w, box.h, mHb, box.x, box.y);
          const sc = ss.scalars;
          const co = ss.colors;
          const fillSmall = this.compactFraming ? Math.min(sc["Fill Small"], 0.45) : sc["Fill Small"];
          const hOffset = this.compactFraming ? (sc.HorizontalOffset || 0.0) * 0.55 : (sc.HorizontalOffset || 0.0);
          this._drawQuad("Message_SideBigLine", mSide, [box.w, box.h], [1, 1, 1, ss.opacity * vbOp], {
            worldOffset: [hOffset * accumScaleX, 0.0],
            extraUniforms: {
              Skew: sc.Skew, HorizontalOffset: hOffset,
              BigLineStartColor: recolorRgba(co["Big Line Start Color"], this.themeColor), BigLineEndColor: recolorRgba(co["Big Line End Color"], this.themeColor),
              GlowRange: sc["Glow Range"], GlowIntensity: sc["Glow Intensity"],
              FillSmall: fillSmall, SmallLineColor: recolorRgba(co["Small Line Color"], this.themeColor),
              FillBig: sc["Fill Big"], BorderGlow: sc.BorderGlow,
              Softness: sc.Softness, SelectionColor: [0, 0, 0, 0],
            },
          });
        }
      }

      // Border_Brackets + Text_PrizeWon + Text_PrizeName
      // DXBC t0 = ThunderLine (spark), t1 = Bracket_Thunder_64 (outer double bracket)
      const br = state.Border_Brackets;
      const brOp = vbOp * br.opacity;
      if (br.visible && brOp > 0.001) {
        const mBr = uTransform(br, L.brackets.w, L.brackets.h, mHb, L.brackets.x, L.brackets.y);
        this._bindTex(0, this.textures.thunderLine);
        this._bindTex(1, this.textures.bracketThunder);
        const sc = br.scalars;
        const co = br.colors;
        this._drawQuad("BracketsSpecial", mBr, [L.brackets.w, L.brackets.h], [1, 1, 1, brOp], {
          bracketsScale: sc.Scale,
          extraUniforms: {
            u_Time: t, t0: 0, t1: 1,
            BracketInnerColor: recolorRgba(co["Bracket Inner Color"], this.themeColor), Scale: sc.Scale,
            CenterGlowColor: recolorRgba(co["Center Glow Color"], this.themeColor), CenterGlowEdgeColor: recolorRgba(co["Center Glow Edge Color"], this.themeColor),
            BracketOuterColor: recolorRgba(co["Bracket Outer Color"], this.themeColor), BracketInnerBorderColor: recolorRgba(co["Bracket Inner Border Color"], this.themeColor),
            BracketGlowColor: recolorRgba(co["Bracket Glow Color"], this.themeColor), ThunderColor: recolorRgba(co["Thunder Color"], this.themeColor),
            ThunderGlowColor: recolorRgba(co["Thunder Glow Color"], this.themeColor), TextGlowColor: recolorRgba(co["Text Glow Color"], this.themeColor),
            SelectionColor: [0, 0, 0, 0],
          },
        });

        const pw = state.Text_PrizeWon;
        if (pw.visible && pw.opacity * brOp > 0.001) {
          const mPwBox = uTransform(pw, L.prizeWon.w, L.prizeWon.h, mBr, L.prizeWon.x, L.prizeWon.y);
          const mPwTex = mat3Mul(mPwBox, mat3Translate(L.prizeWon.texOffsetX, L.prizeWon.texOffsetY));
          this._bindTex(0, this.textures.prizeWon);
          this._drawQuad("Sprite", mPwTex, [L.prizeWon.texW, L.prizeWon.texH], [1, 1, 1, pw.opacity * brOp], {
            extraUniforms: { u_Tex: 0 },
          });
        }

        const pn = state.Text_PrizeName;
        if (pn.visible && pn.opacity * brOp > 0.001) {
          const pnc = this.prizeColorOverride
            ? [this.prizeColorOverride[0], this.prizeColorOverride[1], this.prizeColorOverride[2], pn.color[3]]
            : recolorRgba(pn.color, this.themeColor);
          const mPnBox = uTransform(pn, L.prizeName.w, L.prizeName.h, mBr, L.prizeName.x, L.prizeName.y);
          const mPnTex = mat3Mul(mPnBox, mat3Translate(L.prizeName.texOffsetX, L.prizeName.texOffsetY));
          this._bindTex(0, this.textures.prizeName);
          this._drawQuad(
            "Sprite",
            mPnTex,
            [L.prizeName.texW, L.prizeName.texH],
            [pnc[0], pnc[1], pnc[2], pnc[3] * pn.opacity * brOp],
            { extraUniforms: { u_Tex: 0 } }
          );
        }
      }
    }
  }
}
