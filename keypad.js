/* =========================================================
   STEMPELUHR — GLOBALE ZAHLENTASTATUR-ENGINE (VERSION 2.0.9)
   Isoliertes Modul: window.StempeluhrModules.initKeypad
   ========================================================= */
(function() {
    window.StempeluhrModules = window.StempeluhrModules || {};

    const format2 = (val) => String(val).padStart(2, "0");

    const isAppleTouchDevice = () => {
        const ua = navigator.userAgent || "";
        return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    };

    function isValidRealClockParts(h, m) {
        return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
    }

    function formatLiveHhMmDigits(digits) {
        const clean = String(digits || "").replace(/\D/g, "").slice(0, 4);
        if (!clean) return "";
        if (clean.length === 1) return `${clean}_:__`;
        if (clean.length === 2) return `${clean}:__`;
        if (clean.length === 3) return `${clean.slice(0, 2)}:${clean[2]}_`;
        return `${clean.slice(0, 2)}:${clean.slice(2, 4)}`;
    }

    function finalizeHhMmDigits(digits) {
        const clean = String(digits || "").replace(/\D/g, "").slice(0, 4);
        if (!clean) return "";
        let h = 0, m = 0;
        if (clean.length === 1) { h = parseInt(clean, 10); m = 0; }
        else if (clean.length === 2) { h = parseInt(clean, 10); m = 0; }
        else if (clean.length === 3) { h = parseInt(clean.slice(0, 2), 10); m = parseInt(clean[2], 10) * 10; }
        else { h = parseInt(clean.slice(0, 2), 10); m = parseInt(clean.slice(2, 4), 10); }
        if (!isValidRealClockParts(h, m)) return null;
        return `${format2(h)}:${format2(m)}`;
    }

    function parseHhMmString(str) {
        if (!str) return null;
        const trimmed = str.trim();
        if (!trimmed || trimmed.includes("_")) return null;
        const colonMatch = trimmed.match(/^(\d{1,2})\s*[:.,]\s*(\d{1,2})$/);
        if (colonMatch) {
            const h = parseInt(colonMatch[1], 10);
            const m = parseInt(colonMatch[2], 10);
            if (!isValidRealClockParts(h, m)) return null;
            return { h: format2(h), m: format2(m) };
        }
        const digitsOnly = trimmed.replace(/\D/g, "");
        if (!digitsOnly) return null;
        const formatted = finalizeHhMmDigits(digitsOnly);
        if (!formatted) return null;
        const [hh, mm] = formatted.split(":");
        return { h: hh, m: mm };
    }

    window.StempeluhrModules.initKeypad = function(options = {}) {
        const keypadSheet = document.getElementById("custom-keypad-sheet");
        const keypadTargetBadge = document.getElementById("keypad-target-badge");
        const keypadCloseBtn = document.getElementById("keypad-close-btn");
        const onFeedback = typeof options.onFeedback === "function" ? options.onFeedback : () => {};

        let keyboardMode = options.initialMode === "system" ? "system" : "app";
        let kpState = null;
        let lastKeyPressTime = 0;
        let lockUntil = 0;
        const boundInputs = new Set();

        function syncViewportPosition() {
            if (!keypadSheet || !keypadSheet.classList.contains("active")) return;
            if (window.scrollY !== 0 || document.documentElement.scrollTop !== 0) {
                window.scrollTo(0, 0);
            }
            if (window.visualViewport) {
                const vv = window.visualViewport;
                const bottomGap = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
                keypadSheet.style.bottom = `${bottomGap}px`;
            } else {
                keypadSheet.style.bottom = "0px";
            }
        }

        if (window.visualViewport) {
            window.visualViewport.addEventListener("resize", syncViewportPosition);
            window.visualViewport.addEventListener("scroll", syncViewportPosition);
        }

        function clearHighlights() {
            document.querySelectorAll(".kg-pill.is-active").forEach(el => el.classList.remove("is-active"));
            document.querySelectorAll(".keypad-bound-input.kp-focused").forEach(el => el.classList.remove("kp-focused"));
        }

        function applyModeToInputs() {
            const useSystem = keyboardMode === "system";
            if (useSystem) close();
            boundInputs.forEach((el) => {
                if (!el || !document.body.contains(el)) {
                    boundInputs.delete(el);
                    return;
                }
                const opts = el._kpOpts || {};
                if (useSystem) {
                    el.removeAttribute("readonly");
                    el.readOnly = false;
                    if (opts.mode === "hhmm") el.setAttribute("inputmode", "numeric");
                    else if (opts.allowDecimal || opts.allowNegative) el.setAttribute("inputmode", "decimal");
                    else el.setAttribute("inputmode", "numeric");
                } else {
                    el.setAttribute("readonly", "readonly");
                    el.readOnly = true;
                    el.setAttribute("inputmode", "none");
                }
            });
        }

        function setMode(mode) {
            keyboardMode = mode === "system" ? "system" : "app";
            applyModeToInputs();
        }

        function commitCurrentState(finalize) {
            if (!kpState) return;
            if (finalize && kpState.mode === "hhmm" && kpState.buffer) {
                const fin = finalizeHhMmDigits(kpState.buffer);
                kpState.el.value = fin !== null ? fin : "";
            }
            if (kpState.onCommit) {
                kpState.onCommit(kpState.el, finalize);
            }
        }

        function open(config) {
            if (keyboardMode === "system" || !keypadSheet || !config || !config.el) return;

            // Falls schon ein anderes Feld aktiv war: sauber abschließen, ohne das Sheet zu schließen (kein Blinzeln!)
            if (kpState && kpState.el !== config.el) {
                commitCurrentState(true);
            }

            clearHighlights();
            lockUntil = Date.now() + 450;

            kpState = {
                el: config.el,
                mode: config.mode || "number",
                label: config.label || "Eingabe",
                min: config.min !== undefined ? config.min : null,
                max: config.max !== undefined ? config.max : null,
                allowDecimal: !!config.allowDecimal,
                allowNegative: !!config.allowNegative,
                step: config.step || 1,
                nextEl: config.nextEl || null,
                onCommit: config.onCommit || null,
                fresh: true,
                buffer: ""
            };

            if (kpState.mode === "hhmm") {
                const parsed = parseHhMmString(kpState.el.value);
                kpState.buffer = parsed ? `${parsed.h}${parsed.m}` : "";
            } else {
                kpState.buffer = (kpState.el.value || "").trim();
            }

            if (keypadTargetBadge) keypadTargetBadge.textContent = kpState.label;
            const parentPill = kpState.el.closest(".kg-pill");
            if (parentPill) parentPill.classList.add("is-active");
            else kpState.el.classList.add("kp-focused");

            const wasClosed = !keypadSheet.classList.contains("active");
            document.body.classList.add("keypad-open");
            if (wasClosed) {
                keypadSheet.classList.add("active");
                requestAnimationFrame(() => {
                    syncViewportPosition();
                    try { kpState && kpState.el && kpState.el.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
                });
            } else {
                syncViewportPosition();
                try { kpState && kpState.el && kpState.el.scrollIntoView({ block: "nearest", behavior: "smooth" }); } catch (e) {}
            }
        }

        function close() {
            document.body.classList.remove("keypad-open");
            if (kpState) {
                const closing = kpState;
                if (closing.mode === "hhmm" && closing.buffer) {
                    const fin = finalizeHhMmDigits(closing.buffer);
                    closing.el.value = fin !== null ? fin : "";
                }
                kpState = null;
                clearHighlights();
                if (keypadSheet) {
                    keypadSheet.classList.remove("active");
                    keypadSheet.style.bottom = "0px";
                }
                if (closing.onCommit) closing.onCommit(closing.el, true);
            } else {
                clearHighlights();
                if (keypadSheet) {
                    keypadSheet.classList.remove("active");
                    keypadSheet.style.bottom = "0px";
                }
            }
        }

        function openNextTarget(nextTarget) {
            if (!nextTarget || nextTarget.disabled) {
                close();
                return;
            }
            if (keyboardMode === "system") {
                if (!isAppleTouchDevice() && typeof nextTarget.focus === "function") {
                    nextTarget.focus();
                }
                return;
            }
            if (nextTarget._kpOpts) {
                open({ el: nextTarget, ...nextTarget._kpOpts });
            } else {
                close();
            }
        }

        function handlePress(action) {
            if (!kpState || keyboardMode === "system") return;
            const st = kpState;
            const el = st.el;

            if (st.mode === "hhmm") {
                if (/^[0-9]$/.test(action)) {
                    const candidate = (st.fresh || st.buffer.length >= 4) ? action : (st.buffer + action);
                    if (candidate.length === 1 && parseInt(candidate, 10) > 2) {
                        st.buffer = "0" + candidate;
                        st.fresh = false;
                    } else if (candidate.length === 2 && parseInt(candidate, 10) > 23) {
                        return;
                    } else if (candidate.length === 3 && parseInt(candidate[2], 10) > 5) {
                        return;
                    } else if (candidate.length === 4 && finalizeHhMmDigits(candidate) === null) {
                        return;
                    } else {
                        st.buffer = candidate;
                        st.fresh = false;
                    }
                    el.value = formatLiveHhMmDigits(st.buffer);
                    if (st.onCommit) st.onCommit(el, false);
                } else if (action === "del") {
                    st.fresh = false;
                    st.buffer = st.buffer.slice(0, -1);
                    el.value = st.buffer ? formatLiveHhMmDigits(st.buffer) : "";
                    if (st.onCommit) st.onCommit(el, false);
                } else if (action === "-" || action === "+") {
                    const delta = action === "-" ? -15 : 15;
                    const parsed = parseHhMmString(el.value) || { h: "08", m: "00" };
                    const total = Math.min(23 * 60 + 59, Math.max(0, (parseInt(parsed.h, 10) * 60) + parseInt(parsed.m, 10) + delta));
                    const nh = format2(Math.floor(total / 60));
                    const nm = format2(total % 60);
                    st.buffer = `${nh}${nm}`;
                    st.fresh = false;
                    el.value = `${nh}:${nm}`;
                    if (st.onCommit) st.onCommit(el, false);
                } else if (action === "enter") {
                    if (st.buffer) {
                        const fin = finalizeHhMmDigits(st.buffer);
                        el.value = fin !== null ? fin : "";
                    }
                    const nextTarget = st.nextEl;
                    if (st.onCommit) st.onCommit(el, true);
                    if (nextTarget && nextTarget._kpOpts) {
                        openNextTarget(nextTarget);
                    } else {
                        close();
                    }
                }
                return;
            }

            if (/^[0-9]$/.test(action)) {
                if (st.fresh) { st.buffer = action; st.fresh = false; }
                else st.buffer = (st.buffer === "0") ? action : st.buffer + action;
                el.value = st.buffer;
                if (st.onCommit) st.onCommit(el, false);
            } else if (action === "," || action === ".") {
                if (!st.allowDecimal) return;
                if (st.fresh) { st.buffer = "0,"; st.fresh = false; }
                else if (!st.buffer.includes(",") && !st.buffer.includes(".")) {
                    st.buffer = (st.buffer === "" || st.buffer === "-") ? st.buffer + "0," : st.buffer + ",";
                }
                el.value = st.buffer;
                if (st.onCommit) st.onCommit(el, false);
            } else if (action === "del") {
                st.fresh = false;
                st.buffer = st.buffer.slice(0, -1);
                el.value = st.buffer;
                if (st.onCommit) st.onCommit(el, false);
            } else if (action === "-" || action === "+") {
                if (st.allowNegative && (st.fresh || st.buffer === "") && action === "-") {
                    st.buffer = "-"; st.fresh = false; el.value = st.buffer;
                } else {
                    const rawVal = (st.buffer !== "" ? st.buffer : el.value) || "0";
                    let num = parseFloat(String(rawVal).replace(",", "."));
                    if (isNaN(num)) num = 0;
                    num = Math.round((num + (action === "-" ? -st.step : st.step)) * 100) / 100;
                    if (!st.allowNegative && num < 0) num = 0;
                    if (st.min !== null && num < st.min) num = st.min;
                    if (st.max !== null && num > st.max) num = st.max;
                    const formatted = String(num).replace(".", ",");
                    st.buffer = formatted; st.fresh = false; el.value = formatted;
                }
                if (st.onCommit) st.onCommit(el, false);
            } else if (action === "enter") {
                const nextTarget = st.nextEl;
                if (st.onCommit) st.onCommit(el, true);
                if (nextTarget && nextTarget._kpOpts) {
                    openNextTarget(nextTarget);
                } else {
                    close();
                }
            }
        }

        function register(el, opts, beforeOpen = null) {
            if (!el) return;
            el._kpOpts = opts;
            el._kpBeforeOpen = beforeOpen;
            if (boundInputs.has(el)) {
                applyModeToInputs();
                return;
            }
            boundInputs.add(el);

            let lastOpenFire = 0;
            el.addEventListener("pointerdown", (e) => {
                if (el.disabled) return;
                onFeedback(el.closest(".kg-pill") || el, "light");
                if (keyboardMode === "system") return;
                e.preventDefault();
                e.stopPropagation();
                const now = Date.now();
                if (now - lastOpenFire < 180) return;
                lastOpenFire = now;
                if (typeof el._kpBeforeOpen === "function") el._kpBeforeOpen();
                open({ el, ...(el._kpOpts || {}) });
            });

            el.addEventListener("click", (e) => {
                if (keyboardMode === "system") return;
                e.preventDefault();
                e.stopPropagation();
            });

            el.addEventListener("focus", () => {
                if (keyboardMode !== "system") return;
                onFeedback(el.closest(".kg-pill") || el, "light");
                if (!isAppleTouchDevice()) {
                    setTimeout(() => {
                        try {
                            if (typeof el.select === "function") el.select();
                        } catch (err) {}
                    }, 0);
                }
            });

            el.addEventListener("input", () => {
                const curOpts = el._kpOpts || {};
                if (keyboardMode === "system" && curOpts.onCommit) curOpts.onCommit(el, false);
            });
            el.addEventListener("change", () => {
                const curOpts = el._kpOpts || {};
                if (keyboardMode === "system" && curOpts.onCommit) curOpts.onCommit(el, true);
            });
            el.addEventListener("blur", () => {
                if (keyboardMode !== "system") return;
                const curOpts = el._kpOpts || {};
                if (curOpts.mode === "hhmm" && el.value.trim()) {
                    const fin = finalizeHhMmDigits(el.value);
                    el.value = fin !== null ? fin : "";
                }
                if (curOpts.onCommit) curOpts.onCommit(el, true);
            });

            applyModeToInputs();
        }

        if (keypadCloseBtn) {
            keypadCloseBtn.addEventListener("pointerdown", (e) => {
                e.preventDefault();
                e.stopPropagation();
                onFeedback(keypadCloseBtn, "light");
                close();
            });
            keypadCloseBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
            });
        }

        if (keypadSheet) {
            keypadSheet.querySelectorAll(".kp-key").forEach((keyBtn) => {
                keyBtn.addEventListener("pointerdown", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const now = Date.now();
                    if (now - lastKeyPressTime < 35) return;
                    lastKeyPressTime = now;
                    onFeedback(keyBtn, "light");
                    const action = keyBtn.getAttribute("data-kp");
                    if (action) handlePress(action);
                });
                keyBtn.addEventListener("click", (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                });
            });
        }

        document.addEventListener("pointerdown", (e) => {
            if (!keypadSheet || !keypadSheet.classList.contains("active")) return;
            if (Date.now() < lockUntil) return;
            const path = typeof e.composedPath === "function" ? e.composedPath() : [];
            const insideSheet = path.includes(keypadSheet) || !!e.target.closest("#custom-keypad-sheet");
            const insideInput = !!e.target.closest(".keypad-bound-input") || !!e.target.closest(".kg-pill");
            if (!insideSheet && !insideInput) {
                close();
            }
        }, { passive: true });

        return {
            open,
            close,
            register,
            setMode,
            applyModeToInputs,
            parseHhMmString,
            finalizeHhMmDigits
        };
    };
})();