const colors = ['#3269c8', '#cb6240', '#399978', '#8b63be', '#b78918', '#3399ad'];
const named = {
  red: '#b13d45',
  orange: '#c56720',
  yellow: '#a88219',
  green: '#308153',
  teal: '#337d78',
  cyan: '#16869e',
  blue: '#3269c8',
  indigo: '#5856ac',
  purple: '#8052a0',
  pink: '#b6547e',
  brown: '#845b3c',
  gray: '#67717a',
  muted: '#808080'
};
const color = (v) => named[v] || colors[(Math.max(1, Number(v) || 1) - 1) % colors.length];
const svgNode = (name, attrs) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
};

export function genUiChart(p, spark = false) {
  const figure = document.createElement('figure');
  const w = 320,
    h = spark ? 56 : 145,
    pad = spark ? 3 : 22,
    iw = w - 2 * pad,
    ih = h - 2 * pad;
  const svg = svgNode('svg', {
    viewBox: '0 0 ' + w + ' ' + h,
    role: 'img',
    'aria-label': p.summary || (spark ? '趋势' : '图表')
  });
  svg.style.cssText = 'width:100%;max-width:540px;height:auto;display:block';
  figure.style.margin = '4px 0';
  figure.append(svg);
  const series = spark ? [{ values: p.values || [], color: p.tone }] : p.series || [];
  if (p.kind === 'donut') {
    const slices = p.slices || [];
    const sum = slices.reduce((total, s) => total + Math.max(0, s.value), 0);
    let offset = 0;
    for (const s of slices) {
      const share = sum ? (Math.max(0, s.value) / sum) * 100 : 0;
      if (!share) continue;
      svg.append(
        svgNode('circle', {
          cx: w / 2,
          cy: h / 2,
          r: 48,
          fill: 'none',
          stroke: color(s.color),
          'stroke-width': 18,
          pathLength: 100,
          'stroke-dasharray': share + ' ' + (100 - share),
          'stroke-dashoffset': -offset,
          transform: 'rotate(-90 ' + w / 2 + ' ' + h / 2 + ')'
        })
      );
      offset += share;
    }
    if (p.center) {
      const t = svgNode('text', { x: w / 2, y: h / 2, 'text-anchor': 'middle', fill: 'currentColor' });
      t.textContent = p.center.value;
      svg.append(t);
    }
  } else {
    const values = series.flatMap((s) => s.values || []).filter(Number.isFinite);
    if (!values.length) return figure;
    const min = p.y?.min ?? values.reduce((a, b) => Math.min(a, b)),
      max = p.y?.max ?? values.reduce((a, b) => Math.max(a, b));
    const scaleY = (n) => h - pad - ih * ((n - min) / (max - min || 1));
    const categories = Math.max(2, ...series.map((s) => s.values?.length || 0));
    const x = (i) => pad + (iw * i) / (categories - 1);
    const stacked = Array(categories).fill(0),
      negative = Array(categories).fill(0);
    for (const tick of p.y?.ticks || []) {
      const y = scaleY(tick.value);
      svg.append(
        svgNode('line', { x1: pad, x2: w - pad, y1: y, y2: y, stroke: 'currentColor', opacity: 0.16 })
      );
      const label = svgNode('text', { x: 1, y: y + 3, fill: 'currentColor', 'font-size': 7 });
      label.textContent = tick.label;
      svg.append(label);
    }
    for (const [j, s] of series.entries()) {
      const ink = color(s.color);
      if (p.kind === 'bar') {
        const slot = iw / categories,
          count = p.stacked ? 1 : series.length,
          width = (slot * 0.8) / count;
        (s.values || []).forEach((v, i) => {
          if (!Number.isFinite(v)) return;
          const stack = v < 0 ? negative : stacked,
            base = p.stacked ? stack[i] : 0,
            end = base + v;
          if (p.stacked) stack[i] = end;
          svg.append(
            svgNode('rect', {
              x: pad + slot * i + slot * 0.1 + (p.stacked ? 0 : j) * width,
              y: Math.min(scaleY(base), scaleY(end)),
              width,
              height: Math.abs(scaleY(end) - scaleY(base)),
              fill: ink
            })
          );
        });
      } else {
        let segment = [];
        const draw = () => {
          if (!segment.length) return;
          const points = segment.map(([i, v]) => x(i) + ',' + scaleY(v)).join(' ');
          if (p.kind === 'area')
            svg.append(
              svgNode('polygon', {
                points:
                  x(segment[0][0]) +
                  ',' +
                  (h - pad) +
                  ' ' +
                  points +
                  ' ' +
                  x(segment.at(-1)[0]) +
                  ',' +
                  (h - pad),
                fill: ink,
                opacity: 0.18
              })
            );
          svg.append(svgNode('polyline', { points, fill: 'none', stroke: ink, 'stroke-width': 2 }));
          if (segment.length === 1)
            svg.append(
              svgNode('circle', { cx: x(segment[0][0]), cy: scaleY(segment[0][1]), r: 2, fill: ink })
            );
          segment = [];
        };
        (s.values || []).forEach((v, i) => {
          if (Number.isFinite(v)) segment.push([i, v]);
          else draw();
        });
        draw();
      }
    }
  }
  if (!spark) {
    const details = document.createElement('details'),
      caption = document.createElement('summary'),
      table = document.createElement('table');
    caption.textContent = p.summary || '图表数据';
    details.append(caption, table);
    if (p.x?.length) {
      const row = table.insertRow();
      row.insertCell();
      for (const x of p.x) row.insertCell().textContent = x;
    }
    for (const s of p.kind === 'donut' ? p.slices || [] : series) {
      const row = table.insertRow();
      row.insertCell().textContent = s.name || s.label || '';
      for (const v of s.labels || s.values || [s.value]) row.insertCell().textContent = v ?? '—';
    }
    figure.append(details);
  }
  return figure;
}
