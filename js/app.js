(function () {
  "use strict";

  const STORAGE_KEY = "iymon_state_v2";
  const SURAH_CACHE_KEY = "iymon_surah_cache_v2";
  const AUDIO_DB_NAME = "iymon_audio_db";
  const AUDIO_STORE = "azan_files";
  const DEFAULT_AZAN_URLS = [
    "https://www.islamcan.com/audio/adhan/azan1.mp3",
    "https://www.islamcan.com/audio/adhan/azan2.mp3"
  ];
  const PRAYER_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha"];
  const QAZO_KEYS = ["fajr", "dhuhr", "asr", "maghrib", "isha", "witr"];
  const RING_CIRC = 2 * Math.PI * 68;
  const TASBEH_CIRC = 2 * Math.PI * 96;

  const MONTH_NAMES = {
    uz: ["Yanvar","Fevral","Mart","Aprel","May","Iyun","Iyul","Avgust","Sentabr","Oktabr","Noyabr","Dekabr"],
    "uz-cyrl": ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"],
    en: ["January","February","March","April","May","June","July","August","September","October","November","December"],
    ru: ["Январь","Февраль","Март","Апрель","Май","Июнь","Июль","Август","Сентябрь","Октябрь","Ноябрь","Декабрь"]
  };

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
    reminders: { fajr: "note", dhuhr: "note", asr: "note", maghrib: "sound", isha: "note" },
    lastTriggered: {},
    hasCustomAzan: false,
    compassOffset: 0,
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
  let prevScreenForReminders = "home";
  let quranTab = "surahs";
  let currentSurahNum = 1;
  let currentSurahAyahs = [];
  let highlightAyahNum = null;
  let currentDuaCat = "all";
  let userLocation = null;
  let userAddressText = "";
  let qiblaAngle = 240;
  let currentHeading = 0; // target raw heading (0..360)
  let renderedHeading = 0; // smoothed display heading (unwrapped or 0..360)
  let compassRafId = null;
  let compassListening = false;
  let compassManualOverride = false;
  let compassSource = "none"; // "none" | "ios" | "android-abs" | "relative" | "https-error" | "denied" | "needs-perm" | "unsupported"
  let compassAccuracy = null;
  let compassHasAbsolute = false;
  let compassFallbackTimer = null;
  let compassAbsHandler = null;
  let compassRelHandler = null;
  let compassWasAligned = false;
  let mosquesList = [...window.IYMON_MOSQUES];
  let taqvimYear = new Date().getFullYear();
  let taqvimMonth = new Date().getMonth() + 1;
  let customAzanUrl = null;
  let isAzanPlaying = false;
  let toastTimer = null;
  let audioCtx = null;

  /* ==================== STORAGE & INDEXEDDB ==================== */
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("iymon_state_v1");
      if (!raw) return JSON.parse(JSON.stringify(DEFAULT_STATE));
      const parsed = JSON.parse(raw);
      return {
        ...JSON.parse(JSON.stringify(DEFAULT_STATE)),
        ...parsed,
        qazo: { ...DEFAULT_STATE.qazo, ...(parsed.qazo || {}) },
        reminders: { ...DEFAULT_STATE.reminders, ...(parsed.reminders || {}) },
        tasbeh: { ...DEFAULT_STATE.tasbeh, ...(parsed.tasbeh || {}) }
      };
    } catch {
      return JSON.parse(JSON.stringify(DEFAULT_STATE));
    }
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  function loadSurahCache() {
    try { return JSON.parse(localStorage.getItem(SURAH_CACHE_KEY) || "{}"); } catch { return {}; }
  }

  function saveSurahCache(cache) {
    try { localStorage.setItem(SURAH_CACHE_KEY, JSON.stringify(cache)); } catch {}
  }

  function openAudioDB() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error("No IDB")); return; }
      const req = indexedDB.open(AUDIO_DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(AUDIO_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function saveCustomAzanBlob(blob) {
    const db = await openAudioDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(AUDIO_STORE, "readwrite");
      tx.objectStore(AUDIO_STORE).put(blob, "mansur_azan");
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  async function loadCustomAzanBlob() {
    try {
      const db = await openAudioDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(AUDIO_STORE, "readonly");
        const req = tx.objectStore(AUDIO_STORE).get("mansur_azan");
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  /* ==================== HELPERS ==================== */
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

  function playIphoneNoteChime() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
      const now = audioCtx.currentTime;

      // Crisp iOS "Note"-style bell/mallet chime (clean harmonic decay, no distortion)
      const hit = (freq, startOffset, vol, dur) => {
        const partials = [
          { mult: 1.0, gain: vol, decay: dur },
          { mult: 2.0, gain: vol * 0.28, decay: dur * 0.52 },
          { mult: 3.01, gain: vol * 0.1, decay: dur * 0.3 }
        ];
        partials.forEach(({ mult, gain: amp, decay }) => {
          const osc = audioCtx.createOscillator();
          const env = audioCtx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq * mult, now + startOffset);
          env.gain.setValueAtTime(0.0001, now + startOffset);
          env.gain.linearRampToValueAtTime(amp, now + startOffset + 0.008);
          env.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + decay);
          osc.connect(env);
          env.connect(audioCtx.destination);
          osc.start(now + startOffset);
          osc.stop(now + startOffset + decay + 0.02);
        });
      };

      // Signature gentle single-note bell + soft harmonic sparkle (like iPhone Note)
      hit(698.46, 0.0, 0.28, 0.72); // F5 fundamental
      hit(1046.5, 0.16, 0.11, 0.55); // C6 soft tail shimmer
    } catch {}
  }

  function vibrate(ms = 16) {
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch {}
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
    if (currentScreen === "qibla" && name !== "qibla") {
      stopCompassSensors();
      stopCompassAnimation();
    }
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    const target = document.getElementById(`screen-${name}`);
    if (target) {
      target.classList.add("active");
      currentScreen = name;
    }
    if (name === "quran") renderQuranList();
    if (name === "taqvim") loadAndRenderTaqvim(false);
    if (name === "reminders") renderReminders();
    if (name === "masjid") { renderMasjids(); if (!userLocation) locateNearestMasjids(true); }
    if (name === "qibla") {
      updateQiblaView();
      startCompassAnimation();
      initCompassOnOpen();
      if (!userLocation) silentlyGetGPS(() => updateQiblaView());
    }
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
    if (meta) meta.content = state.theme === "dark" ? "#061b35" : "#0b3c75";
    const toggle = document.getElementById("toggle-dark-mode");
    if (toggle) toggle.checked = state.theme === "dark";
    const lbl = document.getElementById("theme-state-label");
    if (lbl) lbl.textContent = state.theme === "dark" ? t("theme_dark") : t("theme_light");
  }

  function applyTranslations() {
    document.documentElement.lang = state.lang === "uz-cyrl" ? "uz-Cyrl" : state.lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    updateHomeHeader();
    populateCitySelect();
    applyTheme();
    updateBookmarksCountLabel();
    if (currentScreen === "quran") renderQuranList();
    if (currentScreen === "taqvim") loadAndRenderTaqvim(false);
    if (currentScreen === "reminders") renderReminders();
    if (currentScreen === "names") { renderNamesChips(); renderNames(); }
    if (currentScreen === "duas") { renderDuaCats(); renderDuas(); }
    if (currentScreen === "tasbeh") renderTasbeh();
    if (currentScreen === "qazo") renderQazo();
    if (currentScreen === "masjid") renderMasjids();
    if (currentScreen === "qibla") updateQiblaView();
    if (currentScreen === "bookmarks") renderBookmarks();
  }

  /* ==================== HOME HEADER + LIVE ISLOM.UZ SYNC + REMINDER CHECK ==================== */
  function syncCityPrayerTimes() {
    const city = getCity();
    if (!city.region) return;
    const now = new Date();
    window.IYMON_PRAYER.syncTodayFromIslomUz(city).then(() => updateHomeHeader()).catch(() => {});
    window.IYMON_PRAYER.syncMonthlyFromIslomUz(city, now.getFullYear(), now.getMonth() + 1, false).then(() => updateHomeHeader()).catch(() => {});
  }

  function updateHomeHeader() {
    const city = getCity();
    const now = new Date();
    const info = window.IYMON_PRAYER.getNextPrayerInfo(now, city);

    document.getElementById("next-prayer-name").textContent = t(`prayer_${info.nextKey}`);
    document.getElementById("next-prayer-time").textContent = info.nextPrayer.time;
    document.getElementById("next-prayer-countdown").textContent = info.countdown;
    document.getElementById("prayer-source-tag").textContent = info.source === "islom.uz" ? "islom.uz" : (city.name[state.lang] || city.name.uz);
    const cityBadge = document.getElementById("home-city-badge");
    if (cityBadge) cityBadge.textContent = city.name[state.lang] || city.name.uz;

    const ring = document.getElementById("prayer-ring-progress");
    ring.style.strokeDasharray = `${RING_CIRC}`;
    ring.style.strokeDashoffset = `${RING_CIRC * (1 - info.progress)}`;

    const angle = info.progress * 2 * Math.PI;
    const dot = document.getElementById("prayer-ring-dot");
    dot.setAttribute("cx", (80 + 68 * Math.cos(angle)).toFixed(2));
    dot.setAttribute("cy", (80 + 68 * Math.sin(angle)).toFixed(2));

    const todayKey = getTodayKey();
    const dayLog = state.prayerLog[todayKey] || {};
    document.getElementById("prayer-checklist").innerHTML = info.prayers.map((p) => {
      const status = dayLog[p.key] || null;
      const cls = [
        "p-check-row",
        p.key === info.nextKey ? "is-next" : "",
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
    checkPrayerReminders(now, info.prayers);
  }

  function togglePrayerStatus(prayerKey, newStatus) {
    const todayKey = getTodayKey();
    if (!state.prayerLog[todayKey]) state.prayerLog[todayKey] = {};
    const prev = state.prayerLog[todayKey][prayerKey] || null;
    const next = prev === newStatus ? null : newStatus;

    if (prev !== "missed" && next === "missed") {
      state.qazo[prayerKey] = (state.qazo[prayerKey] || 0) + 1;
      showToast(`${t("prayer_" + prayerKey)} ${t("missed_toast")}`);
      vibrate(22);
    } else if (prev === "missed" && next !== "missed") {
      state.qazo[prayerKey] = Math.max(0, (state.qazo[prayerKey] || 0) - 1);
      showToast(`${t("prayer_" + prayerKey)} — ${next === "prayed" ? t("prayed_toast") : t("unmarked_toast")}`);
    } else if (next === "prayed") {
      showToast(`${t("prayer_" + prayerKey)} ${t("prayed_toast")}`);
      vibrate(10);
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
    const data = window.IYMON_PRAYER.calculateTimes(new Date(), city);
    const rows = data.prayers.map((p) => `
      <div style="display:flex;justify-content:space-between;padding:10px 12px;border-bottom:1px solid var(--border);font-size:15px;">
        <strong>${t("prayer_" + p.key)}</strong>
        <span style="color:var(--accent-text);font-weight:700;font-variant-numeric:tabular-nums;">${p.time}</span>
      </div>
    `).join("");
    openModal(`
      <h2 class="modal-title">${escapeHtml(city.name[state.lang] || city.name.uz)}</h2>
      <p class="modal-sub">${data.source === "islom.uz" ? "islom.uz" : new Date().toLocaleDateString()}</p>
      <div style="background:var(--surface-alt);border-radius:10px;overflow:hidden;">${rows}</div>
    `);
  }

  /* ==================== TAQVIM (MONTHLY PRAYER CALENDAR) ==================== */
  async function loadAndRenderTaqvim(forceRefresh) {
    const city = getCity();
    document.getElementById("taqvim-city-sub").textContent = city.name[state.lang] || city.name.uz;
    const months = MONTH_NAMES[state.lang] || MONTH_NAMES.uz;
    document.getElementById("taqvim-month-label").textContent = `${months[taqvimMonth - 1]} ${taqvimYear}`;
    const tbody = document.getElementById("taqvim-tbody");
    const srcLbl = document.getElementById("taqvim-source-label");

    const now = new Date();
    const daysInMonth = new Date(taqvimYear, taqvimMonth, 0).getDate();
    let rows = [];
    let sourceLabel = city.region ? "islom.uz" : "Hanafiy";

    try {
      const apiRes = await window.IYMON_PRAYER.syncMonthlyFromIslomUz(city, taqvimYear, taqvimMonth, forceRefresh);
      if (apiRes && apiRes.rows && apiRes.rows.length) {
        rows = apiRes.rows;
        sourceLabel = "islom.uz";
      }
    } catch {
      sourceLabel = "Hanafiy (oflayn)";
    }

    if (!rows.length) {
      for (let d = 1; d <= daysInMonth; d++) {
        const dt = new Date(taqvimYear, taqvimMonth - 1, d);
        const calc = window.IYMON_PRAYER.calculateTimes(dt, city);
        rows.push({ day: d, ...calc });
      }
    }

    srcLbl.textContent = sourceLabel;
    tbody.innerHTML = rows.map((r) => {
      const dayNum = Number(r.day);
      const dt = new Date(taqvimYear, taqvimMonth - 1, dayNum);
      const isToday = dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth() && dt.getDate() === now.getDate();
      const isFriday = dt.getDay() === 5;
      const byKey = {};
      r.prayers.forEach((p) => { byKey[p.key] = p.time; });
      return `
        <tr class="${isToday ? "is-today" : isFriday ? "is-friday" : ""}">
          <td><strong>${dayNum}</strong></td>
          <td>${byKey.fajr}</td>
          <td>${r.sunrise || "—"}</td>
          <td>${byKey.dhuhr}</td>
          <td>${byKey.asr}</td>
          <td>${byKey.maghrib}</td>
          <td>${byKey.isha}</td>
        </tr>
      `;
    }).join("");
  }

  /* ==================== REMINDERS & MANSUR AZ-ZAHRONIY AZAN ==================== */
  function renderReminders() {
    const city = getCity();
    const today = window.IYMON_PRAYER.calculateTimes(new Date(), city);
    const listEl = document.getElementById("reminders-list");
    listEl.innerHTML = today.prayers.map((p) => {
      const mode = state.reminders[p.key] || "off";
      return `
        <div class="rem-card">
          <div class="rem-row-top">
            <strong>${t("prayer_" + p.key)}</strong>
            <span>${p.time}</span>
          </div>
          <div class="rem-mode-group">
            <button type="button" class="rem-mode-btn ${mode === "off" ? "active" : ""}" data-rem-key="${p.key}" data-rem-mode="off">${t("rem_off")}</button>
            <button type="button" class="rem-mode-btn ${mode === "silent" ? "active" : ""}" data-rem-key="${p.key}" data-rem-mode="silent">${t("rem_silent")}</button>
            <button type="button" class="rem-mode-btn ${mode === "note" ? "active" : ""}" data-rem-key="${p.key}" data-rem-mode="note">${t("rem_note")}</button>
            <button type="button" class="rem-mode-btn ${mode === "sound" ? "active" : ""}" data-rem-key="${p.key}" data-rem-mode="sound">${t("rem_sound")}</button>
          </div>
        </div>
      `;
    }).join("");

    const playBtn = document.getElementById("btn-play-azan");
    playBtn.textContent = isAzanPlaying ? t("azan_stop") : t("azan_play");
    if (state.hasCustomAzan) {
      document.getElementById("azan-status-text").textContent = t("azan_custom_saved");
    }
  }

  async function playAzanAudio() {
    const audio = document.getElementById("azan-audio");
    if (isAzanPlaying) {
      audio.pause();
      audio.currentTime = 0;
      isAzanPlaying = false;
      renderReminders();
      return;
    }

    if (!customAzanUrl) {
      const blob = await loadCustomAzanBlob();
      if (blob) customAzanUrl = URL.createObjectURL(blob);
    }

    const sources = customAzanUrl ? [customAzanUrl, ...DEFAULT_AZAN_URLS] : [...DEFAULT_AZAN_URLS];
    let idx = 0;
    const tryPlay = () => {
      if (idx >= sources.length) {
        isAzanPlaying = false;
        showToast(t("azan_desc"));
        renderReminders();
        return;
      }
      audio.src = sources[idx++];
      audio.play().then(() => {
        isAzanPlaying = true;
        renderReminders();
      }).catch(() => tryPlay());
    };
    audio.onended = () => { isAzanPlaying = false; renderReminders(); };
    audio.onerror = () => tryPlay();
    tryPlay();
  }

  function checkPrayerReminders(now, prayers) {
    const nowHM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const todayKey = getTodayKey();
    prayers.forEach((p) => {
      const mode = state.reminders[p.key] || "off";
      if (mode === "off") return;
      const trigKey = `${todayKey}_${p.key}`;
      if (p.time === nowHM && now.getSeconds() < 3 && !state.lastTriggered[trigKey]) {
        state.lastTriggered[trigKey] = true;
        saveState();
        const msg = `${t("prayer_" + p.key)} — ${p.time}`;
        showToast(msg);
        if (window.Notification && Notification.permission === "granted") {
          try { new Notification("IYMON", { body: msg, silent: mode === "silent", icon: "./assets/icon.svg" }); } catch {}
        }
        if (mode === "note") playIphoneNoteChime();
        if (mode === "sound") playAzanAudio();
      }
    });
  }

  /* ==================== QUR'ON (NO 65:1, PURE LATIN UZ, 1 2 3 BOOK DIGITS, TAP NUMBER TO BOOKMARK) ==================== */
  function getSurahDisplayName(s) {
    if (state.lang === "en") return s.en;
    if (state.lang === "ru") return s.ru;
    return localizeUz(s.name);
  }

  function formatAyahTranslation(text) {
    if (!text) return "";
    if (state.lang === "uz") return window.uzCyrlToLat(text);
    if (state.lang === "uz-cyrl") return window.uzLatToCyrl(text);
    return text;
  }

  function renderQuranList() {
    const query = normalizeText(document.getElementById("quran-search").value);
    const listEl = document.getElementById("quran-list");

    if (quranTab === "surahs") {
      const items = window.IYMON_SURAHS.filter((s) => {
        if (!query) return true;
        return normalizeText(`${s.n} ${s.name} ${s.en} ${s.ru} ${s.mean} ${s.ar}`).includes(query);
      });
      if (!items.length) {
        listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
        return;
      }
      listEl.innerHTML = items.map((s) => {
        const isBm = state.bookmarks.some((b) => b.type === "surah" && b.surah === s.n);
        return `
          <button class="surah-card" type="button" data-open-surah="${s.n}">
            <span class="surah-num-badge">${s.n}</span>
            <div class="surah-meta">
              <div class="surah-name">${escapeHtml(getSurahDisplayName(s))}${isBm ? " ★" : ""}</div>
              <div class="surah-sub">${s.type === "M" ? t("meccan") : t("medinan")} • ${s.ayahs} ${t("ayah_label")} • ${t("juz_label")} ${s.juz}</div>
            </div>
            <span class="surah-ar">${s.ar}</span>
          </button>
        `;
      }).join("");
    } else {
      const items = window.IYMON_JUZ.filter((j) => {
        if (!query) return true;
        return normalizeText(`${j.j} juz ${j.name}`).includes(query);
      });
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

    // Cached full surah (always normalize script to match current app language!)
    if (cache[cacheKey] && cache[cacheKey].length) {
      currentSurahAyahs = cache[cacheKey].map((a) => ({
        n: a.n,
        ar: a.ar,
        tr: formatAyahTranslation(a.tr)
      }));
      statusEl.classList.add("hidden");
      renderSurahReader();
      return;
    }

    // Embedded offline surahs
    const embedded = window.IYMON_OFFLINE_SURAHS[num];
    if (embedded) {
      currentSurahAyahs = embedded.map((a) => ({
        n: a.n,
        ar: a.ar,
        tr: state.lang === "en" ? a.en : state.lang === "ru" ? a.ru : formatAyahTranslation(a.uz)
      }));
      statusEl.classList.add("hidden");
      renderSurahReader();
      return;
    }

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
      const rawBuilt = arList.map((a, idx) => ({
        n: a.numberInSurah,
        ar: a.text,
        tr: trList[idx] ? trList[idx].text : ""
      }));
      cache[cacheKey] = rawBuilt;
      saveSurahCache(cache);
      currentSurahAyahs = rawBuilt.map((a) => ({
        n: a.n,
        ar: a.ar,
        tr: formatAyahTranslation(a.tr)
      }));
      statusEl.classList.add("hidden");
      renderSurahReader();
    } catch {
      currentSurahAyahs = [];
      statusEl.textContent = t("offline_notice");
      contentEl.innerHTML = `<div class="mushaf-page" style="text-align:center;"><div class="mushaf-header-frame"><h2>${meta.ar}</h2><p>${escapeHtml(getSurahDisplayName(meta))}</p></div><p class="empty-state">${escapeHtml(t("offline_notice"))}</p></div>`;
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
    const bismillahHtml = showBismillah ? `<div class="bismillah-banner">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : "";

    if (state.bookMode) {
      // Book mode with regular Uzbek digits 1 2 3 — tapping number bookmarks ayah!
      const spans = currentSurahAyahs.map((a) => {
        const bm = isAyahBookmarked(currentSurahNum, a.n);
        return `<span class="mushaf-ayah-span ${bm ? "bookmarked" : ""}">${a.ar}</span><button type="button" class="ayah-end-mark ${bm ? "bookmarked" : ""}" data-bm-ayah="${a.n}" aria-label="Oyat ${a.n}">${a.n}</button> `;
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
          ${showBismillah ? `<div class="bismillah-banner" style="font-size:24px;">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : ""}
          <div class="mushaf-flow">${spans}</div>
          ${trBlock}
        </div>
      `;
    } else {
      // List mode: clean ayah number ONLY (no "65:1"!), tapping number bookmarks ayah!
      const cards = currentSurahAyahs.map((a) => {
        const bm = isAyahBookmarked(currentSurahNum, a.n);
        const hl = highlightAyahNum === a.n ? "highlight" : "";
        return `
          <article class="ayah-card ${hl}" id="ayah-${a.n}">
            <div class="ayah-top">
              <button type="button" class="ayah-num ${bm ? "bookmarked" : ""}" data-bm-ayah="${a.n}" title="Xatcho'plarga saqlash">${a.n}${bm ? " ★" : ""}</button>
              <div class="ayah-actions">
                <button class="mini-icon-btn ${bm ? "active" : ""}" type="button" data-bm-ayah="${a.n}" aria-label="Xatcho'p">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
                </button>
                <button class="mini-icon-btn" type="button" data-copy-ayah="${a.n}" aria-label="Nusxa">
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
        const el = document.getElementById(`ayah-${highlightAyahNum}`);
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    } else {
      contentEl.scrollTop = 0;
    }
  }

  function isAyahBookmarked(surah, ayah) {
    return state.bookmarks.some((b) => b.type === "ayah" && b.surah === surah && b.ayah === ayah);
  }

  function updateSurahBookmarkBtn() {
    const btn = document.getElementById("btn-bookmark-surah");
    btn.classList.toggle("bookmarked", state.bookmarks.some((b) => b.type === "surah" && b.surah === currentSurahNum));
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
    saveState(); updateSurahBookmarkBtn(); updateBookmarksCountLabel();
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
        title: `${getSurahDisplayName(meta)}, ${ayahNum}-${t("ayah_label")}`,
        snippet: ayahObj ? ayahObj.tr : ""
      });
      showToast(t("ayah_bookmarked"));
    }
    saveState(); renderSurahReader(); updateBookmarksCountLabel();
  }

  /* ==================== MASJID: ACCURATE REAL GPS + REVERSE GEOCODING + OVERPASS MIRRORS ==================== */
  function silentlyGetGPS(cb) {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        if (cb) cb();
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }

  async function reverseGeocode(lat, lng) {
    try {
      const resp = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1`);
      if (!resp.ok) return "";
      const data = await resp.json();
      const a = data.address || {};
      const parts = [a.road || a.neighbourhood, a.suburb || a.city_district, a.city || a.town || a.county].filter(Boolean);
      return parts.join(", ") || data.display_name || "";
    } catch {
      return "";
    }
  }

  async function fetchOverpassMosques(lat, lng) {
    const q = `[out:json][timeout:12];(node["amenity"="place_of_worship"]["religion"="muslim"](around:7000,${lat},${lng});way["amenity"="place_of_worship"]["religion"="muslim"](around:7000,${lat},${lng}););out center 30;`;
    const mirrors = [
      "https://overpass-api.de/api/interpreter",
      "https://overpass.kumi.systems/api/interpreter"
    ];
    for (const url of mirrors) {
      try {
        const resp = await fetch(url, { method: "POST", body: q });
        if (!resp.ok) continue;
        const data = await resp.json();
        const found = (data.elements || []).map((el) => {
          const tags = el.tags || {};
          const mLat = el.lat ?? el.center?.lat;
          const mLng = el.lon ?? el.center?.lon;
          return {
            name: tags.name || tags["name:uz"] || tags["name:ru"] || "Masjid",
            city: tags["addr:city"] || "",
            addr: [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ") || `${mLat.toFixed(4)}, ${mLng.toFixed(4)}`,
            lat: mLat,
            lng: mLng
          };
        }).filter((x) => x.lat && x.lng);
        if (found.length) return found;
      } catch {}
    }
    return null;
  }

  function renderMasjids() {
    const query = normalizeText(document.getElementById("masjid-search").value);
    const coords = getActiveCoords();
    const city = getCity();
    const locTextEl = document.getElementById("masjid-loc-text");
    const gmapsBtn = document.getElementById("btn-open-gmaps-masjid");

    if (userLocation) {
      locTextEl.textContent = userAddressText || `${userLocation.lat.toFixed(5)}, ${userLocation.lng.toFixed(5)}`;
      gmapsBtn.href = `https://www.google.com/maps/search/masjid/@${userLocation.lat},${userLocation.lng},15z`;
    } else {
      locTextEl.textContent = `${city.name[state.lang] || city.name.uz} (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`;
      gmapsBtn.href = `https://www.google.com/maps/search/masjid/@${coords.lat},${coords.lng},13z`;
    }

    const enriched = mosquesList.map((m) => ({
      ...m,
      distKm: window.IYMON_PRAYER.haversineKm(coords.lat, coords.lng, m.lat, m.lng)
    })).sort((a, b) => a.distKm - b.distKm);

    const filtered = enriched.filter((m) => !query || normalizeText(`${m.name} ${m.city} ${m.addr}`).includes(query));
    const listEl = document.getElementById("masjid-content");
    if (!filtered.length) {
      listEl.innerHTML = `<div class="empty-state"><strong>${t("no_results")}</strong>${t("try_other_query")}</div>`;
      return;
    }

    listEl.innerHTML = filtered.slice(0, 40).map((m) => {
      const distStr = m.distKm < 1 ? `${Math.round(m.distKm * 1000)} ${t("m_away")}` : `${m.distKm.toFixed(1)} ${t("km_away")}`;
      const mapUrl = `https://www.openstreetmap.org/?mlat=${m.lat}&mlon=${m.lng}#map=16/${m.lat}/${m.lng}`;
      const dirUrl = `https://www.google.com/maps/dir/?api=1&destination=${m.lat},${m.lng}`;
      return `
        <div class="masjid-card">
          <div class="masjid-top">
            <div>
              <div class="masjid-name">${escapeHtml(localizeUz(m.name))}</div>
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

  function locateNearestMasjids(silent = false) {
    const sub = document.getElementById("masjid-subtitle");
    const locTextEl = document.getElementById("masjid-loc-text");
    sub.textContent = t("locating");
    locTextEl.textContent = t("locating");

    if (!navigator.geolocation) {
      sub.textContent = t("loc_denied");
      renderMasjids();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const [addr, live] = await Promise.all([
          reverseGeocode(userLocation.lat, userLocation.lng),
          fetchOverpassMosques(userLocation.lat, userLocation.lng)
        ]);
        if (addr) userAddressText = addr;
        if (live && live.length) mosquesList = live;
        sub.textContent = t("located_ok");
        if (!silent) showToast(t("located_ok"));
        renderMasjids();
      },
      () => {
        sub.textContent = t("loc_denied");
        renderMasjids();
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 0 }
    );
  }

  /* ==================== QIBLA COMPASS (iOS + ANDROID MAGNETIC SENSOR, SMOOTH RAF, CALIBRATION) ==================== */
  function normalizeAngle(deg) {
    return ((deg % 360) + 360) % 360;
  }

  function shortestAngleDelta(from, to) {
    return ((to - from + 540) % 360) - 180;
  }

  function getScreenOrientationAngle() {
    if (screen.orientation && typeof screen.orientation.angle === "number") {
      return screen.orientation.angle;
    }
    if (typeof window.orientation === "number") {
      return window.orientation;
    }
    return 0;
  }

  // Computes true magnetic heading (0 = North, 90 = East, 180 = South, 270 = West)
  // using tilt compensation and screen orientation from W3C DeviceOrientation angles.
  function computeTiltCompensatedHeading(alphaDeg, betaDeg, gammaDeg) {
    const D2R = Math.PI / 180;
    const screenAngle = getScreenOrientationAngle();
    if (typeof betaDeg !== "number" || typeof gammaDeg !== "number" || isNaN(betaDeg) || isNaN(gammaDeg)) {
      return normalizeAngle(360 - alphaDeg + screenAngle);
    }
    const alpha = alphaDeg * D2R;
    const beta = betaDeg * D2R;
    const gamma = gammaDeg * D2R;

    const cA = Math.cos(alpha), sA = Math.sin(alpha);
    const cB = Math.cos(beta), sB = Math.sin(beta);
    const cG = Math.cos(gamma), sG = Math.sin(gamma);

    let rX, rY;
    // When phone is held mostly flat (|beta| < 50°), project top edge (+Y).
    // When tilted upright (|beta| >= 50°), project back-camera direction (-Z).
    if (Math.abs(betaDeg) < 50) {
      rX = -sA * cB;
      rY = cA * cB;
    } else {
      rX = -cA * sG - sA * sB * cG;
      rY = -sA * sG + cA * sB * cG;
    }

    let heading = Math.atan2(rX, rY) * (180 / Math.PI);
    return normalizeAngle(heading + screenAngle);
  }

  function drawCompassTicks() {
    const g = document.getElementById("cmp-ticks");
    if (!g || g.children.length) return;
    let html = "";
    for (let i = 0; i < 72; i++) {
      const major = i % 9 === 0;
      html += `<line x1="150" y1="${major ? 22 : 26}" x2="150" y2="${major ? 34 : 31}" stroke="${major ? "var(--accent)" : "var(--border)"}" stroke-width="${major ? 2.2 : 1}" transform="rotate(${i * 5} 150 150)"/>`;
    }
    g.innerHTML = html;
  }

  function getEffectiveHeading() {
    return normalizeAngle(currentHeading + (Number(state.compassOffset) || 0));
  }

  function updateQiblaMetaUI() {
    const metaEl = document.getElementById("qibla-sensor-meta");
    const enableBtn = document.getElementById("btn-enable-compass");
    if (!metaEl) return;

    const offset = Number(state.compassOffset) || 0;
    const offsetStr = offset !== 0 ? ` • ${t("qibla_offset_badge").replace("{deg}", (offset > 0 ? "+" : "") + offset)}` : "";
    let text = "";
    let cls = "";

    if (compassSource === "https-error") {
      text = t("qibla_https_required");
      cls = "err";
    } else if (compassSource === "denied") {
      text = t("qibla_permission_denied");
      cls = "err";
    } else if (compassSource === "needs-perm") {
      text = t("qibla_permission_needed");
      cls = "warn";
    } else if (compassSource === "unsupported") {
      text = t("sensor_unsupported");
      cls = "warn";
    } else if (compassManualOverride) {
      text = t("qibla_manual_mode") + offsetStr;
      cls = "warn";
    } else if (compassSource === "ios") {
      if (compassAccuracy != null && (compassAccuracy < 0 || compassAccuracy > 25)) {
        text = t("qibla_calib_needed") + offsetStr;
        cls = "warn";
      } else {
        const acc = compassAccuracy != null && compassAccuracy > 0
          ? ` (${t("qibla_accuracy").replace("{deg}", Math.round(compassAccuracy))})`
          : "";
        text = `${t("qibla_sensor_ios")}${acc}${offsetStr}`;
        cls = "ok";
      }
    } else if (compassSource === "android-abs") {
      text = t("qibla_sensor_android") + offsetStr;
      cls = "ok";
    } else if (compassSource === "relative") {
      text = t("qibla_sensor_relative") + offsetStr;
      cls = "warn";
    } else if (compassListening) {
      text = t("qibla_waiting_sensor");
      cls = "";
    }

    if (text) {
      metaEl.textContent = text;
      metaEl.className = `qibla-sensor-meta ${cls}`.trim();
    } else {
      metaEl.className = "qibla-sensor-meta hidden";
    }

    if (enableBtn) {
      const isActiveLive = compassListening && !compassManualOverride &&
        (compassSource === "ios" || compassSource === "android-abs" || compassSource === "relative");
      enableBtn.textContent = isActiveLive ? t("qibla_sensor_restart") : t("enable_sensor");
    }
  }

  function updateQiblaAlignmentUI(headingToUse) {
    const stage = document.getElementById("compass-stage");
    const pill = document.getElementById("qibla-status-pill");
    const diff = shortestAngleDelta(headingToUse, qiblaAngle);
    const absDiff = Math.abs(diff);

    document.getElementById("qibla-heading-val").textContent = `${Math.round(headingToUse)}°`;
    const slider = document.getElementById("qibla-sim-slider");
    if (document.activeElement !== slider) {
      slider.value = Math.round(headingToUse);
    }

    if (absDiff <= 5) {
      pill.textContent = t("qibla_aligned");
      pill.classList.add("aligned");
      if (stage) stage.classList.add("is-aligned");
      if (!compassWasAligned) {
        compassWasAligned = true;
        vibrate(22);
      }
    } else {
      compassWasAligned = false;
      pill.classList.remove("aligned");
      if (stage) stage.classList.remove("is-aligned");
      if (compassManualOverride || compassSource === "ios" || compassSource === "android-abs" || compassSource === "relative") {
        const key = diff > 0 ? "qibla_turn_right" : "qibla_turn_left";
        pill.textContent = t(key).replace("{deg}", Math.round(absDiff));
      } else {
        pill.textContent = t("qibla_hint");
      }
    }
  }

  function applyCompassDOM(headingDeg) {
    const dial = document.getElementById("compass-dial");
    const needle = document.getElementById("qibla-needle");
    if (dial) dial.style.transform = `rotate(${(-headingDeg).toFixed(2)}deg)`;
    if (needle) needle.style.transform = `rotate(${qiblaAngle.toFixed(2)}deg)`;
  }

  function stepCompassAnimation() {
    if (currentScreen !== "qibla") {
      compassRafId = null;
      return;
    }
    const target = getEffectiveHeading();
    const delta = shortestAngleDelta(renderedHeading, target);
    if (Math.abs(delta) > 0.08) {
      // Smooth low-pass shortest-arc interpolation (no 359° <-> 0° flip!)
      renderedHeading = normalizeAngle(renderedHeading + delta * 0.2);
      applyCompassDOM(renderedHeading);
    }
    compassRafId = requestAnimationFrame(stepCompassAnimation);
  }

  function startCompassAnimation() {
    if (compassRafId != null) return;
    renderedHeading = getEffectiveHeading();
    applyCompassDOM(renderedHeading);
    compassRafId = requestAnimationFrame(stepCompassAnimation);
  }

  function stopCompassAnimation() {
    if (compassRafId != null) {
      cancelAnimationFrame(compassRafId);
      compassRafId = null;
    }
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
    const eff = getEffectiveHeading();
    applyCompassDOM(eff);
    updateQiblaAlignmentUI(eff);
    updateQiblaMetaUI();
  }

  function applyCompassRotation(heading, immediate = false) {
    currentHeading = normalizeAngle(heading);
    const eff = getEffectiveHeading();
    if (immediate) {
      renderedHeading = eff;
      applyCompassDOM(eff);
    }
    updateQiblaAlignmentUI(eff);
  }

  function wireCompassDrag() {
    const stage = document.getElementById("compass-stage");
    let dragging = false;
    let startAngle = 0;
    let startHeading = 0;

    const pointerAngle = (e) => {
      const rect = stage.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return Math.atan2(e.clientY - cy, e.clientX - cx) * (180 / Math.PI);
    };

    stage.addEventListener("pointerdown", (e) => {
      dragging = true;
      compassManualOverride = true;
      startAngle = pointerAngle(e);
      startHeading = currentHeading;
      stage.setPointerCapture(e.pointerId);
      updateQiblaMetaUI();
    });
    stage.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const delta = pointerAngle(e) - startAngle;
      applyCompassRotation(startHeading - delta, true);
    });
    stage.addEventListener("pointerup", () => { dragging = false; });
    stage.addEventListener("pointercancel", () => { dragging = false; });
  }

  function stopCompassSensors() {
    if (compassFallbackTimer) {
      clearTimeout(compassFallbackTimer);
      compassFallbackTimer = null;
    }
    if (compassAbsHandler) {
      window.removeEventListener("deviceorientationabsolute", compassAbsHandler, true);
      compassAbsHandler = null;
    }
    if (compassRelHandler) {
      window.removeEventListener("deviceorientation", compassRelHandler, true);
      compassRelHandler = null;
    }
    compassListening = false;
  }

  function attachCompassListeners(fromUserGesture) {
    stopCompassSensors();
    compassManualOverride = false;
    compassHasAbsolute = false;
    compassListening = true;

    const onAbsolute = (e) => {
      if (compassManualOverride) return;
      if (typeof e.alpha === "number" && !isNaN(e.alpha)) {
        compassHasAbsolute = true;
        compassSource = "android-abs";
        compassAccuracy = null;
        const h = computeTiltCompensatedHeading(e.alpha, e.beta, e.gamma);
        applyCompassRotation(h, false);
        updateQiblaMetaUI();
      }
    };

    const onRelativeOrIos = (e) => {
      if (compassManualOverride) return;
      // 1. iPhone / iPad Safari true magnetic heading
      if (typeof e.webkitCompassHeading === "number" && !isNaN(e.webkitCompassHeading)) {
        compassHasAbsolute = true;
        compassSource = "ios";
        compassAccuracy = typeof e.webkitCompassAccuracy === "number" ? e.webkitCompassAccuracy : null;
        applyCompassRotation(e.webkitCompassHeading, false);
        updateQiblaMetaUI();
        return;
      }
      // 2. Ignore relative event if true absolute magnetic event is already streaming
      if (compassHasAbsolute) return;

      if (typeof e.alpha === "number" && !isNaN(e.alpha)) {
        if (e.absolute === true) {
          compassHasAbsolute = true;
          compassSource = "android-abs";
        } else {
          compassSource = "relative";
        }
        const h = computeTiltCompensatedHeading(e.alpha, e.beta, e.gamma);
        applyCompassRotation(h, false);
        updateQiblaMetaUI();
      }
    };

    compassAbsHandler = onAbsolute;
    compassRelHandler = onRelativeOrIos;

    if ("ondeviceorientationabsolute" in window) {
      window.addEventListener("deviceorientationabsolute", compassAbsHandler, true);
    }
    window.addEventListener("deviceorientation", compassRelHandler, true);
    updateQiblaMetaUI();

    compassFallbackTimer = setTimeout(() => {
      if (currentScreen !== "qibla") return;
      if (compassSource === "none" || !compassListening) {
        compassSource = "unsupported";
        updateQiblaMetaUI();
        if (fromUserGesture) showToast(t("sensor_unsupported"));
      } else if (fromUserGesture && (compassSource === "ios" || compassSource === "android-abs")) {
        showToast(t("sensor_active"));
      }
    }, 1800);
  }

  function isSecureForSensors() {
    if (typeof window.isSecureContext === "boolean") return window.isSecureContext;
    const h = window.location.hostname;
    return window.location.protocol === "https:" || h === "localhost" || h === "127.0.0.1";
  }

  function initCompassOnOpen() {
    if (!isSecureForSensors()) {
      compassSource = "https-error";
      updateQiblaMetaUI();
      return;
    }
    if (typeof window.DeviceOrientationEvent === "undefined") {
      compassSource = "unsupported";
      updateQiblaMetaUI();
      return;
    }
    // iOS 13+ requires an explicit user gesture to request permission
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      if (compassSource === "ios") {
        attachCompassListeners(false);
      } else {
        compassSource = "needs-perm";
        updateQiblaMetaUI();
      }
      return;
    }
    // Android / non-iOS: start automatically when entering Qibla screen
    attachCompassListeners(false);
  }

  function enableCompassSensor() {
    if (!isSecureForSensors()) {
      compassSource = "https-error";
      updateQiblaMetaUI();
      showToast(t("qibla_https_required"));
      return;
    }
    if (typeof window.DeviceOrientationEvent === "undefined") {
      compassSource = "unsupported";
      updateQiblaMetaUI();
      showToast(t("sensor_unsupported"));
      return;
    }
    compassManualOverride = false;
    if (typeof DeviceOrientationEvent.requestPermission === "function") {
      DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === "granted") {
            attachCompassListeners(true);
          } else {
            compassSource = "denied";
            updateQiblaMetaUI();
            showToast(t("qibla_permission_denied"));
          }
        })
        .catch(() => {
          compassSource = "denied";
          updateQiblaMetaUI();
          showToast(t("qibla_permission_denied"));
        });
    } else {
      attachCompassListeners(true);
    }
  }

  function openCalibrateModal() {
    const curOff = Number(state.compassOffset) || 0;
    const accLine = compassAccuracy != null && compassAccuracy > 0
      ? `<p class="modal-sub" style="margin-bottom:8px;">${escapeHtml(t("qibla_accuracy").replace("{deg}", Math.round(compassAccuracy)))}</p>`
      : "";
    openModal(`
      <h2 class="modal-title">${t("qibla_calibrate")}</h2>
      <p class="modal-sub">${t("qibla_calib_title")}</p>
      ${accLine}
      <div class="calib-figure8-wrap" aria-hidden="true">
        <svg viewBox="0 0 180 92" class="calib-figure8-svg">
          <path id="calib-inf-path" class="calib-path-bg" d="M 90 46 C 65 10, 18 10, 18 46 C 18 82, 65 82, 90 46 C 115 10, 162 10, 162 46 C 162 82, 115 82, 90 46 Z" />
          <circle r="7" class="calib-path-dot">
            <animateMotion dur="2.6s" repeatCount="indefinite" path="M 90 46 C 65 10, 18 10, 18 46 C 18 82, 65 82, 90 46 C 115 10, 162 10, 162 46 C 162 82, 115 82, 90 46 Z" />
          </circle>
        </svg>
      </div>
      <div class="modal-text" style="margin-bottom:14px;">${t("qibla_calib_desc")}</div>
      <label for="calib-offset-slider" style="display:block;font-size:12.5px;font-weight:600;color:var(--text-muted);">${t("qibla_calib_offset")}</label>
      <div class="calib-offset-row">
        <input id="calib-offset-slider" type="range" min="-180" max="180" value="${curOff}" />
        <strong id="calib-offset-val">${curOff > 0 ? "+" : ""}${curOff}°</strong>
      </div>
      <div style="display:flex;gap:8px;">
        <button id="btn-calib-reset" class="outline-btn" type="button">${t("qibla_calib_reset")}</button>
        <button id="btn-calib-done" class="primary-action-btn compact" style="flex:1;" type="button">${t("qibla_calib_done")}</button>
      </div>
    `);

    const slider = document.getElementById("calib-offset-slider");
    const valEl = document.getElementById("calib-offset-val");
    const applyOff = (v) => {
      state.compassOffset = v;
      valEl.textContent = `${v > 0 ? "+" : ""}${v}°`;
      saveState();
      const eff = getEffectiveHeading();
      applyCompassDOM(eff);
      updateQiblaAlignmentUI(eff);
      updateQiblaMetaUI();
    };
    slider.addEventListener("input", (e) => applyOff(Number(e.target.value)));
    document.getElementById("btn-calib-reset").addEventListener("click", () => {
      slider.value = 0;
      applyOff(0);
    });
    document.getElementById("btn-calib-done").addEventListener("click", () => {
      closeModal();
      if (!compassManualOverride && isSecureForSensors() && typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission !== "function") {
        attachCompassListeners(false);
      }
    });
  }

  /* ==================== ALLOH (ALLOH #1 + 99 NAMES, SMART SEARCH) ==================== */
  const SEARCH_STOPWORDS = new Set([
    "menga", "men", "meni", "uchun", "kerak", "ber", "beruvchi", "bormi", "qaysi", "ismi", "bilan", "va", "ham", "yoq", "juda",
    "мне", "нужно", "нужен", "нужна", "хочу", "дай", "имя", "для", "и", "что",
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
    document.getElementById("names-chips").innerHTML = chips.map((c) =>
      `<button class="chip" type="button" data-name-chip="${escapeHtml(c)}">${escapeHtml(localizeUz(c))}</button>`
    ).join("");
  }

  function scoreName(item, tokens, fullQuery) {
    const kw = normalizeText(item.kw);
    const main = normalizeText(`${item.tr} ${item.uz} ${item.en} ${item.ru} ${item.desc}`);
    let score = 0;
    if (fullQuery && main.includes(fullQuery)) score += 12;
    if (fullQuery && kw.includes(fullQuery)) score += 10;
    for (const tok of tokens) {
      if (tok.length < 2) continue;
      for (const w of kw.split(" ")) {
        if (w === tok) score += 10;
        else if (w.startsWith(tok) || (tok.startsWith(w) && w.length >= 3)) score += 7;
        else if (tok.length >= 4 && w.includes(tok)) score += 5;
      }
      if (main.includes(tok)) score += 4;
    }
    return score;
  }

  function renderNames() {
    const norm = normalizeText(document.getElementById("names-search").value.trim());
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
        ${item.n > 0 ? `<span class="name-idx">${item.n}</span>` : ""}
        <div class="name-ar">${item.ar}</div>
        <div class="name-translit">${escapeHtml(localizeUz(item.tr))}</div>
        <div class="name-meaning">${escapeHtml(getNameMeaning(item))}</div>
      </button>
    `).join("");
  }

  function openNameModal(n) {
    const item = window.IYMON_NAMES_99.find((x) => x.n === n);
    if (!item) return;
    const kwList = item.kw.split(" ").slice(0, 7);
    openModal(`
      <div class="modal-ar">${item.ar}</div>
      <h2 class="modal-title">${item.n > 0 ? item.n + ". " : ""}${escapeHtml(localizeUz(item.tr))}</h2>
      <p class="modal-sub">${escapeHtml(getNameMeaning(item))}</p>
      <div class="modal-text">${escapeHtml(localizeUz(item.desc))}</div>
      <div class="modal-keywords">${kwList.map((k) => `<span class="modal-kw">${escapeHtml(localizeUz(k))}</span>`).join("")}</div>
    `);
  }

  /* ==================== 100 DUAS ==================== */
  function renderDuaCats() {
    document.getElementById("duas-categories").innerHTML = window.IYMON_DUA_CATS.map((c) => {
      const label = state.lang === "en" ? c.en : state.lang === "ru" ? c.ru : localizeUz(c.uz);
      return `<button class="chip ${currentDuaCat === c.id ? "active" : ""}" type="button" data-dua-cat="${c.id}">${escapeHtml(label)}</button>`;
    }).join("");
  }

  function renderDuas() {
    const query = normalizeText(document.getElementById("duas-search").value);
    const filtered = window.IYMON_DUAS_100.filter((d) => {
      if (currentDuaCat !== "all" && d.cat !== currentDuaCat) return false;
      if (!query) return true;
      return normalizeText(`${d.n} ${d.t} ${d.tr} ${d.uz} ${d.cat} ${d.src}`).includes(query);
    });
    const listEl = document.getElementById("duas-list");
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
              <button class="mini-icon-btn" type="button" data-copy-dua="${d.n}" aria-label="Nusxa">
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
      state.bookmarks.unshift({ id, type: "dua", dua: num, title: localizeUz(dua.t), snippet: localizeUz(dua.uz) });
      showToast(t("dua_bookmarked"));
    }
    saveState(); renderDuas(); updateBookmarksCountLabel();
  }

  /* ==================== TASBEH ==================== */
  function renderTasbeh() {
    const tb = state.tasbeh;
    const preset = TASBEH_PRESETS[tb.presetIdx] || TASBEH_PRESETS[0];
    document.getElementById("tasbeh-presets").innerHTML = TASBEH_PRESETS.map((p, i) =>
      `<button class="chip ${i === tb.presetIdx ? "active" : ""}" type="button" data-tasbeh-preset="${i}">${escapeHtml(localizeUz(p.name))}</button>`
    ).join("");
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
    document.querySelectorAll(".target-pills .pill-btn").forEach((b) => b.classList.toggle("active", Number(b.dataset.target) === tb.target));
    document.getElementById("btn-tasbeh-sound").style.opacity = tb.sound ? "1" : "0.45";
  }

  function incrementTasbeh() {
    const tb = state.tasbeh;
    tb.count += 1; tb.total += 1;
    if (tb.target > 0 && tb.count >= tb.target) { tb.count = 0; tb.rounds += 1; vibrate(40); }
    else vibrate(12);
    playClickSound(); saveState(); renderTasbeh();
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
          <button class="step-btn minus" type="button" data-qazo-key="${k}" data-qazo-delta="-1">−</button>
          <span class="qazo-count">${state.qazo[k] || 0}</span>
          <button class="step-btn plus" type="button" data-qazo-key="${k}" data-qazo-delta="1">+</button>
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
    document.querySelectorAll(".lang-btn").forEach((b) => b.classList.toggle("active", b.dataset.lang === state.lang));
    populateCitySelect(); applyTheme(); updateBookmarksCountLabel();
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
          <button class="bm-del" type="button" data-bm-del="${escapeHtml(b.id)}">×</button>
        </div>
      `;
    }).join("");
  }

  function handleShareApp() {
    const url = window.location.href.split("#")[0];
    const text = t("share_message");
    if (navigator.share) { navigator.share({ title: "IYMON", text, url }).catch(() => {}); return; }
    const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    openModal(`
      <h2 class="modal-title">${t("set_share_title")}</h2>
      <p class="modal-sub">${t("set_share_desc")}</p>
      <div class="modal-text" style="word-break:break-all;margin-bottom:12px;">${escapeHtml(url)}</div>
      <div style="display:flex;flex-direction:column;gap:8px;">
        <button id="modal-copy-share" class="primary-action-btn" type="button">${t("copy_link")}</button>
        <a class="outline-btn" style="padding:10px;" href="${tgUrl}" target="_blank" rel="noopener">${t("share_via_telegram")}</a>
      </div>
    `);
    document.getElementById("modal-copy-share").addEventListener("click", () => copyText(`${text}\n${url}`, t("share_copied")));
  }

  function copyText(text, toastMsg = t("copied_toast")) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => showToast(toastMsg)).catch(() => fallbackCopy(text, toastMsg));
    } else fallbackCopy(text, toastMsg);
  }

  function fallbackCopy(text, toastMsg) {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch {}
    ta.remove(); showToast(toastMsg);
  }

  function openModal(html) {
    document.getElementById("modal-body").innerHTML = html;
    document.getElementById("modal-overlay").classList.remove("hidden");
  }
  function closeModal() { document.getElementById("modal-overlay").classList.add("hidden"); }

  /* ==================== WIRE EVENTS ==================== */
  function bindEvents() {
    document.querySelectorAll("[data-open]").forEach((btn) => btn.addEventListener("click", () => openScreen(btn.dataset.open)));
    document.querySelectorAll("[data-back]").forEach((btn) => btn.addEventListener("click", () => openScreen("home")));

    document.getElementById("btn-open-settings").addEventListener("click", () => openScreen("settings"));
    document.getElementById("btn-open-reminders-top").addEventListener("click", () => { prevScreenForReminders = "home"; openScreen("reminders"); });
    document.getElementById("btn-open-reminders-set").addEventListener("click", () => { prevScreenForReminders = "settings"; openScreen("reminders"); });
    document.getElementById("btn-reminders-back").addEventListener("click", () => openScreen(prevScreenForReminders));

    document.getElementById("prayer-ring-trigger").addEventListener("click", showPrayerTimesModal);
    document.getElementById("prayer-checklist").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-prayer-act]");
      if (btn) togglePrayerStatus(btn.dataset.prayerKey, btn.dataset.prayerAct);
    });

    // Taqvim month controls
    document.getElementById("btn-taqvim-prev").addEventListener("click", () => {
      taqvimMonth -= 1; if (taqvimMonth < 1) { taqvimMonth = 12; taqvimYear -= 1; }
      loadAndRenderTaqvim(false);
    });
    document.getElementById("btn-taqvim-next").addEventListener("click", () => {
      taqvimMonth += 1; if (taqvimMonth > 12) { taqvimMonth = 1; taqvimYear += 1; }
      loadAndRenderTaqvim(false);
    });
    document.getElementById("btn-taqvim-refresh").addEventListener("click", () => { loadAndRenderTaqvim(true); showToast("islom.uz"); });

    // Reminders & Azan controls
    document.getElementById("reminders-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-rem-key]");
      if (!btn) return;
      state.reminders[btn.dataset.remKey] = btn.dataset.remMode;
      if (btn.dataset.remMode === "note") playIphoneNoteChime();
      saveState(); renderReminders();
    });
    document.getElementById("btn-test-note").addEventListener("click", playIphoneNoteChime);
    document.getElementById("btn-play-azan").addEventListener("click", playAzanAudio);
    document.getElementById("input-azan-file").addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        await saveCustomAzanBlob(file);
        if (customAzanUrl) URL.revokeObjectURL(customAzanUrl);
        customAzanUrl = URL.createObjectURL(file);
        state.hasCustomAzan = true;
        saveState();
        showToast(t("azan_custom_saved"));
        renderReminders();
      } catch {}
    });
    document.getElementById("btn-request-notif").addEventListener("click", () => {
      if (!window.Notification) { showToast(t("rem_notif_denied")); return; }
      Notification.requestPermission().then((res) => showToast(res === "granted" ? t("rem_notif_ok") : t("rem_notif_denied")));
    });

    // Search clear buttons
    document.querySelectorAll("[data-clear]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById(btn.dataset.clear);
        input.value = ""; btn.classList.add("hidden"); input.dispatchEvent(new Event("input")); input.focus();
      });
    });
    const wireSearchClear = (id, fn) => {
      const input = document.getElementById(id);
      const clearBtn = document.querySelector(`[data-clear="${id}"]`);
      input.addEventListener("input", () => { clearBtn.classList.toggle("hidden", !input.value); fn(); });
    };
    wireSearchClear("quran-search", renderQuranList);
    wireSearchClear("masjid-search", renderMasjids);
    wireSearchClear("names-search", renderNames);
    wireSearchClear("duas-search", renderDuas);

    // Quran
    document.querySelectorAll("[data-quran-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        document.querySelectorAll("[data-quran-tab]").forEach((x) => x.classList.remove("active"));
        tab.classList.add("active"); quranTab = tab.dataset.quranTab; renderQuranList();
      });
    });
    document.getElementById("quran-list").addEventListener("click", (e) => {
      const card = e.target.closest("[data-open-surah]");
      if (card) openSurah(Number(card.dataset.openSurah), card.dataset.openAyah ? Number(card.dataset.openAyah) : null);
    });
    document.getElementById("btn-quran-bookmarks").addEventListener("click", () => { prevScreenForBookmarks = "quran"; openScreen("bookmarks"); });
    document.getElementById("btn-reader-back").addEventListener("click", () => openScreen("quran"));
    document.getElementById("btn-bookmark-surah").addEventListener("click", toggleSurahBookmark);
    document.getElementById("btn-ar-dec").addEventListener("click", () => { state.arSize = Math.max(18, state.arSize - 2); saveState(); applyReaderFontVars(); });
    document.getElementById("btn-ar-inc").addEventListener("click", () => { state.arSize = Math.min(48, state.arSize + 2); saveState(); applyReaderFontVars(); });
    document.getElementById("btn-tr-dec").addEventListener("click", () => { state.trSize = Math.max(11, state.trSize - 1); saveState(); applyReaderFontVars(); });
    document.getElementById("btn-tr-inc").addEventListener("click", () => { state.trSize = Math.min(26, state.trSize + 1); saveState(); applyReaderFontVars(); });
    document.getElementById("btn-book-mode").addEventListener("click", () => { state.bookMode = !state.bookMode; saveState(); applyReaderFontVars(); renderSurahReader(); });
    document.getElementById("btn-toggle-trans").addEventListener("click", () => { state.showTranslation = !state.showTranslation; saveState(); applyReaderFontVars(); renderSurahReader(); });
    document.getElementById("btn-prev-surah").addEventListener("click", () => { if (currentSurahNum > 1) openSurah(currentSurahNum - 1); });
    document.getElementById("btn-next-surah").addEventListener("click", () => { if (currentSurahNum < 114) openSurah(currentSurahNum + 1); });
    document.getElementById("reader-content").addEventListener("click", (e) => {
      const bm = e.target.closest("[data-bm-ayah]");
      if (bm) { toggleAyahBookmark(Number(bm.dataset.bmAyah)); return; }
      const cp = e.target.closest("[data-copy-ayah]");
      if (cp) {
        const a = currentSurahAyahs.find((x) => x.n === Number(cp.dataset.copyAyah));
        if (a) copyText(`${a.ar}\n${a.tr}`);
      }
    });

    // Masjid
    document.getElementById("btn-find-nearest").addEventListener("click", () => locateNearestMasjids(false));
    document.getElementById("btn-locate-masjid").addEventListener("click", () => locateNearestMasjids(false));

    // Qibla
    document.getElementById("btn-enable-compass").addEventListener("click", enableCompassSensor);
    document.getElementById("btn-calibrate-qibla").addEventListener("click", openCalibrateModal);
    document.getElementById("btn-qibla-gps").addEventListener("click", () => {
      if (!navigator.geolocation) { showToast(t("loc_denied")); return; }
      navigator.geolocation.getCurrentPosition((pos) => {
        userLocation = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        updateQiblaView(); showToast(t("located_ok"));
      }, () => showToast(t("loc_denied")), { enableHighAccuracy: true, timeout: 9000 });
    });
    document.getElementById("qibla-sim-slider").addEventListener("input", (e) => {
      compassManualOverride = true;
      const desiredEff = Number(e.target.value);
      applyCompassRotation(desiredEff - (Number(state.compassOffset) || 0), true);
      updateQiblaMetaUI();
    });
    wireCompassDrag();
    document.addEventListener("visibilitychange", () => {
      if (currentScreen !== "qibla") return;
      if (document.hidden) {
        stopCompassSensors();
        stopCompassAnimation();
      } else {
        startCompassAnimation();
        if (!compassManualOverride) initCompassOnOpen();
      }
    });

    // Names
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
      if (card) openNameModal(Number(card.dataset.openName));
    });

    // Duas
    document.getElementById("duas-categories").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-dua-cat]");
      if (!chip) return;
      currentDuaCat = chip.dataset.duaCat; renderDuaCats(); renderDuas();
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
      state.tasbeh.presetIdx = Number(btn.dataset.tasbehPreset); state.tasbeh.count = 0;
      saveState(); renderTasbeh();
    });
    document.querySelectorAll(".target-pills .pill-btn").forEach((btn) => {
      btn.addEventListener("click", () => { state.tasbeh.target = Number(btn.dataset.target); saveState(); renderTasbeh(); });
    });
    document.getElementById("btn-tasbeh-sound").addEventListener("click", () => { state.tasbeh.sound = !state.tasbeh.sound; saveState(); renderTasbeh(); });
    document.getElementById("btn-tasbeh-reset").addEventListener("click", () => {
      if (!confirm(t("tasbeh_reset_confirm"))) return;
      state.tasbeh.count = 0; state.tasbeh.rounds = 0; saveState(); renderTasbeh();
    });

    // Qazo
    document.getElementById("qazo-list").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-qazo-key]");
      if (!btn) return;
      state.qazo[btn.dataset.qazoKey] = Math.max(0, (state.qazo[btn.dataset.qazoKey] || 0) + Number(btn.dataset.qazoDelta));
      vibrate(10); saveState(); renderQazo();
    });
    document.getElementById("btn-qazo-plus-day").addEventListener("click", () => { QAZO_KEYS.forEach((k) => { state.qazo[k] = (state.qazo[k] || 0) + 1; }); saveState(); renderQazo(); });
    document.getElementById("btn-qazo-minus-day").addEventListener("click", () => { QAZO_KEYS.forEach((k) => { state.qazo[k] = Math.max(0, (state.qazo[k] || 0) - 1); }); saveState(); renderQazo(); });
    document.getElementById("btn-qazo-calc-add").addEventListener("click", () => {
      const val = parseInt(document.getElementById("qazo-calc-days").value, 10);
      if (!val || val < 1) return;
      QAZO_KEYS.forEach((k) => { state.qazo[k] = (state.qazo[k] || 0) + val; });
      document.getElementById("qazo-calc-days").value = ""; saveState(); renderQazo();
    });
    document.getElementById("btn-qazo-reset").addEventListener("click", () => {
      if (!confirm(t("qazo_reset_confirm"))) return;
      QAZO_KEYS.forEach((k) => { state.qazo[k] = 0; }); saveState(); renderQazo();
    });

    // Settings
    document.getElementById("lang-grid").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-lang]");
      if (!btn) return;
      state.lang = btn.dataset.lang; saveState(); applyTranslations(); renderSettings();
    });
    document.getElementById("toggle-dark-mode").addEventListener("change", (e) => { state.theme = e.target.checked ? "dark" : "light"; saveState(); applyTheme(); });
    document.getElementById("row-theme-toggle").addEventListener("click", () => { state.theme = state.theme === "dark" ? "light" : "dark"; saveState(); applyTheme(); });
    document.getElementById("btn-share-app").addEventListener("click", handleShareApp);
    document.getElementById("btn-open-bookmarks").addEventListener("click", () => { prevScreenForBookmarks = "settings"; openScreen("bookmarks"); });
    document.getElementById("btn-bookmarks-back").addEventListener("click", () => openScreen(prevScreenForBookmarks));
    document.getElementById("select-city").addEventListener("change", (e) => {
      state.cityId = e.target.value; saveState(); syncCityPrayerTimes(); updateHomeHeader(); updateQiblaView();
    });

    // Bookmarks
    document.getElementById("bookmarks-list").addEventListener("click", (e) => {
      const del = e.target.closest("[data-bm-del]");
      if (del) { state.bookmarks = state.bookmarks.filter((b) => b.id !== del.dataset.bmDel); saveState(); renderBookmarks(); updateBookmarksCountLabel(); return; }
      const openBtn = e.target.closest("[data-bm-open]");
      if (openBtn) {
        const bm = state.bookmarks.find((b) => b.id === openBtn.dataset.bmOpen);
        if (!bm) return;
        if (bm.type === "surah") openSurah(bm.surah);
        else if (bm.type === "ayah") openSurah(bm.surah, bm.ayah);
        else if (bm.type === "dua") { currentDuaCat = "all"; document.getElementById("duas-search").value = String(bm.dua); openScreen("duas"); }
      }
    });

    // Modal
    document.getElementById("modal-close").addEventListener("click", closeModal);
    document.getElementById("modal-overlay").addEventListener("click", (e) => { if (e.target.id === "modal-overlay") closeModal(); });
  }

  function init() {
    renderNamesChips();
    renderDuaCats();
    populateCitySelect();
    applyTranslations();
    bindEvents();
    updateHomeHeader();
    syncCityPrayerTimes();
    setInterval(updateHomeHeader, 1000);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("./sw.js?v=5").then((reg) => {
        if (reg && reg.update) reg.update();
      }).catch(() => {});
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
