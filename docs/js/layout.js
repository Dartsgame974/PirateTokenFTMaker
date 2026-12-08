// Pure UMG Slate layout solver driven by tools/BannerRenderer/layout_spec.json.
// Shared 1:1 with tools/BannerRenderer/layout.py and verified by tests/layout_parity.mjs.

export function solveLayout(spec, state, metrics, imageScale = 1.0, imageOffsetY = 0.0, wingGap = null) {
  const vpW = spec.viewport.width;
  const grW = spec.godRays.width;
  const grH = spec.godRays.height;

  // SizeBox_0 (MaxDesiredWidth=672) clamps Overlay_Root width; Image_GodRays (non-Collapsed, 800px) sets height
  const rootW = Math.min(spec.sizeBox0.maxDesiredWidth, grW);
  const rootH = grH;
  const rootX = (vpW - rootW) * 0.5;
  const rootY = spec.upperCenterSlot.topY;

  const godRays = {
    x: (rootW - grW) * 0.5,
    y: (rootH - grH) * 0.5,
    w: grW,
    h: grH,
  };

  const bp = metrics.bigPrize;
  const bigPrize = {
    x: (rootW - bp.layoutW) * 0.5,
    y: 0.0,
    w: bp.layoutW,
    h: bp.layoutH,
    texOffsetX: -bp.padX,
    texOffsetY: -bp.padY,
    texW: bp.texW,
    texH: bp.texH,
  };

  // OverlaySlot_1 (VBox_Reward): HAlign_Fill, VAlign_Fill -> (rootW, rootH)
  const vbox = { x: 0.0, y: 0.0, w: rootW, h: rootH };

  // OverlayPrize: SizeBox_1 (HeightOverride=120) + ScaleBox_0 (ScaleToFitY)
  const opSpec = spec.overlayPrize;
  const rewardBaseH = opSpec.rewardHeightOverride;
  const rewardBaseW = rewardBaseH * (metrics.reward.width / Math.max(metrics.reward.height, 1));
  const opzW = Math.max(opSpec.rewardBgWidth, rewardBaseW, opSpec.circlesWidth);
  const opzH = Math.max(opSpec.rewardBgHeight, rewardBaseH, opSpec.circlesHeight);

  const overlayPrize = {
    x: (rootW - opzW) * 0.5,
    y: 0.0,
    w: opzW,
    h: opzH,
  };

  const rewardBG = {
    x: (opzW - opSpec.rewardBgWidth) * 0.5,
    y: (opzH - opSpec.rewardBgHeight) * 0.5,
    w: opSpec.rewardBgWidth,
    h: opSpec.rewardBgHeight,
  };

  const scaledRewardW = rewardBaseW * imageScale;
  const scaledRewardH = rewardBaseH * imageScale;
  const reward = {
    x: (opzW - scaledRewardW) * 0.5,
    y: (opzH - scaledRewardH) * 0.5 + imageOffsetY,
    w: scaledRewardW,
    h: scaledRewardH,
  };

  const circles = {
    x: (opzW - opSpec.circlesWidth) * 0.5,
    y: (opzH - opSpec.circlesHeight) * 0.5,
    w: opSpec.circlesWidth,
    h: opSpec.circlesHeight,
  };

  // VerticalBox_1 inside Border_Brackets
  const pw = metrics.prizeWon;
  const pn = metrics.prizeName;
  const pwPad = spec.textPrizeWon.slotPadding;
  const pnPad = spec.textPrizeName.slotPadding;
  const brPad = spec.borderBrackets.padding;

  const slot1W = pwPad.left + pw.layoutW + pwPad.right;
  const slot1H = pwPad.top + pw.layoutH + pwPad.bottom;
  const slot2W = pnPad.left + pn.layoutW + pnPad.right;
  const slot2H = pnPad.top + pn.layoutH + pnPad.bottom;

  const vbox1W = Math.max(slot1W, slot2W);
  const vbox1H = slot1H + slot2H;

  const unscaledBrW = brPad.left + vbox1W + brPad.right;
  const unscaledBrH = brPad.top + vbox1H + brPad.bottom;

  const brState = state.Border_Brackets;
  const dsx = brState.desiredScaleX ?? 1.0;
  const dsy = brState.desiredScaleY ?? 1.0;
  const bracketsW = unscaledBrW * dsx;
  const bracketsH = unscaledBrH * dsy;

  // HorizontalBox_2: [Image_LeftSide | PadRight 40 + WPO] [Border_Brackets] [PadLeft 40 + WPO | Image_RightSide]
  const hbSpec = spec.horizontalBox2;
  const sideW = hbSpec.sideWidth;
  const sideH = hbSpec.sideHeight;
  const wpoPad = hbSpec.bracketsWpoPadding ?? 0.0;
  const baseGapL = wingGap !== null && wingGap !== undefined ? wingGap : hbSpec.leftSideSlotPaddingRight;
  const baseGapR = wingGap !== null && wingGap !== undefined ? wingGap : hbSpec.rightSideSlotPaddingLeft;
  const padL = baseGapL + wpoPad;
  const padR = baseGapR + wpoPad;

  const hbox2W = (sideW + padL) + bracketsW + (padR + sideW);
  const hbox2H = Math.max(sideH, bracketsH);
  const hbox2 = {
    x: (rootW - hbox2W) * 0.5,
    y: opzH + hbSpec.vboxSlotPaddingTop,
    w: hbox2W,
    h: hbox2H,
  };

  const leftSide = {
    x: 0.0,
    y: (hbox2H - sideH) * 0.5,
    w: sideW,
    h: sideH,
  };

  const brackets = {
    x: sideW + padL,
    y: (hbox2H - bracketsH) * 0.5,
    w: bracketsW,
    h: bracketsH,
  };

  const rightSide = {
    x: sideW + padL + bracketsW + padR,
    y: (hbox2H - sideH) * 0.5,
    w: sideW,
    h: sideH,
  };

  const contentY0 = (bracketsH - vbox1H) * 0.5;
  const prizeWon = {
    x: (bracketsW - pw.layoutW) * 0.5 + (pwPad.left - pwPad.right) * 0.5,
    y: contentY0 + pwPad.top,
    w: pw.layoutW,
    h: pw.layoutH,
    texOffsetX: -pw.padX,
    texOffsetY: -pw.padY,
    texW: pw.texW,
    texH: pw.texH,
  };

  const prizeName = {
    x: (bracketsW - pn.layoutW) * 0.5 + (pnPad.left - pnPad.right) * 0.5,
    y: contentY0 + slot1H + pnPad.top,
    w: pn.layoutW,
    h: pn.layoutH,
    texOffsetX: -pn.padX,
    texOffsetY: -pn.padY,
    texW: pn.texW,
    texH: pn.texH,
  };

  return {
    root: { x: rootX, y: rootY, w: rootW, h: rootH },
    godRays,
    bigPrize,
    vbox,
    overlayPrize,
    rewardBG,
    reward,
    circles,
    hbox2,
    leftSide,
    rightSide,
    brackets,
    prizeWon,
    prizeName,
  };
}
