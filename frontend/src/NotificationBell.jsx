import { Link } from "react-router";

import { useUnreadCount } from "./useUnreadCount.js";

// The bell in the header: a link to the notifications, with the number not yet read.
export default function NotificationBell({ intervalMs }) {
  const count = useUnreadCount(intervalMs);
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";
  return (
    <Link to="/notifications" className="bell" aria-label={label}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          fill="currentColor"
          d="M12 2a6 6 0 0 0-6 6v3.5L4 15v1h16v-1l-2-3.5V8a6 6 0 0 0-6-6zm0 20a3 3 0 0 0 3-3H9a3 3 0 0 0 3 3z"
        />
      </svg>
      {count > 0 && (
        <span className="bell-count" aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}