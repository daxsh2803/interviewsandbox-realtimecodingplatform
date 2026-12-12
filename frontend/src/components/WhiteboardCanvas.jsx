import React, { useMemo } from 'react';

export const computeElementsBounds = (elements = []) => {
  if (!Array.isArray(elements) || elements.length === 0) {
    return { minX: 0, minY: 0, maxX: 800, maxY: 420 };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    if (!el) continue;
    if (el.type === 'pen' && Array.isArray(el.points)) {
      for (const pt of el.points) {
        if (typeof pt?.x === 'number' && typeof pt?.y === 'number') {
          minX = Math.min(minX, pt.x - 10);
          minY = Math.min(minY, pt.y - 10);
          maxX = Math.max(maxX, pt.x + 10);
          maxY = Math.max(maxY, pt.y + 10);
        }
      }
    } else if (el.type === 'arrow') {
      const x1 = Number(el.x1) || 0;
      const y1 = Number(el.y1) || 0;
      const x2 = Number(el.x2) || 0;
      const y2 = Number(el.y2) || 0;
      minX = Math.min(minX, x1 - 24, x2 - 24);
      minY = Math.min(minY, y1 - 24, y2 - 24);
      maxX = Math.max(maxX, x1 + 24, x2 + 24);
      maxY = Math.max(maxY, y1 + 24, y2 + 24);
    } else {
      const x = Number(el.x) || 0;
      const y = Number(el.y) || 0;
      const w = Number(el.width) || (el.type === 'text' ? 140 : 140);
      const h = Number(el.height) || (el.type === 'text' ? 36 : 72);
      minX = Math.min(minX, x - 16);
      minY = Math.min(minY, y - 16);
      maxX = Math.max(maxX, x + w + 16);
      maxY = Math.max(maxY, y + h + 16);
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 800, maxY: 420 };
  }
  return {
    minX,
    minY,
    maxX: Math.max(maxX, minX + 160),
    maxY: Math.max(maxY, minY + 100),
  };
};

