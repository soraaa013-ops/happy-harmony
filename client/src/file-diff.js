// A hunk carries independent line offsets for the old and new files.
export function diffRows(patch) {
  const rows = [];
  let active = false,
    old = 0,
    next = 0,
    oldLeft = 0,
    newLeft = 0;
  for (const text of patch.replace(/\n$/, '').split('\n')) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk) {
      old = Number(hunk[1]);
      next = Number(hunk[3]);
      oldLeft = Number(hunk[2] ?? 1);
      newLeft = Number(hunk[4] ?? 1);
      active = true;
    }
    const row = { text, type: 'meta', old: '', next: '' };
    if (active && !hunk) {
      if (oldLeft && text[0] === '-') {
        row.type = 'remove';
        row.old = old++;
        oldLeft--;
      } else if (newLeft && text[0] === '+') {
        row.type = 'add';
        row.next = next++;
        newLeft--;
      } else if (oldLeft && newLeft && text[0] === ' ') {
        row.type = 'context';
        row.old = old++;
        row.next = next++;
        oldLeft--;
        newLeft--;
      }
    }
    active = active && (oldLeft > 0 || newLeft > 0);
    rows.push(row);
  }
  return rows;
}

export function splitRows(rows) {
  const result = [];
  let removed = [],
    added = [];
  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++)
      result.push({ left: removed[i], right: added[i] });
    removed = [];
    added = [];
  }
  for (const row of rows) {
    if (row.type === 'remove') removed.push(row);
    else if (row.type === 'add') added.push(row);
    else {
      flush();
      if (row.type === 'context') result.push({ left: row, right: row });
      else result.push({ meta: row });
    }
  }
  flush();
  return result;
}

export function diffTable(patch, split) {
  const rows = diffRows(patch),
    entries = split ? splitRows(rows) : rows;
  const panel = document.createElement('div'),
    table = document.createElement('table');
  panel.style.cssText = 'overflow:auto;margin-top:10px;font:12px/1.5 monospace';
  table.style.cssText = 'border-collapse:collapse;min-width:100%;white-space:pre';
  table.setAttribute('aria-label', split ? '并排差异' : '统一差异');
  const next = document.createElement('button');
  next.type = 'button';
  next.textContent = '继续显示差异';
  let shown = 0;
  function cell(tr, value, type) {
    const td = document.createElement('td');
    td.textContent = value;
    td.style.padding = '0 4px';
    if (type === 'remove') td.style.background = '#fbe6e4';
    if (type === 'add') td.style.background = '#e5f1e6';
    if (type === 'meta') td.style.color = '#655b52';
    tr.append(td);
    return td;
  }
  function renderMore() {
    const slice = entries.slice(shown, shown + 180);
    for (const entry of slice) {
      const tr = document.createElement('tr');
      if (entry.meta || entry.type === 'meta') {
        cell(tr, (entry.meta || entry).text, 'meta').colSpan = split ? 4 : 3;
      } else if (split) {
        for (const [row, key] of [
          [entry.left, 'old'],
          [entry.right, 'next']
        ]) {
          cell(tr, row?.[key] ?? '', row?.type);
          cell(tr, row?.text ?? '', row?.type);
        }
      } else {
        cell(tr, entry.old, entry.type);
        cell(tr, entry.next, entry.type);
        cell(tr, entry.text, entry.type);
      }
      table.append(tr);
    }
    shown += slice.length;
    next.hidden = shown >= entries.length;
  }
  renderMore();
  next.onclick = renderMore;
  panel.append(table, next);
  return panel;
}
