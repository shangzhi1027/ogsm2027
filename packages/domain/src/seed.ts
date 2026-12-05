import seedData from './seedData.json';
import type { AcceptanceRecord, AcceptanceVerdict, CampaignModel, CampaignStore, ExecutionState, KnowledgeState } from './types';
import { FINANCE_SAMPLE_TITLE, HEALTH_SAMPLE_TITLE } from './types';
import { clone } from './utils';
import { blankCampaign, normalizeStoredModel, parseBackupPayload, readStore } from './storage';
import { ensureRelease, snapshotOf } from './release';
import { ensureKnowledge } from './context';

// 样例的验收记录：谁、什么身份、哪天、第几轮
const acc = (round: number, verdict: AcceptanceVerdict, opinion: string, by: string, byRole: string, at: string): AcceptanceRecord => ({
  id: `acc-${at}-${round}`, kind: 'accept', round, verdict, opinion, by, byRole, at,
});

export function sampleExecution(model: CampaignModel): ExecutionState {
  model.release = {
    status: 'final',
    version: 1,
    date: '2026-12-20',
    history: [{ version: 1, date: '2026-12-20', note: '解码会后定稿', changes: [] }],
    snapshot: snapshotOf(model),
  };
  model.execution = {
    reviewDate: '2027-04-15',
    goals: {
      'goal-1': { actual: '75.5', date: '2027-04-14', note: '' },
      'goal-2': { actual: '62', date: '2027-04-14', note: '达成目标有一定的难度，需要下调最初的目标。' },
      'handoff-1-g1': { actual: '5', date: '2027-04-13', note: '' },
      'handoff-2-g1': { actual: '6', date: '2027-04-10', note: '' },
    },
    measures: {
      'battle-1': { actual: '2 次/周', processActual: '86%', judge: 'watch', date: '2027-04-12', note: '近 4 周平均，离 ≤1 次还差一点' },
      'battle-2': { actual: '3 天/周', judge: 'miss', date: '2027-04-12', note: '睡前不看屏幕没坚持下来' },
      'battle-3': { actual: '3 天/周', processActual: '3.1 小时/周', judge: 'watch', date: '2027-04-12', note: '' },
      'battle-4': { actual: '6200 步', judge: 'miss', date: '2027-04-12', note: '骑车通勤还没开始' },
      'battle-h1-1': { actual: '92%', judge: 'met', date: '2027-04-12', note: '' },
      'battle-h2-1': { actual: '85%', judge: 'met', date: '2027-04-10', note: '' },
    },
    tasks: {
      'task-1': { status: 'passed', doneDate: '2027-01-20', result: '两套食谱的营养比例符合建议，营养师书面确认', evidence: '食谱与采购清单 v2', acceptances: [acc(1, 'passed', '两套食谱的营养比例符合建议，营养师书面确认', '李敏（营养师）', '指定验收人', '2027-01-21')] },
      'task-1-1': { status: 'passed', doneDate: '2027-01-09', result: '报告含体脂率、肌肉量和基础代谢', evidence: '社区医院体成分检测报告', acceptances: [acc(1, 'passed', '报告含体脂率、肌肉量和基础代谢', '李敏（营养师）', '指定验收人', '2027-01-10')] },
      'task-1-2': { status: 'passed', doneDate: '2027-01-18', result: '20 道菜都标了克数和热量', evidence: '热量表（家庭共享文档）', acceptances: [acc(1, 'passed', '20 道菜都标了克数和热量', '陈然（本人）', '指定验收人', '2027-01-19')] },
      'task-1-2-1': { status: 'passed', doneDate: '2027-01-06', result: '去皮称重正常，误差 1 克', evidence: '', acceptances: [acc(1, 'passed', '去皮称重正常，误差 1 克', '陈然（本人）', '指定验收人', '2027-01-06')] },
      'task-2': { status: 'doing', doneDate: '', result: '', evidence: '已打卡 6 周；第 3 周夜宵 3 次，按规则重新计满 8 周' },
      'task-h1-1': { status: 'passed', doneDate: '2027-01-28', result: '模板已连续用了 10 周', evidence: '', acceptances: [acc(1, 'passed', '模板已连续用了 10 周', '陈然（本人）', '指定验收人', '2027-04-08')] },
      'task-3': { status: 'failed', doneDate: '2027-02-28', result: '坚持 4 周后中断，睡前仍常看手机，要换一种做法', evidence: '屏幕使用时间截图', acceptances: [acc(1, 'failed', '坚持 4 周后中断，睡前仍常看手机，要换一种做法', '林静（家人）', '指定验收人', '2027-03-02')] },
      'task-4': { status: 'passed', doneDate: '2027-02-20', result: '新手课 6 节全部完成', evidence: '跑团结业记录', acceptances: [acc(1, 'failed', '结业记录缺第 3、4 节课的签到，补齐后再提交', '王磊（跑团教练）', '指定验收人', '2027-02-14'), acc(2, 'passed', '新手课 6 节全部完成', '王磊（跑团教练）', '指定验收人', '2027-02-21')] },
      'task-5': { status: 'doing', doneDate: '', result: '', evidence: '3 月出勤 7/8 次' },
      'task-6': { status: 'passed', doneDate: '2027-01-25', result: '膝关节无器质问题，可正常跑步', evidence: '康复科评估单', acceptances: [acc(1, 'passed', '膝关节无器质问题，可正常跑步', '张医生（社区医院康复科）', '指定验收人', '2027-01-26')] },
      'task-h2-1': { status: 'delivered', doneDate: '2027-03-14', result: '', evidence: '12 周训练表（跑团群文件）' },
      'task-7': { status: 'todo', doneDate: '', result: '', evidence: '' },
      'task-8': { status: 'doing', doneDate: '', result: '', evidence: '3 月走了 13 天' },
    },
  };
  return model.execution;
}

