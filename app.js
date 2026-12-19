/* =========================================================
   STEMPELUHR & WOCHENÜBERSICHT — ANWENDUNGSLOGIK (VERSION 2.2.3)
   ========================================================= */
document.addEventListener("DOMContentLoaded", () => {
    const mods = window.StempeluhrModules || {};
    const timeEngine = mods.timeEngine || null;
    const platformBridge = mods.platformBridge || null;
    const SCRIBBLE_ICONS = mods.SCRIBBLE_ICONS || [];
    const makeScribbleSvg = mods.makeScribbleSvg || ((iconObj) => (iconObj && iconObj.inner ? `<svg viewBox="0 0 36 36">${iconObj.inner}</svg>` : ""));
    const getHolidayName = mods.getHolidayName || (() => null);
    const getPhrasePool = mods.getPhrasePool || (() => []);
    const formatPhraseText = mods.formatPhraseText || ((rawPhrase, rawName) => String(rawPhrase || "").replace(/\[Name\]/g, (rawName || "").trim() || "Amici"));
    const getRotatedPhrase = mods.getRotatedPhrase || null;

    const on = (id, ev, fn, opts) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener(ev, fn, opts);
        return el;
    };

    const storageGet = (k, fallback = null) => {
        try {
            const v = localStorage.getItem(k);
            return v === null ? fallback : v;
        } catch (e) {
            return fallback;
        }
    };

    let storageQuotaWarned = false;
    const storageSet = (k, v) => {
        try {
            localStorage.setItem(k, v);
            return true;
        } catch (e) {
            if (!storageQuotaWarned) {
                storageQuotaWarned = true;
                alert("Speicher voll: Daten konnten lokal nicht gespeichert werden. Bitte JSON-Backup sichern und alte Einträge prüfen.");
            }
            return false;
        }
    };

    const storageRemove = (k) => {
        try { localStorage.removeItem(k); } catch (e) {}
    };

    if (navigator.storage && typeof navigator.storage.persist === "function") {
        navigator.storage.persist().catch(() => {});
    }

    const format2 = (val) => String(val).padStart(2, '0');
    const getTodayStr = () => {
        const now = new Date();
        return `${now.getFullYear()}-${format2(now.getMonth() + 1)}-${format2(now.getDate())}`;
    };

    let lastVibrateAt = 0;
    function safeVibrate(pattern) {
        if (!("vibrate" in navigator)) return;
        const now = Date.now();
        if (now - lastVibrateAt < 45) return;
        lastVibrateAt = now;
        try {
            navigator.vibrate(pattern);
        } catch (e) {}
    }

    const PAUSE_30_THRESHOLD_SECS = timeEngine ? timeEngine.PAUSE_30_THRESHOLD_SECS : (6 * 3600 + 30 * 60);
    const PAUSE_45_THRESHOLD_SECS = timeEngine ? timeEngine.PAUSE_45_THRESHOLD_SECS : (9 * 3600 + 45 * 60);
    const MAX_10H_THRESHOLD_SECS = timeEngine ? timeEngine.MAX_10H_THRESHOLD_SECS : (10 * 3600 + 45 * 60);
    const VALID_DAY_STATUSES = new Set(["work", "vacation", "sick", "holiday", "free"]);
    const escapeHtml = (str) => String(str ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[ch]));

    let glzStaticCache = null;
    function invalidateGlzCache() { glzStaticCache = null; }

    function triggerSubtleFeedback(el, strength = "light") {
        safeVibrate(strength === "medium" ? 11 : 4);
    }

    let keyboardMode = storageGet("keyboardMode") === "system" ? "system" : "app";

    // Tastatur-Modul initialisieren (ausgelagert in keypad.js)
    const keypad = typeof mods.initKeypad === "function"
        ? mods.initKeypad({ initialMode: keyboardMode, onFeedback: triggerSubtleFeedback })
        : {
            open: () => {},
            close: () => {},
            register: () => {},
            setMode: () => {},
            applyModeToInputs: () => {},
            parseHhMmString: () => null,
            finalizeHhMmDigits: () => null
        };

    const closeCustomKeypad = () => keypad.close();
    const parseHhMmString = (str) => keypad.parseHhMmString(str);
    const finalizeHhMmDigits = (digits) => keypad.finalizeHhMmDigits(digits);
    const registerKeypadInput = (el, opts, beforeOpen = null) => keypad.register(el, opts, beforeOpen);
    const applyKeyboardModeToInputs = () => keypad.applyModeToInputs();

    const versionLabelEl = document.getElementById("app-version-label");
    if (versionLabelEl) versionLabelEl.textContent = `Version ${typeof APP_VERSION !== "undefined" ? APP_VERSION : "2.2.3"}`;

    const liveTimeEl = document.getElementById("live-clock-time");
    const liveDayEl = document.getElementById("live-clock-day");
    const liveClockBox = document.getElementById("live-clock-box");
    const bgHourWatermark = document.getElementById("bg-hour-watermark");
    const edgeBgLayer = document.getElementById("edge-bg-layer");
    const metaThemeColor = document.getElementById("meta-theme-color");
    const weekdaysFull = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

    async function forceAppReload() {
        if (navigator.onLine === false) {
            alert("Offline: Update nicht möglich. Die lokale Version bleibt erhalten.");
            return false;
        }
        try {
            const probe = await fetch(`./manifest.json?ping=${Date.now()}`, { cache: "no-store" });
            if (!probe || !probe.ok) throw new Error("unreachable");
        } catch (err) {
            alert("Keine Serververbindung: Update abgebrochen. Die lokale Version bleibt erhalten.");
            return false;
        }

        try {
            if ('serviceWorker' in navigator) {
                const regs = await navigator.serviceWorker.getRegistrations();
                for (const reg of regs) await reg.update();
            }
        } catch (err) {}
        const cleanUrl = window.location.href.split(/[?#]/)[0];
        window.location.replace(cleanUrl);
        return true;
    }

    if (liveClockBox) {
        let longPressTimer = null;
        const startHold = () => {
            clearTimeout(longPressTimer);
            longPressTimer = setTimeout(() => {
                forceAppReload();
            }, 3000);
        };
        const cancelHold = () => clearTimeout(longPressTimer);
        liveClockBox.addEventListener("pointerdown", startHold);
        liveClockBox.addEventListener("pointerup", cancelHold);
        liveClockBox.addEventListener("pointerleave", cancelHold);
        liveClockBox.addEventListener("pointercancel", cancelHold);
    }

    function getCalendarWeekInfo(date) {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const isoYear = d.getUTCFullYear();
        const yearStart = new Date(Date.UTC(isoYear, 0, 1));
        const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
        return { week, year: isoYear };
    }
    const getCalendarWeek = (date) => getCalendarWeekInfo(date).week;

    let contrastProbeCanvas = null;
    let contrastProbeCtx = null;

    function getAccessibleOnColor(cssColorStr) {
        if (!cssColorStr) return "#ffffff";
        try {
            if (!contrastProbeCanvas) {
                contrastProbeCanvas = document.createElement("canvas");
                contrastProbeCanvas.width = 1;
                contrastProbeCanvas.height = 1;
                contrastProbeCtx = contrastProbeCanvas.getContext("2d", { willReadFrequently: true });
            }
            if (!contrastProbeCtx) return "#ffffff";
            contrastProbeCtx.clearRect(0, 0, 1, 1);
            contrastProbeCtx.fillStyle = "#000000";
            contrastProbeCtx.fillStyle = cssColorStr;
            contrastProbeCtx.fillRect(0, 0, 1, 1);
            const data = contrastProbeCtx.getImageData(0, 0, 1, 1).data;
            const toLin = (v) => {
                const c = v / 255;
                return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            };
            const L = 0.2126 * toLin(data[0]) + 0.7152 * toLin(data[1]) + 0.0722 * toLin(data[2]);
            const contrastWhite = 1.05 / (L + 0.05);
            const contrastDark = (L + 0.05) / (0.0086 + 0.05);
            return contrastDark > contrastWhite ? "#111827" : "#ffffff";
        } catch (e) {
            return "#ffffff";
        }
    }

    function syncAccentContrastTokens() {
        const root = document.documentElement;
        const cs = getComputedStyle(root);
        const pairs = [
            ["--primary-light", "--on-primary-light"],
            ["--primary-color", "--on-primary"],
            ["--primary-dark", "--on-primary-dark"],
            ["--secondary-light", "--on-secondary-light"],
            ["--secondary-color", "--on-secondary"],
            ["--secondary-dark", "--on-secondary-dark"]
        ];
        pairs.forEach(([bgVar, onVar]) => {
            const val = cs.getPropertyValue(bgVar).trim();
            if (val) root.style.setProperty(onVar, getAccessibleOnColor(val));
        });
    }

    const systemColorSchemeMq = (typeof window.matchMedia === "function")
        ? window.matchMedia("(prefers-color-scheme: dark)")
        : null;

    function getEffectiveThemeMode() {
        const mode = typeof appThemeMode !== "undefined" ? appThemeMode : "system";
        if (mode === "dark") return "dark";
        if (mode === "light") return "light";
        return (systemColorSchemeMq && systemColorSchemeMq.matches) ? "dark" : "light";
    }

    function applyThemeColors(hue, lightness) {
        const root = document.documentElement;
        const isDark = getEffectiveThemeMode() === "dark";
        const darkPct = Math.min(100, Math.max(0, typeof appDarkLevel !== "undefined" ? appDarkLevel : 12));
        root.setAttribute("data-theme", isDark ? "dark" : "light");
        root.style.setProperty('--hue', hue);
        root.style.setProperty('--lightness', lightness + '%');

        if (isDark) {
            // 0% = reines OLED-Tiefschwarz (L=0%), 100% = angenehmes Gräulich/Slate (L=28%)
            const bgL = Math.round((darkPct / 100) * 28);
            const chroma = darkPct <= 4 ? 0 : (0.008 + (darkPct / 100) * 0.010);
            const cardL = Math.min(35, bgL + (bgL === 0 ? 7 : 5));
            const surfL = Math.min(38, bgL + (bgL === 0 ? 10 : 8));
            const subL = Math.min(41, bgL + (bgL === 0 ? 13 : 11));
            const borderL = Math.min(50, bgL + 19);

            const bgOklch = `oklch(${bgL}% ${chroma.toFixed(3)} ${hue}deg)`;
            const cardOklch = `oklch(${cardL}% ${(chroma * 1.15).toFixed(3)} ${hue}deg)`;
            const surfOklch = `oklch(${surfL}% ${(chroma * 1.15).toFixed(3)} ${hue}deg)`;
            const subOklch = `oklch(${subL}% ${(chroma * 1.15).toFixed(3)} ${hue}deg)`;
            const borderOklch = `oklch(${borderL}% ${Math.max(0.010, chroma * 1.35).toFixed(3)} ${hue}deg)`;

            root.style.setProperty('--text-color', '#e8eef5');
            root.style.setProperty('--bg-color', bgOklch);
            root.style.setProperty('--card-bg', cardOklch);
            root.style.setProperty('--subcard-bg', subOklch);
            root.style.setProperty('--surface-bg', bgOklch);
            root.style.setProperty('--surface-card', surfOklch);
            root.style.setProperty('--surface-subcard', subOklch);
            root.style.setProperty('--border-color', borderOklch);

            root.style.setProperty('--primary-light', `oklch(72% 0.18 ${((hue - 8) + 360) % 360}deg)`);
            root.style.setProperty('--primary-color', `oklch(62% 0.20 ${hue}deg)`);
            root.style.setProperty('--primary-dark', `oklch(48% 0.19 ${(hue + 8) % 360}deg)`);
            root.style.setProperty('--primary-hover', `oklch(55% 0.20 ${hue}deg)`);
            root.style.setProperty('--secondary-light', `oklch(72% 0.18 ${(hue + 232) % 360}deg)`);
            root.style.setProperty('--secondary-color', `oklch(62% 0.20 ${(hue + 240) % 360}deg)`);
            root.style.setProperty('--secondary-dark', `oklch(48% 0.19 ${(hue + 248) % 360}deg)`);
            root.style.setProperty('--secondary-hover', `oklch(55% 0.20 ${(hue + 240) % 360}deg)`);

            const bgHex = typeof window.hslToHex === "function" ? window.hslToHex(hue, darkPct <= 4 ? 0 : 14, Math.round((darkPct / 100) * 24)) : "#0c1118";
            if (metaThemeColor) metaThemeColor.setAttribute("content", bgHex);
            root.style.backgroundColor = bgOklch;
            if (edgeBgLayer) edgeBgLayer.style.backgroundColor = bgOklch;
            syncAccentContrastTokens();
            return;
        }

        // Hell-Modus (Ozean / Soft Utility Basis + Farbkreis)
        const bgDeg = ((hue + 120) % 360 + 360) % 360;
        const txtDeg = ((hue - 125) % 360 + 360) % 360;
        const bgOklch = `oklch(96% 0.025 ${bgDeg}deg)`;
        const cardOklch = `oklch(92% 0.028 ${bgDeg}deg)`;
        const subOklch = `oklch(97% 0.020 ${bgDeg}deg)`;
        root.style.setProperty('--text-color', `oklch(32% 0.08 ${txtDeg}deg)`);
        root.style.setProperty('--bg-color', bgOklch);
        root.style.setProperty('--card-bg', cardOklch);
        root.style.setProperty('--subcard-bg', subOklch);
        root.style.setProperty('--surface-bg', bgOklch);
        root.style.setProperty('--surface-card', '#ffffff');
        root.style.setProperty('--surface-subcard', subOklch);
        root.style.setProperty('--border-color', `oklch(85% 0.028 ${hue}deg)`);
        root.style.setProperty('--primary-light', `oklch(${Math.min(85, lightness + 19)}% 0.21 ${((hue - 8) + 360) % 360}deg)`);
        root.style.setProperty('--primary-color', `oklch(${Math.min(78, lightness + 12)}% 0.23 ${hue}deg)`);
        root.style.setProperty('--primary-dark', `oklch(${Math.max(22, lightness + 3)}% 0.23 ${(hue + 8) % 360}deg)`);
        root.style.setProperty('--primary-hover', `oklch(${Math.max(25, lightness + 6)}% 0.24 ${hue}deg)`);
        root.style.setProperty('--secondary-light', `oklch(${Math.min(85, lightness + 19)}% 0.21 ${(hue + 232) % 360}deg)`);
        root.style.setProperty('--secondary-color', `oklch(${Math.min(78, lightness + 12)}% 0.23 ${(hue + 240) % 360}deg)`);
        root.style.setProperty('--secondary-dark', `oklch(${Math.max(22, lightness + 3)}% 0.23 ${(hue + 248) % 360}deg)`);
        root.style.setProperty('--secondary-hover', `oklch(${Math.max(25, lightness + 6)}% 0.24 ${(hue + 240) % 360}deg)`);

        const bgHex = typeof window.hslToHex === "function" ? window.hslToHex(hue + 120, 42, 95) : "#eef4f7";
        if (metaThemeColor) metaThemeColor.setAttribute("content", bgHex);
        root.style.backgroundColor = bgOklch;
        if (edgeBgLayer) edgeBgLayer.style.backgroundColor = bgOklch;
        syncAccentContrastTokens();
    }

    function applyAsymIntensity(val) {
        const clamped = Math.min(100, Math.max(0, parseInt(val, 10) || 0));
        document.documentElement.style.setProperty('--asym-intensity', (clamped / 100).toFixed(3));
        return clamped;
    }

    async function showAppNotification(title, body, tag) {
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        const iconFile = storageGet("appIconTheme") === "rose" ? "./favicon_rose_192.png" : "./favicon_192.png";
        const options = { body, icon: iconFile, badge: iconFile, tag, renotify: true };
        try {
            if ("serviceWorker" in navigator) {
                const reg = await Promise.race([
                    navigator.serviceWorker.ready,
                    new Promise((resolve) => setTimeout(() => resolve(null), 1500))
                ]);
                if (reg && reg.showNotification) {
                    await reg.showNotification(title, options);
                    return;
                }
            }
        } catch (e) {}
        try { new Notification(title, options); } catch (e) {}
    }

    function getDayData(dateStr) {
        try { return JSON.parse(storageGet("day_" + dateStr)) || null; }
        catch (e) { return null; }
    }
    const saveDayData = (dateStr, data, reason = "day_saved") => {
        invalidateGlzCache();
        if (data && typeof data === "object") {
            data.updatedAt = Date.now();
            if (Array.isArray(data.sessions)) {
                data.sessions.forEach((blk) => {
                    if (blk && !blk.id) {
                        blk.id = platformBridge ? platformBridge.generateSessionId() : `s_${Date.now().toString(36)}`;
                    }
                });
            }
        }
        storageSet("day_" + dateStr, JSON.stringify(data));
        if (platformBridge) {
            const schedule = (dateStr === getTodayStr() && typeof computePauseBoundaryTimes === "function")
                ? computePauseBoundaryTimes()
                : null;
            platformBridge.notifyDayStateChanged(reason, { dateStr, dayData: data, schedule });
        }
    };

    function hasWeekendBooking(saved) {
        if (!saved) return false;
        const hasTimes = (saved.startH !== '' && saved.startH !== undefined)
            || (saved.endH !== '' && saved.endH !== undefined)
            || (Array.isArray(saved.sessions) && saved.sessions.length > 0);
        const hasSmoke = typeof saved.smokeCount === 'number' && saved.smokeCount > 0;
        const hasFinal = !!saved.dayFinalized;
        const hasNonFreeStatus = saved.status && saved.status !== 'free' && saved.status !== 'work';
        return hasTimes || hasSmoke || hasFinal || hasNonFreeStatus;
    }

    /* =========================================================
       BACKUP-FUNKTIONEN
       ========================================================= */
    const backupStatusPill = document.getElementById("backup-status-pill");
    const backupFileInput = document.getElementById("backup-file-input");

    function updateBackupStatusBadge() {
        if (!backupStatusPill) return;
        const lastIso = storageGet("lastBackupDate");
        backupStatusPill.classList.remove("is-due");

        if (!lastIso) {
            backupStatusPill.textContent = "Noch kein Backup";
            backupStatusPill.classList.add("is-due");
            return;
        }
        const lastMs = Date.parse(lastIso);
        if (isNaN(lastMs)) { backupStatusPill.textContent = "Gesichert"; return; }
        const diffDays = Math.floor((Date.now() - lastMs) / 86400000);
        if (diffDays <= 0) backupStatusPill.textContent = "Heute gesichert";
        else if (diffDays === 1) backupStatusPill.textContent = "Vor 1 Tag";
        else if (diffDays >= 30) {
            backupStatusPill.textContent = `Vor ${diffDays} Tagen!`;
            backupStatusPill.classList.add("is-due");
        } else backupStatusPill.textContent = `Vor ${diffDays} Tagen`;
    }

    function exportBackupJson() {
        const payload = {
            app: "Stempeluhr",
            version: typeof APP_VERSION !== "undefined" ? APP_VERSION : "2.0.9",
            exportedAt: new Date().toISOString(),
            storage: {}
        };
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key) payload.storage[key] = localStorage.getItem(key);
            }
        } catch (e) {}
        const todayStr = getTodayStr();
        const safeName = (storageGet("userName") || "").trim().replace(/[^a-zA-Z0-9äöüÄÖÜß_-]/g, "_");
        const fileName = safeName ? `Stempeluhr_Backup_${todayStr}_${safeName}.json` : `Stempeluhr_Backup_${todayStr}.json`;

        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1500);

        storageSet("lastBackupDate", new Date().toISOString());
        updateBackupStatusBadge();
    }

    on("btn-export-backup", "click", exportBackupJson);
    on("btn-import-backup", "click", () => {
        if (!backupFileInput) return;
        backupFileInput.value = "";
        backupFileInput.click();
    });

    if (backupFileInput) {
        backupFileInput.addEventListener("change", (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                try {
                    const parsed = JSON.parse(ev.target.result);
                    if (!parsed || parsed.app !== "Stempeluhr" || typeof parsed.storage !== "object" || !parsed.storage || Array.isArray(parsed.storage)) {
                        alert("Ungültiges Backup.");
                        return;
                    }
                    const keys = Object.keys(parsed.storage).filter(k => typeof parsed.storage[k] === "string");
                    const dayCount = keys.filter(k => /^day_\d{4}-\d{2}-\d{2}$/.test(k)).length;
                    const parsedDate = parsed.exportedAt ? new Date(parsed.exportedAt) : null;
                    const exportInfo = (parsedDate && !isNaN(parsedDate.getTime())) ? parsedDate.toLocaleDateString("de-DE") : "unbekannt";
                    if (!confirm(`Backup vom ${exportInfo} (${dayCount} Tage) laden?`)) return;

                    const snapshot = {};
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (k) snapshot[k] = localStorage.getItem(k);
                    }
                    try {
                        localStorage.clear();
                        keys.forEach((k) => {
                            let val = parsed.storage[k];
                            if (/^day_\d{4}-\d{2}-\d{2}$/.test(k)) {
                                try {
                                    const dObj = JSON.parse(val);
                                    if (!dObj || typeof dObj !== "object" || Array.isArray(dObj)) return;
                                    if (!VALID_DAY_STATUSES.has(dObj.status)) dObj.status = "work";
                                    val = JSON.stringify(dObj);
                                } catch (e) { return; }
                            }
                            localStorage.setItem(k, val);
                        });
                    } catch (writeErr) {
                        try { localStorage.clear(); } catch (e) {}
                        Object.keys(snapshot).forEach((k) => {
                            try { localStorage.setItem(k, snapshot[k]); } catch (e) {}
                        });
                        throw writeErr;
                    }
                    window.location.reload();
                } catch (err) { alert("Fehler beim Laden."); }
            };
            reader.readAsText(file);
        });
    }

    let userName = storageGet("userName") || "";
    let phrasesEnabled = storageGet("phrasesEnabled") !== "false";
    let phraseGreetingSelected = storageGet("phraseGreetingSelected") || "";
    let phraseFarewellSelected = storageGet("phraseFarewellSelected") || "";
    let phraseGreetingCustom = storageGet("phraseGreetingCustom") || "";
    let phraseFarewellCustom = storageGet("phraseFarewellCustom") || "";
    let activeWelcomePhrase = "";

    let appStyleMode = storageGet("appStyleMode") === "asymmetric" ? "asymmetric" : "classic";
    let appAsymIntensity = parseInt(storageGet("appAsymIntensity"), 10);
    if (isNaN(appAsymIntensity)) appAsymIntensity = 55;

    let appHue = parseInt(storageGet("appHue"), 10);
    if (isNaN(appHue)) appHue = 195;

    let appLightness = parseInt(storageGet("appLightness"), 10);
    if (isNaN(appLightness)) appLightness = 44;
    appLightness = Math.min(66, Math.max(28, appLightness));

    const savedThemeRaw = storageGet("appThemeMode");
    let appThemeMode = (savedThemeRaw === "light" || savedThemeRaw === "dark" || savedThemeRaw === "system")
        ? savedThemeRaw
        : (storageGet("appThemePreset") === "dark-oled" ? "dark" : "system");

    let appDarkLevel = parseInt(storageGet("appDarkLevel"), 10);
    if (isNaN(appDarkLevel)) appDarkLevel = 12;
    appDarkLevel = Math.min(100, Math.max(0, appDarkLevel));

    const savedDensityRaw = storageGet("appDensity");
    let appDensity = (savedDensityRaw === "compact" || savedDensityRaw === "normal" || savedDensityRaw === "airy") ? savedDensityRaw : "normal";

    let appScribblesEnabled = storageGet("appScribblesEnabled") !== "false";

    document.documentElement.setAttribute("data-theme", getEffectiveThemeMode());
    document.documentElement.setAttribute("data-density", appDensity);
    document.documentElement.setAttribute("data-scribbles", appScribblesEnabled ? "on" : "off");

    let sollHours = parseInt(storageGet("sollHours"), 10);
    if (isNaN(sollHours)) sollHours = 8;
    let sollMinutes = parseInt(storageGet("sollMinutes"), 10);
    if (isNaN(sollMinutes)) sollMinutes = 0;

    let weeklyHours = parseFloat(storageGet("weeklyHours"));
    if (isNaN(weeklyHours) || weeklyHours <= 0) weeklyHours = 40;
    let glzBaseHours = parseFloat(storageGet("glzBaseHours"));
    if (isNaN(glzBaseHours)) glzBaseHours = 0;
    let glzBaseDate = storageGet("glzBaseDate") || "";

    let pauseNotifyEnabled = storageGet("pauseNotifyEnabled") === "true";
    let pauseNotifyLeadMins = parseInt(storageGet("pauseNotifyLeadMins"), 10);
    if (isNaN(pauseNotifyLeadMins) || pauseNotifyLeadMins < 1) pauseNotifyLeadMins = 10;

    let sollWidgetEnabled = storageGet("sollWidgetEnabled") !== "false";
    let sollWidgetMode = storageGet("sollWidgetMode") || "both";
    if (!["go", "come", "both"].includes(sollWidgetMode)) sollWidgetMode = "both";

    let pauseWatcherEnabled = storageGet("pauseWatcherEnabled") !== "false";
    let pauseWatcherMode = storageGet("pauseWatcherMode") || "both";
    if (!["go", "come", "both"].includes(pauseWatcherMode)) pauseWatcherMode = "both";

    let isSmoker = storageGet("isSmoker") === "true";
    let smokeMinutesPerBreak = parseInt(storageGet("smokeMinutesPerBreak"), 10);
    if (isNaN(smokeMinutesPerBreak) || smokeMinutesPerBreak < 1) smokeMinutesPerBreak = 5;

    let selectedScribbles = ["bolt", "loop-arrow"];
    try {
        const rawArr = JSON.parse(storageGet("selectedScribbles"));
        if (Array.isArray(rawArr)) selectedScribbles = rawArr.filter(id => SCRIBBLE_ICONS.some(ic => ic.id === id)).slice(0, 5);
    } catch (e) {}

    let scribbleSizePct = parseInt(storageGet("scribbleSizePct"), 10);
    if (isNaN(scribbleSizePct)) scribbleSizePct = 50;
    scribbleSizePct = Math.min(100, Math.max(15, scribbleSizePct));

    let appIconTheme = storageGet("appIconTheme") === "rose" ? "rose" : "blue";

    const initialTodayData = getDayData(getTodayStr());
    let todaySmokeCount = (initialTodayData && typeof initialTodayData.smokeCount === "number") ? initialTodayData.smokeCount : 0;
    let todayFinalized = !!(initialTodayData && initialTodayData.dayFinalized);

    function syncIconThemePickerUI() {
        document.querySelectorAll("#icon-variant-grid .icon-variant-card").forEach((card) => {
            card.classList.toggle("selected", card.getAttribute("data-icon-theme") === appIconTheme);
        });
    }
    syncIconThemePickerUI();

    document.querySelectorAll("#icon-variant-grid .icon-variant-card").forEach((card) => {
        card.addEventListener("click", () => {
            appIconTheme = card.getAttribute("data-icon-theme") === "rose" ? "rose" : "blue";
            storageSet("appIconTheme", appIconTheme);
            if (window.applyAppIconTheme) window.applyAppIconTheme(appIconTheme);
            syncIconThemePickerUI();
            updateAccordionBadges();
            updateSettingsNavPreviews();
        });
    });

    document.documentElement.setAttribute("data-style", appStyleMode);
    applyAsymIntensity(appAsymIntensity);
    applyThemeColors(appHue, appLightness);

    const scribbleAccordionMeta = document.getElementById("scribble-accordion-meta");
    const scribbleMiniStrip = document.getElementById("scribble-mini-strip");
    const scribbleSvgGrid = document.getElementById("scribble-svg-grid");
    const scribbleCountTag = document.getElementById("scribble-count-tag");
    const scribbleSizeSlider = document.getElementById("scribbleSizeSlider");
    const scribbleSizeVal = document.getElementById("scribbleSizeVal");
    const navWorkSummary = document.getElementById("nav-work-summary");
    const navWidgetsSummary = document.getElementById("nav-widgets-summary");
    const navDesignSummary = document.getElementById("nav-design-summary");

    function getFixedPhraseTemplate(direction) {
        const isFarewell = direction === "farewell";
        const customText = (isFarewell ? phraseFarewellCustom : phraseGreetingCustom).trim();
        if (customText) return customText;
        const selectedText = (isFarewell ? phraseFarewellSelected : phraseGreetingSelected).trim();
        if (selectedText) return selectedText;
        return "";
    }

    function updateAccordionBadges() {
        const mSoll = document.getElementById("acc-meta-soll");
        if (mSoll) mSoll.textContent = `${format2(sollHours)}:${format2(sollMinutes)} Std`;

        const mNotify = document.getElementById("acc-meta-notify");
        if (mNotify) mNotify.textContent = pauseNotifyEnabled ? `An (${pauseNotifyLeadMins}m)` : "Aus";

        const mSmoke = document.getElementById("acc-meta-smoke");
        if (mSmoke) mSmoke.textContent = isSmoker ? `An (${smokeMinutesPerBreak}m)` : "Aus";

        const mAmpel = document.getElementById("acc-meta-ampel");
        if (mAmpel) mAmpel.textContent = `${String(glzBaseHours).replace(".", ",")}h · ${String(weeklyHours).replace(".", ",")}h/Wo`;

        const mPhrases = document.getElementById("acc-meta-phrases");
        if (mPhrases) {
            if (phrasesEnabled) mPhrases.textContent = "Rotation an";
            else mPhrases.textContent = getFixedPhraseTemplate("greeting") ? "Fest" : "Standard";
        }

        const mSollW = document.getElementById("acc-meta-soll-widget");
        if (mSollW) mSollW.textContent = sollWidgetEnabled ? "Aktiv" : "Aus";

        const mPauseW = document.getElementById("acc-meta-pause-widget");
        if (mPauseW) mPauseW.textContent = pauseWatcherEnabled ? "Aktiv" : "Aus";

        const mKb = document.getElementById("acc-meta-keyboard");
        if (mKb) mKb.textContent = keyboardMode === "system" ? "System" : "App";

        const mForm = document.getElementById("acc-meta-form");
        if (mForm) mForm.textContent = appStyleMode === "asymmetric" ? `Asym. ${appAsymIntensity}%` : "Klassisch";

        const mColor = document.getElementById("acc-meta-color");
        if (mColor) {
            const effDark = getEffectiveThemeMode() === "dark";
            if (appThemeMode === "system") {
                mColor.textContent = effDark ? `System (Dunkel) · ${appDarkLevel}%` : `System (Hell) · ${appLightness}%`;
            } else {
                mColor.textContent = effDark ? `Dunkel · ${appDarkLevel}%` : `Hell · ${appLightness}%`;
            }
        }

        const mDensity = document.getElementById("acc-meta-density");
        if (mDensity) {
            const dMap = { compact: "Kompakt", normal: "Standard", airy: "Luftig" };
            mDensity.textContent = `${dMap[appDensity] || "Standard"} · ${appScribblesEnabled ? "An" : "Aus"}`;
        }

        const mIcon = document.getElementById("acc-meta-icon");
        if (mIcon) mIcon.textContent = appIconTheme === "rose" ? "Rosé / Berry" : "Blau / Cyan";

        if (scribbleAccordionMeta) scribbleAccordionMeta.textContent = `${selectedScribbles.length}/5 · ${scribbleSizePct}%`;
        if (scribbleMiniStrip) {
            scribbleMiniStrip.innerHTML = "";
            if (selectedScribbles.length === 0) scribbleMiniStrip.innerHTML = `<span style="font-size:0.68em; color:#fff; opacity:0.8;">aus</span>`;
            else selectedScribbles.forEach(id => {
                const found = SCRIBBLE_ICONS.find(ic => ic.id === id);
                if (found) scribbleMiniStrip.innerHTML += makeScribbleSvg(found);
            });
        }
    }

    function collapseAccordionsInGroup(groupName, exceptCard = null) {
        document.querySelectorAll(`.section-accordion-card[data-acc-group="${groupName}"]`).forEach((card) => {
            if (card === exceptCard) return;
            card.classList.remove("is-open");
            const btn = card.querySelector(".section-accordion-btn");
            if (btn) btn.setAttribute("aria-expanded", "false");
        });
    }

    document.querySelectorAll(".section-accordion-card").forEach((card) => {
        const groupName = card.getAttribute("data-acc-group");
        const btn = card.querySelector(".section-accordion-btn");
        if (!btn) return;
        btn.addEventListener("click", () => {
            closeCustomKeypad();
            const willOpen = !card.classList.contains("is-open");
            collapseAccordionsInGroup(groupName, willOpen ? card : null);
            card.classList.toggle("is-open", willOpen);
            btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
            if (willOpen && card.querySelector("#colorWheel")) drawColorWheel();
        });
    });

    function updateSettingsNavPreviews() {
        if (navWorkSummary) {
            const smokeTxt = isSmoker ? `Raucher ${smokeMinutesPerBreak}m` : "Raucher aus";
            const pushTxt = pauseNotifyEnabled ? ` · Push ${pauseNotifyLeadMins}m` : "";
            navWorkSummary.textContent = `${format2(sollHours)}:${format2(sollMinutes)}/Tag · ${weeklyHours}h/Wo · ${smokeTxt}${pushTxt}`;
        }
        if (navWidgetsSummary) {
            const wTxt = sollWidgetEnabled || pauseWatcherEnabled ? "Widgets aktiv" : "Widgets aus";
            const phTxt = phrasesEnabled ? "Sprüche rotieren" : "Spruch fest";
            navWidgetsSummary.textContent = `${wTxt} · ${phTxt}`;
        }
        if (navDesignSummary) {
            const styleTxt = appStyleMode === "asymmetric" ? `Asymmetrisch (${appAsymIntensity}%)` : "Klassisch";
            const iconTxt = appIconTheme === "rose" ? "Icon Rosé" : "Icon Blau";
            navDesignSummary.textContent = `${styleTxt} · ${selectedScribbles.length} Scribbles · ${iconTxt}`;
        }
    }

    if (scribbleSvgGrid) {
        scribbleSvgGrid.addEventListener("click", (e) => {
            const chip = e.target.closest("[data-scribble-id]");
            if (!chip) return;
            const scribbleId = chip.getAttribute("data-scribble-id");
            const idx = selectedScribbles.indexOf(scribbleId);
            if (idx >= 0) selectedScribbles.splice(idx, 1);
            else {
                if (selectedScribbles.length >= 5) selectedScribbles.shift();
                selectedScribbles.push(scribbleId);
            }
            if (scribbleCountTag) scribbleCountTag.textContent = `${selectedScribbles.length} / 5`;
            scribbleSvgGrid.querySelectorAll("[data-scribble-id]").forEach((el) => {
                el.classList.toggle("selected", selectedScribbles.includes(el.getAttribute("data-scribble-id")));
            });
            updateAccordionBadges();
            updateSettingsNavPreviews();
            renderWelcomeScatter();
            schedulePersistAllSettings();
        });
    }

    function renderScribblePicker() {
        if (!scribbleCountTag || !scribbleSvgGrid) return;
        scribbleCountTag.textContent = `${selectedScribbles.length} / 5`;
        updateAccordionBadges();
        scribbleSvgGrid.innerHTML = "";
        SCRIBBLE_ICONS.forEach(item => {
            const isSel = selectedScribbles.includes(item.id);
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "scribble-svg-chip" + (isSel ? " selected" : "");
            btn.setAttribute("data-scribble-id", item.id);
            btn.title = item.label;
            btn.innerHTML = `${makeScribbleSvg(item)}<span>${item.label}</span>`;
            scribbleSvgGrid.appendChild(btn);
        });
    }

    if (scribbleSizeSlider) {
        scribbleSizeSlider.addEventListener("input", () => {
            scribbleSizePct = parseInt(scribbleSizeSlider.value, 10);
            if (scribbleSizeVal) scribbleSizeVal.textContent = scribbleSizePct;
            updateAccordionBadges();
            renderWelcomeScatter();
            schedulePersistAllSettings();
        });
        scribbleSizeSlider.addEventListener("change", persistAllSettings);
    }

    /* =========================================================
       SCREEN 1: START + TOP-DOWN-SEQUENZ + ORB
       ========================================================= */
    const welcomeOverlay = document.getElementById("welcome-overlay");
    const welcomeScatterField = document.getElementById("welcome-scatter-field");
    const appBgScribbles = document.getElementById("app-bg-scribbles");
    const welcomeGreetingEl = document.getElementById("welcome-greeting");
    const welcomeDateSubEl = document.getElementById("welcome-date-sub");
    const welcomeBigClockEl = document.getElementById("welcome-big-clock");
    const btnWelcomeAction = document.getElementById("btn-welcome-action");
    const welcomeActionTitle = document.getElementById("welcome-action-title");
    const btnWelcomeMenu = document.getElementById("btn-welcome-menu");

    const welcomeStatusCard = document.getElementById("welcome-status-card");
    const welcomeStatusText = document.getElementById("welcome-status-text");
    const welcomeStatusSub = document.getElementById("welcome-status-sub");
    const clockStatusCard = document.getElementById("clock-status-card");
    const clockStatusLabel = document.getElementById("clock-status-label");
    const clockStatusDetail = document.getElementById("clock-status-detail");

    const welcomeSollWidget = document.getElementById("welcome-soll-widget");
    const wswBadge = document.getElementById("wsw-badge");
    const wswSollInfo = document.getElementById("wsw-soll-info");
    const wswTargetTime = document.getElementById("wsw-target-time");

    const welcomePauseWidget = document.getElementById("welcome-pause-widget");
    const wpwBadge = document.getElementById("wpw-badge");
    const wpwLimitTime = document.getElementById("wpw-limit-time");
    const wpwCountdown = document.getElementById("wpw-countdown");
    const wpwSubPreview = document.getElementById("wpw-sub-preview");

    let welcomeActionMode = "come";
    let ambientAnimTimer = null;
    let bootSeqTimers = [];

    const PHI_THRESHOLD_PX = Math.round(48 * 1.618);
    let orbModeActive = false;
    let orbArmedDecision = null;
    let orbStartX = 0, orbStartY = 0;
    let longPressGoTimer = null;
    let suppressNextActionClick = false;
    let orbGestureLock = false;
    let orbReleaseCooldownUntil = 0;

    function isOrbGestureProtected() {
        return orbModeActive || orbGestureLock || Date.now() < orbReleaseCooldownUntil;
    }

    function clearBootSequence() {
        bootSeqTimers.forEach(t => clearTimeout(t));
        bootSeqTimers = [];
        welcomeOverlay.classList.remove("is-boot-animating");
        welcomeOverlay.querySelectorAll(".seq-item").forEach(el => el.classList.remove("is-shown"));
    }

    function runTopDownBootSequence() {
        clearBootSequence();
        const items = Array.from(welcomeOverlay.querySelectorAll(".seq-item"));
        if (!items.length) return;
        welcomeOverlay.classList.add("is-boot-animating");

        const stepDelays = { 1: 40, 2: 200, 3: 380, 4: 560, 5: 740 };
        items.forEach((el) => {
            const step = parseInt(el.getAttribute("data-seq"), 10) || 5;
            const delay = stepDelays[step] !== undefined ? stepDelays[step] : 740;
            const timer = setTimeout(() => {
                el.classList.add("is-shown");
            }, delay);
            bootSeqTimers.push(timer);
        });

        const endTimer = setTimeout(() => {
            welcomeOverlay.classList.remove("is-boot-animating");
            items.forEach(el => el.classList.remove("is-shown"));
        }, 1050);
        bootSeqTimers.push(endTimer);
    }

    function formatSecsToHhMmSs(totalSecs) {
        const s = Math.max(0, Math.floor(totalSecs));
        const hh = Math.floor(s / 3600);
        const mm = Math.floor((s % 3600) / 60);
        const ss = s % 60;
        return `${format2(hh)}:${format2(mm)}:${format2(ss)}`;
    }

    function getLastFilledSession() {
        for (let i = todaySessions.length - 1; i >= 0; i--) {
            const b = todaySessions[i];
            if ((b.start && b.start.h !== "") || (b.end && b.end.h !== "")) return b;
        }
        return null;
    }

    function getFirstFilledStart() {
        for (let i = 0; i < todaySessions.length; i++) {
            const b = todaySessions[i];
            if (b.start && b.start.h !== "") {
                return {
                    h: format2(parseInt(b.start.h, 10) || 0),
                    m: format2(parseInt(b.start.m, 10) || 0),
                    s: format2(parseInt(b.start.s, 10) || 0)
                };
            }
        }
        return null;
    }

    function getLastFilledEnd() {
        const last = getLastFilledSession();
        if (last && last.end && last.end.h !== "") {
            return {
                h: format2(parseInt(last.end.h, 10) || 0),
                m: format2(parseInt(last.end.m, 10) || 0),
                s: format2(parseInt(last.end.s, 10) || 0)
            };
        }
        return null;
    }

    function getLogicalNextMode() {
        const lastSess = getLastFilledSession();
        if (lastSess && lastSess.start && lastSess.start.h !== "" && (!lastSess.end || !lastSess.end.h)) return "go";
        return "come";
    }

    function getStampStatusInfo() {
        const pS = getFirstFilledStart();
        const pE = getLastFilledEnd();
        const lastSess = getLastFilledSession();
        const hasOpenSession = !!(lastSess && lastSess.start && lastSess.start.h !== "" && (!lastSess.end || !lastSess.end.h));

        if (todayFinalized && !hasOpenSession) {
            return { state: "final", cardLabel: "Feierabend", cardDetail: pE ? `${pE.h}:${pE.m}` : "" };
        }

        if (hasOpenSession) {
            const sinceStr = lastSess.start ? `${format2(parseInt(lastSess.start.h, 10) || 0)}:${format2(parseInt(lastSess.start.m, 10) || 0)}` : "";
            return { state: "in", cardLabel: "Eingestempelt", cardDetail: sinceStr ? `seit ${sinceStr}` : "" };
        }

        if (pE) {
            const untilStr = `${pE.h}:${pE.m}`;
            return { state: "out", cardLabel: "Ausgestempelt", cardDetail: pS ? `${pS.h}:${pS.m} – ${untilStr}` : untilStr };
        }

        return { state: "neutral", cardLabel: "Nicht eingestempelt", cardDetail: "" };
    }

    function updateStampStatusUI() {
        const info = getStampStatusInfo();

        if (welcomeStatusCard && welcomeStatusText && welcomeStatusSub) {
            welcomeStatusCard.classList.remove("is-stamped-in", "is-stamped-out", "is-finalized", "is-neutral");
            if (info.state === "final") welcomeStatusCard.classList.add("is-finalized");
            else if (info.state === "in") welcomeStatusCard.classList.add("is-stamped-in");
            else if (info.state === "out") welcomeStatusCard.classList.add("is-stamped-out");
            else welcomeStatusCard.classList.add("is-neutral");

            welcomeStatusText.textContent = info.cardLabel;
            if (info.cardDetail) {
                welcomeStatusSub.textContent = info.cardDetail;
                welcomeStatusSub.style.display = "block";
            } else {
                welcomeStatusSub.textContent = "";
                welcomeStatusSub.style.display = "none";
            }
        }

        if (clockStatusCard && clockStatusLabel && clockStatusDetail) {
            clockStatusCard.classList.remove("is-stamped-in", "is-stamped-out", "is-finalized", "is-neutral");
            if (info.state === "final") clockStatusCard.classList.add("is-finalized");
            else if (info.state === "in") clockStatusCard.classList.add("is-stamped-in");
            else if (info.state === "out") clockStatusCard.classList.add("is-stamped-out");
            else clockStatusCard.classList.add("is-neutral");

            clockStatusLabel.textContent = info.cardLabel;
            if (info.cardDetail) {
                clockStatusDetail.textContent = info.cardDetail;
                clockStatusDetail.style.display = "block";
            } else {
                clockStatusDetail.textContent = "";
                clockStatusDetail.style.display = "none";
            }
        }
    }

    function getRequiredPresenceSecs(targetNetSecs, smokeSecs = 0, totalGapSecs = 0) {
        if (timeEngine) return timeEngine.getRequiredPresenceSecs(targetNetSecs, smokeSecs, totalGapSecs);
        const cleanNet = Math.max(0, targetNetSecs);
        const cleanSmoke = Math.max(0, smokeSecs);
        const cleanGap = Math.max(0, totalGapSecs);
        if (cleanNet + cleanSmoke < PAUSE_30_THRESHOLD_SECS) return cleanNet + cleanSmoke;
        const remLegal30 = Math.max(0, 1800 - cleanGap);
        const deduct30 = Math.max(remLegal30, cleanSmoke);
        const presWith30 = cleanNet + deduct30;
        if (presWith30 < PAUSE_45_THRESHOLD_SECS) return presWith30;
        const remLegal45 = Math.max(0, 2700 - cleanGap);
        const deduct45 = Math.max(remLegal45, cleanSmoke);
        return cleanNet + deduct45;
    }

    function isTodayWeekend() {
        const dow = new Date().getDay();
        return dow === 0 || dow === 6;
    }

    function getTodaySollSecs() {
        return isTodayWeekend() ? 0 : ((sollHours * 3600) + (sollMinutes * 60));
    }

    function updateWelcomeSollWidget() {
        if (!welcomeSollWidget) return;
        if (!sollWidgetEnabled || !welcomeOverlay.classList.contains("active")) {
            welcomeSollWidget.style.display = "none";
            return;
        }
        const modeMatches = (sollWidgetMode === "both")
            || (sollWidgetMode === "go" && welcomeActionMode === "go")
            || (sollWidgetMode === "come" && welcomeActionMode === "come");

        const pS = getFirstFilledStart();
        const sollTotalSecs = getTodaySollSecs();
        if (!modeMatches || !pS || sollTotalSecs <= 0 || todayFinalized) {
            welcomeSollWidget.style.display = "none";
            return;
        }

        const stH = parseInt(pS.h, 10);
        const stM = parseInt(pS.m, 10) || 0;
        const stS = parseInt(pS.s, 10) || 0;
        const lastSess = getLastFilledSession();
        const hasOpenLast = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));
        const { totalGapSecs } = getSessionMetrics(hasOpenLast ? getNowSecsOfDay() : null);
        const smokeSecs = getTodaySmokeSecs();

        const requiredPresSecs = getRequiredPresenceSecs(sollTotalSecs, smokeSecs, totalGapSecs);
        const startDate = new Date();
        startDate.setHours(stH, stM, stS, 0);
        const targetDate = new Date(startDate.getTime() + (requiredPresSecs + totalGapSecs) * 1000);

        wswBadge.textContent = "Soll erreicht um";
        wswSollInfo.textContent = `Soll ${format2(sollHours)}:${format2(sollMinutes)}h`;
        wswTargetTime.textContent = `${format2(targetDate.getHours())}:${format2(targetDate.getMinutes())}:${format2(targetDate.getSeconds())}`;
        welcomeSollWidget.style.display = "flex";
    }

    let pauseWatcherPeek45 = false;
    let pausePeekHoldTimer = null;

    if (welcomePauseWidget) {
        const stopPausePeek = () => {
            clearTimeout(pausePeekHoldTimer);
            pausePeekHoldTimer = null;
            if (pauseWatcherPeek45) {
                pauseWatcherPeek45 = false;
                welcomePauseWidget.classList.remove("is-peeking-45");
                updateWelcomePauseWidget();
            }
        };
        welcomePauseWidget.addEventListener("pointerdown", (e) => {
            if (e.button !== undefined && e.button !== 0) return;
            clearTimeout(pausePeekHoldTimer);
            pausePeekHoldTimer = setTimeout(() => {
                pauseWatcherPeek45 = true;
                welcomePauseWidget.classList.add("is-peeking-45");
                safeVibrate(8);
                updateWelcomePauseWidget();
            }, 200);
        });
        welcomePauseWidget.addEventListener("contextmenu", (e) => e.preventDefault());
        window.addEventListener("pointerup", stopPausePeek);
        window.addEventListener("pointercancel", stopPausePeek);
        window.addEventListener("blur", stopPausePeek);
    }

    document.addEventListener("contextmenu", (e) => {
        if (e.target && e.target.closest("#welcome-favicon-hero, #welcome-splash-favicon, #btn-curtain-wake, #curtain-yoyo-img, .icon-variant-card")) {
            e.preventDefault();
        }
    });

    function updateWelcomePauseWidget() {
        if (!welcomePauseWidget) return;
        if (!pauseWatcherEnabled || !welcomeOverlay.classList.contains("active")) {
            welcomePauseWidget.style.display = "none";
            return;
        }
        const modeMatches = (pauseWatcherMode === "both")
            || (pauseWatcherMode === "go" && welcomeActionMode === "go")
            || (pauseWatcherMode === "come" && welcomeActionMode === "come");

        if (!modeMatches) {
            welcomePauseWidget.style.display = "none";
            return;
        }
        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();
        const isOpen = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));
        if (!pS || !isOpen) {
            welcomePauseWidget.style.display = "none";
            return;
        }

        const stH = parseInt(pS.h, 10);
        const stM = parseInt(pS.m, 10) || 0;
        const stS = parseInt(pS.s, 10) || 0;
        const startSecs = (stH * 3600) + (stM * 60) + stS;
        const nowSecs = getNowSecsOfDay();
        if (nowSecs < startSecs) {
            welcomePauseWidget.style.display = "none";
            return;
        }

        const { totalGapSecs, totalPresSecs } = getSessionMetrics(nowSecs);
        const presVal = totalPresSecs > 0 ? totalPresSecs : (nowSecs - startSecs);

        const startDate = new Date();
        startDate.setHours(stH, stM, stS, 0);
        const addClock = (s) => {
            const d = new Date(startDate.getTime() + (s + totalGapSecs) * 1000);
            return `${format2(d.getHours())}:${format2(d.getMinutes())}:${format2(d.getSeconds())}`;
        };

        const limit30TargetSecs = PAUSE_30_THRESHOLD_SECS - 1; // 06:29:59 (23399s)
        const limit45TargetSecs = PAUSE_45_THRESHOLD_SECS - 1; // 09:44:59 (35099s)
        const smokeSecs = getTodaySmokeSecs();
        const remLegal45For10h = Math.max(0, 2700 - totalGapSecs);
        const deductFor10h = Math.max(remLegal45For10h, smokeSecs);
        const limit10hTargetSecs = (10 * 3600) + deductFor10h - 1; // 10:44:59 bei 0 Pause/Rauchen

        welcomePauseWidget.classList.remove("is-warner-45", "is-warner-10h", "is-over-10h");
        if (wpwSubPreview) {
            wpwSubPreview.style.display = "none";
            wpwSubPreview.innerHTML = "";
        }

        const in30Zone = presVal <= limit30TargetSecs && totalGapSecs < 1800;
        const in45Zone = !in30Zone && presVal <= limit45TargetSecs && totalGapSecs < 2700;

        if (in30Zone && !pauseWatcherPeek45) {
            const remainingSecs = limit30TargetSecs - presVal;
            wpwBadge.textContent = "30-Min-Grenze";
            wpwLimitTime.textContent = `bis ${addClock(limit30TargetSecs)}`;
            wpwCountdown.textContent = formatSecsToHhMmSs(remainingSecs);
            welcomePauseWidget.style.display = "flex";
        } else if (in30Zone && pauseWatcherPeek45) {
            const remainingSecs = Math.max(0, limit45TargetSecs - presVal);
            welcomePauseWidget.classList.add("is-warner-45");
            wpwBadge.textContent = "45er-Vorschau";
            wpwLimitTime.textContent = `bis ${addClock(limit45TargetSecs)}`;
            wpwCountdown.textContent = formatSecsToHhMmSs(remainingSecs);
            if (wpwSubPreview) {
                wpwSubPreview.innerHTML = `<span>10h-Warner</span><span>bis ${addClock(limit10hTargetSecs)}</span>`;
                wpwSubPreview.style.display = "flex";
            }
            welcomePauseWidget.style.display = "flex";
        } else if (in45Zone && !pauseWatcherPeek45) {
            const remainingSecs = limit45TargetSecs - presVal;
            welcomePauseWidget.classList.add("is-warner-45");
            wpwBadge.textContent = "45er-Warner";
            wpwLimitTime.textContent = `bis ${addClock(limit45TargetSecs)}`;
            wpwCountdown.textContent = formatSecsToHhMmSs(remainingSecs);
            welcomePauseWidget.style.display = "flex";
        } else if (presVal <= limit10hTargetSecs) {
            const remainingSecs = limit10hTargetSecs - presVal;
            welcomePauseWidget.classList.add("is-warner-10h");
            wpwBadge.textContent = (in45Zone && pauseWatcherPeek45) ? "10h-Vorschau" : "10h-Warner";
            wpwLimitTime.textContent = `bis ${addClock(limit10hTargetSecs)}`;
            wpwCountdown.textContent = formatSecsToHhMmSs(remainingSecs);
            welcomePauseWidget.style.display = "flex";
        } else {
            const overSecs = presVal - limit10hTargetSecs;
            welcomePauseWidget.classList.add("is-warner-10h", "is-over-10h");
            wpwBadge.textContent = "10h überschritten!";
            wpwLimitTime.textContent = `ab ${addClock(limit10hTargetSecs + 1)}`;
            wpwCountdown.textContent = `+${formatSecsToHhMmSs(overSecs)}`;
            welcomePauseWidget.style.display = "flex";
        }
    }

    function updateWelcomeWidgets() {
        updateWelcomeSollWidget();
        updateWelcomePauseWidget();
    }

    function createSeededRng(seedNum) {
        let s = seedNum % 2147483647;
        if (s <= 0) s += 2147483646;
        return () => {
            s = (s * 16807) % 2147483647;
            return (s - 1) / 2147483646;
        };
    }

    function triggerNodeMicroAnim(nodeEl, animClass) {
        if (!nodeEl || orbModeActive) return;
        const animWrap = nodeEl.querySelector(".scatter-anim-wrap");
        if (!animWrap) return;
        nodeEl.classList.add("is-animating");
        animWrap.classList.remove("anim-pixel-spin", "anim-pixel-pop", "anim-pixel-wiggle");
        requestAnimationFrame(() => animWrap.classList.add(animClass));
        setTimeout(() => {
            nodeEl.classList.remove("is-animating");
            animWrap.classList.remove("anim-pixel-spin", "anim-pixel-pop", "anim-pixel-wiggle");
        }, 900);
    }

    function resetOrbState() {
        clearTimeout(longPressGoTimer);
        longPressGoTimer = null;
        if (orbModeActive) {
            orbReleaseCooldownUntil = Date.now() + 150;
            setTimeout(() => { suppressNextActionClick = false; }, 120);
        }
        orbModeActive = false;
        orbArmedDecision = null;
        orbGestureLock = false;
        welcomeOverlay.classList.remove("orb-active");
        btnWelcomeAction.classList.remove("is-round-drag", "armed-finalize", "armed-cancel");
        btnWelcomeAction.style.transform = "";
        syncActionButtonVisuals();
    }

    function activateOrbMode(clientX, clientY) {
        orbModeActive = true;
        orbGestureLock = true;
        orbArmedDecision = null;
        orbStartX = clientX || 0;
        orbStartY = clientY || 0;
        suppressNextActionClick = true;

        welcomeOverlay.classList.add("orb-active");
        btnWelcomeAction.classList.add("is-round-drag");
        btnWelcomeAction.classList.remove("armed-finalize", "armed-cancel");
        welcomeActionTitle.textContent = "Orb";
        if ("vibrate" in navigator) {
            try { navigator.vibrate([12, 25, 16]); } catch (e) {}
        }
    }

    function updateOrbPosition(clientX, clientY) {
        if (!orbModeActive) return;
        const dx = clientX - orbStartX;
        const dy = clientY - orbStartY;
        btnWelcomeAction.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;

        const prevDecision = orbArmedDecision;
        if (dy <= -PHI_THRESHOLD_PX) orbArmedDecision = "finalize";
        else if (dy >= PHI_THRESHOLD_PX) orbArmedDecision = "cancel";
        else orbArmedDecision = null;

        btnWelcomeAction.classList.toggle("armed-finalize", orbArmedDecision === "finalize");
        btnWelcomeAction.classList.toggle("armed-cancel", orbArmedDecision === "cancel");

        if (orbArmedDecision === "finalize") welcomeActionTitle.textContent = "Schluss";
        else if (orbArmedDecision === "cancel") welcomeActionTitle.textContent = "Zurück";
        else welcomeActionTitle.textContent = "Orb";

        if (prevDecision !== orbArmedDecision && orbArmedDecision && "vibrate" in navigator) {
            try { navigator.vibrate(8); } catch (e) {}
        }
    }

    const welcomeFaviconHero = document.getElementById("welcome-favicon-hero");
    const welcomeFarewellSaldo = document.getElementById("welcome-farewell-saldo");
    const welcomeWakeHint = document.getElementById("welcome-wake-hint");

    function enterFarewellSleep() {
        if (!welcomeOverlay) return;
        const metrics = getSessionMetrics(null);
        const { netSecs } = getDeductionDetails(metrics.totalPresSecs, getTodaySmokeSecs(), metrics.totalGapSecs);
        const sollSecsPerDay = getTodaySollSecs();
        const overSecs = netSecs - sollSecsPerDay;
        const sign = overSecs < 0 ? "-" : "+";
        const absSecs = Math.abs(overSecs);
        const saldoText = `${sign}${format2(Math.floor(absSecs / 3600))}:${format2(Math.floor((absSecs % 3600) / 60))} h`;

        if (welcomeFarewellSaldo) {
            welcomeFarewellSaldo.textContent = saldoText;
            welcomeFarewellSaldo.setAttribute("aria-hidden", "false");
        }
        if (welcomeWakeHint) welcomeWakeHint.setAttribute("aria-hidden", "false");
        stopAmbientPixelAnimations();
        welcomeOverlay.classList.add("is-farewell-sleep");
        safeVibrate(10);
    }

    function wakeFromFarewellSleep() {
        if (!welcomeOverlay || !welcomeOverlay.classList.contains("is-farewell-sleep")) return;
        safeVibrate(8);
        welcomeOverlay.classList.remove("is-farewell-sleep");
        if (welcomeFarewellSaldo) welcomeFarewellSaldo.setAttribute("aria-hidden", "true");
        if (welcomeWakeHint) welcomeWakeHint.setAttribute("aria-hidden", "true");
        if (welcomeOverlay.classList.contains("active")) startAmbientPixelAnimations();
    }

    if (welcomeFaviconHero) {
        welcomeFaviconHero.addEventListener("click", (e) => {
            if (welcomeOverlay && welcomeOverlay.classList.contains("is-farewell-sleep")) {
                e.stopPropagation();
                wakeFromFarewellSleep();
            }
        });
    }

    function releaseOrbMode() {
        if (!orbModeActive) { orbGestureLock = false; return; }
        const decision = orbArmedDecision;
        resetOrbState();
        if (decision === "finalize") {
            todayFinalized = true;
            triggerStampGoNow();
            enterFarewellSleep();
        }
    }

    function renderWelcomeScatter() {
        resetOrbState();
        welcomeScatterField.innerHTML = "";
        if (selectedScribbles.length === 0) return;

        const activeIcons = selectedScribbles
            .map(id => SCRIBBLE_ICONS.find(ic => ic.id === id))
            .filter(Boolean);
        if (activeIcons.length === 0) return;

        const modeOffset = welcomeActionMode === "go" ? 7919 : 0;
        const todaySeed = parseInt(getTodayStr().replace(/-/g, ""), 10) + selectedScribbles.join("").length * 131 + modeOffset;
        const rng = createSeededRng(todaySeed);

        const sizeNorm = scribbleSizePct / 100;
        const scaleFactor = 0.58 + Math.pow(sizeNorm, 1.15) * 1.78;
        const basePx = Math.round(54 * scaleFactor);
        const minDistPct = Math.max(7.2, 6.2 + sizeNorm * 7.5);
        const targetCount = Math.max(10, Math.round(32 - sizeNorm * 16));

        const placed = [];
        let attempts = 0;

        while (placed.length < targetCount && attempts < 700) {
            attempts++;
            const x = 6 + rng() * 88;
            const y = 5 + rng() * 90;
            const inGreetingZone = (y > 6 && y < 28 && x > 14 && x < 86);
            if (inGreetingZone) continue;

            let tooClose = false;
            for (const pt of placed) {
                const dx = (pt.x - x) * 0.65;
                const dy = (pt.y - y);
                if (Math.hypot(dx, dy) < minDistPct) { tooClose = true; break; }
            }
            if (tooClose) continue;
            placed.push({ x, y });
        }

        placed.forEach((pt, idx) => {
            const iconObj = activeIcons[idx % activeIcons.length];
            const rotDeg = Math.round((rng() - 0.5) * 90);
            const sizeJitter = 0.55 + rng() * 0.95;
            const finalPx = Math.round(basePx * sizeJitter);
            const alpha = (0.25 + rng() * 0.25).toFixed(2);
            const svgScale = Math.max(0.5, finalPx / 36);
            const strokeW = (2.05 / Math.pow(svgScale, 0.55)).toFixed(2);

            const node = document.createElement("div");
            node.className = "scatter-node";
            node.style.left = `${pt.x.toFixed(1)}%`;
            node.style.top = `${pt.y.toFixed(1)}%`;
            node.style.setProperty("--base-rot", `${rotDeg}deg`);
            node.style.setProperty("--icon-size", `${finalPx}px`);
            node.style.setProperty("--icon-alpha", alpha);
            node.style.setProperty("--scribble-stroke", strokeW);

            node.innerHTML = `<div class="scatter-rot-wrap"><div class="scatter-anim-wrap">${makeScribbleSvg(iconObj)}</div></div>`;

            let scribbleHoldTimer = null;
            let scribbleLongPressed = false;
            let scribbleStartX = 0, scribbleStartY = 0;

            const cancelScribbleHold = () => {
                clearTimeout(scribbleHoldTimer);
                scribbleHoldTimer = null;
            };

            node.addEventListener("pointerdown", (e) => {
                if (e.button !== undefined && e.button !== 0) return;
                if (welcomeOverlay && welcomeOverlay.classList.contains("is-farewell-sleep")) return;
                scribbleLongPressed = false;
                scribbleStartX = e.clientX || 0;
                scribbleStartY = e.clientY || 0;
                clearTimeout(scribbleHoldTimer);
                scribbleHoldTimer = setTimeout(() => {
                    scribbleLongPressed = true;
                    safeVibrate(14);
                    if (typeof openWelcomeColorSheet === "function") openWelcomeColorSheet();
                }, 520);
            });
            node.addEventListener("pointermove", (e) => {
                if (!scribbleHoldTimer) return;
                if (Math.hypot((e.clientX || 0) - scribbleStartX, (e.clientY || 0) - scribbleStartY) > 12) {
                    cancelScribbleHold();
                }
            }, { passive: true });
            node.addEventListener("pointerup", cancelScribbleHold);
            node.addEventListener("pointercancel", cancelScribbleHold);
            node.addEventListener("pointerleave", cancelScribbleHold);
            node.addEventListener("contextmenu", (e) => e.preventDefault());

            node.addEventListener("click", (e) => {
                e.stopPropagation();
                if (scribbleLongPressed) {
                    scribbleLongPressed = false;
                    return;
                }
                const anims = ["anim-pixel-spin", "anim-pixel-pop", "anim-pixel-wiggle"];
                triggerNodeMicroAnim(node, anims[Math.floor(Math.random() * anims.length)]);
            });

            welcomeScatterField.appendChild(node);
            if (idx % 4 === 0) setTimeout(() => triggerNodeMicroAnim(node, "anim-pixel-spin"), 160 + idx * 75);
        });
        renderAppBgScribbles();
    }

    function renderAppBgScribbles() {
        if (!appBgScribbles) return;
        appBgScribbles.innerHTML = "";
        if (selectedScribbles.length === 0) return;

        const activeIcons = selectedScribbles
            .map(id => SCRIBBLE_ICONS.find(ic => ic.id === id))
            .filter(Boolean);
        if (activeIcons.length === 0) return;

        const todaySeed = parseInt(getTodayStr().replace(/-/g, ""), 10) + selectedScribbles.join("").length * 197 + 4219;
        const rng = createSeededRng(todaySeed);

        const sizeNorm = scribbleSizePct / 100;
        const scaleFactor = 0.58 + Math.pow(sizeNorm, 1.15) * 1.78;
        const basePx = Math.round(54 * scaleFactor);
        const minDistPct = Math.max(7.2, 6.2 + sizeNorm * 7.5);
        const targetCount = Math.max(10, Math.round(30 - sizeNorm * 15));

        const placed = [];
        let attempts = 0;
        while (placed.length < targetCount && attempts < 600) {
            attempts++;
            const x = 4 + rng() * 92;
            const y = 4 + rng() * 92;
            let tooClose = false;
            for (const pt of placed) {
                const dx = (pt.x - x) * 0.65;
                const dy = (pt.y - y);
                if (Math.hypot(dx, dy) < minDistPct) { tooClose = true; break; }
            }
            if (tooClose) continue;
            placed.push({ x, y });
        }

        placed.forEach((pt, idx) => {
            const iconObj = activeIcons[idx % activeIcons.length];
            const rotDeg = Math.round((rng() - 0.5) * 90);
            const sizeJitter = 0.55 + rng() * 0.95;
            const finalPx = Math.round(basePx * sizeJitter);
            const alpha = (0.52 + rng() * 0.26).toFixed(2);
            const svgScale = Math.max(0.5, finalPx / 36);
            const strokeW = (2.05 / Math.pow(svgScale, 0.55)).toFixed(2);

            const node = document.createElement("div");
            node.className = "app-bg-scribble-node";
            node.style.left = `${pt.x.toFixed(1)}%`;
            node.style.top = `${pt.y.toFixed(1)}%`;
            node.style.setProperty("--base-rot", `${rotDeg}deg`);
            node.style.setProperty("--icon-size", `${finalPx}px`);
            node.style.setProperty("--icon-alpha", alpha);
            node.style.setProperty("--scribble-stroke", strokeW);
            node.innerHTML = makeScribbleSvg(iconObj);
            appBgScribbles.appendChild(node);
        });
    }

    function startAmbientPixelAnimations() {
        stopAmbientPixelAnimations();
        ambientAnimTimer = setInterval(() => {
            if (!welcomeOverlay.classList.contains("active") || orbModeActive) return;
            const nodes = welcomeScatterField.querySelectorAll(".scatter-node");
            if (nodes.length === 0) return;
            const rndNode = nodes[Math.floor(Math.random() * nodes.length)];
            const anims = ["anim-pixel-spin", "anim-pixel-spin", "anim-pixel-pop", "anim-pixel-wiggle"];
            triggerNodeMicroAnim(rndNode, anims[Math.floor(Math.random() * anims.length)]);
        }, 2200);
    }

    function stopAmbientPixelAnimations() {
        if (ambientAnimTimer) { clearInterval(ambientAnimTimer); ambientAnimTimer = null; }
    }

    function getDefaultGreetingText() {
        const hr = new Date().getHours();
        const cleanName = (userName || "").trim();
        let salutation = "Guten Tag";
        if (hr < 11) salutation = "Guten Morgen";
        else if (hr >= 18) salutation = "Guten Abend";
        return cleanName ? `${salutation}, ${cleanName}!` : `${salutation}!`;
    }

    function resolveCurrentPhraseText(direction = "greeting", allowRotationStep = false) {
        if (phrasesEnabled) {
            if (allowRotationStep && typeof getRotatedPhrase === "function") {
                const rotated = getRotatedPhrase(direction, userName);
                if (rotated) return rotated;
            }
            if (activeWelcomePhrase) return activeWelcomePhrase;
            const pool = getPhrasePool(direction);
            if (pool.length) return formatPhraseText(pool[0], userName);
            return getDefaultGreetingText();
        }

        const fixedTpl = getFixedPhraseTemplate(direction);
        if (fixedTpl) return formatPhraseText(fixedTpl, userName);
        return getDefaultGreetingText();
    }

    function updateWelcomeGreetingText(overridePhrase = null) {
        const now = new Date();
        if (typeof overridePhrase === "string" && overridePhrase.trim() !== "") {
            activeWelcomePhrase = overridePhrase.trim();
        } else {
            activeWelcomePhrase = resolveCurrentPhraseText("greeting", false);
        }
        if (welcomeGreetingEl) welcomeGreetingEl.textContent = activeWelcomePhrase;
        const dayName = weekdaysFull[now.getDay()];
        if (welcomeDateSubEl) welcomeDateSubEl.textContent = `${dayName}, ${format2(now.getDate())}.${format2(now.getMonth() + 1)}.${now.getFullYear()}`;
    }

    function syncActionButtonVisuals() {
        if (orbModeActive) return;
        if (welcomeActionMode === "go") {
            btnWelcomeAction.classList.add("mode-go");
            welcomeActionTitle.textContent = "Gehen";
        } else {
            btnWelcomeAction.classList.remove("mode-go");
            welcomeActionTitle.textContent = "Kommen";
        }
    }

    function openWelcomeScreen(mode = null, withBootSeq = false) {
        closeCustomKeypad();
        const targetMode = mode || getLogicalNextMode();
        const wasAlreadyOpen = welcomeOverlay.classList.contains("active");
        welcomeActionMode = targetMode;
        syncActionButtonVisuals();

        applyThemeColors(appHue, appLightness);
        applyWelcomeCustomColors();

        updateWelcomeGreetingText();
        updateStampStatusUI();
        renderWelcomeScatter();

        if (wasAlreadyOpen) {
            welcomeOverlay.classList.remove("welcome-mode-switch");
            requestAnimationFrame(() => welcomeOverlay.classList.add("welcome-mode-switch"));
        } else {
            welcomeOverlay.classList.add("active");
            startAmbientPixelAnimations();
        }
        if (withBootSeq) runTopDownBootSequence();
        else clearBootSequence();

        updateWelcomeWidgets();
    }

    function closeWelcomeScreen() {
        clearBootSequence();
        resetOrbState();
        closeWelcomeColorSheet();
        stopAmbientPixelAnimations();
        welcomeOverlay.classList.remove("active", "welcome-mode-switch");
        if (welcomeSollWidget) welcomeSollWidget.style.display = "none";
        if (welcomePauseWidget) welcomePauseWidget.style.display = "none";
        storageSet("welcomeDismissedDate", getTodayStr());
        applyThemeColors(appHue, appLightness);
    }

    /* =========================================================
       STARTSCREEN LIVE FARB-STUDIO (LONG-PRESS AUF SCRIBBLE)
       ========================================================= */
    const welcomeColorSheet = document.getElementById("welcome-color-sheet");
    const wcsCanvas = document.getElementById("welcomeColorWheel");
    const wcsCtx = wcsCanvas ? wcsCanvas.getContext("2d") : null;
    const wcsTargetPills = document.getElementById("wcs-target-pills");
    const wcsScopePills = document.getElementById("wcs-scope-pills");
    const wcsLightnessSlider = document.getElementById("welcomeColorLightnessSlider");
    const wcsLightnessLabel = document.getElementById("wcsLightnessLabel");
    const wcsLightnessVal = document.getElementById("wcsLightnessVal");

    let welcomeCustomBgEnabled = storageGet("welcomeCustomBgEnabled") === "true";
    let welcomeBgHue = parseInt(storageGet("welcomeBgHue"), 10);
    if (isNaN(welcomeBgHue)) welcomeBgHue = (appHue + 120) % 360;
    let welcomeBgLightness = parseInt(storageGet("welcomeBgLightness"), 10);
    if (isNaN(welcomeBgLightness)) welcomeBgLightness = getEffectiveThemeMode() === "dark" ? 16 : 93;

    let welcomeCustomBtnEnabled = storageGet("welcomeCustomBtnEnabled") === "true";
    let welcomeBtnHue = parseInt(storageGet("welcomeBtnHue"), 10);
    if (isNaN(welcomeBtnHue)) welcomeBtnHue = appHue;
    let welcomeBtnLightness = parseInt(storageGet("welcomeBtnLightness"), 10);
    if (isNaN(welcomeBtnLightness)) welcomeBtnLightness = appLightness;

    let wcsActiveTarget = "bg"; // "bg" | "buttons"
    let wcsActiveScope = "welcome"; // "welcome" | "all"
    const wcsWheelSize = 132;
    const wcsRadius = wcsWheelSize / 2;
    let wcsWheelCache = null;
    let wcsWheelCacheL = null;
    let wcsWheelCacheDpr = null;

    function applyWelcomeCustomColors() {
        if (!welcomeOverlay) return;
        if (welcomeCustomBgEnabled) {
            const bgL = Math.min(98, Math.max(6, welcomeBgLightness));
            const bgChroma = bgL < 22 ? 0.045 : (bgL > 82 ? 0.045 : 0.11);
            const bgCol = `oklch(${bgL}% ${bgChroma} ${welcomeBgHue}deg)`;
            const textCol = getAccessibleOnColor(bgCol);
            const scribbleCol = textCol === "#ffffff"
                ? `oklch(82% 0.10 ${welcomeBgHue}deg)`
                : `oklch(44% 0.14 ${welcomeBgHue}deg)`;
            welcomeOverlay.style.setProperty("--welcome-custom-bg", bgCol);
            welcomeOverlay.style.setProperty("--welcome-custom-text", textCol);
            welcomeOverlay.style.setProperty("--welcome-custom-scribble", scribbleCol);
            welcomeOverlay.classList.add("has-custom-bg");
        } else {
            welcomeOverlay.classList.remove("has-custom-bg");
            welcomeOverlay.style.removeProperty("--welcome-custom-bg");
            welcomeOverlay.style.removeProperty("--welcome-custom-text");
            welcomeOverlay.style.removeProperty("--welcome-custom-scribble");
        }

        if (welcomeCustomBtnEnabled) {
            const btnL = Math.min(66, Math.max(28, welcomeBtnLightness));
            const comeCol = `oklch(${Math.min(78, btnL + 12)}% 0.22 ${welcomeBtnHue}deg)`;
            const lightCol = `oklch(${Math.min(85, btnL + 19)}% 0.20 ${((welcomeBtnHue - 8) + 360) % 360}deg)`;
            const darkCol = `oklch(${Math.max(22, btnL + 3)}% 0.22 ${(welcomeBtnHue + 8) % 360}deg)`;
            const goCol = `oklch(${Math.min(78, btnL + 12)}% 0.22 ${(welcomeBtnHue + 240) % 360}deg)`;
            welcomeOverlay.style.setProperty("--welcome-custom-btn-come", comeCol);
            welcomeOverlay.style.setProperty("--welcome-custom-btn-light", lightCol);
            welcomeOverlay.style.setProperty("--welcome-custom-btn-dark", darkCol);
            welcomeOverlay.style.setProperty("--welcome-custom-btn-go", goCol);
            welcomeOverlay.style.setProperty("--welcome-custom-on-come", getAccessibleOnColor(comeCol));
            welcomeOverlay.style.setProperty("--welcome-custom-on-light", getAccessibleOnColor(lightCol));
            welcomeOverlay.style.setProperty("--welcome-custom-on-dark", getAccessibleOnColor(darkCol));
            welcomeOverlay.style.setProperty("--welcome-custom-on-go", getAccessibleOnColor(goCol));
            welcomeOverlay.classList.add("has-custom-buttons");
        } else {
            welcomeOverlay.classList.remove("has-custom-buttons");
            ["--welcome-custom-btn-come", "--welcome-custom-btn-light", "--welcome-custom-btn-dark", "--welcome-custom-btn-go",
                "--welcome-custom-on-come", "--welcome-custom-on-light", "--welcome-custom-on-dark", "--welcome-custom-on-go"]
                .forEach(p => welcomeOverlay.style.removeProperty(p));
        }
    }

    function saveWelcomeCustomColors() {
        storageSet("welcomeCustomBgEnabled", welcomeCustomBgEnabled ? "true" : "false");
        storageSet("welcomeBgHue", welcomeBgHue);
        storageSet("welcomeBgLightness", welcomeBgLightness);
        storageSet("welcomeCustomBtnEnabled", welcomeCustomBtnEnabled ? "true" : "false");
        storageSet("welcomeBtnHue", welcomeBtnHue);
        storageSet("welcomeBtnLightness", welcomeBtnLightness);
    }

    function drawWelcomeColorWheel() {
        if (!wcsCanvas || !wcsCtx) return;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const tw = Math.round(wcsWheelSize * dpr);
        const th = Math.round(wcsWheelSize * dpr);
        if (wcsCanvas.width !== tw || wcsCanvas.height !== th) {
            wcsCanvas.width = tw;
            wcsCanvas.height = th;
            wcsCanvas.style.width = `${wcsWheelSize}px`;
            wcsCanvas.style.height = `${wcsWheelSize}px`;
        }
        wcsCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const activeHue = wcsActiveTarget === "bg" ? welcomeBgHue : welcomeBtnHue;
        const wheelL = wcsActiveTarget === "bg"
            ? Math.min(82, Math.max(38, Math.round(welcomeBgLightness * 0.72 + 18)))
            : Math.min(78, welcomeBtnLightness + 12);

        if (!wcsWheelCache || wcsWheelCacheL !== wheelL || wcsWheelCacheDpr !== dpr) {
            if (!wcsWheelCache) wcsWheelCache = document.createElement("canvas");
            wcsWheelCache.width = tw;
            wcsWheelCache.height = th;
            const cctx = wcsWheelCache.getContext("2d");
            if (cctx) {
                cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                cctx.clearRect(0, 0, wcsWheelSize, wcsWheelSize);
                for (let angle = 0; angle < 360; angle++) {
                    cctx.beginPath();
                    cctx.moveTo(wcsRadius, wcsRadius);
                    cctx.arc(wcsRadius, wcsRadius, wcsRadius, (angle - 0.5) * Math.PI / 180, (angle + 1.5) * Math.PI / 180);
                    cctx.closePath();
                    cctx.fillStyle = `oklch(${wheelL}% 0.22 ${angle})`;
                    cctx.fill();
                }
            }
            wcsWheelCacheL = wheelL;
            wcsWheelCacheDpr = dpr;
        }

        wcsCtx.clearRect(0, 0, wcsWheelSize, wcsWheelSize);
        if (wcsWheelCache) wcsCtx.drawImage(wcsWheelCache, 0, 0, wcsWheelSize, wcsWheelSize);

        const rad = activeHue * Math.PI / 180;
        const dx = wcsRadius + Math.cos(rad) * (wcsRadius * 0.7);
        const dy = wcsRadius + Math.sin(rad) * (wcsRadius * 0.7);
        wcsCtx.beginPath();
        wcsCtx.arc(dx, dy, 7, 0, 2 * Math.PI);
        wcsCtx.fillStyle = "#ffffff";
        wcsCtx.fill();
        wcsCtx.lineWidth = 2.5;
        wcsCtx.strokeStyle = "rgba(0,0,0,0.65)";
        wcsCtx.stroke();
    }

    function syncWelcomeColorSheetUI() {
        if (wcsTargetPills) {
            wcsTargetPills.querySelectorAll("[data-wcs-target]").forEach(btn => {
                btn.classList.toggle("selected", btn.getAttribute("data-wcs-target") === wcsActiveTarget);
            });
        }
        if (wcsScopePills) {
            wcsScopePills.querySelectorAll("[data-wcs-scope]").forEach(btn => {
                btn.classList.toggle("selected", btn.getAttribute("data-wcs-scope") === wcsActiveScope);
            });
        }
        if (wcsLightnessSlider) {
            if (wcsActiveTarget === "bg") {
                wcsLightnessSlider.min = "6";
                wcsLightnessSlider.max = "98";
                wcsLightnessSlider.value = String(welcomeBgLightness);
                if (wcsLightnessLabel) wcsLightnessLabel.textContent = "Hintergrund:";
                if (wcsLightnessVal) wcsLightnessVal.textContent = String(welcomeBgLightness);
            } else {
                wcsLightnessSlider.min = "28";
                wcsLightnessSlider.max = "66";
                wcsLightnessSlider.value = String(welcomeBtnLightness);
                if (wcsLightnessLabel) wcsLightnessLabel.textContent = "Buttons:";
                if (wcsLightnessVal) wcsLightnessVal.textContent = String(welcomeBtnLightness);
            }
        }
        drawWelcomeColorWheel();
    }

    function openWelcomeColorSheet() {
        if (!welcomeColorSheet || !welcomeOverlay) return;
        if (!welcomeCustomBgEnabled) {
            welcomeBgHue = (appHue + 120) % 360;
            welcomeBgLightness = getEffectiveThemeMode() === "dark" ? Math.max(8, Math.round((appDarkLevel / 100) * 28)) : 94;
        }
        if (!welcomeCustomBtnEnabled) {
            welcomeBtnHue = appHue;
            welcomeBtnLightness = appLightness;
        }
        wcsActiveScope = "welcome";
        welcomeColorSheet.classList.add("is-open");
        welcomeColorSheet.setAttribute("aria-hidden", "false");
        welcomeOverlay.classList.add("is-color-studio-open");
        syncWelcomeColorSheetUI();
    }

    function closeWelcomeColorSheet() {
        if (!welcomeColorSheet || !welcomeOverlay) return;
        welcomeColorSheet.classList.remove("is-open");
        welcomeColorSheet.setAttribute("aria-hidden", "true");
        welcomeOverlay.classList.remove("is-color-studio-open");
    }

    function applyWcsSelectionToScope() {
        if (wcsActiveScope === "all") {
            const chosenHue = wcsActiveTarget === "bg" ? ((welcomeBgHue - 120 + 360) % 360) : welcomeBtnHue;
            appHue = chosenHue;
            if (wcsActiveTarget === "buttons") {
                appLightness = Math.min(66, Math.max(28, welcomeBtnLightness));
            }
            welcomeCustomBgEnabled = false;
            welcomeCustomBtnEnabled = false;
            saveWelcomeCustomColors();
            storageSet("appHue", appHue);
            storageSet("appLightness", appLightness);
            applyThemeColors(appHue, appLightness);
            applyWelcomeCustomColors();
            if (typeof syncThemeModeUI === "function") syncThemeModeUI();
            if (typeof drawColorWheel === "function") drawColorWheel();
            updateAccordionBadges();
        } else {
            if (wcsActiveTarget === "bg") welcomeCustomBgEnabled = true;
            else welcomeCustomBtnEnabled = true;
            applyWelcomeCustomColors();
            saveWelcomeCustomColors();
        }
    }

    if (wcsTargetPills) {
        wcsTargetPills.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-wcs-target]");
            if (!btn) return;
            wcsActiveTarget = btn.getAttribute("data-wcs-target") === "buttons" ? "buttons" : "bg";
            triggerSubtleFeedback(btn, "light");
            syncWelcomeColorSheetUI();
        });
    }

    if (wcsScopePills) {
        wcsScopePills.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-wcs-scope]");
            if (!btn) return;
            wcsActiveScope = btn.getAttribute("data-wcs-scope") === "all" ? "all" : "welcome";
            triggerSubtleFeedback(btn, "light");
            applyWcsSelectionToScope();
            syncWelcomeColorSheetUI();
        });
    }

    if (wcsLightnessSlider) {
        wcsLightnessSlider.addEventListener("input", () => {
            const val = parseInt(wcsLightnessSlider.value, 10);
            if (wcsActiveTarget === "bg") {
                welcomeBgLightness = Math.min(98, Math.max(6, isNaN(val) ? 92 : val));
                if (wcsLightnessVal) wcsLightnessVal.textContent = String(welcomeBgLightness);
            } else {
                welcomeBtnLightness = Math.min(66, Math.max(28, isNaN(val) ? 44 : val));
                if (wcsLightnessVal) wcsLightnessVal.textContent = String(welcomeBtnLightness);
            }
            applyWcsSelectionToScope();
            drawWelcomeColorWheel();
        });
    }

    function handleWcsColorPick(e) {
        if (!wcsCanvas) return;
        if (e.cancelable) e.preventDefault();
        const rect = wcsCanvas.getBoundingClientRect();
        const pt = (e.touches && e.touches.length > 0) ? e.touches[0] : e;
        const x = pt.clientX - rect.left - (rect.width / 2);
        const y = pt.clientY - rect.top - (rect.height / 2);
        let angle = Math.atan2(y, x) * 180 / Math.PI;
        if (angle < 0) angle += 360;
        const pickedHue = Math.round(angle) % 360;
        if (wcsActiveTarget === "bg") welcomeBgHue = pickedHue;
        else welcomeBtnHue = pickedHue;
        applyWcsSelectionToScope();
        drawWelcomeColorWheel();
    }

    if (wcsCanvas) {
        const stopWcsMouse = () => window.removeEventListener("mousemove", handleWcsColorPick);
        const stopWcsTouch = () => window.removeEventListener("touchmove", handleWcsColorPick);
        wcsCanvas.addEventListener("mousedown", (e) => {
            handleWcsColorPick(e);
            window.addEventListener("mousemove", handleWcsColorPick);
        });
        window.addEventListener("mouseup", stopWcsMouse);
        wcsCanvas.addEventListener("touchstart", (e) => {
            handleWcsColorPick(e);
            window.addEventListener("touchmove", handleWcsColorPick, { passive: false });
        }, { passive: false });
        window.addEventListener("touchend", stopWcsTouch);
        window.addEventListener("touchcancel", stopWcsTouch);
    }

    on("btn-wcs-close", "click", () => {
        triggerSubtleFeedback(null, "light");
        closeWelcomeColorSheet();
    });
    on("btn-wcs-reset", "click", () => {
        triggerSubtleFeedback(null, "light");
        welcomeCustomBgEnabled = false;
        welcomeCustomBtnEnabled = false;
        saveWelcomeCustomColors();
        applyWelcomeCustomColors();
        wcsActiveScope = "welcome";
        syncWelcomeColorSheetUI();
    });

    applyWelcomeCustomColors();

    /* =========================================================
       VOLLBILD-ANSICHTEN: TAG (UHR) / WOCHE / MENÜ
       ========================================================= */
    const viewsStage = document.getElementById("views-stage");
    const viewClock = document.getElementById("view-clock");
    const viewWeek = document.getElementById("view-week");
    const viewMenu = document.getElementById("view-menu");
    const toggleViewBtn = document.getElementById("btn-toggle-view");
    const iconViewWeek = document.getElementById("icon-view-week");
    const iconViewClock = document.getElementById("icon-view-clock");
    const weekDatePicker = document.getElementById("week-date-picker");
    let weekOffset = 0;

    function setActiveMainView(targetView) {
        const leavingMenu = viewMenu && viewMenu.classList.contains("active") && targetView !== "menu";
        if (leavingMenu) persistAllSettings();
        if (welcomeOverlay.classList.contains("active")) closeWelcomeScreen();
        closeCustomKeypad();
        viewClock.classList.toggle("active", targetView === "clock");
        viewWeek.classList.toggle("active", targetView === "week");
        viewMenu.classList.toggle("active", targetView === "menu");
        viewsStage.scrollTop = 0;

        if (targetView === "week") {
            iconViewWeek.style.display = "none";
            iconViewClock.style.display = "block";
            toggleViewBtn.title = "Uhr";
            toggleViewBtn.setAttribute("aria-label", "Uhr");
            buildWeekView();
        } else {
            iconViewWeek.style.display = "block";
            iconViewClock.style.display = "none";
            toggleViewBtn.title = "Woche";
            toggleViewBtn.setAttribute("aria-label", "Woche");
            if (targetView === "clock") {
                renderClockBlocks();
                calculateAllTimes();
            }
        }
    }

    function switchToClockView() { setActiveMainView("clock"); }
    function switchToWeekView() { weekOffset = 0; setActiveMainView("week"); }

    if (toggleViewBtn) {
        toggleViewBtn.addEventListener("click", () => {
            if (viewWeek.classList.contains("active")) switchToClockView();
            else switchToWeekView();
        });
    }

    function changeWeek(delta) { weekOffset += delta; buildWeekView(); }
    function jumpToCurrentWeek() { if (weekOffset !== 0) { weekOffset = 0; buildWeekView(); } }
    function jumpToDateStr(dateStr) {
        if (!dateStr) return;
        const parts = dateStr.split("-").map(Number);
        const targetDate = new Date(parts[0], parts[1] - 1, parts[2]);
        const todayMonday = getMonday(new Date());
        const targetMonday = getMonday(targetDate);
        todayMonday.setHours(12, 0, 0, 0);
        targetMonday.setHours(12, 0, 0, 0);
        weekOffset = Math.round((targetMonday - todayMonday) / (7 * 86400000));
        buildWeekView();
    }

    const btnPrevWeek = on("btn-prev-week", "click", (e) => {
        e.stopPropagation();
        triggerSubtleFeedback(btnPrevWeek, "medium");
        changeWeek(-1);
    });
    const btnNextWeek = on("btn-next-week", "click", (e) => {
        e.stopPropagation();
        triggerSubtleFeedback(btnNextWeek, "medium");
        changeWeek(1);
    });
    on("week-kw-badge", "click", (e) => { e.stopPropagation(); jumpToCurrentWeek(); });
    if (weekDatePicker) weekDatePicker.addEventListener("change", () => jumpToDateStr(weekDatePicker.value));

    const kwMergedSwipebar = document.getElementById("kw-merged-swipebar");
    let kwBarStartX = 0, kwBarDidSwipe = false;
    if (kwMergedSwipebar) {
        kwMergedSwipebar.addEventListener("touchstart", (e) => {
            if (e.touches.length === 1) { kwBarStartX = e.touches[0].clientX; kwBarDidSwipe = false; }
        }, { passive: true });
        kwMergedSwipebar.addEventListener("touchmove", (e) => {
            if (e.touches.length === 1 && Math.abs(e.touches[0].clientX - kwBarStartX) > 22) kwBarDidSwipe = true;
        }, { passive: true });
        kwMergedSwipebar.addEventListener("touchend", (e) => {
            if (e.changedTouches.length !== 1) { kwBarDidSwipe = false; return; }
            const dx = e.changedTouches[0].clientX - kwBarStartX;
            if (Math.abs(dx) > 36) {
                e.preventDefault();
                e.stopPropagation();
                triggerSubtleFeedback(dx < 0 ? btnNextWeek : btnPrevWeek, "medium");
                changeWeek(dx < 0 ? 1 : -1);
                setTimeout(() => { kwBarDidSwipe = false; }, 120);
            } else {
                kwBarDidSwipe = false;
            }
        });
        kwMergedSwipebar.addEventListener("touchcancel", () => { kwBarDidSwipe = false; });
        kwMergedSwipebar.addEventListener("click", (e) => {
            if (kwBarDidSwipe) { e.preventDefault(); e.stopPropagation(); kwBarDidSwipe = false; }
        }, true);
    }

    /* =========================================================
       MENÜ-EINSTELLUNGEN
       ========================================================= */
    const userNameInput = document.getElementById("userNameInput");
    const phrasesEnabledCheck = document.getElementById("phrasesEnabledCheck");
    const phrasesFixedOptionsWrap = document.getElementById("phrases-fixed-options-wrap");
    const phraseGreetingSelect = document.getElementById("phraseGreetingSelect");
    const phraseFarewellSelect = document.getElementById("phraseFarewellSelect");
    const phraseGreetingCustomInput = document.getElementById("phraseGreetingCustomInput");
    const phraseFarewellCustomInput = document.getElementById("phraseFarewellCustomInput");

    const sollHoursInput = document.getElementById("sollHours");
    const sollMinutesInput = document.getElementById("sollMinutes");
    const weeklyHoursInput = document.getElementById("weeklyHoursInput");
    const glzBaseInput = document.getElementById("glzBaseInput");
    const glzBaseDateInput = document.getElementById("glzBaseDateInput");
    const pauseNotifyCheck = document.getElementById("pauseNotifyCheck");
    const pauseNotifyLeadInput = document.getElementById("pauseNotifyLeadInput");
    const pauseNotifyMinsWrap = document.getElementById("pauseNotifyMinsWrap");

    const sollWidgetEnabledCheck = document.getElementById("sollWidgetEnabledCheck");
    const sollWidgetOptionsWrap = document.getElementById("soll-widget-options-wrap");
    const sollWidgetModePills = document.getElementById("soll-widget-mode-pills");

    const pauseWatcherEnabledCheck = document.getElementById("pauseWatcherEnabledCheck");
    const pauseWatcherOptionsWrap = document.getElementById("pause-watcher-options-wrap");
    const pauseWatcherModePills = document.getElementById("pause-watcher-mode-pills");

    const keyboardModePills = document.getElementById("keyboard-mode-pills");

    const styleModeSelect = document.getElementById("styleModeSelect");
    const asymSliderWrap = document.getElementById("asymSliderWrap");
    const asymIntensitySlider = document.getElementById("asymIntensitySlider");
    const asymIntensityVal = document.getElementById("asymIntensityVal");

    const isSmokerCheck = document.getElementById("isSmokerCheck");
    const smokeMinutesInput = document.getElementById("smokeMinutesInput");
    const smokerMinsWrap = document.getElementById("smokerMinsWrap");
    const smokeBar = document.getElementById("smoke-bar");
    const smokeCountDisplay = document.getElementById("smoke-count-display");
    const lightnessSlider = document.getElementById("lightnessSlider");
    const lightnessVal = document.getElementById("lightnessVal");

    function populatePhraseSelect(selectEl, direction, currentVal) {
        if (!selectEl) return;
        const pool = getPhrasePool(direction);
        selectEl.innerHTML = `<option value="">Standard</option>`;
        pool.forEach((tpl) => {
            const opt = document.createElement("option");
            opt.value = tpl;
            opt.textContent = tpl;
            selectEl.appendChild(opt);
        });
        selectEl.value = pool.includes(currentVal) ? currentVal : "";
    }

    populatePhraseSelect(phraseGreetingSelect, "greeting", phraseGreetingSelected);
    populatePhraseSelect(phraseFarewellSelect, "farewell", phraseFarewellSelected);

    if (userNameInput) userNameInput.value = userName;
    if (phrasesEnabledCheck) phrasesEnabledCheck.checked = phrasesEnabled;
    if (phraseGreetingCustomInput) phraseGreetingCustomInput.value = phraseGreetingCustom;
    if (phraseFarewellCustomInput) phraseFarewellCustomInput.value = phraseFarewellCustom;
    if (sollHoursInput) sollHoursInput.value = sollHours;
    if (sollMinutesInput) sollMinutesInput.value = sollMinutes;
    if (weeklyHoursInput) weeklyHoursInput.value = String(weeklyHours).replace(".", ",");
    if (glzBaseInput) glzBaseInput.value = String(glzBaseHours).replace(".", ",");
    if (glzBaseDateInput) glzBaseDateInput.value = glzBaseDate;
    if (pauseNotifyCheck) pauseNotifyCheck.checked = pauseNotifyEnabled;
    if (pauseNotifyLeadInput) pauseNotifyLeadInput.value = pauseNotifyLeadMins;
    if (sollWidgetEnabledCheck) sollWidgetEnabledCheck.checked = sollWidgetEnabled;
    if (pauseWatcherEnabledCheck) pauseWatcherEnabledCheck.checked = pauseWatcherEnabled;
    if (styleModeSelect) styleModeSelect.value = appStyleMode;
    if (asymIntensitySlider) asymIntensitySlider.value = appAsymIntensity;
    if (asymIntensityVal) asymIntensityVal.textContent = appAsymIntensity;
    if (isSmokerCheck) isSmokerCheck.checked = isSmoker;
    if (smokeMinutesInput) smokeMinutesInput.value = smokeMinutesPerBreak;
    if (lightnessSlider) lightnessSlider.value = appLightness;
    if (lightnessVal) lightnessVal.textContent = appLightness;
    if (scribbleSizeSlider) scribbleSizeSlider.value = scribbleSizePct;
    if (scribbleSizeVal) scribbleSizeVal.textContent = scribbleSizePct;

    function persistAllSettings() {
        userName = userNameInput ? userNameInput.value.trim() : userName;
        phrasesEnabled = phrasesEnabledCheck ? phrasesEnabledCheck.checked : phrasesEnabled;
        phraseGreetingSelected = phraseGreetingSelect ? phraseGreetingSelect.value : phraseGreetingSelected;
        phraseFarewellSelected = phraseFarewellSelect ? phraseFarewellSelect.value : phraseFarewellSelected;
        phraseGreetingCustom = phraseGreetingCustomInput ? phraseGreetingCustomInput.value : phraseGreetingCustom;
        phraseFarewellCustom = phraseFarewellCustomInput ? phraseFarewellCustomInput.value : phraseFarewellCustom;

        sollHours = Math.min(24, Math.max(0, parseInt(sollHoursInput ? sollHoursInput.value : sollHours, 10) || 0));
        sollMinutes = Math.min(59, Math.max(0, parseInt(sollMinutesInput ? sollMinutesInput.value : sollMinutes, 10) || 0));

        const parsedWeekly = parseFloat(String(weeklyHoursInput ? weeklyHoursInput.value : weeklyHours).replace(',', '.'));
        weeklyHours = (!isNaN(parsedWeekly) && parsedWeekly > 0 && parsedWeekly <= 48) ? parsedWeekly : 40;

        const parsedGlzBase = parseFloat(String(glzBaseInput ? glzBaseInput.value : glzBaseHours).replace(',', '.'));
        glzBaseHours = !isNaN(parsedGlzBase) ? parsedGlzBase : 0;

        glzBaseDate = glzBaseDateInput ? (glzBaseDateInput.value || "") : glzBaseDate;

        pauseNotifyEnabled = !!(pauseNotifyCheck && pauseNotifyCheck.checked && ("Notification" in window) && Notification.permission === "granted");
        pauseNotifyLeadMins = Math.min(60, Math.max(1, parseInt(pauseNotifyLeadInput ? pauseNotifyLeadInput.value : pauseNotifyLeadMins, 10) || 10));

        sollWidgetEnabled = sollWidgetEnabledCheck ? sollWidgetEnabledCheck.checked : sollWidgetEnabled;
        pauseWatcherEnabled = pauseWatcherEnabledCheck ? pauseWatcherEnabledCheck.checked : pauseWatcherEnabled;

        appStyleMode = styleModeSelect ? styleModeSelect.value : appStyleMode;
        appAsymIntensity = applyAsymIntensity(asymIntensitySlider ? asymIntensitySlider.value : appAsymIntensity);
        document.documentElement.setAttribute("data-style", appStyleMode);

        isSmoker = isSmokerCheck ? isSmokerCheck.checked : isSmoker;
        smokeMinutesPerBreak = Math.min(60, Math.max(1, parseInt(smokeMinutesInput ? smokeMinutesInput.value : smokeMinutesPerBreak, 10) || 5));

        storageSet("userName", userName);
        storageSet("phrasesEnabled", phrasesEnabled);
        storageSet("phraseGreetingSelected", phraseGreetingSelected);
        storageSet("phraseFarewellSelected", phraseFarewellSelected);
        storageSet("phraseGreetingCustom", phraseGreetingCustom);
        storageSet("phraseFarewellCustom", phraseFarewellCustom);
        storageSet("selectedScribbles", JSON.stringify(selectedScribbles));
        storageSet("scribbleSizePct", scribbleSizePct);
        storageSet("appStyleMode", appStyleMode);
        storageSet("appAsymIntensity", appAsymIntensity);
        storageSet("appIconTheme", appIconTheme);
        storageSet("sollHours", sollHours);
        storageSet("sollMinutes", sollMinutes);
        storageSet("weeklyHours", weeklyHours);
        storageSet("glzBaseHours", glzBaseHours);
        storageSet("glzBaseDate", glzBaseDate);
        storageSet("pauseNotifyEnabled", pauseNotifyEnabled);
        storageSet("pauseNotifyLeadMins", pauseNotifyLeadMins);
        storageSet("sollWidgetEnabled", sollWidgetEnabled);
        storageSet("sollWidgetMode", sollWidgetMode);
        storageSet("pauseWatcherEnabled", pauseWatcherEnabled);
        storageSet("pauseWatcherMode", pauseWatcherMode);
        storageSet("keyboardMode", keyboardMode);
        storageSet("isSmoker", isSmoker);
        storageSet("smokeMinutesPerBreak", smokeMinutesPerBreak);
        storageSet("appHue", appHue);
        storageSet("appLightness", appLightness);
        storageSet("appThemeMode", appThemeMode);
        storageSet("appDarkLevel", appDarkLevel);
        storageSet("appDensity", appDensity);
        storageSet("appScribblesEnabled", appScribblesEnabled ? "true" : "false");

        activeWelcomePhrase = resolveCurrentPhraseText("greeting", false);
        if (window.applyAppIconTheme) window.applyAppIconTheme(appIconTheme);
        applyThemeColors(appHue, appLightness);
        keypad.setMode(keyboardMode);
        if (isSmoker) saveTodaySmokeData();
        updateSmokerUI();
        updateAccordionBadges();
        updateSettingsNavPreviews();
        updateWelcomeGreetingText();
        calculateAllTimes();
        checkPauseNotifications();
        updateWelcomeWidgets();
        if (viewWeek.classList.contains("active")) buildWeekView();
        else updateAmpelPill();
    }

    let persistDebounceTimer = null;
    function schedulePersistAllSettings() {
        clearTimeout(persistDebounceTimer);
        persistDebounceTimer = setTimeout(() => {
            persistDebounceTimer = null;
            persistAllSettings();
        }, 180);
    }

    if (userNameInput) {
        userNameInput.addEventListener("input", schedulePersistAllSettings);
        userNameInput.addEventListener("change", persistAllSettings);
    }
    if (glzBaseDateInput) glzBaseDateInput.addEventListener("change", persistAllSettings);

    function syncPhrasesSettingsUI() {
        if (phrasesFixedOptionsWrap) {
            phrasesFixedOptionsWrap.style.display = phrasesEnabled ? "none" : "block";
        }
    }

    if (phrasesEnabledCheck) {
        phrasesEnabledCheck.addEventListener("change", () => {
            phrasesEnabled = phrasesEnabledCheck.checked;
            syncPhrasesSettingsUI();
            persistAllSettings();
        });
    }
    if (phraseGreetingSelect) phraseGreetingSelect.addEventListener("change", persistAllSettings);
    if (phraseFarewellSelect) phraseFarewellSelect.addEventListener("change", persistAllSettings);
    if (phraseGreetingCustomInput) {
        phraseGreetingCustomInput.addEventListener("input", schedulePersistAllSettings);
        phraseGreetingCustomInput.addEventListener("change", persistAllSettings);
    }
    if (phraseFarewellCustomInput) {
        phraseFarewellCustomInput.addEventListener("input", schedulePersistAllSettings);
        phraseFarewellCustomInput.addEventListener("change", persistAllSettings);
    }

    function syncSollWidgetSettingsUI() {
        if (sollWidgetOptionsWrap) {
            sollWidgetOptionsWrap.style.opacity = sollWidgetEnabled ? "1" : "0.45";
            sollWidgetOptionsWrap.style.pointerEvents = sollWidgetEnabled ? "auto" : "none";
        }
        if (sollWidgetModePills) {
            sollWidgetModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
                const isSel = pill.getAttribute("data-sw-mode") === sollWidgetMode;
                pill.classList.toggle("selected", isSel);
                pill.setAttribute("aria-checked", isSel ? "true" : "false");
            });
        }
    }

    function syncPauseWatcherSettingsUI() {
        if (pauseWatcherOptionsWrap) {
            pauseWatcherOptionsWrap.style.opacity = pauseWatcherEnabled ? "1" : "0.45";
            pauseWatcherOptionsWrap.style.pointerEvents = pauseWatcherEnabled ? "auto" : "none";
        }
        if (pauseWatcherModePills) {
            pauseWatcherModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
                const isSel = pill.getAttribute("data-pw-mode") === pauseWatcherMode;
                pill.classList.toggle("selected", isSel);
                pill.setAttribute("aria-checked", isSel ? "true" : "false");
            });
        }
    }

    function syncKeyboardModeUI() {
        if (keyboardModePills) {
            keyboardModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
                const isSel = pill.getAttribute("data-kb-mode") === keyboardMode;
                pill.classList.toggle("selected", isSel);
                pill.setAttribute("aria-checked", isSel ? "true" : "false");
            });
        }
    }

    syncPhrasesSettingsUI();
    syncSollWidgetSettingsUI();
    syncPauseWatcherSettingsUI();
    syncKeyboardModeUI();

    if (sollWidgetEnabledCheck) {
        sollWidgetEnabledCheck.addEventListener("change", () => {
            sollWidgetEnabled = sollWidgetEnabledCheck.checked;
            syncSollWidgetSettingsUI();
            persistAllSettings();
        });
    }

    if (sollWidgetModePills) {
        sollWidgetModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
            pill.addEventListener("click", () => {
                sollWidgetMode = pill.getAttribute("data-sw-mode") || "both";
                syncSollWidgetSettingsUI();
                persistAllSettings();
            });
        });
    }

    if (pauseWatcherEnabledCheck) {
        pauseWatcherEnabledCheck.addEventListener("change", () => {
            pauseWatcherEnabled = pauseWatcherEnabledCheck.checked;
            syncPauseWatcherSettingsUI();
            persistAllSettings();
        });
    }

    if (pauseWatcherModePills) {
        pauseWatcherModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
            pill.addEventListener("click", () => {
                pauseWatcherMode = pill.getAttribute("data-pw-mode") || "both";
                syncPauseWatcherSettingsUI();
                persistAllSettings();
            });
        });
    }

    if (keyboardModePills) {
        keyboardModePills.querySelectorAll(".widget-mode-pill").forEach((pill) => {
            pill.addEventListener("click", () => {
                keyboardMode = pill.getAttribute("data-kb-mode") === "system" ? "system" : "app";
                syncKeyboardModeUI();
                persistAllSettings();
            });
        });
    }

    function syncStyleControlsUI() {
        if (asymSliderWrap && styleModeSelect) {
            asymSliderWrap.style.display = styleModeSelect.value === "asymmetric" ? "block" : "none";
        }
    }
    syncStyleControlsUI();

    if (styleModeSelect) {
        styleModeSelect.addEventListener("change", () => {
            appStyleMode = styleModeSelect.value;
            document.documentElement.setAttribute("data-style", appStyleMode);
            syncStyleControlsUI();
            persistAllSettings();
        });
    }

    if (asymIntensitySlider) {
        asymIntensitySlider.addEventListener("input", () => {
            appAsymIntensity = applyAsymIntensity(asymIntensitySlider.value);
            if (asymIntensityVal) asymIntensityVal.textContent = appAsymIntensity;
            schedulePersistAllSettings();
        });
        asymIntensitySlider.addEventListener("change", persistAllSettings);
    }

    function updatePauseNotifyUI() {
        if (!pauseNotifyCheck) return;
        if (pauseNotifyMinsWrap) pauseNotifyMinsWrap.style.opacity = pauseNotifyCheck.checked ? "1" : "0.45";
        if (pauseNotifyLeadInput) pauseNotifyLeadInput.disabled = !pauseNotifyCheck.checked;
    }
    updatePauseNotifyUI();

    if (pauseNotifyCheck) {
        pauseNotifyCheck.addEventListener("change", async () => {
            if (pauseNotifyCheck.checked) {
                if (!("Notification" in window)) {
                    pauseNotifyCheck.checked = false;
                    updatePauseNotifyUI();
                    persistAllSettings();
                    alert("Benachrichtigungen werden in diesem Browser-Tab nicht unterstützt (auf iOS erst nach „Zum Home-Bildschirm hinzufügen“).");
                    return;
                }
                let perm = Notification.permission;
                if (perm === "default") perm = await Notification.requestPermission();
                if (perm !== "granted") {
                    pauseNotifyCheck.checked = false;
                    if (perm === "denied") {
                        alert("Benachrichtigungen sind in den Browser-Einstellungen blockiert.");
                    }
                } else {
                    pauseNotifyEnabled = true;
                    pauseNotifyLeadMins = Math.min(60, Math.max(1, parseInt(pauseNotifyLeadInput ? pauseNotifyLeadInput.value : 10, 10) || 10));
                    showAppNotification(
                        "Pausen-Vorwarnung aktiv",
                        `${pauseNotifyLeadMins} Min vor 30m/45m/10h.`,
                        "pause-test"
                    );
                }
            } else pauseNotifyEnabled = false;
            updatePauseNotifyUI();
            persistAllSettings();
        });
    }

    function updateSmokerUI() {
        if (smokerMinsWrap && isSmokerCheck) smokerMinsWrap.style.opacity = isSmokerCheck.checked ? "1" : "0.45";
        if (smokeMinutesInput && isSmokerCheck) smokeMinutesInput.disabled = !isSmokerCheck.checked;
        if (smokeBar) smokeBar.style.display = isSmoker ? "grid" : "none";
        if (smokeCountDisplay) smokeCountDisplay.textContent = `${todaySmokeCount}× (-${todaySmokeCount * smokeMinutesPerBreak}m)`;
    }
    if (isSmokerCheck) {
        isSmokerCheck.addEventListener("change", () => {
            isSmoker = isSmokerCheck.checked;
            updateSmokerUI();
            persistAllSettings();
        });
    }

    function saveTodaySmokeData() {
        const todayStr = getTodayStr();
        const dow = new Date().getDay();
        const defaultStatus = getHolidayName(todayStr) ? 'holiday' : ((dow === 0 || dow === 6) ? 'free' : 'work');
        const currentDay = getDayData(todayStr) || { status: defaultStatus, startH: '', startM: '', endH: '', endM: '' };
        currentDay.smokeCount = todaySmokeCount;
        currentDay.smokeTotalMins = todaySmokeCount * smokeMinutesPerBreak;
        currentDay.dayFinalized = todayFinalized;
        saveDayData(todayStr, currentDay);
    }

    on("btn-add-smoke", "click", () => {
        todaySmokeCount++;
        updateSmokerUI();
        saveTodaySmokeData();
        calculateAllTimes();
    });
    on("btn-sub-smoke", "click", () => {
        if (todaySmokeCount > 0) {
            todaySmokeCount--;
            updateSmokerUI();
            saveTodaySmokeData();
            calculateAllTimes();
        }
    });

    updateSmokerUI();
    updateAccordionBadges();
    updateSettingsNavPreviews();
    updateBackupStatusBadge();

    const canvas = document.getElementById("colorWheel");
    const ctx = canvas ? canvas.getContext("2d") : null;
    const wheelCssSize = 165;
    const radius = wheelCssSize / 2;

    function syncColorWheelCanvasSize() {
        if (!canvas || !ctx) return;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const targetW = Math.round(wheelCssSize * dpr);
        const targetH = Math.round(wheelCssSize * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
            canvas.style.width = `${wheelCssSize}px`;
            canvas.style.height = `${wheelCssSize}px`;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function drawWheelDot(hueAngle, dotRadius) {
        if (!ctx) return;
        const rad = hueAngle * Math.PI / 180;
        const dotX = radius + Math.cos(rad) * (radius * 0.7);
        const dotY = radius + Math.sin(rad) * (radius * 0.7);
        ctx.beginPath();
        ctx.arc(dotX, dotY, dotRadius, 0, 2 * Math.PI);
        ctx.fillStyle = "white";
        ctx.fill();
        ctx.lineWidth = dotRadius >= 7 ? 2.5 : 2;
        ctx.strokeStyle = "rgba(0,0,0,0.65)";
        ctx.stroke();
    }

    let wheelCacheCanvas = null;
    let wheelCacheLightness = null;
    let wheelCacheDpr = null;

    function ensureWheelCache(dpr) {
        const wheelL = Math.min(78, appLightness + 12);
        if (wheelCacheCanvas && wheelCacheLightness === wheelL && wheelCacheDpr === dpr) return;
        if (!wheelCacheCanvas) wheelCacheCanvas = document.createElement("canvas");
        wheelCacheCanvas.width = Math.round(wheelCssSize * dpr);
        wheelCacheCanvas.height = Math.round(wheelCssSize * dpr);
        const cctx = wheelCacheCanvas.getContext("2d");
        if (!cctx) return;
        cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        cctx.clearRect(0, 0, wheelCssSize, wheelCssSize);
        for (let angle = 0; angle < 360; angle++) {
            cctx.beginPath();
            cctx.moveTo(radius, radius);
            cctx.arc(radius, radius, radius, (angle - 0.5) * Math.PI / 180, (angle + 1.5) * Math.PI / 180);
            cctx.closePath();
            cctx.fillStyle = `oklch(${wheelL}% 0.24 ${angle})`;
            cctx.fill();
        }
        wheelCacheLightness = wheelL;
        wheelCacheDpr = dpr;
    }

    function drawColorWheel() {
        if (!ctx) return;
        syncColorWheelCanvasSize();
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        ensureWheelCache(dpr);
        ctx.clearRect(0, 0, wheelCssSize, wheelCssSize);
        if (wheelCacheCanvas) {
            ctx.drawImage(wheelCacheCanvas, 0, 0, wheelCssSize, wheelCssSize);
        }
        drawWheelDot(appHue + 120, 4.5);
        drawWheelDot(appHue + 240, 4.5);
        drawWheelDot(appHue, 8);
    }

    const themeModePills = document.getElementById("theme-mode-pills");
    const lightnessSliderLabel = document.getElementById("lightnessSliderLabel");
    const densityModePills = document.getElementById("density-mode-pills");
    const scribblesEnabledCheck = document.getElementById("scribblesEnabledCheck");

    function syncThemeModeUI() {
        if (themeModePills) {
            themeModePills.querySelectorAll("[data-theme-mode]").forEach((pill) => {
                pill.classList.toggle("selected", pill.getAttribute("data-theme-mode") === appThemeMode);
            });
        }
        syncLightnessSliderUI();
    }

    function syncLightnessSliderUI() {
        if (!lightnessSlider) return;
        if (getEffectiveThemeMode() === "dark") {
            lightnessSlider.min = "0";
            lightnessSlider.max = "100";
            lightnessSlider.value = String(appDarkLevel);
            if (lightnessSliderLabel) lightnessSliderLabel.textContent = "Hintergrund (Schwarz → Grau):";
            if (lightnessVal) lightnessVal.textContent = String(appDarkLevel);
        } else {
            lightnessSlider.min = "28";
            lightnessSlider.max = "66";
            lightnessSlider.value = String(appLightness);
            if (lightnessSliderLabel) lightnessSliderLabel.textContent = "Helligkeit Buttons:";
            if (lightnessVal) lightnessVal.textContent = String(appLightness);
        }
    }

    if (themeModePills) {
        themeModePills.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-theme-mode]");
            if (!btn) return;
            const rawMode = btn.getAttribute("data-theme-mode");
            const nextMode = (rawMode === "dark" || rawMode === "light" || rawMode === "system") ? rawMode : "system";
            triggerSubtleFeedback(btn, "light");
            appThemeMode = nextMode;
            storageSet("appThemeMode", appThemeMode);
            applyThemeColors(appHue, appLightness);
            syncThemeModeUI();
            drawColorWheel();
            updateAccordionBadges();
            updateSettingsNavPreviews();
        });
    }

    if (systemColorSchemeMq) {
        const handleSystemThemeChange = () => {
            if (appThemeMode !== "system") return;
            applyThemeColors(appHue, appLightness);
            syncThemeModeUI();
            drawColorWheel();
            updateAccordionBadges();
            updateSettingsNavPreviews();
        };
        if (typeof systemColorSchemeMq.addEventListener === "function") {
            systemColorSchemeMq.addEventListener("change", handleSystemThemeChange);
        } else if (typeof systemColorSchemeMq.addListener === "function") {
            systemColorSchemeMq.addListener(handleSystemThemeChange);
        }
    }

    function syncDensityAndScribblesUI() {
        if (densityModePills) {
            densityModePills.querySelectorAll("[data-density-val]").forEach((pill) => {
                pill.classList.toggle("selected", pill.getAttribute("data-density-val") === appDensity);
            });
        }
        if (scribblesEnabledCheck) {
            scribblesEnabledCheck.checked = appScribblesEnabled;
        }
    }

    if (densityModePills) {
        densityModePills.addEventListener("click", (e) => {
            const btn = e.target.closest("[data-density-val]");
            if (!btn) return;
            const nextDensity = btn.getAttribute("data-density-val");
            if (nextDensity !== "compact" && nextDensity !== "normal" && nextDensity !== "airy") return;
            triggerSubtleFeedback(btn, "light");
            appDensity = nextDensity;
            document.documentElement.setAttribute("data-density", appDensity);
            storageSet("appDensity", appDensity);
            syncDensityAndScribblesUI();
            updateAccordionBadges();
        });
    }

    if (scribblesEnabledCheck) {
        scribblesEnabledCheck.addEventListener("change", () => {
            appScribblesEnabled = !!scribblesEnabledCheck.checked;
            document.documentElement.setAttribute("data-scribbles", appScribblesEnabled ? "on" : "off");
            storageSet("appScribblesEnabled", appScribblesEnabled ? "true" : "false");
            updateAccordionBadges();
        });
    }

    syncThemeModeUI();

    if (lightnessSlider) {
        lightnessSlider.addEventListener("input", () => {
            if (getEffectiveThemeMode() === "dark") {
                appDarkLevel = Math.min(100, Math.max(0, parseInt(lightnessSlider.value, 10) || 0));
                if (lightnessVal) lightnessVal.textContent = String(appDarkLevel);
                applyThemeColors(appHue, appLightness);
                updateAccordionBadges();
                schedulePersistAllSettings();
            } else {
                appLightness = Math.min(66, Math.max(28, parseInt(lightnessSlider.value, 10) || 44));
                if (lightnessVal) lightnessVal.textContent = String(appLightness);
                applyThemeColors(appHue, appLightness);
                drawColorWheel();
                updateAccordionBadges();
                schedulePersistAllSettings();
            }
        });
        lightnessSlider.addEventListener("change", persistAllSettings);
    }

    let hueSaveTimer = null;
    function scheduleHueSave() {
        clearTimeout(hueSaveTimer);
        hueSaveTimer = setTimeout(() => {
            storageSet("appHue", appHue);
        }, 180);
    }

    function handleColorPick(e) {
        if (!canvas) return;
        if (e.cancelable) e.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const pt = (e.touches && e.touches.length > 0) ? e.touches[0] : e;
        const x = pt.clientX - rect.left - (rect.width / 2);
        const y = pt.clientY - rect.top - (rect.height / 2);
        let angle = Math.atan2(y, x) * 180 / Math.PI;
        if (angle < 0) angle += 360;
        appHue = Math.round(angle);
        applyThemeColors(appHue, appLightness);
        drawColorWheel();
        updateAccordionBadges();
        scheduleHueSave();
    }

    if (canvas) {
        const stopMousePick = () => {
            window.removeEventListener("mousemove", handleColorPick);
            storageSet("appHue", appHue);
        };
        const stopTouchPick = () => {
            window.removeEventListener("touchmove", handleColorPick);
            storageSet("appHue", appHue);
        };
        canvas.addEventListener("mousedown", (e) => {
            handleColorPick(e);
            window.addEventListener("mousemove", handleColorPick);
        });
        window.addEventListener("mouseup", stopMousePick);
        canvas.addEventListener("touchstart", (e) => {
            handleColorPick(e);
            window.addEventListener("touchmove", handleColorPick, { passive: false });
        }, { passive: false });
        window.addEventListener("touchend", stopTouchPick);
        window.addEventListener("touchcancel", stopTouchPick);
    }

    const settingsPageMain = document.getElementById("settings-page-main");
    const settingsPageWork = document.getElementById("settings-page-work");
    const settingsPageWidgets = document.getElementById("settings-page-widgets");
    const settingsPageDesign = document.getElementById("settings-page-design");

    function showSettingsSubpage(pageName) {
        closeCustomKeypad();
        if (settingsPageMain) settingsPageMain.style.display = pageName === "main" ? "block" : "none";
        if (settingsPageWork) settingsPageWork.style.display = pageName === "work" ? "block" : "none";
        if (settingsPageWidgets) settingsPageWidgets.style.display = pageName === "widgets" ? "block" : "none";
        if (settingsPageDesign) settingsPageDesign.style.display = pageName === "design" ? "block" : "none";

        if (pageName === "work") {
            collapseAccordionsInGroup("work", null);
            updateAccordionBadges();
        } else if (pageName === "widgets") {
            collapseAccordionsInGroup("widgets", null);
            if (phrasesEnabledCheck) phrasesEnabledCheck.checked = phrasesEnabled;
            populatePhraseSelect(phraseGreetingSelect, "greeting", phraseGreetingSelected);
            populatePhraseSelect(phraseFarewellSelect, "farewell", phraseFarewellSelected);
            if (phraseGreetingCustomInput) phraseGreetingCustomInput.value = phraseGreetingCustom;
            if (phraseFarewellCustomInput) phraseFarewellCustomInput.value = phraseFarewellCustom;
            if (sollWidgetEnabledCheck) sollWidgetEnabledCheck.checked = sollWidgetEnabled;
            if (pauseWatcherEnabledCheck) pauseWatcherEnabledCheck.checked = pauseWatcherEnabled;
            syncPhrasesSettingsUI();
            syncSollWidgetSettingsUI();
            syncPauseWatcherSettingsUI();
            syncKeyboardModeUI();
            updateAccordionBadges();
        } else if (pageName === "design") {
            const wheelCard = document.getElementById("color-wheel-accordion-card");
            collapseAccordionsInGroup("design", wheelCard);
            if (wheelCard) {
                wheelCard.classList.add("is-open");
                const btn = wheelCard.querySelector(".section-accordion-btn");
                if (btn) btn.setAttribute("aria-expanded", "true");
            }
            syncThemeModeUI();
            syncDensityAndScribblesUI();
            renderScribblePicker();
            syncIconThemePickerUI();
            updateAccordionBadges();
            drawColorWheel();
        } else if (pageName === "main") {
            collapseAccordionsInGroup("main", null);
            updateSettingsNavPreviews();
            updateBackupStatusBadge();
        }
    }

    function openSettingsMenu() {
        persistAllSettings();
        showSettingsSubpage("main");
        setActiveMainView("menu");
    }

    on("btn-settings", "click", openSettingsMenu);
    on("btn-open-work-subpage", "click", () => showSettingsSubpage("work"));
    on("btn-open-widgets-subpage", "click", () => showSettingsSubpage("widgets"));
    on("btn-open-design-subpage", "click", () => showSettingsSubpage("design"));
    on("btn-back-from-work", "click", () => { persistAllSettings(); showSettingsSubpage("main"); });
    on("btn-back-from-widgets", "click", () => { persistAllSettings(); showSettingsSubpage("main"); });
    on("btn-back-from-design", "click", () => { persistAllSettings(); showSettingsSubpage("main"); });
    on("btn-close-settings", "click", () => { persistAllSettings(); switchToClockView(); });

    on("btn-force-update", "click", async () => {
        const btn = document.getElementById("btn-force-update");
        if (btn) {
            btn.textContent = "Suche...";
            btn.disabled = true;
        }
        const didReload = await forceAppReload();
        if (!didReload && btn) {
            btn.textContent = "↻ Update erzwingen";
            btn.disabled = false;
        }
    });

    // Einstellungen-Inputs am Keypad registrieren
    registerKeypadInput(sollHoursInput, { mode: "number", label: "Soll-Stunden (0–24)", min: 0, max: 24, step: 1, nextEl: sollMinutesInput, onCommit: () => persistAllSettings() });
    registerKeypadInput(sollMinutesInput, { mode: "number", label: "Soll-Minuten (0–59)", min: 0, max: 59, step: 5, onCommit: () => persistAllSettings() });
    registerKeypadInput(pauseNotifyLeadInput, { mode: "number", label: "Vorwarnung (Minuten)", min: 1, max: 60, step: 5, onCommit: () => persistAllSettings() });
    registerKeypadInput(smokeMinutesInput, { mode: "number", label: "Minuten pro Raucherpause", min: 1, max: 60, step: 1, onCommit: () => persistAllSettings() });
    registerKeypadInput(glzBaseInput, { mode: "number", label: "GLZ-Startsaldo (h)", min: -200, max: 300, step: 0.5, allowDecimal: true, allowNegative: true, onCommit: () => persistAllSettings() });
    registerKeypadInput(weeklyHoursInput, { mode: "number", label: "Wochenstunden (1–48)", min: 1, max: 48, step: 0.5, allowDecimal: true, onCommit: () => persistAllSettings() });

    // Subtiles Feedback für normale Eingaben
    document.addEventListener("pointerdown", (e) => {
        const inp = e.target.closest("input, select");
        if (inp && !inp.disabled && !inp.classList.contains("keypad-bound-input")) {
            triggerSubtleFeedback(inp, "light");
        }
    }, { passive: true });

    /* =========================================================
       TAGESANSICHT: MEHRERE K / G-BLÖCKE & BERECHNUNG
       ========================================================= */
    const clockBlocksStack = document.getElementById("clock-blocks-stack");
    const clockValidationHint = document.getElementById("clock-validation-hint");
    const sessionsBreakBar = document.getElementById("sessions-break-bar");
    const sessionsGapSum = document.getElementById("sessions-gap-sum");

    let todaySessions = [];

    function timeObjToSecs(t) {
        if (!t || t.h === "" || isNaN(parseInt(t.h, 10))) return null;
        return (parseInt(t.h, 10) * 3600) + ((parseInt(t.m, 10) || 0) * 60) + (parseInt(t.s, 10) || 0);
    }

    function isEndAfterStart(startObj, endObj) {
        if (!startObj || !endObj) return true;
        const sSecs = timeObjToSecs(startObj);
        const eSecs = timeObjToSecs(endObj);
        if (sSecs === null || eSecs === null) return true;
        return eSecs > sSecs;
    }

    function getNowSecsOfDay() {
        const now = new Date();
        return (now.getHours() * 3600) + (now.getMinutes() * 60) + now.getSeconds();
    }

    function getSessionMetricsFromList(sessionsArr, liveEndSecs = null) {
        const intervals = [];
        for (let i = 0; i < sessionsArr.length; i++) {
            const sSecs = timeObjToSecs(sessionsArr[i].start);
            let eSecs = timeObjToSecs(sessionsArr[i].end);
            const hasExplicitEnd = eSecs !== null;
            if (!hasExplicitEnd && liveEndSecs !== null && i === sessionsArr.length - 1 && sSecs !== null) {
                eSecs = liveEndSecs;
            }
            if (sSecs !== null && eSecs !== null && eSecs > sSecs) {
                intervals.push([sSecs, eSecs]);
            }
        }
        if (intervals.length === 0) return { totalPresSecs: 0, totalGapSecs: 0 };
        intervals.sort((a, b) => a[0] - b[0]);

        const merged = [intervals[0].slice()];
        for (let i = 1; i < intervals.length; i++) {
            const cur = intervals[i];
            const prev = merged[merged.length - 1];
            if (cur[0] <= prev[1]) {
                if (cur[1] > prev[1]) prev[1] = cur[1];
            } else {
                merged.push(cur.slice());
            }
        }

        let totalPresSecs = 0, totalGapSecs = 0;
        for (let i = 0; i < merged.length; i++) {
            totalPresSecs += (merged[i][1] - merged[i][0]);
            if (i > 0) totalGapSecs += (merged[i][0] - merged[i - 1][1]);
        }
        return { totalPresSecs, totalGapSecs };
    }
    const getSessionMetrics = (liveEndSecs = null) => getSessionMetricsFromList(todaySessions, liveEndSecs);

    const notifiedKeysInMemory = new Set();

    function computePauseBoundaryTimes() {
        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();
        const hasOpenLast = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));
        const { totalGapSecs } = pS ? getSessionMetrics(hasOpenLast ? getNowSecsOfDay() : null) : { totalGapSecs: 0 };
        const smokeSecs = getTodaySmokeSecs();
        if (timeEngine) {
            return timeEngine.computePauseBoundarySchedule(pS, totalGapSecs, smokeSecs);
        }
        if (!pS) return {
            limit30Time: "", limit45Time: "", limit10hTime: "",
            limit30SafeTime: "", limit45SafeTime: "", limit10hSafeTime: "",
            limit10hPresSecs: MAX_10H_THRESHOLD_SECS, totalGapSecs: 0
        };
        const hours = parseInt(pS.h, 10);
        const minutes = parseInt(pS.m, 10) || 0;
        const seconds = parseInt(pS.s, 10) || 0;
        const remLegal45For10h = Math.max(0, 2700 - totalGapSecs);
        const deductFor10h = Math.max(remLegal45For10h, smokeSecs);
        const limit10hPresSecs = (10 * 3600) + deductFor10h;
        const startTime = new Date();
        startTime.setHours(hours, minutes, seconds, 0);
        const addS = (s) => new Date(startTime.getTime() + (s + totalGapSecs) * 1000);
        const formatT = (d) => `${format2(d.getHours())}:${format2(d.getMinutes())}:${format2(d.getSeconds())}`;
        return {
            limit30SafeTime: formatT(addS(PAUSE_30_THRESHOLD_SECS - 1)),
            limit30Time: formatT(addS(PAUSE_30_THRESHOLD_SECS)),
            limit45SafeTime: formatT(addS(PAUSE_45_THRESHOLD_SECS - 1)),
            limit45Time: formatT(addS(PAUSE_45_THRESHOLD_SECS)),
            limit10hSafeTime: formatT(addS(limit10hPresSecs - 1)),
            limit10hTime: formatT(addS(limit10hPresSecs)),
            limit10hPresSecs,
            totalGapSecs
        };
    }

    const dayPauseOverviewCard = document.getElementById("day-pause-overview-card");
    const btnToggleDayPauseOverview = document.getElementById("btn-toggle-day-pause-overview");
    const dpoMetaBadge = document.getElementById("dpo-meta-badge");
    const dpoEmptyHint = document.getElementById("dpo-empty-hint");
    const dpoContent = document.getElementById("dpo-content");
    const dpoTimeNone = document.getElementById("dpo-time-none");
    const dpoTime30 = document.getElementById("dpo-time-30");
    const dpoTime45 = document.getElementById("dpo-time-45");
    const dpoTime10h = document.getElementById("dpo-time-10h");
    const dpoZone0 = document.getElementById("dpo-zone-0");
    const dpoZone30 = document.getElementById("dpo-zone-30");
    const dpoZone45 = document.getElementById("dpo-zone-45");
    const dpoZone10h = document.getElementById("dpo-zone-10h");

    if (dayPauseOverviewCard && btnToggleDayPauseOverview) {
        const savedOpen = storageGet("dayPauseOverviewOpen") === "true";
        dayPauseOverviewCard.classList.toggle("is-open", savedOpen);
        btnToggleDayPauseOverview.setAttribute("aria-expanded", savedOpen ? "true" : "false");
        btnToggleDayPauseOverview.addEventListener("click", () => {
            const willOpen = !dayPauseOverviewCard.classList.contains("is-open");
            dayPauseOverviewCard.classList.toggle("is-open", willOpen);
            btnToggleDayPauseOverview.setAttribute("aria-expanded", willOpen ? "true" : "false");
            storageSet("dayPauseOverviewOpen", willOpen ? "true" : "false");
            triggerSubtleFeedback(btnToggleDayPauseOverview, "light");
        });
    }

    let lastDpoSignature = "";
    function updateDayPauseOverviewUI() {
        if (!dayPauseOverviewCard) return;
        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();
        if (!pS || !lastSess) {
            if (lastDpoSignature !== "empty") {
                lastDpoSignature = "empty";
                if (dpoEmptyHint) dpoEmptyHint.style.display = "block";
                if (dpoContent) dpoContent.style.display = "none";
                if (dpoMetaBadge) dpoMetaBadge.textContent = "—";
            }
            return;
        }

        const hasOpenLast = !!(lastSess.start && (!lastSess.end || !lastSess.end.h));
        const isLiveRunning = hasOpenLast && !todayFinalized;
        const metrics = getSessionMetrics(isLiveRunning ? getNowSecsOfDay() : null);
        const presVal = metrics.totalPresSecs;
        const bounds = computePauseBoundaryTimes();

        let activeZone = "none";
        if (presVal >= bounds.limit10hPresSecs) activeZone = "10h";
        else if (presVal >= PAUSE_45_THRESHOLD_SECS) activeZone = "45";
        else if (presVal >= PAUSE_30_THRESHOLD_SECS) activeZone = "30";

        const sig = `${bounds.limit30SafeTime}|${bounds.limit30Time}|${bounds.limit45Time}|${bounds.limit10hTime}|${activeZone}`;
        if (sig === lastDpoSignature) return;
        lastDpoSignature = sig;

        if (dpoEmptyHint) dpoEmptyHint.style.display = "none";
        if (dpoContent) dpoContent.style.display = "flex";

        if (dpoTimeNone) dpoTimeNone.textContent = `bis ${bounds.limit30SafeTime}`;
        if (dpoTime30) dpoTime30.textContent = `ab ${bounds.limit30Time}`;
        if (dpoTime45) dpoTime45.textContent = `ab ${bounds.limit45Time}`;
        if (dpoTime10h) dpoTime10h.textContent = `ab ${bounds.limit10hTime}`;

        const zoneMetaLabels = { none: "Keine Pause", "30": "30m Pause", "45": "45m Pause", "10h": "> 10h!" };
        if (dpoMetaBadge) dpoMetaBadge.textContent = zoneMetaLabels[activeZone] || "—";

        [dpoZone0, dpoZone30, dpoZone45, dpoZone10h].forEach(el => {
            if (el) el.classList.remove("is-active");
        });
        if (activeZone === "none" && dpoZone0) dpoZone0.classList.add("is-active");
        else if (activeZone === "30" && dpoZone30) dpoZone30.classList.add("is-active");
        else if (activeZone === "45" && dpoZone45) dpoZone45.classList.add("is-active");
        else if (activeZone === "10h" && dpoZone10h) dpoZone10h.classList.add("is-active");
    }

    function checkPauseNotifications() {
        if (!pauseNotifyEnabled || !("Notification" in window) || Notification.permission !== "granted") return;
        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();
        const isOpen = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));
        if (!pS || !isOpen) return;

        const stH = parseInt(pS.h, 10);
        const stM = parseInt(pS.m, 10) || 0;
        const stS = parseInt(pS.s, 10) || 0;
        const startSecs = (stH * 3600) + (stM * 60) + stS;
        const nowSecs = getNowSecsOfDay();
        if (nowSecs <= startSecs) return;

        const metrics = getSessionMetrics(nowSecs);
        const totalPresSecs = metrics.totalPresSecs > 0 ? metrics.totalPresSecs : (nowSecs - startSecs);
        const totalGapSecs = metrics.totalGapSecs || 0;

        const todayStr = getTodayStr();
        const leadSecs = pauseNotifyLeadMins * 60;
        const { limit30Time, limit45Time, limit10hSafeTime, limit10hPresSecs } = computePauseBoundaryTimes();

        if (totalGapSecs < 1800 && totalPresSecs >= (PAUSE_30_THRESHOLD_SECS - leadSecs) && totalPresSecs < (PAUSE_30_THRESHOLD_SECS + 180)) {
            const key30 = `notified_p30_${todayStr}`;
            if (!notifiedKeysInMemory.has(key30) && !storageGet(key30)) {
                notifiedKeysInMemory.add(key30);
                storageSet(key30, "1");
                const remMins = Math.max(0, Math.ceil((PAUSE_30_THRESHOLD_SECS - totalPresSecs) / 60));
                showAppNotification("30-Min-Pause", remMins > 0 ? `In ${remMins} Min (${limit30Time}).` : `Grenze ${limit30Time} erreicht.`, "pause-30");
            }
        }

        if (totalGapSecs < 2700 && totalPresSecs >= (PAUSE_45_THRESHOLD_SECS - leadSecs) && totalPresSecs < (PAUSE_45_THRESHOLD_SECS + 180)) {
            const key45 = `notified_p45_${todayStr}`;
            if (!notifiedKeysInMemory.has(key45) && !storageGet(key45)) {
                notifiedKeysInMemory.add(key45);
                storageSet(key45, "1");
                const remMins = Math.max(0, Math.ceil((PAUSE_45_THRESHOLD_SECS - totalPresSecs) / 60));
                showAppNotification("45-Min-Pause", remMins > 0 ? `In ${remMins} Min (${limit45Time}).` : `Grenze ${limit45Time} erreicht.`, "pause-45");
            }
        }

        if (totalPresSecs >= (limit10hPresSecs - leadSecs) && totalPresSecs < (limit10hPresSecs + 180)) {
            const key10h = `notified_p10h_${todayStr}`;
            if (!notifiedKeysInMemory.has(key10h) && !storageGet(key10h)) {
                notifiedKeysInMemory.add(key10h);
                storageSet(key10h, "1");
                const remMins = Math.max(0, Math.ceil((limit10hPresSecs - totalPresSecs) / 60));
                showAppNotification("10-Std-Grenze", remMins > 0 ? `In ${remMins} Min (bis ${limit10hSafeTime}).` : `10h-Grenze (${limit10hSafeTime}) erreicht!`, "pause-10h");
            }
        }
    }

    function updateBreakBarUI() {
        if (!sessionsBreakBar || !sessionsGapSum) return;
        const lastSess = todaySessions.length > 0 ? todaySessions[todaySessions.length - 1] : null;
        const hasOpenLast = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));
        const { totalGapSecs } = getSessionMetrics(hasOpenLast ? getNowSecsOfDay() : null);
        if (totalGapSecs > 0) {
            sessionsBreakBar.style.display = "flex";
            sessionsGapSum.textContent = `${Math.round(totalGapSecs / 60)} min`;
        } else {
            sessionsBreakBar.style.display = "none";
        }
    }

    function updateClockValidationUI() {
        let hasInvalidRange = false;
        if (clockBlocksStack) {
            clockBlocksStack.querySelectorAll(".clock-block-row").forEach((rowEl, idx) => {
                const blk = todaySessions[idx];
                const endPill = rowEl.querySelector(".pill-end");
                const invalid = !!(blk && blk.start && blk.end && !isEndAfterStart(blk.start, blk.end));
                if (endPill) endPill.classList.toggle("is-invalid", invalid);
                if (invalid) hasInvalidRange = true;
            });
        }
        if (clockValidationHint) {
            clockValidationHint.style.display = hasInvalidRange ? "block" : "none";
        }
        return !hasInvalidRange;
    }

    function syncTimeBlockFromInputs(blk, startInp, endInp, finalize) {
        if (!blk || !startInp || !endInp) return;
        if (finalize && startInp.value.trim()) {
            const finS = finalizeHhMmDigits(startInp.value);
            startInp.value = finS !== null ? finS : "";
        }
        if (finalize && endInp.value.trim()) {
            const finE = finalizeHhMmDigits(endInp.value);
            endInp.value = finE !== null ? finE : "";
        }

        const ps = parseHhMmString(startInp.value);
        const pe = parseHhMmString(endInp.value);

        if (!ps) {
            blk.start = null;
        } else {
            const oldS = blk.start;
            blk.start = { h: ps.h, m: ps.m, s: (oldS && oldS.h === ps.h && oldS.m === ps.m) ? (oldS.s || "00") : "00" };
        }

        if (!pe) {
            blk.end = null;
        } else {
            const oldE = blk.end;
            blk.end = { h: pe.h, m: pe.m, s: (oldE && oldE.h === pe.h && oldE.m === pe.m) ? (oldE.s || "00") : "00" };
        }
    }

    if (clockBlocksStack) {
        clockBlocksStack.addEventListener("click", (e) => {
            const delBtn = e.target.closest("[data-del-clk-idx]");
            if (!delBtn) return;
            closeCustomKeypad();
            const delIdx = parseInt(delBtn.getAttribute("data-del-clk-idx"), 10);
            if (todaySessions.length > delIdx) {
                todaySessions.splice(delIdx, 1);
            }
            renderClockBlocks();
            saveSessionsAndDay();
            calculateAllTimes();
        });
    }

    function renderClockBlocks() {
        if (!clockBlocksStack) return;
        const displayBlocks = todaySessions.length > 0 ? todaySessions : [{ start: null, end: null }];
        clockBlocksStack.innerHTML = "";

        displayBlocks.forEach((blk, idx) => {
            const row = document.createElement("div");
            row.className = "clock-block-row";

            const startStr = (blk.start && blk.start.h !== "")
                ? `${format2(parseInt(blk.start.h, 10) || 0)}:${format2(parseInt(blk.start.m, 10) || 0)}`
                : "";
            const endStr = (blk.end && blk.end.h !== "")
                ? `${format2(parseInt(blk.end.h, 10) || 0)}:${format2(parseInt(blk.end.m, 10) || 0)}`
                : "";
            const isInvalid = !!(blk.start && blk.end && !isEndAfterStart(blk.start, blk.end));

            row.innerHTML = `
                <div class="dual-manual-pills">
                    <div class="kg-pill pill-start">
                        <div class="kg-pill-tag">K</div>
                        <input type="text" class="kg-pill-input clk-start keypad-bound-input" value="${startStr}" inputmode="none" autocomplete="off" autocorrect="off" spellcheck="false" readonly placeholder="hh:mm" aria-label="Block ${idx + 1} Kommen hh:mm">
                    </div>
                    <div class="kg-pill pill-end${isInvalid ? " is-invalid" : ""}">
                        <div class="kg-pill-tag">G</div>
                        <input type="text" class="kg-pill-input clk-end keypad-bound-input" value="${endStr}" inputmode="none" autocomplete="off" autocorrect="off" spellcheck="false" readonly placeholder="hh:mm" aria-label="Block ${idx + 1} Gehen hh:mm">
                    </div>
                </div>
                ${displayBlocks.length > 1 ? `<button type="button" class="btn-clock-block-del" data-del-clk-idx="${idx}" aria-label="Block entfernen">×</button>` : ""}
            `;
            clockBlocksStack.appendChild(row);
        });

        const rows = Array.from(clockBlocksStack.querySelectorAll(".clock-block-row"));
        rows.forEach((row, idx) => {
            const startInp = row.querySelector(".clk-start");
            const endInp = row.querySelector(".clk-end");
            const nextRowStart = rows[idx + 1] ? rows[idx + 1].querySelector(".clk-start") : null;

            const syncBlockFromInputs = (finalize) => {
                while (todaySessions.length <= idx) {
                    todaySessions.push({ start: null, end: null });
                }
                syncTimeBlockFromInputs(todaySessions[idx], startInp, endInp, finalize);
                updateClockValidationUI();
                if (finalize) {
                    saveSessionsAndDay();
                }
                calculateAllTimes();
            };

            const lblPrefix = rows.length > 1 ? `#${idx + 1} ` : "";
            registerKeypadInput(startInp, {
                mode: "hhmm",
                label: `${lblPrefix}Kommen (hh:mm)`,
                nextEl: endInp,
                onCommit: (_, fin) => syncBlockFromInputs(fin)
            });
            registerKeypadInput(endInp, {
                mode: "hhmm",
                label: `${lblPrefix}Gehen (hh:mm)`,
                nextEl: nextRowStart,
                onCommit: (_, fin) => syncBlockFromInputs(fin)
            });
        });

        applyKeyboardModeToInputs();
        updateClockValidationUI();
        updateBreakBarUI();
    }

    function saveSessionsAndDay() {
        const todayStr = getTodayStr();
        const validPersistSessions = todaySessions.filter(b =>
            (b.start && b.start.h !== "" && (!b.end || b.end.h === "" || isEndAfterStart(b.start, b.end)))
        );

        updateBreakBarUI();

        if (todaySessions.length > 0) {
            storageSet("savedTodaySessions", JSON.stringify({ date: todayStr, sessions: todaySessions }));
        } else {
            storageRemove("savedTodaySessions");
        }

        const dow = new Date().getDay();
        const holidayNameToday = getHolidayName(todayStr);
        if (validPersistSessions.length === 0 && todaySmokeCount === 0 && !todayFinalized && (dow === 0 || dow === 6)) {
            storageRemove("day_" + todayStr);
            return;
        }

        const firstStart = validPersistSessions.length > 0 ? validPersistSessions[0].start : null;
        const lastSess = validPersistSessions.length > 0 ? validPersistSessions[validPersistSessions.length - 1] : null;
        const lastEnd = (lastSess && lastSess.end && lastSess.end.h !== "") ? lastSess.end : null;
        const { totalPresSecs } = getSessionMetricsFromList(validPersistSessions, null);

        const defaultStatus = holidayNameToday ? 'holiday' : ((dow === 0 || dow === 6) ? 'free' : 'work');
        let currentDay = getDayData(todayStr) || { status: defaultStatus };
        if (validPersistSessions.length > 0 && (currentDay.status === 'free' || currentDay.status === 'holiday')) currentDay.status = 'work';
        currentDay.startH = firstStart ? firstStart.h : '';
        currentDay.startM = firstStart ? firstStart.m : '';
        currentDay.endH = lastEnd ? lastEnd.h : '';
        currentDay.endM = lastEnd ? lastEnd.m : '';
        currentDay.sessions = validPersistSessions;
        currentDay.customPresSecs = totalPresSecs > 0 ? totalPresSecs : null;
        currentDay.dayFinalized = todayFinalized;
        saveDayData(todayStr, currentDay);
    }

    on("btn-clock-add-block", "click", () => {
        closeCustomKeypad();
        if (todaySessions.length === 0) {
            todaySessions.push({ start: null, end: null });
        }
        todaySessions.push({ start: null, end: null });
        renderClockBlocks();
        saveSessionsAndDay();
        calculateAllTimes();
    });

    function applyPhraseForDirection(direction, allowRotationStep) {
        if (!phrasesEnabled) {
            updateWelcomeGreetingText(resolveCurrentPhraseText(direction, false));
            return;
        }
        if (allowRotationStep && typeof getRotatedPhrase === "function") {
            const phrase = getRotatedPhrase(direction, userName);
            updateWelcomeGreetingText(phrase || getDefaultGreetingText());
            return;
        }
        updateWelcomeGreetingText(resolveCurrentPhraseText(direction, false));
    }

    function triggerStampComeNow() {
        todayFinalized = false;
        const now = new Date();
        const tObj = { h: format2(now.getHours()), m: format2(now.getMinutes()), s: format2(now.getSeconds()) };

        const emptyStartIdx = todaySessions.findIndex(b => (!b.start || b.start.h === "") && (!b.end || b.end.h === ""));
        if (emptyStartIdx >= 0) {
            todaySessions[emptyStartIdx].start = tObj;
        } else if (todaySessions.length === 0) {
            todaySessions.push({ start: tObj, end: null });
        } else {
            const last = todaySessions[todaySessions.length - 1];
            if (last.end !== null && last.end.h !== "") todaySessions.push({ start: tObj, end: null });
            else last.start = tObj;
        }

        if (!glzBaseDate) {
            glzBaseDate = getTodayStr();
            if (glzBaseDateInput) glzBaseDateInput.value = glzBaseDate;
            storageSet("glzBaseDate", glzBaseDate);
        }
        renderClockBlocks();
        saveSessionsAndDay();
        applyPhraseForDirection("greeting", true);
        welcomeActionMode = getLogicalNextMode();
        syncActionButtonVisuals();
        calculateAllTimes();
        checkPauseNotifications();
        updateWelcomeWidgets();
    }

    function triggerStampGoNow() {
        const now = new Date();
        const tObj = { h: format2(now.getHours()), m: format2(now.getMinutes()), s: format2(now.getSeconds()) };

        const openIdx = todaySessions.findIndex(b => b.start && b.start.h !== "" && (!b.end || b.end.h === ""));
        if (openIdx >= 0) {
            todaySessions[openIdx].end = tObj;
        } else if (todaySessions.length === 0) {
            todaySessions.push({ start: { h: "00", m: "00", s: "00" }, end: tObj });
        } else {
            todaySessions[todaySessions.length - 1].end = tObj;
        }

        renderClockBlocks();
        saveSessionsAndDay();
        applyPhraseForDirection("farewell", true);
        welcomeActionMode = getLogicalNextMode();
        syncActionButtonVisuals();
        calculateAllTimes();
        updateWelcomeWidgets();
    }

    if (btnWelcomeAction) {
        btnWelcomeAction.addEventListener("pointerdown", (e) => {
            if (welcomeActionMode !== "go") return;
            orbGestureLock = true;
            orbStartX = e.clientX;
            orbStartY = e.clientY;
            clearTimeout(longPressGoTimer);
            longPressGoTimer = setTimeout(() => {
                activateOrbMode(orbStartX, orbStartY);
            }, 460);
        });

        btnWelcomeAction.addEventListener("click", () => {
            if (suppressNextActionClick) { suppressNextActionClick = false; return; }
            if (welcomeActionMode === "go") triggerStampGoNow();
            else triggerStampComeNow();
        });
    }

    window.addEventListener("pointermove", (e) => {
        if (longPressGoTimer && !orbModeActive && Math.hypot(e.clientX - orbStartX, e.clientY - orbStartY) > 12) {
            clearTimeout(longPressGoTimer);
            longPressGoTimer = null;
        }
        if (!orbModeActive) return;
        updateOrbPosition(e.clientX, e.clientY);
    }, { passive: true });

    window.addEventListener("pointerup", () => {
        clearTimeout(longPressGoTimer);
        longPressGoTimer = null;
        if (orbModeActive) releaseOrbMode();
        else if (orbGestureLock) { orbGestureLock = false; orbReleaseCooldownUntil = Date.now() + 150; }
    });

    window.addEventListener("pointercancel", () => {
        clearTimeout(longPressGoTimer);
        longPressGoTimer = null;
        if (orbModeActive) resetOrbState();
        else if (orbGestureLock) { orbGestureLock = false; orbReleaseCooldownUntil = Date.now() + 150; }
    });

    if (btnWelcomeMenu) btnWelcomeMenu.addEventListener("click", closeWelcomeScreen);

    const getTodaySmokeSecs = () => isSmoker ? todaySmokeCount * smokeMinutesPerBreak * 60 : 0;

    function getDeductionDetails(totalPresSecs, smokeSecs, totalGapSecs = 0) {
        if (timeEngine) return timeEngine.getDeductionDetails(totalPresSecs, smokeSecs, totalGapSecs);
        let legalPauseSecs = 0;
        if (totalPresSecs >= PAUSE_45_THRESHOLD_SECS) legalPauseSecs = 45 * 60;
        else if (totalPresSecs >= PAUSE_30_THRESHOLD_SECS) legalPauseSecs = 30 * 60;
        const remainingLegalSecs = Math.max(0, legalPauseSecs - Math.max(0, totalGapSecs || 0));
        const totalDeductSecs = Math.max(remainingLegalSecs, Math.max(0, smokeSecs || 0));
        return { netSecs: Math.max(0, totalPresSecs - totalDeductSecs), totalDeductSecs };
    }

    function calculateAllTimes() {
        updateStampStatusUI();
        updateBreakBarUI();
        calculateWorkingTime();
        updateDayPauseOverviewUI();
        updateWelcomeWidgets();
    }

    let lastClockLiveLabelState = null;

    function calculateWorkingTime() {
        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();

        const labelDec = document.getElementById("label-decimal-time");
        const labelOver = document.getElementById("label-overtime");
        const decOutputEl = document.getElementById("output-decimal-time");
        const pauseHintEl = document.getElementById("output-pause-hint");
        const overOutputEl = document.getElementById("output-overtime");

        if (!labelDec || !labelOver || !decOutputEl || !pauseHintEl || !overOutputEl) return;

        if (!pS || !lastSess) {
            if (lastClockLiveLabelState !== false) {
                labelDec.textContent = "Dezimal (h)";
                labelOver.textContent = "+/-";
                lastClockLiveLabelState = false;
            }
            decOutputEl.textContent = "-";
            pauseHintEl.style.display = "none";
            overOutputEl.textContent = "-";
            return;
        }

        const hasInvalid = todaySessions.some(b => b.start && b.end && !isEndAfterStart(b.start, b.end));
        if (hasInvalid) {
            if (lastClockLiveLabelState !== false) {
                labelDec.textContent = "Dezimal (h)";
                labelOver.textContent = "+/-";
                lastClockLiveLabelState = false;
            }
            decOutputEl.textContent = "Ungültig";
            pauseHintEl.style.display = "none";
            overOutputEl.textContent = "-";
            return;
        }

        const hasOpenLast = !!(lastSess.start && (!lastSess.end || !lastSess.end.h));
        const isLiveRunning = hasOpenLast && !todayFinalized;

        if (lastClockLiveLabelState !== isLiveRunning) {
            if (isLiveRunning) {
                labelDec.innerHTML = `<span class="live-dot"></span>Bisher (Netto)`;
                labelOver.innerHTML = `<span class="live-dot"></span>Bis Soll (+/-)`;
            } else {
                labelDec.textContent = "Dezimal (h)";
                labelOver.textContent = "+/-";
            }
            lastClockLiveLabelState = isLiveRunning;
        }

        const metrics = getSessionMetrics(isLiveRunning ? getNowSecsOfDay() : null);
        const totalPresSecs = metrics.totalPresSecs;

        if (totalPresSecs <= 0 && !isLiveRunning) {
            decOutputEl.textContent = "-";
            pauseHintEl.style.display = "none";
            overOutputEl.textContent = "-";
            return;
        }

        const { netSecs, totalDeductSecs } = getDeductionDetails(totalPresSecs, getTodaySmokeSecs(), metrics.totalGapSecs);
        const overSecs = netSecs - getTodaySollSecs();

        const sign = overSecs < 0 ? "-" : "+";
        const aSecs = Math.abs(overSecs);
        overOutputEl.textContent = `${sign}${format2(Math.floor(aSecs / 3600))}:${format2(Math.floor((aSecs % 3600) / 60))}:${format2(aSecs % 60)}`;

        if (isLiveRunning) {
            decOutputEl.textContent = `${format2(Math.floor(netSecs / 3600))}:${format2(Math.floor((netSecs % 3600) / 60))} h`;
            if (totalDeductSecs > 0) {
                pauseHintEl.textContent = `inkl. -${Math.round(totalDeductSecs / 60)}m Pause`;
                pauseHintEl.style.display = "block";
            } else pauseHintEl.style.display = "none";
        } else {
            decOutputEl.textContent = (netSecs / 3600).toFixed(2);
            pauseHintEl.style.display = "none";
        }
    }

    /* =========================================================
       SCREEN 3: WOCHE & AMPELKONTO
       ========================================================= */
    function getMonday(d) {
        d = new Date(d);
        d.setHours(12, 0, 0, 0);
        const day = d.getDay();
        return new Date(d.setDate(d.getDate() - day + (day === 0 ? -6 : 1)));
    }

    function getDayBreakdown(saved, liveEndSecs = null) {
        if (!saved) return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };
        let totalPresSecs = 0, totalGapSecs = 0, isLive = false;
        const allowLive = liveEndSecs !== null && !saved.dayFinalized;

        if (Array.isArray(saved.sessions) && saved.sessions.length > 0) {
            const hasOpenLast = !saved.sessions[saved.sessions.length - 1].end || saved.sessions[saved.sessions.length - 1].end.h === "";
            if (hasOpenLast && allowLive) {
                isLive = true;
                const m = getSessionMetricsFromList(saved.sessions, liveEndSecs);
                totalPresSecs = m.totalPresSecs;
                totalGapSecs = m.totalGapSecs;
            } else if (hasOpenLast && !allowLive) {
                const m = getSessionMetricsFromList(saved.sessions, null);
                totalPresSecs = m.totalPresSecs;
                totalGapSecs = m.totalGapSecs;
            } else {
                const m = getSessionMetricsFromList(saved.sessions, null);
                totalPresSecs = (saved.customPresSecs && saved.customPresSecs > 0) ? saved.customPresSecs : m.totalPresSecs;
                totalGapSecs = m.totalGapSecs;
            }
        } else if (saved.customPresSecs && saved.customPresSecs > 0) totalPresSecs = saved.customPresSecs;
        else if (saved.startH !== '' && saved.startH !== undefined) {
            const sh = parseInt(saved.startH, 10), sm = parseInt(saved.startM, 10) || 0;
            if (isNaN(sh)) return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };
            const sSecs = sh * 3600 + sm * 60;
            if (saved.endH !== '' && saved.endH !== undefined) {
                const eh = parseInt(saved.endH, 10), em = parseInt(saved.endM, 10) || 0;
                if (isNaN(eh)) return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };
                const eSecs = eh * 3600 + em * 60;
                if (eSecs <= sSecs) return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };
                totalPresSecs = eSecs - sSecs;
            } else if (allowLive && liveEndSecs > sSecs) {
                isLive = true;
                totalPresSecs = liveEndSecs - sSecs;
            } else return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };
        } else return { presSecs: 0, deductSecs: 0, netSecs: 0, isLive: false };

        const smokeSecs = isSmoker ? ((saved.smokeTotalMins || 0) * 60) : 0;
        const { netSecs, totalDeductSecs } = getDeductionDetails(totalPresSecs, smokeSecs, totalGapSecs);
        return { presSecs: totalPresSecs, deductSecs: totalDeductSecs, netSecs, isLive };
    }

    function computeTotalGlzHours() {
        const todayStr = getTodayStr();
        const nowSecs = getNowSecsOfDay();
        const sollSecsPerDay = (sollHours * 3600) + (sollMinutes * 60);
        const cacheKey = `${todayStr}|${glzBaseDate}|${sollSecsPerDay}|${isSmoker}`;

        if (!glzStaticCache || glzStaticCache.key !== cacheKey) {
            let staticDeltaSecs = 0;
            let len = 0;
            try { len = localStorage.length; } catch (e) { len = 0; }

            for (let i = 0; i < len; i++) {
                let key = null;
                try { key = localStorage.key(i); } catch (e) {}
                if (!key || !key.startsWith("day_")) continue;
                const dateStr = key.slice(4);
                if (dateStr === todayStr) continue;
                if (glzBaseDate && dateStr < glzBaseDate) continue;
                const parts = dateStr.split("-").map(Number);
                if (parts.length !== 3 || parts.some(isNaN)) continue;

                const dt = new Date(parts[0], parts[1] - 1, parts[2]);
                const dow = dt.getDay();
                const isWeekend = (dow === 0 || dow === 6);
                const saved = getDayData(dateStr);
                if (!saved) continue;

                const daySoll = isWeekend ? 0 : sollSecsPerDay;
                let dayCredited = 0;

                if (saved.status === "work") {
                    const bd = getDayBreakdown(saved, null);
                    dayCredited = bd.netSecs;
                    if (dayCredited === 0 && bd.presSecs === 0 && dateStr > todayStr) continue;
                } else if (saved.status === "vacation" || saved.status === "sick" || saved.status === "holiday") {
                    dayCredited = daySoll;
                } else if (saved.status === "free") dayCredited = 0;

                staticDeltaSecs += (dayCredited - daySoll);
            }
            glzStaticCache = { key: cacheKey, staticDeltaSecs };
        }

        let deltaSecs = glzStaticCache.staticDeltaSecs;
        if (!glzBaseDate || todayStr >= glzBaseDate) {
            const todaySaved = getDayData(todayStr);
            if (todaySaved) {
                const parts = todayStr.split("-").map(Number);
                const dt = new Date(parts[0], parts[1] - 1, parts[2]);
                const dow = dt.getDay();
                const daySoll = (dow === 0 || dow === 6) ? 0 : sollSecsPerDay;
                if (todaySaved.status === "work") {
                    if (todaySaved.dayFinalized) {
                        const dayCredited = getDayBreakdown(todaySaved, null).netSecs;
                        deltaSecs += (dayCredited - daySoll);
                    }
                } else if (todaySaved.status === "vacation" || todaySaved.status === "sick" || todaySaved.status === "holiday") {
                    deltaSecs += 0; // dayCredited === daySoll
                } else if (todaySaved.status === "free") {
                    deltaSecs += (0 - daySoll);
                }
            }
        }

        return glzBaseHours + (deltaSecs / 3600);
    }

    function updateAmpelPill() {
        const pill = document.getElementById("glzPill");
        const pillText = document.getElementById("glzPillText");
        if (!pill || !pillText) return;

        const gesamtSaldo = computeTotalGlzHours();
        const faktor = (weeklyHours > 0 ? weeklyHours : 40) / 40;

        const gruenMin = -20 * faktor;
        const gruenMax =  40 * faktor;
        const gelbMin  = -40 * faktor;
        const gelbMax  =  80 * faktor;
        const rotMax   = 100 * faktor;

        pill.classList.remove("ampel-gruen", "ampel-gelb", "ampel-rot");
        const fmtSigned = (num) => (num >= 0 ? "+" : "") + num.toFixed(2).replace(".", ",");
        const fmtPlain = (num) => Math.abs(num).toFixed(1).replace(".", ",");

        let statusClass = "ampel-gruen";
        let infoText = "";

        if (gesamtSaldo >= gruenMin && gesamtSaldo <= gruenMax) {
            statusClass = "ampel-gruen";
            infoText = `Grün · noch ${fmtPlain(gruenMax - gesamtSaldo)}h bis Gelb`;
        } else if ((gesamtSaldo > gruenMax && gesamtSaldo <= gelbMax) || (gesamtSaldo < gruenMin && gesamtSaldo >= gelbMin)) {
            statusClass = "ampel-gelb";
            infoText = gesamtSaldo > gruenMax
                ? `Gelb · noch ${fmtPlain(gelbMax - gesamtSaldo)}h bis Rot`
                : `Gelb (Minus) · noch ${fmtPlain(gesamtSaldo - gelbMin)}h Puffer`;
        } else {
            statusClass = "ampel-rot";
            infoText = gesamtSaldo > rotMax
                ? `Rot (> ${rotMax.toFixed(0)}h Max!)`
                : (gesamtSaldo < gelbMin ? `Rot (Minus-Grenze!)` : `Rot · Rückführung nötig`);
        }

        pill.classList.add(statusClass);
        pillText.textContent = `GLZ: ${fmtSigned(gesamtSaldo)}h (${infoText})`;
    }

    const statusLabels = { work: "Arbeit", vacation: "Urlaub", sick: "Krank", holiday: "Feiertag", free: "Frei" };
    const dayFullNames = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];

    function openEditorForAnyDate(dateStr) {
        if (!dateStr) return;
        jumpToDateStr(dateStr);
        const parts = dateStr.split("-").map(Number);
        const dt = new Date(parts[0], parts[1] - 1, parts[2]);
        const dowIdx = (dt.getDay() + 6) % 7;
        const fallbackStatus = getHolidayName(dateStr) ? "holiday" : "work";
        openDayEditor(dateStr, `${dayFullNames[dowIdx]}, ${format2(dt.getDate())}.${format2(dt.getMonth() + 1)}.${dt.getFullYear()}`, fallbackStatus);
    }

    const backfillModal = document.getElementById("backfill-modal");
    const backfillDateInput = document.getElementById("backfillDateInput");
    let currentWeekSatStr = "", currentWeekSunStr = "";

    on("btn-open-backfill-modal", "click", () => {
        const refDate = new Date();
        refDate.setHours(12, 0, 0, 0);
        refDate.setDate(refDate.getDate() + (weekOffset * 7));
        const monday = getMonday(refDate);

        const satDate = new Date(monday); satDate.setDate(monday.getDate() + 5);
        currentWeekSatStr = `${satDate.getFullYear()}-${format2(satDate.getMonth() + 1)}-${format2(satDate.getDate())}`;
        const quickSatEl = document.getElementById("quick-sat-date");
        if (quickSatEl) quickSatEl.textContent = `${format2(satDate.getDate())}.${format2(satDate.getMonth() + 1)}.${satDate.getFullYear()}`;

        const sunDate = new Date(monday); sunDate.setDate(monday.getDate() + 6);
        currentWeekSunStr = `${sunDate.getFullYear()}-${format2(sunDate.getMonth() + 1)}-${format2(sunDate.getDate())}`;
        const quickSunEl = document.getElementById("quick-sun-date");
        if (quickSunEl) quickSunEl.textContent = `${format2(sunDate.getDate())}.${format2(sunDate.getMonth() + 1)}.${sunDate.getFullYear()}`;

        if (backfillDateInput) backfillDateInput.value = currentWeekSatStr;
        if (backfillModal) backfillModal.classList.add("active");
    });

    on("btn-close-backfill-modal", "click", () => { if (backfillModal) backfillModal.classList.remove("active"); });
    on("btn-quick-sat", "click", () => { if (backfillModal) backfillModal.classList.remove("active"); openEditorForAnyDate(currentWeekSatStr); });
    on("btn-quick-sun", "click", () => { if (backfillModal) backfillModal.classList.remove("active"); openEditorForAnyDate(currentWeekSunStr); });
    on("btn-confirm-backfill", "click", () => {
        if (!backfillDateInput || !backfillDateInput.value) return;
        const chosen = backfillDateInput.value;
        if (backfillModal) backfillModal.classList.remove("active");
        openEditorForAnyDate(chosen);
    });

    const dayEditorModal = document.getElementById("day-editor-modal");
    const dayEditorTitle = document.getElementById("day-editor-title");
    const dayEditorWorkArea = document.getElementById("day-editor-work-area");
    const dayEditorBlocksList = document.getElementById("day-editor-blocks-list");
    const editorValidationHint = document.getElementById("editor-validation-hint");
    const editorSmokeVal = document.getElementById("editor-smoke-val");
    let editingDateStr = null, editingDraft = null;

    function updateEditorValidationUI() {
        if (!editingDraft || !dayEditorBlocksList) return true;
        let hasInvalid = false;
        dayEditorBlocksList.querySelectorAll(".editor-block-card").forEach((card, idx) => {
            const blk = editingDraft.sessions[idx];
            const endInp = card.querySelector(".ed-end");
            const invalid = !!(blk && blk.start && blk.end && !isEndAfterStart(blk.start, blk.end));
            if (endInp) endInp.classList.toggle("is-invalid", invalid);
            if (invalid) hasInvalid = true;
        });
        if (editorValidationHint) editorValidationHint.style.display = hasInvalid ? "block" : "none";
        return !hasInvalid;
    }

    function openDayEditor(dateStr, titleText, defaultStatus) {
        closeCustomKeypad();
        editingDateStr = dateStr;
        if (dayEditorTitle) dayEditorTitle.textContent = titleText;
        const existing = getDayData(dateStr);
        if (existing) {
            editingDraft = JSON.parse(JSON.stringify(existing));
            if (editingDraft.status === "free" && !hasWeekendBooking(editingDraft)) editingDraft.status = "work";
        } else editingDraft = { status: defaultStatus, startH: '', startM: '', endH: '', endM: '', sessions: [], smokeCount: 0, dayFinalized: false };

        if (!editingDraft.sessions || editingDraft.sessions.length === 0) {
            if (editingDraft.startH !== '' && editingDraft.startH !== undefined) {
                editingDraft.sessions = [{
                    start: { h: format2(parseInt(editingDraft.startH, 10) || 0), m: format2(parseInt(editingDraft.startM, 10) || 0), s: '00' },
                    end: (editingDraft.endH !== '' && editingDraft.endH !== undefined)
                        ? { h: format2(parseInt(editingDraft.endH, 10) || 0), m: format2(parseInt(editingDraft.endM, 10) || 0), s: '00' } : null
                }];
            } else editingDraft.sessions = [];
        }
        if (typeof editingDraft.smokeCount !== 'number') editingDraft.smokeCount = 0;

        renderDayEditor();
        if (dayEditorModal) dayEditorModal.classList.add("active");
    }

    function closeDayEditor() {
        closeCustomKeypad();
        if (dayEditorModal) dayEditorModal.classList.remove("active");
        editingDateStr = null;
        editingDraft = null;
    }

    if (dayEditorBlocksList) {
        dayEditorBlocksList.addEventListener("click", (e) => {
            const delBtn = e.target.closest("[data-del-idx]");
            if (!delBtn || !editingDraft) return;
            closeCustomKeypad();
            editingDraft.sessions.splice(parseInt(delBtn.getAttribute("data-del-idx"), 10), 1);
            renderDayEditor();
        });
    }

    function renderDayEditor() {
        if (!editingDraft) return;
        document.querySelectorAll("#day-status-chips .day-status-chip").forEach(chip => {
            chip.classList.toggle("selected", chip.getAttribute("data-status") === editingDraft.status);
        });

        if (editingDraft.status !== "work") {
            if (dayEditorWorkArea) dayEditorWorkArea.style.display = "none";
            return;
        }

        if (dayEditorWorkArea) dayEditorWorkArea.style.display = "block";
        if (editorSmokeVal) editorSmokeVal.textContent = `${editingDraft.smokeCount}×`;
        if (!dayEditorBlocksList) return;
        dayEditorBlocksList.innerHTML = "";

        if (editingDraft.sessions.length === 0) {
            editingDraft.sessions.push({ start: { h: "07", m: "30", s: "00" }, end: { h: "16", m: "00", s: "00" } });
        }

        editingDraft.sessions.forEach((blk, idx) => {
            const card = document.createElement("div");
            card.className = "editor-block-card";
            const startStr = (blk.start && blk.start.h !== "") ? `${format2(parseInt(blk.start.h, 10) || 0)}:${format2(parseInt(blk.start.m, 10) || 0)}` : "";
            const endStr = (blk.end && blk.end.h !== "") ? `${format2(parseInt(blk.end.h, 10) || 0)}:${format2(parseInt(blk.end.m, 10) || 0)}` : "";
            const invalid = !!(blk.start && blk.end && !isEndAfterStart(blk.start, blk.end));

            card.innerHTML = `
                <div class="editor-block-header">
                    <span>Zeitblock #${idx + 1}</span>
                    ${editingDraft.sessions.length > 1 ? `<button type="button" class="editor-block-del" data-del-idx="${idx}">Entfernen</button>` : ''}
                </div>
                <div class="editor-time-row">
                    <div class="editor-time-col">
                        <span class="lbl">Kommen</span>
                        <input type="text" inputmode="none" readonly class="ed-start keypad-bound-input editor-hhmm-input" value="${startStr}" placeholder="hh:mm" aria-label="Block ${idx + 1} Kommen hh:mm">
                    </div>
                    <div class="editor-time-col">
                        <span class="lbl">Gehen</span>
                        <input type="text" inputmode="none" readonly class="ed-end keypad-bound-input editor-hhmm-input${invalid ? " is-invalid" : ""}" value="${endStr}" placeholder="hh:mm" aria-label="Block ${idx + 1} Gehen hh:mm">
                    </div>
                </div>
            `;
            dayEditorBlocksList.appendChild(card);
        });

        dayEditorBlocksList.querySelectorAll(".editor-block-card").forEach((card, idx) => {
            const startInp = card.querySelector(".ed-start");
            const endInp = card.querySelector(".ed-end");

            const syncBlockFromInputs = (finalize) => {
                if (!editingDraft || !editingDraft.sessions[idx]) return;
                syncTimeBlockFromInputs(editingDraft.sessions[idx], startInp, endInp, finalize);
                updateEditorValidationUI();
            };

            registerKeypadInput(startInp, { mode: "hhmm", label: `#${idx + 1} Kommen (hh:mm)`, nextEl: endInp, onCommit: (_, fin) => syncBlockFromInputs(fin) });
            registerKeypadInput(endInp, { mode: "hhmm", label: `#${idx + 1} Gehen (hh:mm)`, onCommit: (_, fin) => syncBlockFromInputs(fin) });
        });

        applyKeyboardModeToInputs();
        updateEditorValidationUI();
    }

    document.querySelectorAll("#day-status-chips .day-status-chip").forEach(chip => {
        chip.addEventListener("click", () => {
            if (!editingDraft) return;
            closeCustomKeypad();
            editingDraft.status = chip.getAttribute("data-status");
            renderDayEditor();
        });
    });
    on("btn-editor-add-block", "click", () => {
        if (!editingDraft) return;
        closeCustomKeypad();
        editingDraft.sessions.push({ start: null, end: null });
        renderDayEditor();
    });
    on("btn-editor-smoke-plus", "click", () => {
        if (!editingDraft) return;
        editingDraft.smokeCount = (editingDraft.smokeCount || 0) + 1;
        if (editorSmokeVal) editorSmokeVal.textContent = `${editingDraft.smokeCount}×`;
    });
    on("btn-editor-smoke-minus", "click", () => {
        if (!editingDraft || (editingDraft.smokeCount || 0) <= 0) return;
        editingDraft.smokeCount--;
        if (editorSmokeVal) editorSmokeVal.textContent = `${editingDraft.smokeCount}×`;
    });

    on("btn-reset-day-editor", "click", () => {
        if (!editingDateStr) return;
        const targetDate = editingDateStr;
        storageRemove("day_" + targetDate);
        if (targetDate === getTodayStr()) {
            todaySessions = [];
            todaySmokeCount = 0;
            todayFinalized = false;
            updateSmokerUI();
            renderClockBlocks();
            storageRemove("savedTodaySessions");
            calculateAllTimes();
        }
        closeDayEditor();
        buildWeekView();
    });
    on("btn-close-day-editor", "click", closeDayEditor);

    on("btn-save-day-editor", "click", () => {
        closeCustomKeypad();
        if (!editingDateStr || !editingDraft) return;
        if (editingDraft.status === "work" && !updateEditorValidationUI()) {
            triggerSubtleFeedback(editorValidationHint, "medium");
            return;
        }
        const isWorkStatus = editingDraft.status === "work";
        const validSessions = isWorkStatus
            ? (editingDraft.sessions || []).filter(b => b.start && b.start.h !== "")
            : [];
        editingDraft.sessions = validSessions;

        if (validSessions.length > 0) {
            editingDraft.startH = validSessions[0].start.h;
            editingDraft.startM = validSessions[0].start.m;
            const lastB = validSessions[validSessions.length - 1];
            editingDraft.endH = (lastB.end && lastB.end.h !== "") ? lastB.end.h : "";
            editingDraft.endM = (lastB.end && lastB.end.h !== "") ? lastB.end.m : "";
            const { totalPresSecs } = getSessionMetricsFromList(validSessions, null);
            editingDraft.customPresSecs = totalPresSecs > 0 ? totalPresSecs : null;
        } else {
            editingDraft.startH = ""; editingDraft.startM = "";
            editingDraft.endH = ""; editingDraft.endM = "";
            editingDraft.customPresSecs = null;
        }
        editingDraft.smokeTotalMins = isWorkStatus ? ((editingDraft.smokeCount || 0) * smokeMinutesPerBreak) : 0;
        if (!isWorkStatus) editingDraft.smokeCount = 0;

        const parts = editingDateStr.split("-").map(Number);
        const dow = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
        if ((dow === 0 || dow === 6) && !hasWeekendBooking(editingDraft)) {
            storageRemove("day_" + editingDateStr);
            invalidateGlzCache();
        } else saveDayData(editingDateStr, editingDraft);

        if (editingDateStr === getTodayStr()) {
            todaySessions = JSON.parse(JSON.stringify(validSessions));
            todaySmokeCount = editingDraft.smokeCount || 0;
            todayFinalized = !!editingDraft.dayFinalized;
            updateSmokerUI();
            renderClockBlocks();
            if (todaySessions.length > 0) storageSet("savedTodaySessions", JSON.stringify({ date: editingDateStr, sessions: todaySessions }));
            else storageRemove("savedTodaySessions");
            welcomeActionMode = getLogicalNextMode();
            syncActionButtonVisuals();
            calculateAllTimes();
        }
        closeDayEditor();
        buildWeekView();
    });

    let weekStaticCreditedSecs = 0, weekTotalSollSecs = 0, weekHasLiveToday = false;
    let lastWeekLiveLabelState = null;

    function renderWeekSummaryLive() {
        const todayStr = getTodayStr(), nowSecs = getNowSecsOfDay();
        let liveTodaySecs = 0, isLiveNow = false;

        if (weekHasLiveToday) {
            const todaySaved = getDayData(todayStr);
            if (todaySaved && todaySaved.status === 'work') {
                const bd = getDayBreakdown(todaySaved, nowSecs);
                liveTodaySecs = bd.netSecs;
                isLiveNow = bd.isLive;
            }
        }

        const totalCreditedSecs = weekStaticCreditedSecs + liveTodaySecs;
        const diffSecs = totalCreditedSecs - weekTotalSollSecs;
        const sign = diffSecs < 0 ? "-" : "+";
        const absDiffSecs = Math.abs(diffSecs);

        const fmtHM = (s) => `${format2(Math.floor(Math.abs(s) / 3600))}:${format2(Math.floor((Math.abs(s) % 3600) / 60))} h`;
        const fmtHMS = (s) => {
            const a = Math.abs(s);
            return `${format2(Math.floor(a / 3600))}:${format2(Math.floor((a % 3600) / 60))}:${format2(a % 60)}`;
        };

        const lblWorked = document.getElementById("label-week-worked");
        const lblTotal = document.getElementById("label-week-total");
        const outWorked = document.getElementById("output-week-worked");
        const outTotal = document.getElementById("output-week-total");

        if (lblWorked && lblTotal && outWorked && outTotal) {
            if (lastWeekLiveLabelState !== isLiveNow) {
                if (isLiveNow) {
                    lblWorked.innerHTML = `<span class="live-dot"></span>Geleistet (Live)`;
                    lblTotal.innerHTML = `<span class="live-dot"></span>Wochen-Saldo`;
                } else {
                    lblWorked.textContent = "Geleistet (Ist)";
                    lblTotal.textContent = "Wochen-Saldo";
                }
                lastWeekLiveLabelState = isLiveNow;
            }
            if (isLiveNow) {
                outWorked.textContent = fmtHMS(totalCreditedSecs);
                outTotal.textContent = `${sign}${fmtHMS(absDiffSecs)}`;
            } else {
                outWorked.textContent = fmtHM(totalCreditedSecs);
                outTotal.textContent = `${sign}${fmtHM(absDiffSecs)}`;
            }
        }

        updateAmpelPill();
    }

    const weekDaysContainer = document.getElementById("week-days-container");
    if (weekDaysContainer) {
        weekDaysContainer.addEventListener("click", (e) => {
            const row = e.target.closest(".week-row[data-date-str]");
            if (!row) return;
            openDayEditor(
                row.getAttribute("data-date-str"),
                row.getAttribute("data-title-text"),
                row.getAttribute("data-default-status")
            );
        });
    }

    function buildWeekView() {
        const container = weekDaysContainer || document.getElementById("week-days-container");
        if (!container) return;
        container.innerHTML = "";

        const todayStr = getTodayStr();
        const refDate = new Date();
        refDate.setHours(12, 0, 0, 0);
        refDate.setDate(refDate.getDate() + (weekOffset * 7));
        if (weekDatePicker) weekDatePicker.value = `${refDate.getFullYear()}-${format2(refDate.getMonth() + 1)}-${format2(refDate.getDate())}`;

        const kwInfo = getCalendarWeekInfo(refDate);
        const kwMainEl = document.getElementById("week-kw-main");
        if (kwMainEl) kwMainEl.textContent = `KW ${kwInfo.week} · ${kwInfo.year}`;

        const monday = getMonday(refDate);
        const sollSecsPerDay = (sollHours * 3600) + (sollMinutes * 60);
        weekTotalSollSecs = sollSecsPerDay * 5;
        weekStaticCreditedSecs = 0;
        weekHasLiveToday = false;

        const dayShort = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
        for (let i = 0; i < 7; i++) {
            const currDate = new Date(monday);
            currDate.setDate(monday.getDate() + i);
            const dateStr = `${currDate.getFullYear()}-${format2(currDate.getMonth() + 1)}-${format2(currDate.getDate())}`;
            const dateShort = `${format2(currDate.getDate())}.${format2(currDate.getMonth() + 1)}.`;
            const holidayName = getHolidayName(dateStr);
            const isSunday = (i === 6);
            const isSaturday = (i === 5);

            const rawSaved = storageGet("day_" + dateStr);
            const defaultStatus = holidayName ? 'holiday' : ((isSaturday || isSunday) ? 'free' : 'work');
            const baseSaved = getDayData(dateStr);
            const saved = baseSaved
                ? { ...baseSaved }
                : { status: defaultStatus, startH: '', startM: '', endH: '', endM: '' };
            if (holidayName && !rawSaved) saved.status = 'holiday';
            const safeStatus = VALID_DAY_STATUSES.has(saved.status) ? saved.status : 'work';
            saved.status = safeStatus;

            if (isSunday && !hasWeekendBooking(saved)) continue;

            const row = document.createElement("div");
            row.className = "week-row" + (dateStr === todayStr ? " is-today" : "");
            row.setAttribute("role", "button");
            row.setAttribute("tabindex", "0");

            const hasStart = saved.startH !== '' && saved.startH !== undefined;
            const hasEnd = saved.endH !== '' && saved.endH !== undefined;
            const smokeSub = (saved.smokeCount && saved.smokeCount > 0) ? ` · 🚬${Number(saved.smokeCount) || 0}` : '';
            const splitSub = (saved.sessions && saved.sessions.length > 1) ? ` · ⏸️${saved.sessions.length}` : '';
            const finalSub = saved.dayFinalized ? ` · ✓` : '';

            let middleHtml = "";
            if (safeStatus === 'work') {
                if (hasStart || hasEnd) {
                    const sFmt = hasStart ? `${format2(Number(saved.startH))}:${format2(Number(saved.startM || 0))}` : '--:--';
                    const openLabel = saved.dayFinalized ? 'schluss' : (dateStr === todayStr ? 'läuft...' : 'offen');
                    const eFmt = hasEnd ? `${format2(Number(saved.endH))}:${format2(Number(saved.endM || 0))}` : openLabel;
                    middleHtml = `<div class="day-time-display">${sFmt} – ${eFmt}</div>`;
                } else middleHtml = `<div class="day-time-display empty">--:-- – --:--</div>`;
            } else if (safeStatus === 'holiday') {
                middleHtml = `<div class="day-status-note">🎉 ${escapeHtml(holidayName || 'Feiertag')}</div>`;
            } else if (safeStatus === 'vacation' || safeStatus === 'sick') {
                middleHtml = `<div class="day-status-note">Soll gutgeschrieben</div>`;
            } else middleHtml = `<div class="day-status-note">${(isSaturday || isSunday) ? 'Wochenende (frei)' : 'Gleitzeitabbau'}</div>`;

            row.innerHTML = `<div class="day-label"><strong>${dayShort[i]}</strong><span>${dateShort}${smokeSub}${splitSub}${finalSub}</span></div>${middleHtml}<div class="status-badge-pill" data-status="${safeStatus}">${escapeHtml(statusLabels[safeStatus] || 'Arbeit')}</div>`;
            const editorDefaultStatus = holidayName ? 'holiday' : (isSaturday ? 'work' : defaultStatus);
            row.setAttribute("data-date-str", dateStr);
            row.setAttribute("data-title-text", `${dayFullNames[i]}, ${dateShort}${currDate.getFullYear()}`);
            row.setAttribute("data-default-status", editorDefaultStatus);
            container.appendChild(row);

            if (safeStatus === 'work') {
                if (dateStr === todayStr && !saved.dayFinalized) weekHasLiveToday = true;
                else weekStaticCreditedSecs += getDayBreakdown(saved, null).netSecs;
            } else if (!isSaturday && !isSunday && (safeStatus === 'vacation' || safeStatus === 'sick' || safeStatus === 'holiday')) {
                weekStaticCreditedSecs += sollSecsPerDay;
            }
        }
        renderWeekSummaryLive();
    }

    if (typeof mods.initPdfExportModal === "function") {
        mods.initPdfExportModal({
            format2,
            getWeekOffset: () => weekOffset,
            getUserName: () => userName,
            setUserName: (val) => { userName = val; },
            userNameInput,
            getSollHours: () => sollHours,
            getSollMinutes: () => sollMinutes,
            getHolidayName,
            getDayData,
            getDayBreakdown,
            statusLabels,
            exportBackupJson
        });
    }

    /* =========================================================
       VIER-WEGE-WISCHSTEUERUNG
       ========================================================= */
    const pdfExportModal = document.getElementById("pdf-export-modal");

    // Backdrop-Click & Escape-Taste zum Schließen aller Modals
    [dayEditorModal, pdfExportModal, backfillModal].forEach((modalEl) => {
        if (!modalEl) return;
        modalEl.addEventListener("click", (e) => {
            if (e.target === modalEl) {
                closeCustomKeypad();
                modalEl.classList.remove("active");
            }
        });
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        closeCustomKeypad();
        [dayEditorModal, pdfExportModal, backfillModal].forEach((m) => m && m.classList.remove("active"));
    });

    let touchStartX = 0, touchStartY = 0, touchBlocked = false, stageScrollAtStart = 0;

    document.addEventListener("touchstart", (e) => {
        const anyModalOpen = (dayEditorModal && dayEditorModal.classList.contains("active"))
            || (pdfExportModal && pdfExportModal.classList.contains("active"))
            || (backfillModal && backfillModal.classList.contains("active"))
            || (welcomeOverlay && welcomeOverlay.classList.contains("is-farewell-sleep"));

        const startX = e.touches.length === 1 ? e.touches[0].clientX : 0;
        const nearIosEdge = startX < 24 || startX > (window.innerWidth - 24);

        if (anyModalOpen
            || isOrbGestureProtected()
            || e.touches.length !== 1
            || nearIosEdge
            || e.target.closest("#btn-welcome-action, #welcome-pause-widget, canvas, input, select, textarea, #custom-keypad-sheet, #kw-merged-swipebar, .scribble-svg-grid")) {
            touchBlocked = true;
            return;
        }
        touchBlocked = false;
        touchStartX = startX;
        touchStartY = e.touches[0].clientY;
        stageScrollAtStart = viewsStage ? viewsStage.scrollTop : 0;
    }, { passive: true });

    document.addEventListener("touchcancel", () => { touchBlocked = true; }, { passive: true });

    document.addEventListener("touchend", (e) => {
        if (touchBlocked || isOrbGestureProtected() || e.changedTouches.length !== 1) return;
        const dx = e.changedTouches[0].clientX - touchStartX;
        const dy = e.changedTouches[0].clientY - touchStartY;
        const absX = Math.abs(dx), absY = Math.abs(dy);
        const threshold = 55;

        if (absX > threshold && absX > absY * 1.3) {
            if (dx < 0) {
                if (!viewWeek || !viewWeek.classList.contains("active")) switchToWeekView();
            } else {
                const isAlreadyClock = (!welcomeOverlay || !welcomeOverlay.classList.contains("active"))
                    && viewClock && viewClock.classList.contains("active");
                if (!isAlreadyClock) switchToClockView();
            }
            return;
        }

        if (absY > threshold && absY > absX * 1.3) {
            const currentScroll = viewsStage ? viewsStage.scrollTop : 0;
            const scrolledDuringSwipe = Math.abs(currentScroll - stageScrollAtStart) > 12;
            const maxScroll = viewsStage ? Math.max(0, viewsStage.scrollHeight - viewsStage.clientHeight) : 0;

            if (dy < 0) {
                if (welcomeOverlay && !welcomeOverlay.classList.contains("active")) {
                    if (!scrolledDuringSwipe && ((maxScroll - stageScrollAtStart) <= 10 || maxScroll <= 4)) {
                        openWelcomeScreen();
                    }
                }
            } else {
                const isAlreadyMenu = (!welcomeOverlay || !welcomeOverlay.classList.contains("active"))
                    && viewMenu && viewMenu.classList.contains("active");
                if (!isAlreadyMenu && !scrolledDuringSwipe && ((welcomeOverlay && welcomeOverlay.classList.contains("active")) || stageScrollAtStart <= 2)) {
                    openSettingsMenu();
                }
            }
        }
    }, { passive: true });

    /* INITIALISIERUNG HEUTIGER SITZUNG & AUFRÄUMEN */
    let activeAppDateStr = getTodayStr();
    try {
        const toClean = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && (k.startsWith("notified_p30_") || k.startsWith("notified_p45_")) && !k.endsWith(activeAppDateStr)) {
                toClean.push(k);
            }
        }
        toClean.forEach((k) => storageRemove(k));
    } catch (e) {}

    try {
        const todayStr = activeAppDateStr;
        const savedSessionsRaw = storageGet("savedTodaySessions");
        if (savedSessionsRaw) {
            const parsed = JSON.parse(savedSessionsRaw);
            if (parsed.date === todayStr && Array.isArray(parsed.sessions)) {
                todaySessions = parsed.sessions;
            } else storageRemove("savedTodaySessions");
        }
        if (todaySessions.length === 0) {
            const todayRec = getDayData(todayStr);
            if (todayRec && todayRec.status === "work") {
                if (Array.isArray(todayRec.sessions) && todayRec.sessions.length > 0) {
                    todaySessions = todayRec.sessions;
                } else if (todayRec.startH !== "" && todayRec.startH !== undefined) {
                    todaySessions = [{
                        start: { h: format2(todayRec.startH), m: format2(todayRec.startM || 0), s: "00" },
                        end: (todayRec.endH !== "" && todayRec.endH !== undefined)
                            ? { h: format2(todayRec.endH), m: format2(todayRec.endM || 0), s: "00" }
                            : null
                    }];
                }
            }
        }
    } catch (e) { storageRemove("savedTodaySessions"); }

    renderClockBlocks();
    calculateAllTimes();
    renderAppBgScribbles();

    welcomeActionMode = getLogicalNextMode();
    syncActionButtonVisuals();
    updateStampStatusUI();
    updateAmpelPill();

    const todayAtInit = getTodayStr();
    const dismissedToday = storageGet("welcomeDismissedDate") === todayAtInit;
    const todayRecordAtInit = getDayData(todayAtInit);
    const hasTimesToday = todaySessions.some(b => (b.start && b.start.h !== "") || (b.end && b.end.h !== ""))
        || (todayRecordAtInit && (
            (todayRecordAtInit.startH !== "" && todayRecordAtInit.startH !== undefined)
            || (todayRecordAtInit.status && todayRecordAtInit.status !== "work" && todayRecordAtInit.status !== "free")
        ));

    if (!dismissedToday && !hasTimesToday) openWelcomeScreen("come", true);

    /* LIVE-UHR & TIMER */
    function handleDateRollover(newDateStr) {
        activeAppDateStr = newDateStr;
        invalidateGlzCache();
        const newDayData = getDayData(newDateStr);
        todaySessions = (newDayData && Array.isArray(newDayData.sessions)) ? newDayData.sessions : [];
        todaySmokeCount = (newDayData && typeof newDayData.smokeCount === "number") ? newDayData.smokeCount : 0;
        todayFinalized = !!(newDayData && newDayData.dayFinalized);
        try {
            const raw = storageGet("savedTodaySessions");
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed.date === newDateStr && Array.isArray(parsed.sessions)) {
                    todaySessions = parsed.sessions;
                } else {
                    storageRemove("savedTodaySessions");
                }
            }
        } catch (e) {
            storageRemove("savedTodaySessions");
        }
        updateSmokerUI();
        renderClockBlocks();
        welcomeActionMode = getLogicalNextMode();
        syncActionButtonVisuals();
        calculateAllTimes();
        renderAppBgScribbles();
        if (welcomeOverlay && welcomeOverlay.classList.contains("active")) {
            renderWelcomeScatter();
            updateWelcomeGreetingText();
        }
        if (viewWeek && viewWeek.classList.contains("active")) buildWeekView();
        else updateAmpelPill();
    }

    let lastRenderedDayText = "";
    function tickLiveEngine() {
        const currentTodayStr = getTodayStr();
        if (currentTodayStr !== activeAppDateStr) {
            handleDateRollover(currentTodayStr);
        }

        const now = new Date();
        const hh = format2(now.getHours());
        const timeStr = `${hh}:${format2(now.getMinutes())}:${format2(now.getSeconds())}`;
        if (liveTimeEl) liveTimeEl.textContent = timeStr;
        if (welcomeBigClockEl) welcomeBigClockEl.textContent = timeStr;
        if (bgHourWatermark && bgHourWatermark.textContent !== hh) bgHourWatermark.textContent = hh;

        const dayStr = `${weekdaysFull[now.getDay()]}, ${format2(now.getDate())}.${format2(now.getMonth() + 1)}.${now.getFullYear()}`;
        if (liveDayEl && dayStr !== lastRenderedDayText) {
            liveDayEl.textContent = dayStr;
            lastRenderedDayText = dayStr;
        }
        const welcomeActive = !!(welcomeOverlay && welcomeOverlay.classList.contains("active"));
        if (welcomeActive) updateWelcomeGreetingText();

        const pS = getFirstFilledStart();
        const lastSess = getLastFilledSession();
        const isOpen = !!(lastSess && lastSess.start && (!lastSess.end || !lastSess.end.h));

        if (pS && isOpen && !todayFinalized) {
            checkPauseNotifications();
            if (welcomeActive) updateWelcomeWidgets();
            if (viewClock && viewClock.classList.contains("active")) {
                calculateWorkingTime();
            }
        } else if (welcomeActive) {
            updateWelcomeWidgets();
        }

        if (viewWeek && viewWeek.classList.contains("active") && weekHasLiveToday) renderWeekSummaryLive();
    }

    let liveTimerId = document.hidden ? null : setInterval(tickLiveEngine, 1000);
    document.addEventListener("visibilitychange", () => {
        clearInterval(liveTimerId);
        liveTimerId = null;
        if (!document.hidden) {
            tickLiveEngine();
            liveTimerId = setInterval(tickLiveEngine, 1000);
        }
    });

    document.addEventListener("pointerdown", (e) => {
        if (!("vibrate" in navigator)) return;
        const target = e.target.closest("button, .kg-pill, .week-row, .settings-nav-card, .section-accordion-btn, .scribble-svg-chip, .day-status-chip, .widget-mode-pill, .icon-variant-card");
        if (target && !target.disabled && !target.closest(".kp-key, .keypad-close-btn, .keypad-bound-input")) {
            safeVibrate(5);
        }
    }, { passive: true });

    tickLiveEngine();
});