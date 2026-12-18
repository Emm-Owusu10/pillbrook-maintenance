import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import { apiFetch } from "./api.js";

export const POLL_MS = 60_000; // the bell asks once a minute while the page is open
export const NOTIFICATIONS_CHANGED = "pillbrook:notifications-changed";

// Tells the bell that something was read, so it does not wait for its next turn.
export function announceNotificationsChanged() {
  window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
}

// How many notifications the signed-in person has not read yet. It asks when the bell appears, when the person
// goes to another page, when the page becomes visible again, whenever something is read, and once a minute while
// the page is open. If the server cannot be reached it keeps the last number: the bell never gets in the way.
export function useUnreadCount(intervalMs = POLL_MS) {
  const [count, setCount] = useState(0);
  const { pathname } = useLocation();

  useEffect(() => {
    let current = null;

    async function refresh() {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      try {
        const data = await apiFetch("/api/notifications/unread-count", { signal: controller.signal });
        setCount(Number(data?.unread_count) || 0);
      } catch {
        // keep the last number
      }
    }

    const visible = () => document.visibilityState !== "hidden";
    const onVisible = () => {
      if (visible()) refresh();
    };

    refresh();
    const timer = setInterval(() => {
      if (visible()) refresh();
    }, intervalMs);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    return () => {
      current?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
    };
  }, [intervalMs, pathname]);

  return count;
}