export function sampleKnowledge(): KnowledgeState {
  // 样例：健康战役从立项到一季度复盘的材料，覆盖五个阶段。
  return {
    records: [],
    docs: [
      { id: 'kd-1', type: 'proposal', kind: 'o', target: '', date: '2026-11-20', title: '年度健康战役立项说明', url: '', by: '陈然（本人）', stage: 'initiate', note: '体检三项指标偏高，决定把健康作为 2027 年关键战役，本人任主帅' },
      { id: 'kd-2', type: 'other', kind: 'o', target: '', date: '2026-11-28', title: '体检报告与医生建议', url: '', by: '陈然（本人）', stage: 'initiate', note: '医生建议一年内把体重降到 72kg 左右，不建议节食和高强度训练' },
      { id: 'kd-3', type: 'decode', kind: 'o', target: '', date: '2026-12-10', title: 'OGSM-T 拆解初稿', url: '', by: '陈然（本人）', stage: 'decode', note: '定了两个 G：体重 78→72kg、运动累计 180 小时；初拟 4 条策略' },
      { id: 'kd-4', type: 'decode', kind: 'battle', target: 'battle-1', date: '2026-12-12', title: '饮食策略备选方案对比', url: '', by: '陈然（本人）', stage: 'decode', note: '对比晚餐减半、定量餐盘、轻断食三种做法，倾向定量餐盘' },
      { id: 'kd-5', type: 'minutes', kind: 'o', target: '', date: '2026-12-18', title: '年度健康战役解码会纪要', url: '', by: '陈然（本人）', stage: 'consensus', note: '家人和跑团教练到场；家庭厨房承接 S1 的备餐，社区跑团承接 S3 的训练' },
      { id: 'kd-6', type: 'consensus', kind: 'battle', target: 'battle-1', date: '2027-01-05', title: '放弃「晚餐减半」的决定', url: '', by: '陈然（本人）', stage: 'consensus', note: '试了一周夜里饿到加餐，改用定量餐盘，S1 写法不变' },
      { id: 'kd-7', type: 'plan', kind: 'task', target: 'task-1', date: '2027-01-20', title: '两套一周定量食谱与采购清单 v2', url: '', by: '陈然（本人）', stage: 'execute', note: '营养师书面确认营养比例' },
      { id: 'kd-8', type: 'chat', kind: 'task', target: 'task-h1-1', date: '2027-01-28', title: '家庭采购群：周六采购清单模板', url: '', by: '林静（家人）', stage: 'execute', note: '集中采购从周日改到周六，避开周日加班' },
      { id: 'kd-9', type: 'weekly', kind: 'task', target: 'task-2', date: '2027-02-10', title: '第 6 周饮食打卡周报', url: '', by: '陈然（本人）', stage: 'execute', note: '第 3 周夜宵 3 次，按规则重新计满 8 周，打卡顺延到 4 月底' },
      { id: 'kd-10', type: 'minutes', kind: 'task', target: 'task-4', date: '2027-02-20', title: '跑团新手课结业记录', url: '', by: '王磊（跑团教练）', stage: 'execute', note: '6 节新手课全部完成，分到 B 组' },
      { id: 'kd-11', type: 'weekly', kind: 'task', target: 'task-3', date: '2027-03-02', title: '第 9 周作息周报', url: '', by: '陈然（本人）', stage: 'execute', note: '「睡前不看屏幕」坚持 4 周后中断，改为手机放客厅充电' },
      { id: 'kd-12', type: 'plan', kind: 'task', target: 'task-h2-1', date: '2027-03-14', title: '12 周新手训练表', url: '', by: '王磊（跑团教练）', stage: 'execute', note: '按体能分三组，每周跑量增幅不超过 10%' },
      { id: 'kd-13', type: 'monthly', kind: 'battle', target: 'battle-1', date: '2027-03-31', title: '3 月饮食月报', url: '', by: '陈然（本人）', stage: 'execute', note: '夜宵降到每周 2 次；出差周没法按食谱吃，请家庭厨房出发前备便携餐' },
      { id: 'kd-14', type: 'weekly', kind: 'task', target: 'task-2', date: '2027-04-07', title: '第 14 周饮食打卡周报', url: '', by: '陈然（本人）', stage: 'execute', note: '连续 4 周夜宵不超过 1 次' },
      { id: 'kd-15', type: 'report', kind: 'o', target: '', date: '2027-04-15', title: '一季度战役进展汇报', url: '', by: '陈然（本人）', stage: 'review', note: 'G1 完成 42%，G2 完成 16%；公司淋浴间未开放，骑车通勤推迟，建议调整 S4' },
      { id: 'kd-16', type: 'review', kind: 'battle', target: 'battle-2', date: '2027-04-18', title: 'S2 作息策略复盘', url: '', by: '陈然（本人）', stage: 'review', note: '靠意志力的做法撑不过 4 周，下一步改为环境约束' },
    ],
  };
}

