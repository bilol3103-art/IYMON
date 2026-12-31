/* Accurate islom.uz live sync (islomapi.uz) + Hanafi solar fallback + Qibla math */
window.IYMON_CITIES = [
  { id: "tashkent", region: "Toshkent", name: { uz: "Toshkent", "uz-cyrl": "Тошкент", en: "Tashkent", ru: "Ташкент" }, lat: 41.2995, lng: 69.2401, tz: 5 },
  { id: "samarkand", region: "Samarqand", name: { uz: "Samarqand", "uz-cyrl": "Самарқанд", en: "Samarkand", ru: "Самарканд" }, lat: 39.6542, lng: 66.9597, tz: 5 },
  { id: "bukhara", region: "Buxoro", name: { uz: "Buxoro", "uz-cyrl": "Бухоро", en: "Bukhara", ru: "Бухара" }, lat: 39.7747, lng: 64.4286, tz: 5 },
  { id: "andijan", region: "Andijon", name: { uz: "Andijon", "uz-cyrl": "Андижон", en: "Andijan", ru: "Андижан" }, lat: 40.7821, lng: 72.3442, tz: 5 },
  { id: "namangan", region: "Namangan", name: { uz: "Namangan", "uz-cyrl": "Наманган", en: "Namangan", ru: "Наманган" }, lat: 41.0011, lng: 71.6726, tz: 5 },
  { id: "fergana", region: "Farg'ona", name: { uz: "Farg'ona", "uz-cyrl": "Фарғона", en: "Fergana", ru: "Фергана" }, lat: 40.3864, lng: 71.7864, tz: 5 },
  { id: "karshi", region: "Qarshi", name: { uz: "Qarshi", "uz-cyrl": "Қарши", en: "Karshi", ru: "Карши" }, lat: 38.8606, lng: 65.7891, tz: 5 },
  { id: "termez", region: "Termiz", name: { uz: "Termiz", "uz-cyrl": "Термиз", en: "Termez", ru: "Термез" }, lat: 37.2242, lng: 67.2783, tz: 5 },
  { id: "urgench", region: "Urganch", name: { uz: "Urganch", "uz-cyrl": "Урганч", en: "Urgench", ru: "Ургенч" }, lat: 41.5500, lng: 60.6333, tz: 5 },
  { id: "nukus", region: "Nukus", name: { uz: "Nukus", "uz-cyrl": "Нукус", en: "Nukus", ru: "Нукус" }, lat: 42.4619, lng: 59.6166, tz: 5 },
  { id: "jizzakh", region: "Jizzax", name: { uz: "Jizzax", "uz-cyrl": "Жиззах", en: "Jizzakh", ru: "Джизак" }, lat: 40.1158, lng: 67.8422, tz: 5 },
  { id: "navoiy", region: "Navoiy", name: { uz: "Navoiy", "uz-cyrl": "Навоий", en: "Navoiy", ru: "Навои" }, lat: 40.0844, lng: 65.3792, tz: 5 },
  { id: "makkah", region: null, name: { uz: "Makka", "uz-cyrl": "Макка", en: "Makkah", ru: "Мекка" }, lat: 21.4225, lng: 39.8262, tz: 3 },
  { id: "istanbul", region: null, name: { uz: "Istanbul", "uz-cyrl": "Истанбул", en: "Istanbul", ru: "Стамбул" }, lat: 41.0082, lng: 28.9784, tz: 3 },
  { id: "moscow", region: null, name: { uz: "Moskva", "uz-cyrl": "Москва", en: "Moscow", ru: "Москва" }, lat: 55.7558, lng: 37.6173, tz: 3 }
];

