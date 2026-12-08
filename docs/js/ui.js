// Progressive-enhancement UI layer for Pirate Token Studio.
// Keeps native inputs/selects as the single source of truth for app.js.

const FRIENDLY_ICON_NAMES = {
  T_UI_Delilah_ItemShop_Token_L: "Pirate Shop Token",
  T_Icon_BR_Consumable_LuckyLocator_ui: "Lucky Locator",
  T_Icon_BR_Consumable_RelicExtractor_ui: "Relic Extractor",
  T_Icon_BR_Consumable_RelicFinder_ui: "Relic Finder",
  T_Icon_BR_Gadgets_SmugglersKey_ui_L: "Smuggler's Key",
  T_Icon_Consumable_fireworks_ui: "Fireworks",
  T_UI_SpriteExtraction_SpriteDust_Color_256: "Sprite Dust",
};

function toFriendlyIconName(raw) {
  if (!raw) return "Custom Image";
  const stem = raw.replace(/\.(png|webp|jpe?g)$/i, "");
  if (FRIENDLY_ICON_NAMES[stem]) return FRIENDLY_ICON_NAMES[stem];
  return stem
    .replace(/^T_(UI|Icon)_(Delilah_|BR_)?(Consumable_|Gadgets_|SpriteExtraction_)?/i, "")
    .replace(/_(ui|L|256)$/gi, "")
    .replace(/_/g, " ")
    .trim() || raw;
}

function setRangeProgress(rangeEl) {
  if (!rangeEl) return;
  const min = parseFloat(rangeEl.min) || 0;
  const max = parseFloat(rangeEl.max) || 1;
  const val = parseFloat(rangeEl.value) || 0;
  const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
  rangeEl.style.setProperty("--progress", `${pct.toFixed(2)}%`);
}

function buildSegmentedControl(selectId, container) {
  const select = document.getElementById(selectId);
  if (!select || !container) return;

  const render = () => {
    container.innerHTML = "";
    Array.from(select.options).forEach((opt) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "seg-btn" + (opt.value === select.value ? " active" : "");
      btn.textContent = opt.textContent;
      btn.dataset.value = opt.value;
      btn.addEventListener("click", () => {
        if (select.value !== opt.value) {
          select.value = opt.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
        syncActive();
      });
      container.appendChild(btn);
    });
  };

  const syncActive = () => {
    container.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.value === select.value);
    });
  };

  render();
  select.addEventListener("change", syncActive);
}

