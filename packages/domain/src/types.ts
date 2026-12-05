export type HandoffStatus =
  | 'draft'
  | 'pending'
  | 'drafting'
  | 'submitted'
  | 'confirmed'
  | 'returned';

export type TaskExecStatus = 'todo' | 'doing' | 'delivered' | 'passed' | 'failed';
export type MeasureJudge = '' | 'met' | 'miss' | 'watch';
export type ReleaseStatus = 'draft' | 'final' | 'revising';
export type ContextRecordType = 'tradeoff' | 'change' | 'blocker' | 'accept';
export type ContextManualType = 'tradeoff' | 'change' | 'blocker';
export type ContextDocType =
  | 'proposal'
  | 'decode'
  | 'minutes'
  | 'consensus'
  | 'weekly'
  | 'monthly'
  | 'plan'
  | 'report'
  | 'review'
  | 'chat'
  | 'other';
// 战役知识库按过程分五个阶段：立项 → 目标拆解 → 共识会 → 执行过程 → 汇报与复盘。
export type ContextStage = 'initiate' | 'decode' | 'consensus' | 'execute' | 'review';
export type GapType = '前提与依赖' | '能力与人' | '资源与取舍' | '权责与节奏';
export type AppMode = 'decode' | 'exec' | 'context' | 'my' | 'dashboard';
export type DecodeTab = 'map' | 'work' | 'overview' | 'people' | 'draft' | 'house';
export type FocusKind = 'o' | 'goal' | 'battle';
export type EntityKind = 'campaign' | 'goal' | 'battle' | 'task' | 'handoff' | 'gap';
export type RoleKey = 'stakeholders' | 'collaborators' | 'support';

export interface PersonEntry {
  name: string;
  note: string;
}

export interface CampaignInfo {
  title: string;
  purpose: string;
  source: string;
  owner: string;
  deadline: string;
  scope: string;
  exclude: string;
  success: string;
}

export interface Goal {
  id: string;
  title: string;
  baseline: string;
  target: string;
  unit: string;
  deadline: string;
  method: string;
  dataOwner: string;
}

export interface Gap {
  id: string;
  type: string;
  text: string;
  owner: string;
  agreed: string;
  taskId: string;
}

export interface Task {
  id: string;
  title: string;
  pm: string;
  due: string;
  deliverable: string;
  acceptance: string;
  acceptor: string;
  stakeholders: PersonEntry[];
  collaborators: PersonEntry[];
  support: PersonEntry[];
  subtasks: Task[];
}

export interface Handoff {
  id: string;
  team: string;
  owner: string;
  scope: string;
  status: HandoffStatus;
  objective: string;
  goal: string;
  reason: string;
  goals: Goal[];
  battles: Battle[];
}

export interface Battle {
  id: string;
  title: string;
  description: string;
  goalId: string;
  owner: string;
  measure: string;
  threshold: string;
  process: string;
  guarantee: string;
  gaps: Gap[];
  tasks: Task[];
  handoffs: Handoff[];
}

export interface CampaignSnapshot {
  campaign: CampaignInfo;
  goals: Goal[];
  battles: Battle[];
}

export interface ReleaseHistoryEntry {
  version: number;
  date: string;
  note: string;
  changes: string[];
  ids?: string[];
}

export interface ReleaseState {
  status: ReleaseStatus;
  version: number;
  date: string;
  history: ReleaseHistoryEntry[];
  snapshot: CampaignSnapshot | null;
}

export interface GoalExecutionRecord {
  actual?: string;
  date?: string;
  note?: string;
  raise?: string;
}

export interface MeasureExecutionRecord {
  actual?: string;
  processActual?: string;
  judge?: MeasureJudge;
  date?: string;
  note?: string;
  raise?: string;
}

/** 验收结论：通过、有条件通过（算通过，条件写在意见里）、不通过 */
export type AcceptanceVerdict = 'passed' | 'conditional' | 'failed';

