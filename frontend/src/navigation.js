// The links in the header that depend on who is signed in.
// An item without a "permission" is for any signed-in person.
export const NAV_ITEMS = [
  { to: "/account", label: "My account" },
  { to: "/change-password", label: "Change password" },
  { to: "/admin/reset-password", label: "Reset a password", permission: "manage_users" },
];

export function visibleNavItems(items, { status, can }) {
  if (status !== "signedIn") return [];
  return items.filter((item) => !item.permission || can(item.permission));
}