// 旧版样例（7 份资料、没有阶段和要点）原样未改时，升级成新版样例；用户动过就不碰。
const LEGACY_SAMPLE_DOCS = ['kd-1', 'kd-2', 'kd-3', 'kd-4', 'kd-5', 'kd-6', 'kd-7'];
function isLegacySampleKnowledge(knowledge: KnowledgeState | undefined): boolean {
  if (!knowledge || !Array.isArray(knowledge.docs) || knowledge.docs.length !== LEGACY_SAMPLE_DOCS.length) return false;
  return knowledge.docs.every((doc) => LEGACY_SAMPLE_DOCS.includes(doc.id) && !doc.stage && !doc.note);
}

export function healthSeed(): CampaignModel {
  const model = normalizeStoredModel(clone(seedData.health)) as CampaignModel;
  model.id = 'campaign-health';
  sampleExecution(model);
  model.knowledge = sampleKnowledge();
  return model;
}

export function travelSeed(): CampaignModel {
  const model = normalizeStoredModel(clone(seedData.travel)) as CampaignModel;
  model.id = 'campaign-travel';
  ensureRelease(model);
  ensureKnowledge(model);
  return model;
}

export function financeSeed(): CampaignModel {
  const model = blankCampaign(FINANCE_SAMPLE_TITLE);
  model.id = 'campaign-finance';
  model.campaign.purpose = '理清家庭收支和资产结构，让每一笔钱都有去处，抗风险能力和长期储备一起提升';
  model.campaign.source = '2027·集团关键战役';
  model.campaign.owner = '陈然（本人）';
  model.campaign.deadline = '2027-12-31';
  model.campaign.scope = '覆盖日常收支、应急储备、保险保障和长期储蓄四块';
  model.campaign.exclude = '不碰高风险投机，不为追求收益牺牲家里的流动性';
  model.campaign.success = '每月都有稳定结余，应急金够 6 个月开销，保险缺口补齐，长期储蓄按计划自动转入';
  return model;
}

export function seedStore(): CampaignStore {
  return {
    campaigns: [healthSeed(), travelSeed(), financeSeed()],
    active: 0,
  };
}

export const defaultSampleProviders = {
  seedStore,
  healthSeed,
  travelSeed,
  financeSeed,
};

export function hydrateCampaignDefaults(store: CampaignStore): CampaignStore {
  store.campaigns.forEach((model) => {
    const hadRelease = Boolean(model.release);
    const hadKnowledge = Boolean(model.knowledge);
    ensureRelease(model);
    ensureKnowledge(model);
    if (!hadRelease && model.campaign.title === HEALTH_SAMPLE_TITLE) {
      sampleExecution(model);
    }
    if (model.campaign.title === HEALTH_SAMPLE_TITLE && (!hadKnowledge || isLegacySampleKnowledge(model.knowledge))) {
      model.knowledge = sampleKnowledge();
    }
  });
  return store;
}

export function readDefaultStore(raw: unknown): CampaignStore | null {
  const store = readStore(raw, defaultSampleProviders);
  return store ? hydrateCampaignDefaults(store) : null;
}

export function parseDefaultBackup(raw: unknown) {
  const parsed = parseBackupPayload(raw, defaultSampleProviders);
  if (parsed?.kind === 'store') {
    hydrateCampaignDefaults(parsed.store);
  }
  return parsed;
}
