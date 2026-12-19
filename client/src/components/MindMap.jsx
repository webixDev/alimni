import React from 'react';

// Real vector mind map (SVG), not a text tree: centre node, branches on both sides,
// leaves off each branch. Sized in viewBox units so it prints sharp at any size.
export default function MindMap({ center, branches = [] }) {
  const W = 760;
  const H = 420;
  const cx = W / 2;
  const cy = H / 2;
  const list = branches.slice(0, 6);
  const half = Math.ceil(list.length / 2);
  const left = list.slice(0, half);
  const right = list.slice(half);

  const nodes = [];
  const edges = [];

  const placeSide = (arr, dir) => {
    const n = Math.max(arr.length, 1);
    arr.forEach((b, i) => {
      const by = 60 + ((H - 120) / Math.max(n - 1, 1)) * i;
      const bx = dir < 0 ? 150 : W - 150;
      edges.push({ x1: cx + dir * 88, y1: cy, x2: bx, y2: by });
      nodes.push({ x: bx, y: by, label: b.label, kind: 'branch' });
      (b.children || []).slice(0, 3).forEach((c, j) => {
        const count = Math.min((b.children || []).length, 3);
        const ox = dir < 0 ? -118 : 118;
        const oy = (j - (count - 1) / 2) * 26;
        edges.push({ x1: bx, y1: by, x2: bx + ox, y2: by + oy, thin: true });
        nodes.push({ x: bx + ox, y: by + oy, label: c, kind: 'leaf' });
      });
    });
  };

  placeSide(left, -1);
  placeSide(right, 1);

  const wrap = (text, max = 16) => {
    const words = String(text || '').split(' ');
    const lines = [];
    let line = '';
    for (const w of words) {
      if ((line + ' ' + w).trim().length > max) { if (line) lines.push(line); line = w; }
      else line = (line + ' ' + w).trim();
    }
    if (line) lines.push(line);
    return lines.slice(0, 3);
  };

  return (
    <svg className="mindmap" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`خريطة ذهنية: ${center}`}>
      {edges.map((e, i) => (
        <path
          key={i}
          d={`M ${e.x1} ${e.y1} C ${(e.x1 + e.x2) / 2} ${e.y1}, ${(e.x1 + e.x2) / 2} ${e.y2}, ${e.x2} ${e.y2}`}
          fill="none"
          stroke={e.thin ? '#b9c9c3' : '#7aa79b'}
          strokeWidth={e.thin ? 1 : 1.8}
        />
      ))}
      <rect x={cx - 86} y={cy - 26} width={172} height={52} rx={14} fill="#0B5C3A" />
      <text x={cx} y={cy + 5} textAnchor="middle" fill="#fff" fontSize="14" fontWeight="700">
        {wrap(center, 20)[0]}
      </text>
      {nodes.map((n, i) => {
        const lines = wrap(n.label, n.kind === 'branch' ? 15 : 14);
        const w = n.kind === 'branch' ? 132 : 116;
        const h = 22 + (lines.length - 1) * 15;
        return (
          <g key={i}>
            <rect
              x={n.x - w / 2} y={n.y - h / 2} width={w} height={h} rx={9}
              fill={n.kind === 'branch' ? '#ECFAF3' : '#FBFAF8'}
              stroke={n.kind === 'branch' ? '#A7E4C7' : '#E4E1DA'}
            />
            {lines.map((ln, li) => (
              <text
                key={li} x={n.x} y={n.y - (lines.length - 1) * 7.5 + li * 15 + 4}
                textAnchor="middle" fill="#18160F" fontSize={n.kind === 'branch' ? 11.5 : 10.5}
                fontWeight={n.kind === 'branch' ? 600 : 400}
              >
                {ln}
              </text>
            ))}
          </g>
        );
      })}
    </svg>
  );
}
