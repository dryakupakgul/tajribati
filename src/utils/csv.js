function toCSV(rows, columns) {
  const escape = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
  const header = columns.map(c => escape(c)).join(',');
  const data = rows.map(r => columns.map(c => escape(r[c])).join(',')).join('\n');
  return header + '\n' + data;
}
module.exports = { toCSV };
