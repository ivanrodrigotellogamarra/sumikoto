import type { MasteryStats } from '../../core/srs';
import type { SrsProgressMap, WordMasteryStatus, WordSrsEntry } from '../../types/app';

export type FilterTab = 'all_learned' | 'mastered' | 'learning' | 'trouble';

export const STATUS_META: Record<
  Exclude<WordMasteryStatus, 'unknown'>,
  { label: string; color: string; cls: string }
> = {
  mastered: { label: 'Dominado', color: '#599924', cls: 'is-mastered' },
  learning: { label: 'Aprendiendo', color: '#bfa928', cls: 'is-learning' },
  trouble: { label: 'Difícil', color: '#cf7429', cls: 'is-trouble' },
};

export const PIE_CX = 110;
export const PIE_CY = 110;
export const PIE_R = 96;

export interface ProgressPieSegment {
  key: WordMasteryStatus;
  label: string;
  count: number;
  color: string;
  filterId: FilterTab | null;
  pctLabel: string;
  isFull: boolean;
  pathD: string;
  showLabel: boolean;
  labelX: number;
  labelY: number;
  labelSize: number;
}

export function computeProgressPieSegments(stats: MasteryStats): ProgressPieSegment[] {
  const total = Math.max(1, stats.totalPoolSize);
  const items: {
    key: WordMasteryStatus;
    label: string;
    count: number;
    color: string;
    filterId: FilterTab | null;
  }[] = [
    {
      key: 'mastered',
      label: 'Dominado',
      count: stats.mastered,
      color: '#66ab2b',
      filterId: 'mastered',
    },
    {
      key: 'learning',
      label: 'En proceso de aprendizaje',
      count: stats.learning,
      color: '#d9cf53',
      filterId: 'learning',
    },
    {
      key: 'trouble',
      label: 'Difícil',
      count: stats.trouble,
      color: '#cf7429',
      filterId: 'trouble',
    },
    {
      key: 'unknown',
      label: 'Desconocido',
      count: stats.unknown,
      color: '#777468',
      filterId: null,
    },
  ];

  // Clamping visual mínimo (4°) solo para porciones distintas de cero cuando hay 2+ porciones,
  // evitando agujas de 1px sin alterar los conteos ni porcentajes reales.
  const nonZeroCount = items.filter((it) => it.count > 0).length;
  const rawDegs = items.map((it) => (it.count / total) * 360);
  const visualDegs = [...rawDegs];
  if (nonZeroCount >= 2) {
    const MIN_DEG = 4;
    let borrowed = 0;
    let maxIdx = 0;
    for (let i = 0; i < visualDegs.length; i += 1) {
      if (visualDegs[i] > visualDegs[maxIdx]) maxIdx = i;
      if (items[i].count > 0 && visualDegs[i] < MIN_DEG) {
        borrowed += MIN_DEG - visualDegs[i];
        visualDegs[i] = MIN_DEG;
      }
    }
    if (borrowed > 0 && visualDegs[maxIdx] > borrowed + MIN_DEG) {
      visualDegs[maxIdx] -= borrowed;
    }
  }

  let startAngle = -Math.PI / 2;
  return items.map((it, idx) => {
    const frac = it.count / total;
    const drawDeg = visualDegs[idx];
    const sweepRad = (drawDeg * Math.PI) / 180;
    const endAngle = startAngle + sweepRad;
    const midAngle = startAngle + sweepRad / 2;
    const isFull = nonZeroCount === 1 && it.count > 0;

    const x1 = PIE_CX + PIE_R * Math.cos(startAngle);
    const y1 = PIE_CY + PIE_R * Math.sin(startAngle);
    const x2 = PIE_CX + PIE_R * Math.cos(endAngle);
    const y2 = PIE_CY + PIE_R * Math.sin(endAngle);
    const largeArc = drawDeg > 180 ? 1 : 0;
    const pathD = `M ${PIE_CX} ${PIE_CY} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${PIE_R} ${PIE_R} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

    const showLabel = it.count > 0 && (isFull || drawDeg >= 14);
    const rLabel = isFull ? 0 : drawDeg < 28 ? PIE_R * 0.69 : PIE_R * 0.58;
    const labelX = isFull ? PIE_CX : PIE_CX + rLabel * Math.cos(midAngle);
    const labelY = isFull ? PIE_CY : PIE_CY + rLabel * Math.sin(midAngle);
    const labelSize = isFull ? 22 : drawDeg < 24 ? 14 : drawDeg < 40 ? 17 : 20;

    const pctExact = frac * 100;
    const pctLabel =
      it.count === 0
        ? '0%'
        : it.count === stats.totalPoolSize
          ? '100%'
          : pctExact < 1
            ? '<1%'
            : pctExact > 99
              ? '99%'
              : `${Math.round(pctExact)}%`;

    startAngle = endAngle;
    return {
      ...it,
      pctLabel,
      isFull,
      pathD,
      showLabel,
      labelX,
      labelY,
      labelSize,
    };
  });
}

export function filterAndSortSrsEntries(
  activeSrsMap: SrsProgressMap,
  filter: FilterTab,
): WordSrsEntry[] {
  const list = Object.values(activeSrsMap).filter((entry) => {
    if (filter === 'all_learned') return true;
    return entry.status === filter;
  });
  const priority: Record<Exclude<WordMasteryStatus, 'unknown'>, number> = {
    trouble: 0,
    learning: 1,
    mastered: 2,
  };
  list.sort((a, b) => {
    if (priority[a.status] !== priority[b.status]) {
      return priority[a.status] - priority[b.status];
    }
    return (a.dueAtStep ?? 0) - (b.dueAtStep ?? 0);
  });
  return list;
}
