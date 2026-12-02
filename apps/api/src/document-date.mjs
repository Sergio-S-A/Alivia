let formatter;

export function formatDocumentDate(value) {
  formatter ??= new Intl.DateTimeFormat('es-PE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Lima',
  });
  return formatter.format(new Date(value));
}
