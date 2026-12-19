/* =========================================================
   PLATFORM-BRIDGE.JS — KAPSELUNG FÜR CAPACITOR & WEAR OS (V2.2.3)
   Im Web/iOS-PWA komplett passiv (No-Op). Später docken hier
   Android-Alarme (LocalNotifications / AlarmManager) und
   Wearable Data Layer Sync zentral an.
   ========================================================= */
(function (root) {
    "use strict";

    function isCapacitor() {
        return !!(root && root.Capacitor && typeof root.Capacitor.isNativePlatform === "function" && root.Capacitor.isNativePlatform());
    }

    function getPlatform() {
        if (isCapacitor() && typeof root.Capacitor.getPlatform === "function") {
            return root.Capacitor.getPlatform();
        }
        return "web";
    }

    function isNativeAndroid() {
        return getPlatform() === "android";
    }

    function generateSessionId() {
        const rand = Math.random().toString(36).slice(2, 7);
        return `s_${Date.now().toString(36)}_${rand}`;
    }

    const listeners = new Set();

    function onDayStateChanged(handler) {
        if (typeof handler === "function") listeners.add(handler);
        return () => listeners.delete(handler);
    }

    function notifyDayStateChanged(reason, payload) {
        const eventObj = {
            reason: reason || "update",
            timestamp: Date.now(),
            platform: getPlatform(),
            ...payload
        };
        listeners.forEach((fn) => {
            try { fn(eventObj); } catch (e) {}
        });
        if (isNativeAndroid()) {
            schedulePauseAlarms(eventObj);
            syncWatchState(eventObj);
        }
    }

    // Platzhalter-Hooks für den späteren nativen Android-Container & Wear-OS-Sync
    function schedulePauseAlarms(_eventObj) {
        // Wird im Capacitor-Build mit LocalNotifications / AlarmManager befüllt
    }

    function cancelPauseAlarms(_dateStr) {
        // Wird im Capacitor-Build zum Löschen geplanter Tages-Alarme per ID genutzt
    }

    function syncWatchState(_eventObj) {
        // Wird im Capacitor-Build mit dem Wearable Data Layer (DataClient/MessageClient) verbunden
    }

    const api = {
        isCapacitor,
        getPlatform,
        isNativeAndroid,
        generateSessionId,
        onDayStateChanged,
        notifyDayStateChanged,
        schedulePauseAlarms,
        cancelPauseAlarms,
        syncWatchState
    };

    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
    }
    if (root) {
        root.StempeluhrModules = root.StempeluhrModules || {};
        root.StempeluhrModules.platformBridge = api;
    }
})(typeof window !== "undefined" ? window : globalThis);
