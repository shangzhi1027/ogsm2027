import type { Battle, Goal } from './types';

let idSequence = 0;

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function makeId(prefix = 'id'): string {
  idSequence += 1;
  const label = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${label}-${Date.now().toString(36)}-${idSequence.toString(36)}`;
}

export function formatDate(value?: string): string {
  return value ? value.replace(/-/g, '.') : '待定';
}

export function isoToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function draftDate(): string {
  const d = new Date();
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

export function dayDiff(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

export function shortName(name?: string): string {
  return String(name || '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .trim();
}

export function num(value: unknown): number {
  const match = String(value ?? '')
    .replace(/,/g, '')
    .match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : Number.NaN;
}

export function unitText(value?: string, unit?: string): string {
  if (!value) return '';
  return `${value}${unit && !String(value).includes(unit) ? ` ${unit}` : ''}`;
}

export function goalComparison(goal: Goal): string {
  const unit = goal.unit || '';
  const hasBase = Boolean(goal.baseline);
  const hasTarget = Boolean(goal.target);
  if (hasBase && hasTarget) {
    return `${goal.baseline} → ${goal.target}${unit ? ` ${unit}` : ''}`;
  }
  if (hasTarget) return unitText(goal.target, unit);
  if (hasBase) return `基线 ${unitText(goal.baseline, unit)}`;
  return '待补数值';
}

export function measureValue(battle: Pick<Battle, 'measure' | 'threshold'>): string {
  return [battle.measure, battle.threshold].filter(Boolean).join(' · ');
}

export function levelName(layer: number): string {
  if (layer <= 1) return '本级';
  if (layer === 2) return '下级';
  return `下 ${layer - 1} 级`;
}
