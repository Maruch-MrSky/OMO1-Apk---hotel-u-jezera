function padTwoDigits(value) {
  return String(value).padStart(2, "0");
}

function parseDate(value, dateOnly = false) {
  if (value instanceof Date) return value;
  const text = String(value ?? "");
  return new Date(dateOnly ? `${text.slice(0, 10)}T12:00:00` : text);
}

export function formatDateCs(value) {
  const date = parseDate(value, true);
  if (Number.isNaN(date.getTime())) return String(value ?? "");
  return `${padTwoDigits(date.getDate())}.${padTwoDigits(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export function formatDateTimeCs(value) {
  const date = parseDate(value);
  if (Number.isNaN(date.getTime())) return String(value ?? "");
  return `${formatDateCs(date)} ${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`;
}
