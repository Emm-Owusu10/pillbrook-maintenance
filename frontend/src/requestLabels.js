// The words people see for a report's priority and status. The server stores the codes on the left.
export const PRIORITIES = [
  { value: "low", label: "Low", meaning: "Can wait" },
  { value: "medium", label: "Medium", meaning: "Needs fixing this week" },
  { value: "high", label: "High", meaning: "Affects fish, safety or production now" },
];

export const LIMITS = { title: 100, description: 2000, location: 100 };

const STATUS_LABELS = {
  open: "Open",
  in_progress: "In progress",
  fixed: "Fixed",
  completed: "Completed",
  closed: "Closed",
};

export function statusLabel(status) {
  return STATUS_LABELS[status] ?? status;
}

export function priorityLabel(priority) {
  return PRIORITIES.find((item) => item.value === priority)?.label ?? priority;
}