const renderElement = (el, isSelected, onElementPointerDown, onElementDoubleClick) => {
  if (!el || !el.type) return null;
  const color = el.color || '#6366f1';
  const handlers = onElementPointerDown
    ? {
        onPointerDown: (e) => onElementPointerDown(e, el),
        onDoubleClick: (e) => onElementDoubleClick?.(e, el),
        style: { cursor: 'move' }
      }
    : {};

  if (el.type === 'pen') {
    const pts = Array.isArray(el.points) ? el.points : [];
    if (pts.length === 0) return null;
    const d = pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(' ');
    return (
      <g key={el.id} {...handlers}>
        <path
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={el.strokeWidth || 2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {isSelected && (
          <path
            d={d}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={(el.strokeWidth || 2.5) + 4}
            strokeOpacity={0.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </g>
    );
  }

  if (el.type === 'arrow') {
    const x1 = Number(el.x1) || 0;
    const y1 = Number(el.y1) || 0;
    const x2 = Number(el.x2) || 0;
    const y2 = Number(el.y2) || 0;
    const midX = (x1 + x2) / 2;
    const midY = (y1 + y2) / 2;
    const markerId = `wb-arrow-${color.replace('#', '')}`;

    return (
      <g key={el.id} {...handlers}>
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke="transparent"
          strokeWidth={14}
        />
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={isSelected ? '#38bdf8' : color}
          strokeWidth={2.5}
          markerEnd={`url(#${markerId})`}
        />
        {el.text && (
          <g transform={`translate(${midX}, ${midY - 10})`}>
            <rect
              x={-Math.max(36, el.text.length * 3.8 + 10)}
              y={-11}
              width={Math.max(72, el.text.length * 7.6 + 20)}
              height={20}
              rx={4}
              fill="#0f111a"
              stroke={color}
              strokeWidth={1}
            />
            <text
              x={0}
              y={3}
              textAnchor="middle"
              fill="#e2e8f0"
              fontSize="11"
              fontFamily="Inter, sans-serif"
            >
              {el.text}
            </text>
          </g>
        )}
      </g>
    );
  }

  if (el.type === 'service') {
    const x = Number(el.x) || 0;
    const y = Number(el.y) || 0;
    const w = Number(el.width) || 156;
    const h = Number(el.height) || 74;
    return (
      <g key={el.id} {...handlers}>
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={10}
          fill="#161926"
          stroke={isSelected ? '#38bdf8' : color}
          strokeWidth={isSelected ? 2.5 : 2}
        />
        <rect
          x={x}
          y={y}
          width={w}
          height={20}
          rx={10}
          fill={color}
          fillOpacity={0.22}
        />
        <text
          x={x + 10}
          y={y + 14}
          fill={color}
          fontSize="9.5"
          fontWeight="700"
          letterSpacing="0.06em"
          fontFamily="monospace"
        >
          SERVICE
        </text>
        <text
          x={x + w / 2}
          y={y + h / 2 + 10}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="13"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
        >
          {el.text || 'API Service'}
        </text>
        {isSelected && (
          <rect
            x={x - 4}
            y={y - 4}
            width={w + 8}
            height={h + 8}
            rx={12}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}
      </g>
    );
  }

  if (el.type === 'database') {
    const x = Number(el.x) || 0;
    const y = Number(el.y) || 0;
    const w = Number(el.width) || 128;
    const h = Number(el.height) || 86;
    const ry = 12;
    return (
      <g key={el.id} {...handlers}>
        <path
          d={`M ${x} ${y + ry} L ${x} ${y + h - ry} A ${w / 2} ${ry} 0 0 0 ${x + w} ${y + h - ry} L ${x + w} ${y + ry} Z`}
          fill="#161926"
          stroke={isSelected ? '#38bdf8' : color}
          strokeWidth={isSelected ? 2.5 : 2}
        />
        <ellipse
          cx={x + w / 2}
          cy={y + ry}
          rx={w / 2}
          ry={ry}
          fill="#1e2438"
          stroke={isSelected ? '#38bdf8' : color}
          strokeWidth={isSelected ? 2.5 : 2}
        />
        <text
          x={x + w / 2}
          y={y + ry + 3}
          textAnchor="middle"
          fill={color}
          fontSize="9"
          fontWeight="700"
          fontFamily="monospace"
        >
          DATABASE
        </text>
        <text
          x={x + w / 2}
          y={y + h / 2 + 12}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="13"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
        >
          {el.text || 'Postgres'}
        </text>
        {isSelected && (
          <rect
            x={x - 4}
            y={y - 4}
            width={w + 8}
            height={h + 8}
            rx={10}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}
      </g>
    );
  }

  if (el.type === 'queue') {
    const x = Number(el.x) || 0;
    const y = Number(el.y) || 0;
    const w = Number(el.width) || 152;
    const h = Number(el.height) || 68;
    const inset = 16;
    const points = `${x + inset},${y} ${x + w - inset},${y} ${x + w},${y + h / 2} ${x + w - inset},${y + h} ${x + inset},${y + h} ${x},${y + h / 2}`;
    return (
      <g key={el.id} {...handlers}>
        <polygon
          points={points}
          fill="#161926"
          stroke={isSelected ? '#38bdf8' : color}
          strokeWidth={isSelected ? 2.5 : 2}
          strokeLinejoin="round"
        />
        <text
          x={x + w / 2}
          y={y + 21}
          textAnchor="middle"
          fill={color}
          fontSize="9"
          fontWeight="700"
          fontFamily="monospace"
        >
          QUEUE / CACHE
        </text>
        <text
          x={x + w / 2}
          y={y + h / 2 + 11}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize="12.5"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
        >
          {el.text || 'Redis / Queue'}
        </text>
        {isSelected && (
          <rect
            x={x - 4}
            y={y - 4}
            width={w + 8}
            height={h + 8}
            rx={10}
            fill="none"
            stroke="#38bdf8"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}
      </g>
    );
  }

  if (el.type === 'text') {
    const x = Number(el.x) || 0;
    const y = Number(el.y) || 0;
    const label = el.text || 'Label';
    const w = Math.max(80, label.length * 8 + 20);
    const h = 32;
    return (
      <g key={el.id} {...handlers}>
        <rect
          x={x}
          y={y}
          width={w}
          height={h}
          rx={6}
          fill="rgba(15, 17, 26, 0.72)"
          stroke={isSelected ? '#38bdf8' : 'rgba(255,255,255,0.12)'}
          strokeWidth={1}
        />
        <text
          x={x + 10}
          y={y + 21}
          fill={color}
          fontSize="13.5"
          fontWeight="600"
          fontFamily="Inter, sans-serif"
        >
          {label}
        </text>
      </g>
    );
  }

  return null;
};

export const WhiteboardCanvas = React.forwardRef(({
  elements = [],
  draftElement = null,
  selectedId = null,
  pan = { x: 0, y: 0 },
  zoom = 1,
  autoFit = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onElementPointerDown,
  onElementDoubleClick,
  onWheel,
  style = {},
}, ref) => {
  const allColors = useMemo(() => {
    const set = new Set(['#6366f1', '#38bdf8', '#22c55e', '#f59e0b', '#f43f5e', '#e2e8f0']);
    for (const el of elements) {
      if (el?.color) set.add(el.color);
    }
    if (draftElement?.color) set.add(draftElement.color);
    return Array.from(set);
  }, [elements, draftElement]);

  const viewBox = useMemo(() => {
    if (!autoFit) return undefined;
    const b = computeElementsBounds(elements);
    return `${b.minX} ${b.minY} ${b.maxX - b.minX} ${b.maxY - b.minY}`;
  }, [autoFit, elements]);

  return (
    <svg
      ref={ref}
      viewBox={viewBox}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        backgroundColor: '#0b0d14',
        userSelect: 'none',
        touchAction: 'none',
        ...style,
      }}
    >
      <defs>
        <pattern id="wb-grid" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="rgba(148, 163, 184, 0.16)" />
        </pattern>
        {allColors.map((c) => {
          const id = `wb-arrow-${c.replace('#', '')}`;
          return (
            <marker
              key={id}
              id={id}
              markerWidth="10"
              markerHeight="8"
              refX="9"
              refY="4"
              orient="auto"
            >
              <polygon points="0 0, 10 4, 0 8" fill={c} />
            </marker>
          );
        })}
      </defs>

      {!autoFit && (
        <rect width="100%" height="100%" fill="url(#wb-grid)" />
      )}

      <g transform={autoFit ? undefined : `translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
        {(elements || []).map((el) =>
          renderElement(
            el,
            selectedId && el?.id === selectedId,
            onElementPointerDown,
            onElementDoubleClick
          )
        )}
        {draftElement && renderElement(draftElement, false, null, null)}
      </g>
    </svg>
  );
});

WhiteboardCanvas.displayName = 'WhiteboardCanvas';