/**
 * 一次验收或复核。只追加、不修改：
 * - accept：有权的人给出结论，轮次 = 第几次验收（负责人重新提交交付后，下一次验收轮次 +1）
 * - review：主帅或战略 BP 对最近一次结论复核改判，必须写原因，记下改判前的结论
 */
export interface AcceptanceRecord {
  id: string;
  kind: 'accept' | 'review';
  round: number;
  verdict: AcceptanceVerdict;
  opinion: string;
  by: string;
  /** 给结论时的身份：指定验收人 / 上一层负责人 / 主帅 / 战略 BP */
  byRole: string;
  at: string;
  prev?: AcceptanceVerdict;
}

export interface TaskExecutionRecord {
  status?: TaskExecStatus;
  doneDate?: string;
  /** 最近一次验收或复核的意见（兼容执行反馈等读取处） */
  result?: string;
  evidence?: string;
  raise?: string;
  /** 验收与复核记录，按时间追加 */
  acceptances?: AcceptanceRecord[];
}

export interface ExecutionState {
  reviewDate: string;
  goals: Record<string, GoalExecutionRecord>;
  measures: Record<string, MeasureExecutionRecord>;
  tasks: Record<string, TaskExecutionRecord>;
}

export interface ContextRecord {
  id: string;
  type: ContextManualType;
  kind: 'o' | 'battle' | 'task';
  target: string;
  date: string;
  text: string;
  by: string;
  impact: string;
  status: '' | 'open' | 'closed';
}

export interface ContextDoc {
  id: string;
  type: ContextDocType;
  kind: 'o' | 'battle' | 'task';
  target: string;
  date: string;
  title: string;
  url: string;
  by: string;
  /** 所属阶段；旧数据没有时按类型推断 */
  stage?: ContextStage;
  /** 要点：这份材料里定了什么、改了什么（选填） */
  note?: string;
}

export interface KnowledgeState {
  /** 旧版「关键判断时间线」的手动记录，页面已不再展示，只为兼容旧数据保留 */
  records: ContextRecord[];
  docs: ContextDoc[];
}

export interface FeedbackNoteEntry {
  note?: string;
}

export interface FeedbackSeenEntry {
  v: number;
  flag: boolean;
  src: string;
}

export interface CampaignModel extends CampaignSnapshot {
  id?: string;
  /** Cross-session list metadata. Legacy payloads omit this and are unpinned. */
  pinned?: boolean;
  revisionNo?: number;
  updatedAt?: string;
  updatedBy?: string;
  release?: ReleaseState;
  execution?: ExecutionState;
  knowledge?: KnowledgeState;
  feedback?: Record<string, FeedbackNoteEntry>;
  feedbackSeen?: Record<string, FeedbackSeenEntry>;
}

export interface CampaignOrderEntry {
  id: string;
  pinned: boolean;
}

export type CampaignOrderAction =
  | {
      action: 'move';
      campaignId: string;
      targetId: string;
      position: 'before' | 'after';
    }
  | {
      action: 'pin';
      campaignId: string;
      pinned: boolean;
    };

export type UserRole = 'admin' | 'bp' | 'owner' | 'member';

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: '管理员 / 主帅',
  bp: '战略 BP',
  owner: '策略负责人',
  member: '执行成员',
};

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  department: string;
}

export interface DeletedCampaignSummary {
  id: string;
  title: string;
  ownerName: string;
  releaseStatus: ReleaseStatus;
  releaseVersion: number;
  updatedBy: string;
  deletedAt: string;
}

export interface RealtimeEvent {
  type:
    | 'campaign_updated'
    | 'campaign_created'
    | 'campaign_deleted'
    | 'campaign_restored'
    | 'campaigns_imported'
    | 'campaigns_reordered'
    | 'user_role_updated';
  campaignId?: string;
  order?: CampaignOrderEntry[];
  revisionNo?: number;
  actorId: string;
  actorName: string;
  summary: string;
  timestamp: string;
}

