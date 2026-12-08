// Strict line-by-line port of tools/BannerRenderer/animator.py (reference implementation).
// Schema of parsed_animations.json:
//   anim.tracks[] = { widget, trackType, property, sections: [{ range, channels: {...} }] }
// Any change here must be mirrored in animator.py, and tests/anim_parity.mjs must stay PASS.

function evalCurve(keys, t, defVal) {
  if (!keys || keys.length === 0) return defVal;
  if (t <= keys[0].t) return Number(keys[0].v);
  if (t >= keys[keys.length - 1].t) return Number(keys[keys.length - 1].v);

  for (let i = 0; i < keys.length - 1; i++) {
    const k0 = keys[i];
    const k1 = keys[i + 1];
    const t0 = Number(k0.t);
    const t1 = Number(k1.t);
    if (t0 <= t && t <= t1) {
      const dt = t1 - t0;
      if (dt <= 1e-9) return Number(k1.v);
      const u = (t - t0) / dt;
      const interp = k0.interp || 0;
      const v0 = Number(k0.v);
      const v1 = Number(k1.v);
      if (interp === 1) return v0; // Constant
      if (interp === 2) {
        // Cubic Hermite; UE MovieScene stores tangents in value per tick (24000 ticks/sec)
        const tan0 = k0.tangent || {};
        const tan1 = k1.tangent || {};
        const m0 = Number(tan0.LeaveTangent || 0) * 24000.0 * dt;
        const m1 = Number(tan1.ArriveTangent || 0) * 24000.0 * dt;
        const u2 = u * u;
        const u3 = u2 * u;
        const h00 = 2.0 * u3 - 3.0 * u2 + 1.0;
        const h10 = u3 - 2.0 * u2 + u;
        const h01 = -2.0 * u3 + 3.0 * u2;
        const h11 = u3 - u2;
        return h00 * v0 + h10 * m0 + h01 * v1 + h11 * m1;
      }
      return v0 + (v1 - v0) * u; // Linear
    }
  }
  return Number(keys[keys.length - 1].v);
}

function evalByteCurve(keys, t, defVal) {
  if (!keys || keys.length === 0) return defVal;
  if (t < keys[0].t) return defVal;
  let val = Math.trunc(Number(keys[0].v));
  for (const k of keys) {
    if (t >= k.t) val = Math.trunc(Number(k.v));
    else break;
  }
  return val;
}

const has = (arr) => Array.isArray(arr) && arr.length > 0;

export class BannerAnimator {
  constructor(allAnims, defaultState, animName) {
    this.allAnims = allAnims;
    this.defaultState = defaultState;
    this.setAnimation(animName);
  }

  setAnimation(animName) {
    if (!this.allAnims[animName]) {
      throw new Error(`Unknown animation '${animName}'. Available: ${Object.keys(this.allAnims).join(", ")}`);
    }
    this.animName = animName;
    this.anim = this.allAnims[animName];
    this.duration = Number(this.anim.duration);
    this.tracks = this.anim.tracks;
    // Last keyed time across all channels (end of the meaningful animation)
    let last = 0;
    for (const tr of this.tracks) {
      for (const sec of tr.sections) {
        for (const v of Object.values(sec.channels)) {
          const lists = [];
          if (Array.isArray(v) && v.length && v[0] && "t" in v[0]) lists.push(v);
          else if (Array.isArray(v)) {
            for (const item of v) for (const pk of Object.values(item)) {
              if (Array.isArray(pk)) lists.push(pk);
              else if (pk && typeof pk === "object") lists.push(...Object.values(pk).filter(Array.isArray));
            }
          }
          for (const l of lists) if (l.length) last = Math.max(last, Number(l[l.length - 1].t));
        }
      }
    }
    this.lastKeyTime = Math.min(last, this.duration);
  }

  evaluate(t) {
    const st = structuredClone(this.defaultState);
    for (const tr of this.tracks) {
      const w = tr.widget;
      if (!(w in st)) continue;
      const ws = st[w];
      const tt = tr.trackType;
      const prop = tr.property;
      for (const sec of tr.sections) {
        const ch = sec.channels;
        if (tt === "MovieSceneFloatTrack" && prop === "RenderOpacity") {
          ws.opacity = evalCurve(ch.FloatCurve || [], t, ws.opacity);
        } else if (tt === "MovieSceneByteTrack" && prop === "Visibility") {
          // ESlateVisibility: 0=Visible, 1=Collapsed, 2=Hidden, 3=HitTestInvisible, 4=SelfHitTestInvisible
          const bval = evalByteCurve(ch.ByteCurve || [], t, ws.visible ? 0 : 2);
          ws.visible = bval === 0 || bval === 3 || bval === 4;
        } else if (tt === "MovieScene2DTransformTrack") {
          if (has(ch["Translation"])) ws.tx = evalCurve(ch["Translation"], t, ws.tx);
          if (has(ch["Translation[1]"])) ws.ty = evalCurve(ch["Translation[1]"], t, ws.ty);
          if (has(ch["Rotation"])) ws.rot = evalCurve(ch["Rotation"], t, ws.rot);
          if (has(ch["Scale"])) ws.sx = evalCurve(ch["Scale"], t, ws.sx);
          if (has(ch["Scale[1]"])) ws.sy = evalCurve(ch["Scale[1]"], t, ws.sy);
          if (has(ch["Shear"])) ws.shx = evalCurve(ch["Shear"], t, ws.shx);
          if (has(ch["Shear[1]"])) ws.shy = evalCurve(ch["Shear[1]"], t, ws.shy);
        } else if (tt === "MovieSceneDoubleVectorTrack" && prop === "DesiredSizeScale") {
          if (has(ch["Curves"])) ws.desiredScaleX = evalCurve(ch["Curves"], t, ws.desiredScaleX);
          if (has(ch["Curves[1]"])) ws.desiredScaleY = evalCurve(ch["Curves[1]"], t, ws.desiredScaleY);
        } else if (tt === "MovieSceneColorTrack" && prop === "ColorAndOpacity") {
          let [r, g, b, a] = ws.color || [1.0, 1.0, 1.0, 1.0];
          if (has(ch.RedCurve)) r = evalCurve(ch.RedCurve, t, r);
          if (has(ch.GreenCurve)) g = evalCurve(ch.GreenCurve, t, g);
          if (has(ch.BlueCurve)) b = evalCurve(ch.BlueCurve, t, b);
          if (has(ch.AlphaCurve)) a = evalCurve(ch.AlphaCurve, t, a);
          ws.color = [r, g, b, a];
        } else if (tt === "MovieSceneWidgetMaterialTrack") {
          for (const item of ch.ScalarParameterNamesAndCurves || []) {
            for (const [pname, pkeys] of Object.entries(item)) {
              const scalars = ws.scalars || (ws.scalars = {});
              scalars[pname] = evalCurve(pkeys, t, scalars[pname] ?? 0.0);
            }
          }
          for (const item of ch.ColorParameterNamesAndCurves || []) {
            for (const [pname, cdict] of Object.entries(item)) {
              const colors = ws.colors || (ws.colors = {});
              let [r, g, b, a] = colors[pname] || [1.0, 1.0, 1.0, 1.0];
              if (has(cdict.R)) r = evalCurve(cdict.R, t, r);
              if (has(cdict.G)) g = evalCurve(cdict.G, t, g);
              if (has(cdict.B)) b = evalCurve(cdict.B, t, b);
              if (has(cdict.A)) a = evalCurve(cdict.A, t, a);
              colors[pname] = [r, g, b, a];
            }
          }
        }
      }
    }
    return st;
  }
}
