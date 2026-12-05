import type {
  Battle,
  CampaignModel,
  CampaignStore,
  Gap,
  Goal,
  Handoff,
  Task,
} from './types';
import {
  blankGoal,
  FINANCE_SAMPLE_TITLE,
  HANDOFF_STATUS,
  HEALTH_SAMPLE_TITLE,
  OLD_SAMPLE_TITLE,
  STORE_VERSION,
  VERSION,
} from './types';
import { clone, makeId } from './utils';
import { ensureRelease } from './release';
import { ensureKnowledge } from './context';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasStringFields(value: unknown, fields: string[]): boolean {
  if (!isRecord(value)) return false;
  return fields.every((field) => typeof value[field] === 'string');
}

function isPeopleList(value: unknown): boolean {
  return Array.isArray(value) && value.every((person) => hasStringFields(person, ['name', 'note']));
}

export function isGoal(goal: unknown): goal is Goal {
  return hasStringFields(goal, ['id', 'title', 'baseline', 'target', 'unit', 'deadline', 'method']);
}

export function isTask(task: unknown): task is Task {
  if (!hasStringFields(task, ['id', 'title', 'pm', 'due', 'deliverable', 'acceptance'])) return false;
  const t = task as Record<string, unknown>;
  if (!isPeopleList(t.stakeholders) || !isPeopleList(t.collaborators) || !isPeopleList(t.support)) {
    return false;
  }
  return Array.isArray(t.subtasks) && t.subtasks.every(isTask);
}

export function isHandoff(handoff: unknown): handoff is Handoff {
  if (!hasStringFields(handoff, ['id', 'team', 'owner', 'scope', 'status', 'objective', 'reason'])) {
    return false;
  }
  const h = handoff as Record<string, unknown>;
  if (!Object.prototype.hasOwnProperty.call(HANDOFF_STATUS, String(h.status))) return false;
  if (!Array.isArray(h.goals) || !h.goals.every(isGoal)) return false;
  const goalIds = (h.goals as Goal[]).map((g) => g.id);
  return Array.isArray(h.battles) && h.battles.every((b) => isBattle(b, goalIds));
}

export function isBattle(battle: unknown, lowerGoalIds: string[] | null): battle is Battle {
  if (!hasStringFields(battle, ['id', 'title', 'description', 'goalId', 'owner', 'measure', 'threshold'])) {
    return false;
  }
  const b = battle as Record<string, unknown>;
  if (lowerGoalIds && b.goalId && !lowerGoalIds.includes(String(b.goalId))) return false;
  if (!Array.isArray(b.tasks) || !Array.isArray(b.handoffs)) return false;
  if (
    b.gaps !== undefined &&
    !(
      Array.isArray(b.gaps) &&
      b.gaps.every((gap) => hasStringFields(gap, ['id', 'type', 'text', 'owner', 'agreed', 'taskId']))
    )
  ) {
    return false;
  }
  if (!b.tasks.every(isTask)) return false;
  return b.handoffs.every(isHandoff);
}

export function isModel(value: unknown): value is CampaignModel {
  if (!isRecord(value)) return false;
  if (!hasStringFields(value.campaign, ['title', 'purpose', 'source', 'owner', 'deadline', 'scope'])) {
    return false;
  }
  if (!Array.isArray(value.goals) || !Array.isArray(value.battles)) return false;
  if (!value.goals.every(isGoal)) return false;
  return value.battles.every((battle) => isBattle(battle, null));
}

function ensureString(record: Record<string, unknown>, key: string) {
  if (typeof record[key] !== 'string') record[key] = '';
}

function normalizeGap(gap: unknown): Gap {
  if (isRecord(gap)) {
    ['id', 'type', 'text', 'owner', 'agreed', 'taskId'].forEach((key) => ensureString(gap, key));
  }
  return gap as Gap;
}

function normalizeTask(task: unknown): Task {
  if (isRecord(task)) {
    ensureString(task, 'acceptor');
    if (!Array.isArray(task.subtasks)) task.subtasks = [];
    else (task.subtasks as unknown[]).forEach(normalizeTask);
  }
  return task as Task;
}

function normalizeHandoff(handoff: unknown): Handoff {
  if (isRecord(handoff)) {
    if (!Array.isArray(handoff.goals)) {
      const legacyGoal = typeof handoff.goal === 'string' && handoff.goal ? [blankGoal(`${handoff.id}-g1`, handoff.goal)] : [];
      handoff.goals = legacyGoal;
      if (Array.isArray(handoff.battles)) {
        handoff.battles.forEach((battle) => {
          if (isRecord(battle) && battle.goalId === handoff.id) {
            battle.goalId = legacyGoal[0]?.id || '';
          }
        });
      }
    }
    (handoff.goals as unknown[]).forEach((goal) => {
      if (isRecord(goal)) {
        ['id', 'title', 'baseline', 'target', 'unit', 'deadline', 'method', 'dataOwner'].forEach((key) =>
          ensureString(goal, key),
        );
      }
    });
    ensureString(handoff, 'goal');
    if (!Array.isArray(handoff.battles)) handoff.battles = [];
    else (handoff.battles as unknown[]).forEach(normalizeBattle);
  }
  return handoff as Handoff;
}