window.IYMON_PRAYER = (function () {
  const D2R = Math.PI / 180;
  const R2D = 180 / Math.PI;
  const KAABA = { lat: 21.422487, lng: 39.826206 };
  const CACHE_KEY = "iymon_islomuz_cache_v1";

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; }
  }
  function saveCache(c) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch {}
  }

  function parseHM(str) {
    if (!str || !str.includes(":")) return 0;
    const [h, m] = str.split(":").map((x) => parseInt(x, 10));
    return (h % 24) * 60 + (m || 0);
  }

  function julianDate(year, month, day) {
    if (month <= 2) { year -= 1; month += 12; }
    const A = Math.floor(year / 100);
    const B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (year + 4716)) + Math.floor(30.6001 * (month + 1)) + day + B - 1524.5;
  }

  function sunPosition(jd) {
    const D = jd - 2451545.0;
    const g = (357.529 + 0.98560028 * D) % 360;
    const q = (280.459 + 0.98564736 * D) % 360;
    const L = (q + 1.915 * Math.sin(g * D2R) + 0.020 * Math.sin(2 * g * D2R)) % 360;
    const e = 23.439 - 0.00000036 * D;
    const RA = Math.atan2(Math.cos(e * D2R) * Math.sin(L * D2R), Math.cos(L * D2R)) * R2D;
    const decl = Math.asin(Math.sin(e * D2R) * Math.sin(L * D2R)) * R2D;
    let eqt = (q / 15) - (RA / 15);
    if (eqt > 12) eqt -= 24;
    if (eqt < -12) eqt += 24;
    return { decl, eqt };
  }

  function hourAngle(lat, decl, angle) {
    const cosH = (Math.sin(angle * D2R) - Math.sin(lat * D2R) * Math.sin(decl * D2R)) /
      (Math.cos(lat * D2R) * Math.cos(decl * D2R));
    if (cosH > 1) return 0;
    if (cosH < -1) return 180;
    return Math.acos(cosH) * R2D;
  }

  function fixHour(h) {
    h = h - 24 * Math.floor(h / 24);
    return h < 0 ? h + 24 : h;
  }

  function calculateSolar(date, lat, lng, tz) {
    const jd = julianDate(date.getFullYear(), date.getMonth() + 1, date.getDate()) - lng / (15 * 24);
    const { decl, eqt } = sunPosition(jd + 0.5);
    const midday = fixHour(12 + tz - lng / 15 - eqt);

    // Tuned Hanafi angles matching Uzbekistan / islom.uz convention closely
    const fajr = fixHour(midday - hourAngle(lat, decl, -17.3) / 15);
    const sunrise = fixHour(midday - hourAngle(lat, decl, -0.833) / 15);
    const dhuhr = fixHour(midday + 3 / 60);
    const asrAlt = Math.atan(1 / (2 + Math.tan(Math.abs(lat - decl) * D2R))) * R2D;
    const asr = fixHour(midday + hourAngle(lat, decl, asrAlt) / 15);
    const maghrib = fixHour(midday + hourAngle(lat, decl, -0.833) / 15 + 2 / 60);
    const isha = fixHour(midday + hourAngle(lat, decl, -14.8) / 15);

    const toMins = (h) => Math.round(h * 60) % 1440;
    const fmt = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
    return {
      source: "calc",
      sunrise: fmt(toMins(sunrise)),
      prayers: [
        { key: "fajr", mins: toMins(fajr), time: fmt(toMins(fajr)) },
        { key: "dhuhr", mins: toMins(dhuhr), time: fmt(toMins(dhuhr)) },
        { key: "asr", mins: toMins(asr), time: fmt(toMins(asr)) },
        { key: "maghrib", mins: toMins(maghrib), time: fmt(toMins(maghrib)) },
        { key: "isha", mins: toMins(isha), time: fmt(toMins(isha)) }
      ]
    };
  }

  function convertApiRow(row) {
    const t = row.times || row;
    const fajr = t.tong_saharlik;
    const sunrise = t.quyosh;
    const dhuhr = t.peshin;
    const asr = t.asr;
    const maghrib = t.shom_iftor;
    const isha = t.hufton;
    return {
      source: "islom.uz",
      day: row.day,
      weekday: row.weekday,
      sunrise,
      prayers: [
        { key: "fajr", mins: parseHM(fajr), time: fajr },
        { key: "dhuhr", mins: parseHM(dhuhr), time: dhuhr },
        { key: "asr", mins: parseHM(asr), time: asr },
        { key: "maghrib", mins: parseHM(maghrib), time: maghrib },
        { key: "isha", mins: parseHM(isha), time: isha }
      ]
    };
  }

  function getCachedDay(city, date) {
    if (!city.region) return null;
    const cache = loadCache();
    const mKey = `${city.region}_${date.getFullYear()}_${date.getMonth() + 1}`;
    const mRows = cache[mKey];
    if (Array.isArray(mRows)) {
      const found = mRows.find((r) => Number(r.day) === date.getDate());
      if (found) return convertApiRow(found);
    }
    const dKey = `day_${city.region}_${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    if (cache[dKey]) return convertApiRow(cache[dKey]);
    return null;
  }

  function calculateTimes(date, cityOrLat, lng, tz) {
    if (typeof cityOrLat === "object" && cityOrLat !== null) {
      const cached = getCachedDay(cityOrLat, date);
      if (cached) return cached;
      return calculateSolar(date, cityOrLat.lat, cityOrLat.lng, cityOrLat.tz);
    }
    return calculateSolar(date, cityOrLat, lng, tz);
  }

  async function syncMonthlyFromIslomUz(city, year, month1Based, force = false) {
    if (!city.region) return null;
    const mKey = `${city.region}_${year}_${month1Based}`;
    const cache = loadCache();
    if (!force && Array.isArray(cache[mKey]) && cache[mKey].length >= 28) {
      return { rows: cache[mKey].map(convertApiRow), source: "islom.uz" };
    }
    const resp = await fetch(`https://islomapi.uz/api/monthly?region=${encodeURIComponent(city.region)}&month=${month1Based}`);
    if (!resp.ok) throw new Error("API");
    const data = await resp.json();
    if (Array.isArray(data) && data.length) {
      cache[mKey] = data;
      saveCache(cache);
      return { rows: data.map(convertApiRow), source: "islom.uz" };
    }
    throw new Error("Empty");
  }

  async function syncTodayFromIslomUz(city) {
    if (!city.region) return null;
    const now = new Date();
    const dKey = `day_${city.region}_${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    const resp = await fetch(`https://islomapi.uz/api/present/day?region=${encodeURIComponent(city.region)}`);
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data && data.times) {
      const cache = loadCache();
      cache[dKey] = data;
      saveCache(cache);
      return convertApiRow(data);
    }
    return null;
  }

  function getNextPrayerInfo(now, city) {
    const today = calculateTimes(now, city);
    const nowSec = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();

    let nextIdx = today.prayers.findIndex((p) => p.mins * 60 > nowSec);
    let prevSec = 0;
    let nextSec = 0;
    let nextPrayer = null;

    if (nextIdx === -1) {
      const tomorrow = new Date(now);
      tomorrow.setDate(now.getDate() + 1);
      const tmr = calculateTimes(tomorrow, city);
      nextPrayer = tmr.prayers[0];
      prevSec = today.prayers[4].mins * 60;
      nextSec = 86400 + nextPrayer.mins * 60;
    } else {
      nextPrayer = today.prayers[nextIdx];
      if (nextIdx === 0) {
        const yest = new Date(now);
        yest.setDate(now.getDate() - 1);
        prevSec = calculateTimes(yest, city).prayers[4].mins * 60 - 86400;
      } else {
        prevSec = today.prayers[nextIdx - 1].mins * 60;
      }
      nextSec = nextPrayer.mins * 60;
    }

    const totalInterval = Math.max(60, nextSec - prevSec);
    const remainingSec = Math.max(0, nextSec - nowSec);
    const progress = Math.min(1, Math.max(0, (nowSec - prevSec) / totalInterval));
    const hh = String(Math.floor(remainingSec / 3600)).padStart(2, "0");
    const mm = String(Math.floor((remainingSec % 3600) / 60)).padStart(2, "0");
    const ss = String(remainingSec % 60).padStart(2, "0");

    return {
      source: today.source,
      sunrise: today.sunrise,
      prayers: today.prayers,
      nextPrayer,
      nextKey: nextPrayer.key,
      countdown: `- ${hh}:${mm}:${ss}`,
      progress
    };
  }

  function qiblaBearing(lat, lng) {
    const phi1 = lat * D2R;
    const phi2 = KAABA.lat * D2R;
    const dLng = (KAABA.lng - lng) * D2R;
    const y = Math.sin(dLng);
    const x = Math.cos(phi1) * Math.tan(phi2) - Math.sin(phi1) * Math.cos(dLng);
    return (Math.atan2(y, x) * R2D + 360) % 360;
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * D2R;
    const dLng = (lng2 - lng1) * D2R;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * D2R) * Math.cos(lat2 * D2R) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function distanceToKaaba(lat, lng) {
    return haversineKm(lat, lng, KAABA.lat, KAABA.lng);
  }

  return {
    calculateTimes,
    getNextPrayerInfo,
    syncMonthlyFromIslomUz,
    syncTodayFromIslomUz,
    qiblaBearing,
    haversineKm,
    distanceToKaaba,
    KAABA
  };
})();
