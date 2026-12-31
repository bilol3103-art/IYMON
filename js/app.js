(function () {
  "use strict";

  const STORAGE_KEY = "iymon_state_v1";
  const SURAH_CACHE_KEY = "iymon_surah_cache_v1";
  const PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const QAZO_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha", "witr"];
  const RING_CIRC = 2 * Math.PI * 68; // 427.257
  const TASBEH_CIRC = 2 * Math.PI * 96; // 603.186

  const TASBEH_PRESETS = [
    { ar: "سُبْحَانَ اللَّهِ", name: "Subhanalloh", uz: "Alloh barcha nuqsonlardan pokdir", en: "Glory be to Allah", ru: "Пречист Аллах" },
    { ar: "الْحَمْدُ لِلَّهِ", name: "Alhamdulillah", uz: "Barcha hamd Allohga xosdir", en: "All praise is due to Allah", ru: "Хвала Аллаху" },
    { ar: "اللَّهُ أَكْبَرُ", name: "Allohu Akbar", uz: "Alloh eng Buyukdir", en: "Allah is the Greatest", ru: "Аллах Велик" },
    { ar: "لَا إِلَٰهَ إِلَّا اللَّهُ", name: "La ilaha illalloh", uz: "Allohdan o'zga iloh yo'q", en: "There is no god but Allah", ru: "Нет бога, кроме Аллаха" },
    { ar: "أَسْتَغْفِرُ اللَّهَ", name: "Astag'firulloh", uz: "Allohdan mag'firat so'rayman", en: "I seek forgiveness from Allah", ru: "Прошу прощения у Аллаха" },
    { ar: "اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ", name: "Salovat", uz: "Muhammad (s.a.v.)ga salovat bo'lsin", en: "Peace be upon Muhammad", ru: "Мир и благословение Мухаммаду" }
  ];

  const DEFAULT_STATE = {
    lang: "uz",
    theme: "light",
    cityId: "tashkent",
    prayerLog: {},
    qazo: { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0, witr: 0 },
    arSize: 28,
    trSize: 15,
    bookMode: false,
    showTranslation: true,
    bookmarks: [],
    tasbeh: { presetIdx: 0, count: 0, target: 33, rounds: 0, total: 0, sound: true }
  };

  let state = loadState();
  let currentScreen = "home";
  let prevScreenForBookmarks = "settings";
  let quranTab = "surahs";
  let currentSurahNum = 1;
  let currentSurahAyahs = [];
  let highlightAyahNum = null;
  let currentDuaCat = "all";
  let userLocation = null;
  let qiblaAngle = 240;
  let currentHeading = 0;
  let mosquesList = [...window.IYMON_MOSQUES];
  let toastTimer = null;
  let audioCtx = null;

  /* ==================== HELPERS ==================== */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      const parsed = JSON.parse(raw);
      return {
        ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
        ...parsed,
        qazo: { ...DEFAULT_STATE.qazo, ...(parsed.qazo || {}) },
        tasbeh: { ...DEFAULT_STATE.tasbeh, ...(parsed.tasbeh || {}) }
      };
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function loadSurahCache() {
    try {
      return JSON.parse(localStorage.getItem(SURAH_CACHE_KEY) || "{}");
    } catch {
      return {};
    }
  }

  function saveSurahCache(cache) {
    try {
      localStorage.setItem(SURAH_CACHE_KEY, JSON.stringify(cache));
    } catch {}
  }

  function t(key) {
    const dict = window.IYMON_I18N[state.lang] || window.IYMON_I18N.uz;
    return dict[key] ?? window.IYMON_I18N.uz[key] ?? key;
  }

  function localizeUz(text) {
    if (!text) return "";
    return state.lang === "uz-cyrl" ? window.uzLatToCyrl(text) : text;
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function getCity() {
    return window.IYMON_CITIES.find((c) => c.id === state.cityId) || window.IYMON_CITIES[0];
  }

  function getActiveCoords() {
    if (userLocation) return userLocation;
    const city = getCity();
    return { lat: city.lat, lng: city.lng };
  }

  function normalizeText(str) {
    return window.uzCyrlToLat(String(str || "").toLowerCase())
      .replace(/[’‘`ʻ']/g, "")
      .replace(/[^a-zа-я0-9\s-]/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2400);
  }

  function playClickSound() {
    if (!state.tasbeh.sound) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(190, audioCtx.currentTime + 0.045);
      gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.055);
    } catch {}
  }

  function vibrate(ms = 18) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch {}
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /* ==================== NAVIGATION ==================== */
  function openScreen(name) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    const target = document.getElementById(`screen-${name}`);
    if (target) {
      target.classList.add("active");
      currentScreen = name;
    }
    if (name === "quran") renderQuranList();
    if (name === "masjid") renderMasjids();
    if (name === "qibla") updateQiblaView();
    if (name === "names") renderNames();
    if (name === "duas") renderDuas();
    if (name === "tasbeh") renderTasbeh();
    if (name === "qazo") renderQazo();
    if (name === "settings") renderSettings();
    if (name === "bookmarks") renderBookmarks();
    if (name === "home") updateHomeHeader();
  }

  /* ==================== THEME & LANGUAGE ==================== */
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = state.theme === "dark" ? "#04162f" : "#0b4f9c";
    const toggle = document.getElementById("toggle-dark-mode");
    if (toggle) toggle.checked = state.theme === "dark";
    const lbl = document.getElementById("theme-state-label");
    if (lbl) lbl.textContent = state.theme === "dark" ? t("theme_dark") : t("theme_light");
  }

  function applyTranslations() {
    document.documentElement.lang = state.lang === "uz-cyrl" ? "uz-Cyrl" : state.lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
    updateHomeHeader();
    populateCitySelect();
    applyTheme();
    updateBookmarksCountLabel();
    if (currentScreen === "quran") renderQuranList();
    if (currentScreen === "names") { renderNamesChips(); renderNames(); }
    if (currentScreen === "duas") { renderDuaCats(); renderDuas(); }
    if (currentScreen === "tasbeh") renderTasbeh();
    if (currentScreen === "qazo") renderQazo();
    if (currentScreen === "masjid") renderMasjids();
    if (currentScreen === "qibla") updateQiblaView();
    if (currentScreen === "bookmarks") renderBookmarks();
  }

  /* ==================== HOME HEADER: PRAYER RING (LEFT) + CHECKLIST (RIGHT) ==================== */
  function updateHomeHeader() {
    const city = getCity();
    const now = new Date();
    const info = window.IYMON_PRAYER.getNextPrayerInfo(now, city.lat, city.lng, city.tz);

    // Update left ring
    document.getElementById("next-prayer-name").textContent = t(`prayer_${info.nextKey}`);
    document.getElementById("next-prayer-time").textContent = info.nextPrayer.time;
    document.getElementById("next-prayer-countdown").textContent = info.countdown;

    const ring = document.getElementById("prayer-ring-progress");
    const offset = RING_CIRC * (1 - info.progress);
    ring.style.strokeDasharray = `${RING_CIRC}`;
    ring.style.strokeDashoffset = `${offset}`;

    // Position glowing dot on ring tip
    const angle = info.progress * 2 * Math.PI;
    const dot = document.getElementById("prayer-ring-dot");
    dot.setAttribute("cx", (80 + 68 * Math.cos(angle)).toFixed(2));
    dot.setAttribute("cy", (80 + 68 * Math.sin(angle)).toFixed(2));

    // Update right checklist
    const todayKey = getTodayKey();
    const dayLog = state.prayerLog[todayKey] || {};
    const listEl = document.getElementById("prayer-checklist");
    listEl.innerHTML = info.prayers.map((p) => {
      const status = dayLog[p.key] || null;
      const isNext = p.key === info.nextKey;
      const cls = [
        "p-check-row",
        isNext ? "is-next" : "",
        status === "prayed" ? "is-prayed" : "",
        status === "missed" ? "is-missed" : ""
      ].filter(Boolean).join(" ");
      return `
        <div class="${cls}">
          <div class="p-check-info">
            <span class="p-check-name">${t("prayer_" + p.key)}</span>
            <span class="p-check-time">${p.time}</span>
          </div>
          <div class="p-check-actions">
            <button type="button" class="p-act-btn ok ${status === "prayed" ? "selected" : ""}" data-prayer-act="prayed" data-prayer-key="${p.key}" aria-label="${t("prayer_" + p.key)} ✓">✓</button>
            <button type="button" class="p-act-btn miss ${status === "missed" ? "selected" : ""}" data-prayer-act="missed" data-prayer-key="${p.key}" aria-label="${t("prayer_" + p.key)} ✕">✕</button>
          </div>
        </div>
      `;
    }).join("");

    updateHomeQazoBadge();
  }

  function togglePrayerStatus(prayerKey, newStatus) {
    const todayKey = getTodayKey();
    if (!state.prayerLog[todayKey]) state.prayerLog[todayKey] = {};
    const prev = state.prayerLog[todayKey][prayerKey] || null;
    const next = prev === newStatus ? null : newStatus;

    // Sync cleanly with Qazo tracker (prevent double counting!)
    if (prev !== "missed" && next === "missed") {
      state.qazo[prayerKey] = (state.qazo[prayerKey] || 0) + 1;
      showToast(`${t("prayer_" + prayerKey)} ${t("missed_toast")}`);
      vibrate(25);
    } else if (prev === "missed" && next !== "missed") {
      state.qazo[prayerKey] = Math.max(0, (state.qazo[prayerKey] || 0) - 1);
      showToast(`${t("prayer_" + prayerKey)} — ${next === "prayed" ? t("prayed_toast") : t("unmarked_toast")}`);
    } else if (next === "prayed") {
      showToast(`${t("prayer_" + prayerKey)} ${t("prayed_toast")}`);
      vibrate(12);
    } else {
      showToast(`${t("prayer_" + prayerKey)} — ${t("unmarked_toast")}`);
    }

    state.prayerLog[todayKey][prayerKey] = next;
    saveState();
    updateHomeHeader();
  }

  function updateHomeQazoBadge() {
    const total = QAZO_KEYS.reduce((sum, k) => sum + (state.qazo[k] || 0), 0);
    const badge = document.getElementById("home-qazo-badge");
    if (total > 0) {
      badge.textContent = total > 999 ? "999+" : total;
      badge.classList.remove("hidden");
    } else {
      badge.classList.add("hidden");
    }
  }

  function showPrayerTimesModal() {
    const city = getCity();
    const cityName = city.name[state.lang] || city.name.uz;
    const data = window.IYMON_PRAYER.calculateTimes(new Date(), city.lat, city.lng, city.tz);
    const rows = data.prayers.map((p) => `
      <div style="display:flex;justify-content:space-between;padding:10px 12px;border-bottom:1px solid var(--border);font-size:15px;">
        <strong>${t("prayer_" + p.key)}</strong>
        <span style="color:var(--accent-text);font-weight:700;font-variant-numeric:tabular-nums;">${p.time}</span>
      </div>
    `).join("");
    openModal(`
      <h2 class="modal-title">${escapeHtml(cityName)}</h2>
      <p class="modal-sub">${new Date().toLocaleDateString(state.lang === "ru" ? "ru-RU" : state.lang === "en" ? "en-US" : "uz-UZ")}</p>
      <div style="background:var(--surface-alt);border-radius:14px;overflow:hidden;margin-top:8px;">
        ${rows}
      </div>
    `);
  }

  /* ==================== QUR'ON MODULE (114 SURAHS, 30 JUZ, FONT SIZE, BOOK MODE, BOOKMARKS) ==================== */
  function getSurahDisplayName(s) {
    if (state.lang === "en") return s.en;
    if (state.lang === "ru") return s.ru;
    return localizeUz(s.name);
  }

  function renderQuranList() {
    const query = normalizeText(document.getElementById("quran-search").value);
    const listEl = document.getElementById("quran-list");

    if (quranTab === "surahs") {
      const items = window.IYMON_SURAHS.filter((s) => {
        if (!query) return true;
        const hay = normalizeText(`${s.n} ${s.name} ${s.en} ${s.ru} ${s.mean} ${s.ar}`);
        return hay.includes(query);
      });
      if (!items.length) {
        listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
        return;
      }
      listEl.innerHTML = items.map((s) => {
        const rev = s.type === "M" ? t("meccan") : t("medinan");
        const isBm = state.bookmarks.some((b) => b.type === "surah" && b.surah === s.n);
        return `
          <button class="surah-card" type="button" data-open-surah="${s.n}">
            <span class="surah-num-badge">${s.n}</span>
            <div class="surah-meta">
              <div class="surah-name">${escapeHtml(getSurahDisplayName(s))} ${isBm ? "★" : ""}</div>
              <div class="surah-sub">${rev} • ${s.ayahs} ${t("ayah_label")} • ${t("juz_label")} ${s.juz}</div>
            </div>
            <span class="surah-ar">${s.ar}</span>
          </button>
        `;
      }).join("");
    } else {
      const items = window.IYMON_JUZ.filter((j) => {
        if (!query) return true;
        const hay = normalizeText(`${j.j} juz ${j.name}`);
        return hay.includes(query);
      });
      if (!items.length) {
        listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
        return;
      }
      listEl.innerHTML = items.map((j) => {
        const s1 = window.IYMON_SURAHS[j.startSurah - 1];
        const s2 = window.IYMON_SURAHS[j.endSurah - 1];
        return `
          <button class="surah-card" type="button" data-open-surah="${j.startSurah}" data-open-ayah="${j.startAyah}">
            <span class="surah-num-badge">${j.j}</span>
            <div class="surah-meta">
              <div class="surah-name">${t("juz_label")} ${j.j}: ${escapeHtml(localizeUz(j.name))}</div>
              <div class="surah-sub">${escapeHtml(getSurahDisplayName(s1))} (${j.startAyah}) — ${escapeHtml(getSurahDisplayName(s2))} (${j.endAyah})</div>
            </div>
            <span class="surah-ar" style="font-size:16px;">${s1.ar}</span>
          </button>
        `;
      }).join("");
    }
  }

  function getTranslationEdition() {
    if (state.lang === "en") return "en.sahih";
    if (state.lang === "ru") return "ru.kuliev";
    return "uz.sodik";
  }

  async function openSurah(num, ayahToHighlight = null) {
    currentSurahNum = num;
    highlightAyahNum = ayahToHighlight;
    const meta = window.IYMON_SURAHS[num - 1];
    if (!meta) return;

    document.getElementById("reader-title").textContent = `${num}. ${getSurahDisplayName(meta)}`;
    document.getElementById("reader-subtitle").textContent = `${meta.type === "M" ? t("meccan") : t("medinan")} • ${meta.ayahs} ${t("ayah_label")}`;
    document.getElementById("btn-prev-surah").disabled = num <= 1;
    document.getElementById("btn-next-surah").disabled = num >= 114;
    updateSurahBookmarkBtn();
    applyReaderFontVars();

    openScreen("surah-reader");

    const statusEl = document.getElementById("reader-status");
    const contentEl = document.getElementById("reader-content");
    const cacheKey = `${num}_${getTranslationEdition()}`;
    const cache = loadSurahCache();

    // 1. Cached full surah
    if (cache[cacheKey] && cache[cacheKey].length) {
      currentSurahAyahs = cache[cacheKey];
      statusEl.classList.add("hidden");
      renderSurahReader();
      return;
    }

    // 2. Embedded offline surah immediately if available
    const embedded = window.IYMON_OFFLINE_SURAHS[num];
    if (embedded) {
      currentSurahAyahs = embedded.map((a) => ({
        n: a.n,
        ar: a.ar,
        tr: state.lang === "en" ? a.en : state.lang === "ru" ? a.ru : localizeUz(a.uz)
      }));
      statusEl.classList.add("hidden");
      renderSurahReader();
      return;
    }

    // 3. Fetch live from AlQuran Cloud API and cache
    statusEl.textContent = t("loading_surah");
    statusEl.classList.remove("hidden");
    contentEl.innerHTML = `<div class="empty-state">${t("loading_surah")}</div>`;

    try {
      const edition = getTranslationEdition();
      const resp = await fetch(`https://api.alquran.cloud/v1/surah/${num}/editions/quran-uthmani,${edition}`);
      if (!resp.ok) throw new Error("Network");
      const json = await resp.json();
      const arList = json.data[0].ayahs;
      const trList = json.data[1].ayahs;
      const built = arList.map((a, idx) => ({
        n: a.numberInSurah,
        ar: a.text,
        tr: trList[idx] ? (state.lang === "uz-cyrl" ? window.uzLatToCyrl(trList[idx].text) : trList[idx].text) : ""
      }));
      currentSurahAyahs = built;
      cache[cacheKey] = built;
      saveSurahCache(cache);
      statusEl.textContent = t("online_cached");
      setTimeout(() => statusEl.classList.add("hidden"), 2500);
      renderSurahReader();
    } catch {
      currentSurahAyahs = [];
      statusEl.textContent = t("offline_notice");
      contentEl.innerHTML = `
        <div class="mushaf-page" style="text-align:center;">
          <div class="mushaf-header-frame">
            <h2>${meta.ar}</h2>
            <p>${escapeHtml(getSurahDisplayName(meta))} • ${meta.ayahs} ${t("ayah_label")}</p>
          </div>
          <p class="empty-state" style="padding:18px 10px;">
            <strong>${escapeHtml(t("offline_notice"))}</strong>
            ${escapeHtml(localizeUz("Al-Fotiha, Az-Zuho, Ash-Sharh, Al-Qadr, Al-Asr, Al-Fil, Quraysh, Al-Mo'un, Al-Kavsar, Al-Kofirun, An-Nasr, Al-Masad, Al-Ixlos, Al-Falaq, An-Nos suralari doim oflayn ochiladi."))}
          </p>
        </div>
      `;
    }
  }

  function applyReaderFontVars() {
    document.documentElement.style.setProperty("--ar-size", `${state.arSize}px`);
    document.documentElement.style.setProperty("--tr-size", `${state.trSize}px`);
    document.getElementById("ar-size-val").textContent = state.arSize;
    document.getElementById("tr-size-val").textContent = state.trSize;
    const bookBtn = document.getElementById("btn-book-mode");
    bookBtn.classList.toggle("active", state.bookMode);
    bookBtn.setAttribute("aria-pressed", String(state.bookMode));
    document.getElementById("btn-toggle-trans").style.opacity = state.showTranslation ? "1" : "0.55";
  }

  function renderSurahReader() {
    const contentEl = document.getElementById("reader-content");
    const meta = window.IYMON_SURAHS[currentSurahNum - 1];
    if (!currentSurahAyahs.length) return;

    const showBismillah = currentSurahNum !== 1 && currentSurahNum !== 9;
    const bismillahHtml = showBismillah
      ? `<div class="bismillah-banner">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>`
      : "";

    if (state.bookMode) {
      // Book / Mushaf continuous reading mode
      const spans = currentSurahAyahs.map((a) => {
        const bm = isAyahBookmarked(currentSurahNum, a.n);
        return `<span class="mushaf-ayah-span ${bm ? "bookmarked" : ""}" data-bm-ayah="${a.n}">${a.ar}</span><span class="ayah-end-mark">﴿${toArabicDigits(a.n)}﴾</span> `;
      }).join("");

      const trBlock = state.showTranslation
        ? `<div class="mushaf-translations">${currentSurahAyahs.map((a) => `<div><strong>${a.n}.</strong> ${escapeHtml(a.tr)}</div>`).join("")}</div>`
        : "";

      contentEl.innerHTML = `
        <div class="mushaf-page">
          <div class="mushaf-header-frame">
            <h2>${meta.ar}</h2>
            <p>${escapeHtml(getSurahDisplayName(meta))} • ${meta.ayahs} ${t("ayah_label")}</p>
          </div>
          ${showBismillah ? `<div style="text-align:center;font-family:'Amiri',serif;font-size:26px;color:var(--accent-text);margin-bottom:12px;">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : ""}
          <div class="mushaf-flow">${spans}</div>
          ${trBlock}
        </div>
      `;
    } else {
      // Ayah-by-ayah cards with bookmark buttons
      const cards = currentSurahAyahs.map((a) => {
        const bm = isAyahBookmarked(currentSurahNum, a.n);
        const hl = highlightAyahNum === a.n ? "highlight" : "";
        return `
          <article class="ayah-card ${hl}" id="ayah-${a.n}">
            <div class="ayah-top">
              <span class="ayah-num">${currentSurahNum}:${a.n}</span>
              <div class="ayah-actions">
                <button class="mini-icon-btn ${bm ? "active" : ""}" type="button" data-bm-ayah="${a.n}" aria-label="Xatcho'p">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                </button>
                <button class="mini-icon-btn" type="button" data-copy-ayah="${a.n}" aria-label="Nusxa olish">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                </button>
              </div>
            </div>
            <div class="ayah-ar">${a.ar}</div>
            ${state.showTranslation ? `<div class="ayah-tr">${escapeHtml(a.tr)}</div>` : ""}
          </article>
        `;
      }).join("");
      contentEl.innerHTML = bismillahHtml + cards;
    }

    if (highlightAyahNum) {
      setTimeout(() => {
        const target = document.getElementById(`ayah-${highlightAyahNum}`);
        if (target) target.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    } else {
      contentEl.scrollTop = 0;
    }
  }

  function toArabicDigits(num) {
    return String(num).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[d]);
  }

  function isAyahBookmarked(surah, ayah) {
    return state.bookmarks.some((b) => b.type === "ayah" && b.surah === surah && b.ayah === ayah);
  }

  function updateSurahBookmarkBtn() {
    const btn = document.getElementById("btn-bookmark-surah");
    const active = state.bookmarks.some((b) => b.type === "surah" && b.surah === currentSurahNum);
    btn.classList.toggle("bookmarked", active);
  }

  function toggleSurahBookmark() {
    const id = `surah-${currentSurahNum}`;
    const idx = state.bookmarks.findIndex((b) => b.id === id);
    const meta = window.IYMON_SURAHS[currentSurahNum - 1];
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      showToast(t("surah_unbookmarked"));
    } else {
      state.bookmarks.unshift({
        id,
        type: "surah",
        surah: currentSurahNum,
        title: `${currentSurahNum}. ${getSurahDisplayName(meta)}`,
        snippet: `${meta.ar} • ${meta.ayahs} ${t("ayah_label")}`
      });
      showToast(t("surah_bookmarked"));
    }
    saveState();
    updateSurahBookmarkBtn();
    updateBookmarksCountLabel();
  }

  function toggleAyahBookmark(ayahNum) {
    const id = `ayah-${currentSurahNum}-${ayahNum}`;
    const idx = state.bookmarks.findIndex((b) => b.id === id);
    const meta = window.IYMON_SURAHS[currentSurahNum - 1];
    const ayahObj = currentSurahAyahs.find((a) => a.n === ayahNum);
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      showToast(t("ayah_unbookmarked"));
    } else {
      state.bookmarks.unshift({
        id,
        type: "ayah",
        surah: currentSurahNum,
        ayah: ayahNum,
        title: `${getSurahDisplayName(meta)} ${currentSurahNum}:${ayahNum}`,
        snippet: ayahObj ? ayahObj.tr : ""
      });
      showToast(t("ayah_bookmarked"));
    }
    saveState();
    renderSurahReader();
    updateBookmarksCountLabel();
  }

  /* ==================== MASJID FINDER ==================== */
  function renderMasjids() {
    const query = normalizeText(document.getElementById("masjid-search").value);
    const coords = getActiveCoords();
    const listEl = document.getElementById("masjid-content");

    const enriched = mosquesList.map((m) => ({
      ...m,
      distKm: window.IYMON_PRAYER.haversineKm(coords.lat, coords.lng, m.lat, m.lng)
    })).sort((a, b) => a.distKm - b.distKm);

    const filtered = enriched.filter((m) => {
      if (!query) return true;
      return normalizeText(`${m.name} ${m.city} ${m.addr}`).includes(query);
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
      return;
    }

    listEl.innerHTML = filtered.slice(0, 40).map((m, idx) => {
      const distStr = m.distKm < 1
        ? `${Math.round(m.distKm * 1000)} ${t("m_away")}`
        : `${m.distKm.toFixed(1)} ${t("km_away")}`;
      const mapUrl = `https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lng}#map=16/${m.lat}/${m.lng}`;
      const dirUrl = `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}`;
      return `
        <div class="masjid-card">
          <div class="masjid-top">
            <div>
              <div class="masjid-name">${escapeHtml(localizeUz(m.name))} ${idx === 0 && !query ? `<span class="name-match-badge" style="position:static;margin-left:4px;">${t("nearest_badge")}</span>` : ""}</div>
              <div class="masjid-addr">${escapeHtml(localizeUz(m.city ? m.city + " • " + m.addr : m.addr))}</div>
            </div>
            <span class="masjid-dist">${distStr}</span>
          </div>
          <div class="masjid-actions">
            <a class="outline-btn" href="${mapUrl}" target="_blank" rel="noopener">${t("open_map")}</a>
            <a class="outline-btn primary" href="${dirUrl}" target="_blank" rel="noopener">${t("directions")}</a>
          </div>
        </div>
      `;
    }).join("");
  }

  async function locateNearestMasjids() {
    const sub = document.getElementById("masjid-subtitle");
    sub.textContent = t("locating");

    if (!navigator.geolocation) {
      sub.textContent = t("located_fallback");
      renderMasjids();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        try {
          const { lat, lng } = userLocation;
          const q = `[out:json][timeout:12];(node["amenity"="place_of_worship"]["religion"="muslim"](around:6000,${lat},${lng});way["amenity"="place_of_worship"]["religion"="muslim"](around:6000,${lat},${lng}););out center 25;`;
          const resp = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: q });
          if (resp.ok) {
            const data = await resp.json();
            const live = (data.elements || []).map((el) => {
              const tags = el.tags || {};
              return {
                name: tags.name || tags["name:uz"] || tags["name:ru"] || "Masjid",
                city: tags["addr:city"] || "",
                addr: tags["addr:street"] || `${(el.lat || el.center?.lat).toFixed(4)}, ${(el.lon || el.center?.lon).toFixed(4)}`,
                lat: el.lat || el.center?.lat,
                lng: el.lon || el.center?.lon
              };
            }).filter((x) => x.lat && x.lng);
            if (live.length) mosquesList = live;
          }
        } catch {}
        sub.textContent = t("located_ok");
        showToast(t("located_ok"));
        renderMasjids();
      },
      () => {
        sub.textContent = t("located_fallback");
        renderMasjids();
      },
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  /* ==================== QIBLA COMPASS ==================== */
  function drawCompassTicks() {
    const g = document.getElementById("cmp-ticks");
    if (!g || g.children.length) return;
    let html = "";
    for (let i = 0; i < 72; i++) {
      const major = i % 9 === 0;
      const deg = i * 5;
      const y1 = major ? 24 : 26;
      const y2 = major ? 34 : 31;
      html += `<line x1="150" y1="${y1}" x2="150" y2="${y2}" stroke="${major ? "var(--accent)" : "var(--border)"}" stroke-width="${major ? 2.5 : 1.2}" transform="rotate(${deg} 150 150)"/>`;
    }
    g.innerHTML = html;
  }

  function updateQiblaView() {
    drawCompassTicks();
    const coords = getActiveCoords();
    const city = getCity();
    qiblaAngle = window.IYMON_PRAYER.qiblaBearing(coords.lat, coords.lng);
    const dist = window.IYMON_PRAYER.distanceToKaaba(coords.lat, coords.lng);

    document.getElementById("qibla-city-label").textContent = userLocation ? "GPS" : (city.name[state.lang] || city.name.uz);
    document.getElementById("qibla-angle-val").textContent = `${Math.round(qiblaAngle)}°`;
    document.getElementById("qibla-distance-val").textContent = `${Math.round(dist).toLocaleString("ru-RU")} km`;
    applyCompassRotation(currentHeading);
  }

  function applyCompassRotation(heading) {
    currentHeading = (heading + 360) % 360;
    const dial = document.getElementById("compass-dial");
    const needle = document.getElementById("qibla-needle");
    dial.style.transform = `rotate(${-currentHeading}deg)`;
    needle.style.transform = `rotate(${qiblaAngle}deg)`;
    document.getElementById("qibla-heading-val").textContent = `${Math.round(currentHeading)}°`;

    const diff = Math.abs((((qiblaAngle - currentHeading) + 540) % 360) - 180);
    const pill = document.getElementById("qibla-status-pill");
    if (diff <= 6) {
      pill.textContent = t("qibla_aligned");
      pill.classList.add("aligned");
    } else {
      pill.textContent = t("qibla_hint");
      pill.classList.remove("aligned");
    }
  }

  function enableCompassSensor() {
    if (typeof DeviceOrientationEvent === "undefined") {
      showToast(t("sensor_unsupported"));
      return;
    }
    const startListening = () => {
      const handler = (e) => {
        const heading = e.webkitCompassHeading ?? (e.alpha != null ? 360 - e.alpha : null);
        if (heading != null) {
          applyCompassRotation(heading);
          document.getElementById("qibla-sim-slider").value = Math.round((heading + 360) % 360);
        }
      };
      window.addEventListener("deviceorientationabsolute", handler, true);
      window.addEventListener("deviceorientation", handler, true);
      showToast(t("sensor_active"));
    };

    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission()
        .then((res) => (res === "granted" ? startListening() : showToast(t("sensor_unsupported"))))
        .catch(() => showToast(t("sensor_unsupported")));
    } else {
      startListening();
    }
  }

  /* ==================== ALLOH (99 NAMES) WITH SMART SEMANTIC SEARCH ==================== */
  const SEARCH_STOPWORDS = new Set([
    "menga", "men", "meni", "uchun", "kerak", "ber", "beruvchi", "bormi", "qaysi", "ismi", "alloh", "allah", "bilan", "va", "ham", "yoq", "juda",
    "мне", "нужно", "нужен", "нужна", "хочу", "дай", "имя", "аллаха", "для", "и", "что",
    "i", "me", "my", "need", "want", "for", "name", "of", "the", "to", "a", "is", "help", "give"
  ]);

  function getNameMeaning(item) {
    if (state.lang === "en") return item.en;
    if (state.lang === "ru") return item.ru;
    return localizeUz(item.uz);
  }

  function renderNamesChips() {
    const chips = state.lang === "ru"
      ? ["богатство деньги", "исцеление", "спокойствие", "прощение", "любовь", "знание"]
      : state.lang === "en"
        ? ["wealth money", "healing", "peace", "forgiveness", "love", "knowledge"]
        : ["pul boylik", "shifo", "tinchlik", "kechirish", "sevgi", "ilm", "qarz"];
    const el = document.getElementById("names-chips");
    el.innerHTML = chips.map((c) => `<button class="chip" type="button" data-name-chip="${escapeHtml(c)}">${escapeHtml(localizeUz(c))}</button>`).join("");
  }

  function scoreName(item, tokens, fullQuery) {
    const kw = normalizeText(item.kw);
    const main = normalizeText(`${item.tr} ${item.uz} ${item.en} ${item.ru} ${item.desc}`);
    let score = 0;

    if (fullQuery && main.includes(fullQuery)) score += 12;
    if (fullQuery && kw.includes(fullQuery)) score += 10;

    for (const tok of tokens) {
      if (tok.length < 2) continue;
      // Direct keyword hit (highest semantic relevance!)
      const kwWords = kw.split(" ");
      for (const w of kwWords) {
        if (w === tok) score += 10;
        else if (w.startsWith(tok) || tok.startsWith(w) && w.length >= 3) score += 7;
        else if (tok.length >= 4 && w.includes(tok)) score += 5;
      }
      if (main.includes(tok)) score += 4;
    }
    return score;
  }

  function renderNames() {
    const raw = document.getElementById("names-search").value.trim();
    const norm = normalizeText(raw);
    const listEl = document.getElementById("names-list");

    let items = window.IYMON_NAMES_99.map((item) => ({ item, score: 0 }));

    if (norm) {
      const tokens = norm.split(" ").filter((tok) => tok && !SEARCH_STOPWORDS.has(tok));
      const activeTokens = tokens.length ? tokens : norm.split(" ");
      items = items
        .map(({ item }) => ({ item, score: scoreName(item, activeTokens, norm) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || a.item.n - b.item.n);
    }

    if (!items.length) {
      listEl.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
      return;
    }

    listEl.innerHTML = items.map(({ item, score }) => `
      <button class="name-card ${score > 0 ? "matched" : ""}" type="button" data-open-name="${item.n}">
        <span class="name-idx">${item.n}</span>
        ${score > 0 ? `<span class="name-match-badge">${t("match_label")}</span>` : ""}
        <div class="name-ar">${item.ar}</div>
        <div class="name-translit">${escapeHtml(localizeUz(item.tr))}</div>
        <div class="name-meaning">${escapeHtml(getNameMeaning(item))}</div>
      </button>
    `).join("");
  }

  function openNameModal(n) {
    const item = window.IYMON_NAMES_99.find((x) => x.n === n);
    if (!item) return;
    const kwList = item.kw.split(" ").slice(0, 8);
    openModal(`
      <div class="modal-ar">${item.ar}</div>
      <h2 class="modal-title">${item.n}. ${escapeHtml(localizeUz(item.tr))}</h2>
      <p class="modal-sub">${escapeHtml(getNameMeaning(item))}</p>
      <div class="modal-text">${escapeHtml(localizeUz(item.desc))}</div>
      <div style="margin-top:14px;font-size:12px;font-weight:700;color:var(--text-muted);">${t("keywords_title")}</div>
      <div class="modal-keywords">
        ${kwList.map((k) => `<span class="modal-kw">${escapeHtml(localizeUz(k))}</span>`).join("")}
      </div>
    `);
  }

  /* ==================== 100 DUAS ==================== */
  function renderDuaCats() {
    const el = document.getElementById("duas-categories");
    el.innerHTML = window.IYMON_DUA_CATS.map((c) => {
      const label = state.lang === "en" ? c.en : state.lang === "ru" ? c.ru : localizeUz(c.uz);
      return `<button class="chip ${currentDuaCat === c.id ? "active" : ""}" type="button" data-dua-cat="${c.id}">${escapeHtml(label)}</button>`;
    }).join("");
  }

  function renderDuas() {
    const query = normalizeText(document.getElementById("duas-search").value);
    const listEl = document.getElementById("duas-list");

    const filtered = window.IYMON_DUAS_100.filter((d) => {
      if (currentDuaCat !== "all" && d.cat !== currentDuaCat) return false;
      if (!query) return true;
      return normalizeText(`${d.n} ${d.t} ${d.tr} ${d.uz} ${d.cat} ${d.src}`).includes(query);
    });

    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((d) => {
      const catObj = window.IYMON_DUA_CATS.find((c) => c.id === d.cat);
      const catLabel = catObj ? (state.lang === "en" ? catObj.en : state.lang === "ru" ? catObj.ru : localizeUz(catObj.uz)) : d.cat;
      const bm = state.bookmarks.some((b) => b.id === `dua-${d.n}`);
      return `
        <article class="dua-card">
          <div class="dua-head">
            <div class="dua-title-row">
              <span class="dua-num">${d.n}</span>
              <span class="dua-title">${escapeHtml(localizeUz(d.t))}</span>
            </div>
            <div class="ayah-actions">
              <button class="mini-icon-btn ${bm ? "active" : ""}" type="button" data-bm-dua="${d.n}" aria-label="Xatcho'p">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              </button>
              <button class="mini-icon-btn" type="button" data-copy-dua="${d.n}" aria-label="Nusxa olish">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              </button>
            </div>
          </div>
          <span class="dua-cat-pill">${escapeHtml(catLabel)}</span>
          <div class="dua-ar">${d.ar}</div>
          <div class="dua-translit">${escapeHtml(localizeUz(d.tr))}</div>
          <div class="dua-meaning">${escapeHtml(localizeUz(d.uz))}</div>
          <div class="dua-source">${escapeHtml(localizeUz(d.src))}</div>
        </article>
      `;
    }).join("");
  }

  function toggleDuaBookmark(num) {
    const id = `dua-${num}`;
    const idx = state.bookmarks.findIndex((b) => b.id === id);
    const dua = window.IYMON_DUAS_100.find((d) => d.n === num);
    if (idx >= 0) {
      state.bookmarks.splice(idx, 1);
      showToast(t("dua_unbookmarked"));
    } else if (dua) {
      state.bookmarks.unshift({
        id,
        type: "dua",
        dua: num,
        title: localizeUz(dua.t),
        snippet: localizeUz(dua.uz)
      });
      showToast(t("dua_bookmarked"));
    }
    saveState();
    renderDuas();
    updateBookmarksCountLabel();
  }

  /* ==================== TASBEH ==================== */
  function renderTasbeh() {
    const tb = state.tasbeh;
    const preset = TASBEH_PRESETS[tb.presetIdx] || TASBEH_PRESETS[0];

    document.getElementById("tasbeh-presets").innerHTML = TASBEH_PRESETS.map((p, i) => `
      <button class="chip ${i === tb.presetIdx ? "active" : ""}" type="button" data-tasbeh-preset="${i}">${escapeHtml(localizeUz(p.name))}</button>
    `).join("");

    document.getElementById("tasbeh-arabic").textContent = preset.ar;
    document.getElementById("tasbeh-zikr-name").textContent = localizeUz(preset.name);
    document.getElementById("tasbeh-zikr-meaning").textContent = state.lang === "en" ? preset.en : state.lang === "ru" ? preset.ru : localizeUz(preset.uz);
    document.getElementById("tasbeh-count").textContent = tb.count;
    document.getElementById("tasbeh-rounds").textContent = tb.rounds;
    document.getElementById("tasbeh-target-display").textContent = tb.target === 0 ? "∞" : tb.target;
    document.getElementById("tasbeh-total").textContent = tb.total;

    const ring = document.getElementById("tasbeh-ring-progress");
    const ratio = tb.target === 0 ? ((tb.count % 33) / 33) : Math.min(1, tb.count / tb.target);
    ring.style.strokeDasharray = `${TASBEH_CIRC}`;
    ring.style.strokeDashoffset = `${TASBEH_CIRC * (1 - ratio)}`;

    document.querySelectorAll(".target-pills .pill-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.target) === tb.target);
    });
    document.getElementById("btn-tasbeh-sound").style.opacity = tb.sound ? "1" : "0.45";
  }

  function incrementTasbeh() {
    const tb = state.tasbeh;
    tb.count += 1;
    tb.total += 1;
    if (tb.target > 0 && tb.count >= tb.target) {
      tb.count = 0;
      tb.rounds += 1;
      vibrate(45);
    } else {
      vibrate(14);
    }
    playClickSound();
    saveState();
    renderTasbeh();
  }

  /* ==================== QAZO ==================== */
  function renderQazo() {
    const total = QAZO_KEYS.reduce((s, k) => s + (state.qazo[k] || 0), 0);
    document.getElementById("qazo-total-val").textContent = total;
    document.getElementById("qazo-list").innerHTML = QAZO_KEYS.map((k) => `
      <div class="qazo-row">
        <div>
          <div class="qazo-row-name">${t("prayer_" + k)}</div>
          <div class="qazo-row-sub">${t("qazo_prayer_sub")}</div>
        </div>
        <div class="qazo-stepper">
          <button class="step-btn minus" type="button" data-qazo-key="${k}" data-qazo-delta="-1" aria-label="-">−</button>
          <span class="qazo-count">${state.qazo[k] || 0}</span>
          <button class="step-btn plus" type="button" data-qazo-key="${k}" data-qazo-delta="1" aria-label="+">+</button>
        </div>
      </div>
    `).join("");
    updateHomeQazoBadge();
  }

  /* ==================== SETTINGS & BOOKMARKS ==================== */
  function populateCitySelect() {
    const sel = document.getElementById("select-city");
    if (!sel) return;
    sel.innerHTML = window.IYMON_CITIES.map((c) =>
      `<option value="${c.id}" ${c.id === state.cityId ? "selected" : ""}>${escapeHtml(c.name[state.lang] || c.name.uz)}</option>`
    ).join("");
  }

  function updateBookmarksCountLabel() {
    const el = document.getElementById("bookmarks-count-label");
    if (el) el.textContent = t("bookmarks_count_tpl").replace("{n}", state.bookmarks.length);
  }

  function renderSettings() {
    document.querySelectorAll(".lang-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.lang === state.lang);
    });
    populateCitySelect();
    applyTheme();
    updateBookmarksCountLabel();
  }

  function renderBookmarks() {
    const el = document.getElementById("bookmarks-list");
    if (!state.bookmarks.length) {
      el.innerHTML = `<div class="empty-state"><strong>${t("bm_empty_title")}</strong>${t("bm_empty_desc")}</div>`;
      return;
    }
    el.innerHTML = state.bookmarks.map((b) => {
      const typeLabel = b.type === "surah" ? t("bm_type_surah") : b.type === "ayah" ? t("bm_type_ayah") : t("bm_type_dua");
      return `
        <div class="bm-card">
          <button class="bm-main" type="button" data-bm-open="${escapeHtml(b.id)}">
            <span class="bm-type">${typeLabel}</span>
            <div class="bm-title">${escapeHtml(b.title)}</div>
            <div class="bm-snippet">${escapeHtml(b.snippet)}</div>
          </button>
          <button class="bm-del" type="button" data-bm-del="${escapeHtml(b.id)}" aria-label="O'chirish">×</button>
        </div>
      `;
    }).join("");
  }

  function handleShareApp() {
    const url = window.location.href.split("#")[0];
    const text = t("share_message");
    if (navigator.share) {
      navigator.share({ title: "IYMON", text, url }).catch(() => {});
      return;
    }
    const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    openModal(`
      <h2 class="modal-title">${t("set_share_title")}</h2>
      <p class="modal-sub">${t("set_share_desc")}</p>
      <div class="modal-text" style="word-break:break-all;margin-bottom:14px;">${escapeHtml(url)}</div>
      <div style="display:flex;flex-direction:column;gap:9px;">
        <button id="modal-copy-share" class="primary-action-btn" type="button">${t("copy_link")}</button>
        <a class="outline-btn" style="padding:11px;" href="${tgUrl}" target="_blank" rel="noopener">${t("share_via_telegram")}</a>
      </div>
    `);
    document.getElementById("modal-copy-share").addEventListener("click", () => {
      copyText(`${text}\n${url}`, t("share_copied"));
    });
  }

  function copyText(text, toastMsg = t("copied_toast")) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(toastMsg)).catch(() => fallbackCopy(text, toastMsg));
    } else {
      fallbackCopy(text, toastMsg);
    }
  }

  function fallbackCopy(text, toastMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch {}
    ta.remove();
    showToast(toastMsg);
  }

  /* ==================== MODAL ==================== */
  function openModal(html) {
    document.getElementById("modal-body").innerHTML = html;
    document.getElementById("modal-overlay").classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modal-overlay").classList.add("hidden");
  }

  /* ==================== WIRE EVENTS ==================== */
  function bindEvents() {
    // Home navigation tiles
    document.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", () => openScreen(btn.dataset.open));
    });

    // Back buttons
    document.querySelectorAll("[data-back]").forEach((btn) => {
      btn.addEventListener("click", () => openScreen("home"));
    });

    // Top-right settings gear
    document.getElementById("btn-open-settings").addEventListener("click", () => openScreen("settings"));

    // Home prayer ring click -> full times modal
    document.getElementById("prayer-ring-trigger").addEventListener("click", showPrayerTimesModal);

    // Home right-side prayer checklist delegation
    document.getElementById("prayer-checklist").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-prayer-act]");
      if (!btn) return;
      togglePrayerStatus(btn.dataset.prayerKey, btn.dataset.prayerAct);
    });

    // Search clear buttons
    document.querySelectorAll("[data-clear]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById(btn.dataset.clear);
        input.value = "";
        btn.classList.add("hidden");
        input.dispatchEvent(new Event("input"));
        input.focus();
      });
    });

    const wireSearchClear = (inputId, onChange) => {
      const input = document.getElementById(inputId);
      const clearBtn = document.querySelector(`[data-clear="${inputId}"]`);
      input.addEventListener("input", () => {
        clearBtn.classList.toggle("hidden", !input.value);
        onChange();
      });
    };

    wireSearchClear("quran-search", renderQuranList);
    wireSearchClear("masjid-search", renderMasjids);
    wireSearchClear("names-search", renderNames);
    wireSearchClear("duas-search", renderDuas);

    // Quran tabs
    document.querySelectorAll("[data-quran-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("[data-quran-tab]").forEach((x) => x.classList.remove("active"));
        tab.classList.add("active");
        quranTab = tab.dataset.quranTab;
        renderQuranList();
      });
    });

    document.getElementById("quran-list").addEventListener("click", (e) => {
      const card = e.target.closest("[data-open-surah]");
      if (!card) return;
      openSurah(Number(card.dataset.openSurah), card.dataset.openAyah ? Number(card.dataset.openAyah) : null);
    });

    document.getElementById("btn-quran-bookmarks").addEventListener("click", () => {
      prevScreenForBookmarks = "quran";
      openScreen("bookmarks");
    });

    // Surah Reader toolbar & controls
    document.getElementById("btn-reader-back").addEventListener("click", () => openScreen("quran"));
    document.getElementById("btn-bookmark-surah").addEventListener("click", toggleSurahBookmark);
    document.getElementById("btn-ar-dec").addEventListener("click", () => {
      state.arSize = Math.max(18, state.arSize - 2);
      saveState(); applyReaderFontVars();
    });
    document.getElementById("btn-ar-inc").addEventListener("click", () => {
      state.arSize = Math.min(48, state.arSize + 2);
      saveState(); applyReaderFontVars();
    });
    document.getElementById("btn-tr-dec").addEventListener("click", () => {
      state.trSize = Math.max(11, state.trSize - 1);
      saveState(); applyReaderFontVars();
    });
    document.getElementById("btn-tr-inc").addEventListener("click", () => {
      state.trSize = Math.min(26, state.trSize + 1);
      saveState(); applyReaderFontVars();
    });
    document.getElementById("btn-book-mode").addEventListener("click", () => {
      state.bookMode = !state.bookMode;
      saveState(); applyReaderFontVars(); renderSurahReader();
    });
    document.getElementById("btn-toggle-trans").addEventListener("click", () => {
      state.showTranslation = !state.showTranslation;
      saveState(); applyReaderFontVars(); renderSurahReader();
    });
    document.getElementById("btn-prev-surah").addEventListener("click", () => {
      if (currentSurahNum > 1) openSurah(currentSurahNum - 1);
    });
    document.getElementById("btn-next-surah").addEventListener("click", () => {
      if (currentSurahNum < 114) openSurah(currentSurahNum + 1);
    });
    document.getElementById("reader-content").addEventListener("click", (e) => {
      const bm = e.target.closest("[data-bm-ayah]");
      if (bm) { toggleAyahBookmark(Number(bm.dataset.bmAyah)); return; }
      const cp = e.target.closest("[data-copy-ayah]");
      if (cp) {
        const a = currentSurahAyahs.find((x) => x.n === Number(cp.dataset.copyAyah));
        if (a) copyText(`${a.ar}\n${a.tr} (${currentSurahNum}:${a.n})`);
      }
    });

    // Masjid
    document.getElementById("btn-find-nearest").addEventListener("click", locateNearestMasjids);
    document.getElementById("btn-locate-masjid").addEventListener("click", locateNearestMasjids);

    // Qibla
    document.getElementById("btn-enable-compass").addEventListener("click", enableCompassSensor);
    document.getElementById("btn-qibla-gps").addEventListener("click", () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition((pos) => {
        userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        updateQiblaView();
        showToast(t("located_ok"));
      }, () => showToast(t("located_fallback")));
    });
    document.getElementById("qibla-sim-slider").addEventListener("input", (e) => {
      applyCompassRotation(Number(e.target.value));
    });

    // 99 Names
    document.getElementById("names-chips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-name-chip]");
      if (!chip) return;
      const input = document.getElementById("names-search");
      input.value = chip.dataset.nameChip;
      document.querySelector('[data-clear="names-search"]').classList.remove("hidden");
      renderNames();
    });
    document.getElementById("names-list").addEventListener("click", (e) => {
      const card = e.target.closest("[data-open-name]");
      if (!card) return;
      openNameModal(Number(card.dataset.openName));
    });

    // Duas
    document.getElementById("duas-categories").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-dua-cat]");
      if (!chip) return;
      currentDuaCat = chip.dataset.duaCat;
      renderDuaCats();
      renderDuas();
    });
    document.getElementById("duas-list").addEventListener("click", (e) => {
      const bm = e.target.closest("[data-bm-dua]");
      if (bm) { toggleDuaBookmark(Number(bm.dataset.bmDua)); return; }
      const cp = e.target.closest("[data-copy-dua]");
      if (cp) {
        const d = window.IYMON_DUAS_100.find((x) => x.n === Number(cp.dataset.copyDua));
        if (d) copyText(`${d.t}\n${d.ar}\n${d.tr}\n${d.uz}`);
      }
    });

    // Tasbeh
    document.getElementById("tasbeh-tap-btn").addEventListener("click", incrementTasbeh);
    document.getElementById("tasbeh-presets").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-tasbeh-preset]");
      if (!btn) return;
      state.tasbeh.presetIdx = Number(btn.dataset.tasbehPreset);
      state.tasbeh.count = 0;
      saveState(); renderTasbeh();
    });
    document.querySelectorAll(".target-pills .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tasbeh.target = Number(btn.dataset.target);
        saveState(); renderTasbeh();
      });
    });
    document.getElementById("btn-tasbeh-sound").addEventListener("click", () => {
      state.tasbeh.sound = !state.tasbeh.sound;
      saveState(); renderTasbeh();
    });
    document.getElementById("btn-tasbeh-reset").addEventListener("click", () => {
      if (!confirm(t("tasbeh_reset_confirm"))) return;
      state.tasbeh.count = 0;
      state.tasbeh.rounds = 0;
      saveState(); renderTasbeh();
    });

    // Qazo
    document.getElementById("qazo-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qazo-key]");
      if (!btn) return;
      const k = btn.dataset.qazoKey;
      const delta = Number(btn.dataset.qazoDelta);
      state.qazo[k] = Math.max(0, (state.qazo[k] || 0) + delta);
      vibrate(12);
      saveState(); renderQazo();
    });
    document.getElementById("btn-qazo-plus-day").addEventListener("click", () => {
      QAZO_KEYS.forEach((k) => { state.qazo[k] = (state.qazo[k] || 0) + 1; });
      vibrate(20); saveState(); renderQazo();
    });
    document.getElementById("btn-qazo-minus-day").addEventListener("click", () => {
      QAZO_KEYS.forEach((k) => { state.qazo[k] = Math.max(0, (state.qazo[k] || 0) - 1); });
      vibrate(15); saveState(); renderQazo();
    });
    document.getElementById("btn-qazo-calc-add").addEventListener("click", () => {
      const val = parseInt(document.getElementById("qazo-calc-days").value, 10);
      if (!val || val < 1) return;
      QAZO_KEYS.forEach((k) => { state.qazo[k] = (state.qazo[k] || 0) + val; });
      document.getElementById("qazo-calc-days").value = "";
      saveState(); renderQazo();
      showToast(`+${val} ${t("day_short")}`);
    });
    document.getElementById("btn-qazo-reset").addEventListener("click", () => {
      if (!confirm(t("qazo_reset_confirm"))) return;
      QAZO_KEYS.forEach((k) => { state.qazo[k] = 0; });
      saveState(); renderQazo();
    });

    // Settings
    document.getElementById("lang-grid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lang]");
      if (!btn) return;
      state.lang = btn.dataset.lang;
      saveState();
      applyTranslations();
      renderSettings();
    });
    document.getElementById("toggle-dark-mode").addEventListener("change", (e) => {
      state.theme = e.target.checked ? "dark" : "light";
      saveState(); applyTheme();
    });
    document.getElementById("row-theme-toggle").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState(); applyTheme();
    });
    document.getElementById("btn-share-app").addEventListener("click", handleShareApp);
    document.getElementById("btn-open-bookmarks").addEventListener("click", () => {
      prevScreenForBookmarks = "settings";
      openScreen("bookmarks");
    });
    document.getElementById("btn-bookmarks-back").addEventListener("click", () => openScreen(prevScreenForBookmarks));
    document.getElementById("select-city").addEventListener("change", (e) => {
      state.cityId = e.target.value;
      saveState();
      updateHomeHeader();
      updateQiblaView();
    });

    // Bookmarks list actions
    document.getElementById("bookmarks-list").addEventListener("click", (e) => {
      const del = e.target.closest("[data-bm-del]");
      if (del) {
        state.bookmarks = state.bookmarks.filter((b) => b.id !== del.dataset.bmDel);
        saveState(); renderBookmarks(); updateBookmarksCountLabel();
        return;
      }
      const openBtn = e.target.closest("[data-bm-open]");
      if (openBtn) {
        const bm = state.bookmarks.find((b) => b.id === openBtn.dataset.bmOpen);
        if (!bm) return;
        if (bm.type === "surah") openSurah(bm.surah);
        else if (bm.type === "ayah") openSurah(bm.surah, bm.ayah);
        else if (bm.type === "dua") {
          currentDuaCat = "all";
          document.getElementById("duas-search").value = String(bm.dua);
          openScreen("duas");
        }
      }
    });

    // Modal close
    document.getElementById("modal-close").addEventListener("click", closeModal);
    document.getElementById("modal-overlay").addEventListener("click", (e) => {
      if (e.target.id === "modal-overlay") closeModal();
    });
  }

  /* ==================== INIT ==================== */
  function init() {
    renderNamesChips();
    renderDuaCats();
    populateCitySelect();
    applyTranslations();
    bindEvents();
    updateHomeHeader();
    setInterval(updateHomeHeader, 1000);

    // Register service worker for offline PWA shell
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