export interface AuditLogEntry {
  id: string;
  campaignId: string | null;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  summary: string;
  revisionNo: number | null;
  createdAt: string;
}

export interface CampaignStore {
  campaigns: CampaignModel[];
  active: number;
}

export interface FocusTarget {
  kind: FocusKind;
  id: string;
}

export const VERSION = 2;
export const STORE_VERSION = 3;
export const STORAGE_KEY = 'ogsm-v2';

export const HEALTH_SAMPLE_TITLE = '保持健康身体一整年';
export const FINANCE_SAMPLE_TITLE = '家庭财务提质优化';
export const OLD_SAMPLE_TITLE = '把交通高频流量变成住宿收入';

export const VAGUE_TASK = /^(推进|跟进|配合)/;

export const HANDOFF_STATUS: Record<HandoffStatus, string> = {
  draft: '草稿',
  pending: '待承接',
  drafting: '下级编制中',
  submitted: '待上级确认',
  confirmed: '已确认',
  returned: '已退回',
};

export const HANDOFF_NEXT: Partial<Record<HandoffStatus, [string, HandoffStatus]>> = {
  draft: ['发出承接', 'pending'],
  pending: ['记录下级接单', 'drafting'],
  drafting: ['提交下级目标', 'submitted'],
  submitted: ['确认承接', 'confirmed'],
  returned: ['重新编制', 'drafting'],
};

export const TASK_STATUS: Record<TaskExecStatus, [string, 'neutral' | 'blue' | 'green' | 'red']> = {
  todo: ['未开始', 'neutral'],
  doing: ['进行中', 'neutral'],
  delivered: ['已交付待验收', 'blue'],
  passed: ['验收通过', 'green'],
  failed: ['验收未通过', 'red'],
};

export const DELIVERED_STATUSES: TaskExecStatus[] = ['delivered', 'passed', 'failed'];

export const MEASURE_JUDGE: Record<Exclude<MeasureJudge, ''>, [string, 'green' | 'red' | 'neutral']> = {
  met: ['达标', 'green'],
  miss: ['未达标', 'red'],
  watch: ['待观察', 'neutral'],
};

export const CTX_TYPES: Record<ContextRecordType, [string, 'neutral' | 'blue' | 'green']> = {
  tradeoff: ['取舍', 'neutral'],
  change: ['变更', 'blue'],
  blocker: ['卡点', 'neutral'],
  accept: ['验收', 'green'],
};

export const CTX_MANUAL: ContextManualType[] = ['tradeoff', 'change', 'blocker'];

export const DOC_TYPES: Record<ContextDocType, string> = {
  proposal: '立项报告',
  decode: '拆解材料',
  minutes: '会议纪要',
  consensus: '共识结论',
  weekly: '周报',
  monthly: '月报',
  plan: '方案',
  report: '汇报材料',
  review: '复盘报告',
  chat: '群消息',
  other: '其他',
};

/** 阶段顺序、名称和这一阶段一般放什么 */
export const CTX_STAGES: Array<[ContextStage, string, string]> = [
  ['initiate', '立项', '立项报告、战役任务书、上级要求'],
  ['decode', '目标拆解', '访谈材料、拆解初稿、备选方案'],
  ['consensus', '共识会', '会议纪要、共识结论、解码定稿'],
  ['execute', '执行过程', '周报、月报、专项方案、验收结果'],
  ['review', '汇报与复盘', '汇报材料、复盘报告'],
];

/** 资料没选阶段时，按类型放进默认阶段 */
export const DOC_STAGE: Record<ContextDocType, ContextStage> = {
  proposal: 'initiate',
  decode: 'decode',
  minutes: 'consensus',
  consensus: 'consensus',
  weekly: 'execute',
  monthly: 'execute',
  plan: 'execute',
  report: 'review',
  review: 'review',
  chat: 'execute',
  other: 'execute',
};

export const GAP_TYPES: GapType[] = ['前提与依赖', '能力与人', '资源与取舍', '权责与节奏'];

