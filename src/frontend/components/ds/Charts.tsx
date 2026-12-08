import React, { useId } from 'react';
import { colorForIndex } from './palette';

interface LineChartProps {
  data: number[];
  labels?: string[];
  height?: number;
  color?: string;
  fill?: boolean;
  formatValue?: (v: number) => string;
}

/**
 * Minimal area/line chart rendered as inline SVG - no chart library
 * dependency. Mirrors the "net worth over time" / "balance trend" line
 * charts used across Sure and MoneyMatter dashboards: a smooth stroke with
 * a soft gradient fill underneath.
 */
export function LineChart({ data, labels, height = 200, color = '#059669', fill = true, formatValue }: LineChartProps) {
  const gradientId = useId();
  if (data.length === 0) {
    return <div className="flex items-center justify-center text-sm text-gray-400" style={{ height }}>No data</div>;
  }

  const width = 600;
  const padding = 8;
  const min = Math.min(...data, 0);
  const max = Math.max(...data, 1);
  const range = max - min || 1;

  const points = data.map((v, i) => {
    const x = data.length === 1 ? width / 2 : padding + (i / (data.length - 1)) * (width - padding * 2);
    const y = height - padding - ((v - min) / range) * (height - padding * 2);
    return [x, y];
  });

  const linePath = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join(' ');
  const areaPath = `${linePath} L${points[points.length - 1][0]},${height - padding} L${points[0][0]},${
    height - padding
  } Z`;

  const last = data[data.length - 1];
  const first = data[0];
  const isUp = last >= first;

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" preserveAspectRatio="none" style={{ height }}>
        {fill && (
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.18" />
              <stop offset="100%" stopColor={color} stopOpacity="0" />
            </linearGradient>
          </defs>
        )}
        {fill && <path d={areaPath} fill={`url(#${gradientId})`} />}
        <path d={linePath} fill="none" stroke={isUp ? color : '#ef4444'} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i === points.length - 1 ? 3 : 0} fill={isUp ? color : '#ef4444'} />
        ))}
      </svg>
      {labels && labels.length > 0 && (
        <div className="flex justify-between mt-1 text-[11px] text-gray-400">
          {labels.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      )}
    </div>
  );
}

interface SparklineProps {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
}

/** Tiny inline trend line (no axes/labels) for compact watchlist rows. */
export function Sparkline({ data, color = '#059669', height = 32, width = 100 }: SparklineProps) {
  if (data.length < 2) return <div style={{ width, height }} />;

  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width;
    const y = height - ((v - min) / range) * height;
    return `${x},${y}`;
  });

  const isUp = data[data.length - 1] >= data[0];

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <polyline points={points.join(' ')} fill="none" stroke={isUp ? color : '#ef4444'} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

interface DonutChartProps {
  data: Array<{ label: string; value: number; color: string }>;
  size?: number;
  thickness?: number;
  centerLabel?: string;
  centerValue?: string;
}

/** Donut/ring chart for category spending breakdowns. */
export function DonutChart({ data, size = 160, thickness = 22, centerLabel, centerValue }: DonutChartProps) {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const radius = size / 2 - thickness / 2;
  const circumference = 2 * Math.PI * radius;

  let cumulative = 0;

  if (total === 0) {
    return (
      <div className="flex items-center justify-center" style={{ width: size, height: size }}>
        <div
          className="rounded-full border-[14px] border-gray-100 dark:border-gray-800 flex items-center justify-center"
          style={{ width: size, height: size }}
        >
          <span className="text-xs text-gray-400">No data</span>
        </div>
      </div>
    );
  }

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" className="text-gray-100 dark:text-gray-800" strokeWidth={thickness} />
        {data.map((d, i) => {
          const fraction = d.value / total;
          const dash = fraction * circumference;
          const offset = cumulative * circumference;
          cumulative += fraction;
          return (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={d.color}
              strokeWidth={thickness}
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              strokeLinecap={data.length === 1 ? 'butt' : 'round'}
            />
          );
        })}
      </svg>
      {(centerLabel || centerValue) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {centerValue && <span className="text-lg font-bold text-gray-900 dark:text-white">{centerValue}</span>}
          {centerLabel && <span className="text-[11px] text-gray-400">{centerLabel}</span>}
        </div>
      )}
    </div>
  );
}

interface BarChartProps {
  data: Array<{ label: string; values: Array<{ value: number; color: string }> }>;
  height?: number;
  formatValue?: (v: number) => string;
}

/** Simple grouped/stacked horizontal-bar chart for cash-flow (income vs expense). */
export function BarChart({ data, height = 180, formatValue }: BarChartProps) {
  const max = Math.max(...data.flatMap((d) => d.values.map((v) => v.value)), 1);

  return (
    <div className="flex items-end gap-3" style={{ height }}>
      {data.map((group, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-2">
          <div className="w-full flex items-end justify-center gap-1" style={{ height: height - 24 }}>
            {group.values.map((v, j) => (
              <div
                key={j}
                className="flex-1 rounded-t-md transition-all"
                style={{
                  height: `${Math.max((v.value / max) * 100, 2)}%`,
                  backgroundColor: v.color,
                  maxWidth: 28,
                }}
                title={formatValue ? formatValue(v.value) : String(v.value)}
              />
            ))}
          </div>
          <span className="text-[11px] text-gray-400 truncate w-full text-center" title={group.label}>{group.label}</span>
        </div>
      ))}
    </div>
  );
}

