const LABELS = { admin: "Administrator", manager: "Facility Manager", user: "Staff" };

export function roleLabel(role) {
  return LABELS[role] ?? "Unknown role";
}