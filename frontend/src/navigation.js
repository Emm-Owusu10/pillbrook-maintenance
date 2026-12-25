// The links in the header that depend on who is signed in.
// An item without a "permission" is for any signed-in person.
export const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", permission: "view_all_requests" },
  { to: "/requests/new", label: "Report a fault", permission: "submit_request" },
  { to: "/my-requests", label: "My reports", permission: "view_own_requests" },
  { to: "/account", label: "My account" },
  { to: "/change-password", label: "Change password" },
  { to: "/admin/users", label: "Users", permission: "manage_users" },
  { to: "/farm/access-code", label: "Access code", permission: "view_access_code" },
];

export function visibleNavItems(items, { status, can }) {
  if (status !== "signedIn") return [];
  return items.filter((item) => !item.permission || can(item.permission));
}