interface ProgressRingProps {
  percent: number;
  size?: number;
  thickness?: number;
  color?: string;
  label?: React.ReactNode;
}

/** Circular progress ring used for budget/goal completion. */
export function ProgressRing({ percent, size = 72, thickness = 8, color = '#059669', label }: ProgressRingProps) {
  const radius = size / 2 - thickness / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(Math.max(percent, 0), 100);
  const dash = (clamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="currentColor" className="text-gray-100 dark:text-gray-800" strokeWidth={thickness} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={thickness}
          strokeDasharray={`${dash} ${circumference - dash}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        {label ?? <span className="text-sm font-bold text-gray-900 dark:text-white">{Math.round(clamped)}%</span>}
      </div>
    </div>
  );
}

interface FunnelStage {
  key: string;
  label: string;
  value: number;
  percentOfIncome: number;
  dropFromPrevious: number;
}

interface FunnelChartProps {
  stages: FunnelStage[];
  formatValue: (v: number) => string;
  /** Bar color for stages whose value is >= 0 (net-negative stages render red). */
  color?: string;
}

/**
 * Cash-flow funnel/waterfall: each stage renders as a horizontal bar
 * scaled to the first stage's value (gross income), narrowing as money
 * drains out through fixed/variable/discretionary spending down to what's
 * left over - the funnel widget seen on Sure and MoneyMatter's cash flow
 * dashboards. The gap between consecutive bars is annotated with the
 * amount and % dropped at that step.
 */
export function FunnelChart({ stages, formatValue, color = '#059669' }: FunnelChartProps) {
  if (stages.length === 0) {
    return <div className="flex items-center justify-center h-[160px] text-sm text-gray-400">No data</div>;
  }

  const maxValue = Math.max(...stages.map((s) => Math.abs(s.value)), 1);

  return (
    <div className="w-full space-y-1">
      {stages.map((stage, i) => {
        const widthPercent = Math.max((Math.abs(stage.value) / maxValue) * 100, 2);
        const isNegative = stage.value < 0;
        const barColor = isNegative ? '#dc2626' : color;
        const drop = i === 0 ? null : stage.dropFromPrevious;
        const dropPercent = i === 0 || stages[0].value <= 0 ? null : Math.round((drop! / stages[0].value) * 1000) / 10;

        return (
          <div key={stage.key}>
            {drop !== null && drop > 0 && (
              <div className="flex items-center gap-2 pl-2 py-0.5">
                <span className="text-gray-300 dark:text-gray-700">↓</span>
                <span className="text-[11px] text-gray-400">
                  &minus;{formatValue(drop)}{dropPercent !== null ? ` (${dropPercent}% of income)` : ''}
                </span>
              </div>
            )}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex-1 flex items-center min-w-0" style={{ minHeight: 34 }}>
                <div
                  className="h-8 rounded-md flex items-center px-3 transition-all min-w-0"
                  style={{ width: `${widthPercent}%`, backgroundColor: barColor, minWidth: 90 }}
                >
                  <span className="text-xs font-semibold text-white truncate tabular-nums">
                    {formatValue(stage.value)}
                  </span>
                </div>
                <div className="ml-3 flex-shrink-0 text-right max-w-[40%]">
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300 truncate block" title={stage.label}>
                    {stage.label}
                  </span>
                  <span className="block text-[11px] text-gray-400">{stage.percentOfIncome}% of income</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface SankeyFlowNode {
  id: string;
  label: string;
  value: number;
}

interface SankeyChartProps {
  /** Left column - where the money came from. */
  sources: SankeyFlowNode[];
  /** Right column - where the money went. Must sum to the same total as `sources`. */
  allocations: SankeyFlowNode[];
  formatValue: (v: number) => string;
  height?: number;
  /** Color lookup per node id; falls back to colorForIndex. */
  colorFor?: (node: SankeyFlowNode, side: 'source' | 'allocation', index: number) => string;
}

/**
 * Two-stage Sankey/money-flow diagram: income sources on the left funnel
 * into a single "Total income" spine in the middle, which then fans back
 * out into expense categories (plus a trailing Savings/Deficit node) on
 * the right - the same money-flow widget MoneyMatter and Sure show on
 * their cash flow dashboard. Both columns are expected to sum to the same
 * total (the backend balances them), so every ribbon's thickness is
 * exactly proportional to its node's share of that total on both ends.
 */
export function SankeyChart({ sources, allocations, formatValue, height = 320, colorFor }: SankeyChartProps) {
  const total = sources.reduce((s, n) => s + n.value, 0);

  if (total <= 0 || sources.length === 0 || allocations.length === 0) {
    return <div className="flex items-center justify-center text-sm text-gray-400" style={{ height }}>No data</div>;
  }

  const width = 760;
  const nodeWidth = 10;
  const leftX = 0;
  const centerX = width / 2;
  const rightX = width - nodeWidth;
  const gap = 4; // vertical gap between stacked nodes, in px

  const defaultColor = (node: SankeyFlowNode, side: 'source' | 'allocation', i: number) => {
    if (side === 'allocation' && node.id === 'savings') return '#059669';
    if (node.id === 'deficit') return '#dc2626';
    return colorForIndex(i);
  };
  const getColor = colorFor || defaultColor;

  const layout = (nodes: SankeyFlowNode[]) => {
    const totalGap = gap * Math.max(nodes.length - 1, 0);
    const usableHeight = height - totalGap;
    let y = 0;
    return nodes.map((n) => {
      const h = Math.max((n.value / total) * usableHeight, 1);
      const node = { ...n, y, height: h };
      y += h + gap;
      return node;
    });
  };

  const leftNodes = layout(sources);
  const rightNodes = layout(allocations);

  // Ribbon endpoints on the center spine are placed by cumulative sum, in
  // the same order as each column - since both columns sum to the same
  // total, position i's cumulative range lines up exactly with that
  // node's share of the whole, on both the left-exit and right-entry side
  // of the spine.
  const centerRanges = (nodes: Array<SankeyFlowNode & { y: number; height: number }>) => {
    let y = 0;
    return nodes.map((n) => {
      const r = { start: y, end: y + n.height };
      y += n.height;
      return r;
    });
  };
  const leftCenterRanges = centerRanges(leftNodes);
  const rightCenterRanges = centerRanges(rightNodes);

  const ribbonPath = (x1: number, y1a: number, y1b: number, x2: number, y2a: number, y2b: number) => {
    const midX = (x1 + x2) / 2;
    return `M${x1},${y1a} C${midX},${y1a} ${midX},${y2a} ${x2},${y2a} L${x2},${y2b} C${midX},${y2b} ${midX},${y1b} ${x1},${y1b} Z`;
  };

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height, minWidth: 600 }}>
        {/* Left ribbons: source node -> center spine */}
        {leftNodes.map((n, i) => (
          <path
            key={`l-${n.id}`}
            d={ribbonPath(
              leftX + nodeWidth,
              n.y,
              n.y + n.height,
              centerX,
              leftCenterRanges[i].start,
              leftCenterRanges[i].end
            )}
            fill={getColor(n, 'source', i)}
            opacity={0.28}
          />
        ))}
        {/* Right ribbons: center spine -> allocation node */}
        {rightNodes.map((n, i) => (
          <path
            key={`r-${n.id}`}
            d={ribbonPath(
              centerX,
              rightCenterRanges[i].start,
              rightCenterRanges[i].end,
              rightX,
              n.y,
              n.y + n.height
            )}
            fill={getColor(n, 'allocation', i)}
            opacity={0.28}
          />
        ))}
        {/* Center spine */}
        <rect x={centerX - 1.5} y={0} width={3} height={height} fill="currentColor" className="text-gray-300 dark:text-gray-700" />
        {/* Left nodes */}
        {leftNodes.map((n, i) => (
          <rect key={n.id} x={leftX} y={n.y} width={nodeWidth} height={n.height} fill={getColor(n, 'source', i)} rx={2} />
        ))}
        {/* Right nodes */}
        {rightNodes.map((n, i) => (
          <rect key={n.id} x={rightX} y={n.y} width={nodeWidth} height={n.height} fill={getColor(n, 'allocation', i)} rx={2} />
        ))}
      </svg>
      <div className="flex justify-between mt-2 gap-6">
        <div className="flex-1 space-y-1 min-w-0">
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Income sources</p>
          {leftNodes.map((n, i) => (
            <div key={n.id} className="flex items-center justify-between text-xs gap-2 min-w-0">
              <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400 truncate min-w-0" title={n.label}>
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: getColor(n, 'source', i) }} />
                {n.label}
              </span>
              <span className="font-medium text-gray-900 dark:text-white tabular-nums flex-shrink-0">{formatValue(n.value)}</span>
            </div>
          ))}
        </div>
        <div className="flex-1 space-y-1 min-w-0">
          <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide mb-1.5">Where it went</p>
          {rightNodes.map((n, i) => (
            <div key={n.id} className="flex items-center justify-between text-xs gap-2 min-w-0">
              <span className="flex items-center gap-1.5 text-gray-600 dark:text-gray-400 truncate min-w-0" title={n.label}>
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: getColor(n, 'allocation', i) }} />
                {n.label}
              </span>
              <span className="font-medium text-gray-900 dark:text-white tabular-nums flex-shrink-0">{formatValue(n.value)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