function normalizeBattle(battle: unknown): Battle {
  if (isRecord(battle)) {
    ensureString(battle, 'process');
    ensureString(battle, 'guarantee');
    if (!Array.isArray(battle.gaps)) battle.gaps = [];
    (battle.gaps as unknown[]).forEach(normalizeGap);
    if (Array.isArray(battle.tasks)) (battle.tasks as unknown[]).forEach(normalizeTask);
    if (Array.isArray(battle.handoffs)) (battle.handoffs as unknown[]).forEach(normalizeHandoff);
  }
  return battle as Battle;
}

export function normalizeStoredModel(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const normalized = clone(value);
  if (typeof normalized.id !== 'string' || !normalized.id) {
    normalized.id = makeId('campaign');
  }
  if (isRecord(normalized.campaign)) {
    const c = normalized.campaign;
    if (typeof c.exclude !== 'string') {
      c.exclude = '';
      const cut = typeof c.scope === 'string' ? c.scope.indexOf('；不') : -1;
      if (cut >= 0) {
        c.exclude = (c.scope as string).slice(cut + 1);
        c.scope = (c.scope as string).slice(0, cut);
      }
    }
    ensureString(c, 'success');
  }
  if (Array.isArray(normalized.goals)) {
    normalized.goals.forEach((goal) => {
      if (isRecord(goal)) ensureString(goal, 'dataOwner');
    });
  }
  if (Array.isArray(normalized.battles)) {
    normalized.battles = normalized.battles.map(normalizeBattle);
  }
  return normalized;
}

export function blankCampaign(title = ''): CampaignModel {
  const model: CampaignModel = {
    id: makeId('campaign'),
    campaign: { title, purpose: '', source: '', owner: '', deadline: '', scope: '', exclude: '', success: '' },
    goals: [],
    battles: [],
  };
  ensureRelease(model);
  ensureKnowledge(model);
  return model;
}

export function readStoredModel(value: unknown): CampaignModel | null {
  if (!isRecord(value)) return null;
  if (value.version !== VERSION) return null;
  const data = normalizeStoredModel(value.data);
  if (isModel(data)) {
    ensureRelease(data);
    ensureKnowledge(data);
    return data;
  }
  const flat = clone(value);
  delete flat.version;
  const normalizedFlat = normalizeStoredModel(flat);
  if (isModel(normalizedFlat)) {
    ensureRelease(normalizedFlat);
    ensureKnowledge(normalizedFlat);
    return normalizedFlat;
  }
  return null;
}

export interface SampleProviders {
  seedStore: () => CampaignStore;
  travelSeed: () => CampaignModel;
  financeSeed: () => CampaignModel;
  healthSeed: () => CampaignModel;
}

export function readStore(value: unknown, samples: SampleProviders): CampaignStore | null {
  if (!isRecord(value)) return null;
  if (value.version === STORE_VERSION && Array.isArray(value.campaigns)) {
    const campaigns = value.campaigns
      .map((item) => readStoredModel({ version: VERSION, data: item }))
      .filter((item): item is CampaignModel => Boolean(item));
    if (!campaigns.length) return null;
    if (value.samples !== 3) {
      const titles = campaigns.map((item) => item.campaign.title);
      if (titles.includes(HEALTH_SAMPLE_TITLE) && !titles.includes(FINANCE_SAMPLE_TITLE)) {
        campaigns.push(samples.financeSeed());
      }
    }
    const sampleModels = [samples.healthSeed(), samples.travelSeed(), samples.financeSeed()];
    campaigns.forEach((item) => {
      const match = sampleModels.find((s) => s.campaign.title === item.campaign.title);
      if (!match) return;
      if (item.campaign.source === '2027 年家庭年度目标会') item.campaign.source = match.campaign.source;
      if (!item.campaign.success) {
        item.campaign.scope = match.campaign.scope;
        item.campaign.exclude = match.campaign.exclude;
        item.campaign.success = match.campaign.success;
      }
    });
    const active = Number(value.active);
    return {
      campaigns,
      active: active >= 0 && active < campaigns.length ? active : 0,
    };
  }

  const single = readStoredModel(value);
  if (!single) return null;
  if (single.campaign.title === OLD_SAMPLE_TITLE) return samples.seedStore();
  if (single.campaign.title === HEALTH_SAMPLE_TITLE) {
    return { campaigns: [single, samples.travelSeed(), samples.financeSeed()], active: 0 };
  }
  return { campaigns: [single], active: 0 };
}

export function serializeStorePayload(store: CampaignStore): string {
  return JSON.stringify(
    {
      version: STORE_VERSION,
      samples: 3,
      exportedAt: new Date().toISOString(),
      active: store.active,
      campaigns: store.campaigns,
    },
    null,
    2,
  );
}

export function serializeSingleCampaignPayload(campaign: CampaignModel): string {
  return JSON.stringify(
    {
      version: VERSION,
      exportedAt: new Date().toISOString(),
      data: campaign,
    },
    null,
    2,
  );
}

export type ParsedBackup =
  | { kind: 'store'; store: CampaignStore }
  | { kind: 'single'; campaign: CampaignModel };

export function parseBackupPayload(raw: unknown, samples: SampleProviders): ParsedBackup | null {
  if (!isRecord(raw)) return null;
  if (raw.version === STORE_VERSION && Array.isArray(raw.campaigns)) {
    const store = readStore(raw, samples);
    return store ? { kind: 'store', store: clone(store) } : null;
  }
  const single = readStoredModel(raw);
  if (single) return { kind: 'single', campaign: clone(single) };
  return null;
}