function buildLayerOptionCards(selectId, container) {
  const select = document.getElementById(selectId);
  if (!select || !container) return;

  const specs = {
    all: {
      title: "Full banner",
      sub: "All layers",
      svg: `<svg width="32" height="20" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="3" width="28" height="14" rx="2" opacity=".45"/><rect x="7" y="6" width="18" height="8" rx="1.5"/></svg>`,
    },
    banner: {
      title: "Banner only",
      sub: "No scroll text",
      svg: `<svg width="32" height="20" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="7" y="5" width="18" height="10" rx="2"/></svg>`,
    },
    bigprize: {
      title: "Scroll text",
      sub: "For blend modes",
      svg: `<svg width="32" height="20" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.5"><line x1="3" y1="8" x2="29" y2="8"/><line x1="6" y1="12" x2="26" y2="12" opacity=".6"/></svg>`,
    },
    rays: {
      title: "Sunburst rays",
      sub: "Continuous glow",
      svg: `<svg width="32" height="20" viewBox="0 0 32 20" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="16" cy="10" r="3"/><line x1="16" y1="2" x2="16" y2="5"/><line x1="16" y1="15" x2="16" y2="18"/><line x1="7" y1="10" x2="10" y2="10"/><line x1="22" y1="10" x2="25" y2="10"/></svg>`,
    },
  };

  container.innerHTML = "";
  Array.from(select.options).forEach((opt) => {
    const info = specs[opt.value] || { title: opt.textContent, sub: "", svg: "" };
    const card = document.createElement("button");
    card.type = "button";
    card.className = "opt-card" + (opt.value === select.value ? " active" : "");
    card.dataset.value = opt.value;
    card.innerHTML = `${info.svg}<strong>${info.title}</strong><small>${info.sub}</small>`;
    card.addEventListener("click", () => {
      if (select.value !== opt.value) {
        select.value = opt.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncActive();
    });
    container.appendChild(card);
  });

  function syncActive() {
    container.querySelectorAll(".opt-card").forEach((c) => {
      c.classList.toggle("active", c.dataset.value === select.value);
    });
  }
  select.addEventListener("change", syncActive);
}

function buildBackgroundSwatchCards(selectId, container) {
  const select = document.getElementById(selectId);
  if (!select || !container) return;

  const specs = {
    transparent: { title: "Transparent", swatchClass: "swatch-checker" },
    green: { title: "Green screen", swatchClass: "swatch-green" },
    black: { title: "Solid black", swatchClass: "swatch-dark" },
  };

  container.innerHTML = "";
  Array.from(select.options).forEach((opt) => {
    const info = specs[opt.value] || { title: opt.textContent, swatchClass: "swatch-dark" };
    const card = document.createElement("button");
    card.type = "button";
    card.className = "opt-card" + (opt.value === select.value ? " active" : "");
    card.dataset.value = opt.value;
    card.innerHTML = `<span class="swatch-box ${info.swatchClass}${opt.value === "transparent" ? " checkerboard" : ""}" aria-hidden="true"></span><strong>${info.title}</strong>`;
    card.addEventListener("click", () => {
      if (select.value !== opt.value) {
        select.value = opt.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncActive();
    });
    container.appendChild(card);
  });

  function syncActive() {
    container.querySelectorAll(".opt-card").forEach((c) => {
      c.classList.toggle("active", c.dataset.value === select.value);
    });
  }
  select.addEventListener("change", syncActive);
}

function initUI() {
  // 1. Segmented controls & visual cards
  document.querySelectorAll("[data-enhance-select]").forEach((el) => {
    buildSegmentedControl(el.dataset.enhanceSelect, el);
  });
  document.querySelectorAll("[data-enhance-layers]").forEach((el) => {
    buildLayerOptionCards(el.dataset.enhanceLayers, el);
  });
  document.querySelectorAll("[data-enhance-bg]").forEach((el) => {
    buildBackgroundSwatchCards(el.dataset.enhanceBg, el);
  });

  // 2. Header Export & Sticky Footer shortcuts
  const headerExport = document.getElementById("btn-header-export");
  if (headerExport) {
    headerExport.addEventListener("click", () => {
      const exportTab = document.querySelector('.tab-btn[data-tab="export"]');
      if (exportTab) exportTab.click();
      const insp = document.getElementById("inspector");
      if (insp && window.innerWidth <= 1080) {
        insp.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  const footerExport = document.getElementById("btn-footer-export");
  const realWebm = document.getElementById("btn-export-webm");
  if (footerExport && realWebm) {
    footerExport.addEventListener("click", () => realWebm.click());
  }

  const footerPng = document.getElementById("btn-footer-png");
  const realPng = document.getElementById("btn-export-png");
  if (footerPng && realPng) {
    footerPng.addEventListener("click", () => realPng.click());
  }

  // Mirror disabled/loading state from real export buttons to sticky footer
  if (realWebm && footerExport && footerPng) {
    const syncFooterDisabled = () => {
      footerExport.disabled = realWebm.disabled;
      footerExport.classList.toggle("is-loading", realWebm.disabled);
      if (realPng) footerPng.disabled = realPng.disabled;
    };
    const obs = new MutationObserver(syncFooterDisabled);
    obs.observe(realWebm, { attributes: true, attributeFilter: ["disabled"] });
  }

  // 3. Export status box visual state
  const statusEl = document.getElementById("export-status");
  const statusBox = document.getElementById("export-status-box");
  if (statusEl && statusBox) {
    const updateStatusState = () => {
      const txt = (statusEl.textContent || "").toLowerCase();
      if (!txt || txt.startsWith("ready")) statusBox.dataset.state = "idle";
      else if (txt.includes("error")) statusBox.dataset.state = "error";
      else if (txt.includes("exported")) statusBox.dataset.state = "done";
      else statusBox.dataset.state = "working";
    };
    const sObs = new MutationObserver(updateStatusState);
    sObs.observe(statusEl, { childList: true, characterData: true, subtree: true });
  }

  // 4. Slider progress fill + Reset buttons
  const scaleSlider = document.getElementById("slider-img-scale");
  const offsetSlider = document.getElementById("slider-img-offset-y");
  const wingGapSlider = document.getElementById("slider-wing-gap");
  const scrubber = document.getElementById("scrubber");

  [scaleSlider, offsetSlider, wingGapSlider].forEach((sl) => {
    if (!sl) return;
    setRangeProgress(sl);
    sl.addEventListener("input", () => setRangeProgress(sl));
  });

  document.querySelectorAll("[data-reset-slider]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.resetSlider);
      if (!target) return;
      target.value = btn.dataset.default;
      setRangeProgress(target);
      target.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  // Live sync scrubber progress fill while timeline plays
  if (scrubber) {
    let lastVal = "";
    const syncScrubber = () => {
      const key = `${scrubber.value}/${scrubber.max}`;
      if (key !== lastVal) {
        lastVal = key;
        setRangeProgress(scrubber);
      }
      requestAnimationFrame(syncScrubber);
    };
    requestAnimationFrame(syncScrubber);
  }

  // 5. Friendly names for #select-image options & #icon-preview-name
  const imgSelect = document.getElementById("select-image");
  const previewName = document.getElementById("icon-preview-name");

  const relabelSelectOptions = () => {
    if (!imgSelect) return;
    Array.from(imgSelect.options).forEach((opt) => {
      if (!opt.dataset.rawLabel) opt.dataset.rawLabel = opt.textContent;
      opt.textContent = toFriendlyIconName(opt.dataset.rawLabel);
    });
  };

  if (imgSelect) {
    relabelSelectOptions();
    const selObs = new MutationObserver(relabelSelectOptions);
    selObs.observe(imgSelect, { childList: true });
  }

  if (previewName) {
    const cleanPreviewName = () => {
      const cur = previewName.textContent || "";
      const friendly = toFriendlyIconName(cur);
      if (cur !== friendly) previewName.textContent = friendly;
    };
    cleanPreviewName();
    const nameObs = new MutationObserver(cleanPreviewName);
    nameObs.observe(previewName, { childList: true, characterData: true, subtree: true });
  }
}

initUI();