export const ROLE_NAMES: Record<RoleKey, string> = {
  stakeholders: '关键干系人',
  collaborators: '协同者',
  support: '资源支持',
};

export const ROLE_HELP: Record<RoleKey, string> = {
  stakeholders: '需要对齐或受交付影响的人，以及需要对齐的事项',
  collaborators: '共同完成任务的人，以及各自承担的部分',
  support: '提供资源的人或团队，以及需要提供的资源',
};

export const ENTITY_LABEL: Record<EntityKind, string> = {
  campaign: '战役目的 O',
  goal: '目标 G',
  battle: '策略 S',
  task: '关键任务 T',
  handoff: '下级承接',
  gap: '保障事项',
};

export interface DecisionStep {
  no: number;
  name: string;
  question: string;
  review: string[];
}

export const STEPS: DecisionStep[] = [
  {
    no: 1,
    name: '接住要求，定 O/G',
    question: '上层要我们承接什么？做到什么算成功？',
    review: [
      'O 只写要带来的变化，没有写成做法',
      '这些 G 全部达成，就能判断 O 已实现',
      '每个 G 的数据现在就能取到，出数人已认领',
    ],
  },
  {
    no: 2,
    name: '选 S、定 M',
    question: '为达成每个 G，选哪几条路？怎样知道路走对了？',
    review: [
      '每条 S 都说得出它对准的卡点或机会',
      '做了取舍：明确了先做什么、暂不做什么',
      'M 全部达标，对应的 G 会跟着改善',
    ],
  },
  {
    no: 3,
    name: '对齐资源保障与协同',
    question: '这些 S 要做成，前提、能力、资源、权责还缺什么？',
    review: [
      '需要别人配合的事，对方已当面答应',
      '缺的人和能力，知道怎么补、什么时候到位',
      '「要争取」和「没着落」的资源，各有对策',
    ],
  },
  {
    no: 4,
    name: '定去向，拆 T',
    question: '哪条 S 本级做、交下级或并行？先做哪几件事？',
    review: [
      '每条 S 下的 T 都做完，这条 S 会起效',
      '负责人没有过载，验收人有能力判断交付',
      '交给下级的 S，下级已经接住并开始解码',
    ],
  },
];

export const TAB_LIST: Array<[DecodeTab, string, string]> = [
  ['map', '全景图', '点左侧任一节点，全景图从那一级画起'],
  ['work', '解码工作区', '新增、编辑、删除都在这里做'],
  ['overview', '完整拆解', '只看不改，要修改点「在工作区编辑」'],
  ['people', '任务与干系人', '按任务或按人员查负责人、验收人和负载'],
  ['draft', '解码稿', '会后评审用，可打印或下载 Markdown'],
  ['house', '战略屋', '一页看清 O、G、S、T 和资源保障，可打印'],
];

export function blankGoal(id = '', title = ''): Goal {
  return { id, title, baseline: '', target: '', unit: '', deadline: '', method: '', dataOwner: '' };
}

export function blankBattle(id = ''): Battle {
  return {
    id,
    title: '',
    description: '',
    goalId: '',
    owner: '',
    measure: '',
    threshold: '',
    process: '',
    guarantee: '',
    gaps: [],
    tasks: [],
    handoffs: [],
  };
}

export function blankTask(id = ''): Task {
  return {
    id,
    title: '',
    pm: '',
    due: '',
    deliverable: '',
    acceptance: '',
    acceptor: '',
    stakeholders: [],
    collaborators: [],
    support: [],
    subtasks: [],
  };
}

export function blankHandoff(id = ''): Handoff {
  return {
    id,
    team: '',
    owner: '',
    scope: '',
    status: 'draft',
    objective: '',
    goal: '',
    reason: '',
    goals: [],
    battles: [],
  };
}

export function blankGap(id = ''): Gap {
  return { id, type: '前提与依赖', text: '', owner: '', agreed: '', taskId: '' };
}
