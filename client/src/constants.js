export const COLUMNS = [
  { id: 'todo', label: 'To Do' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'done', label: 'Done' },
];

export const STATUS_LABELS = Object.fromEntries(
  COLUMNS.map((column) => [column.id, column.label])
);

// Columns load in batches of 10 and are capped at 50 cards each.
export const TASK_PAGE_SIZE = 10;
export const TASK_COLUMN_LIMIT = 50;
