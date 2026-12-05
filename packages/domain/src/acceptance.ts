import type {
  AcceptanceRecord,
  AcceptanceVerdict,
  AuthUser,
  Battle,
  CampaignModel,
  CampaignSnapshot,
  Task,
  TaskExecutionRecord,
  UserRole,
} from './types';
import { shortName } from './utils';

/**
 * 验收规则（2026-12-01 拍板）
 * - 有权给验收结论的人：任务的指定验收人、上一层负责人、主帅、战略 BP（含管理员）。
 *   上一层负责人：子任务看上级任务的负责人；挂在 S 下的任务看这条 S 的负责人（下级承接拆出的任务，看下级那条 S 的负责人）。
 * - 底线：任何人都不能验收自己负责的任务，主帅也一样。
 * - 结论一给出就生效；主帅和战略 BP 可以复核改判，必须写原因。
 * - 验收记录只追加，不修改、不删除。
 */

export const ACCEPT_VERDICT: Record<AcceptanceVerdict, [string, string]> = {
  passed: ['通过', 'green'],
  conditional: ['有条件通过', 'green'],
  failed: ['不通过', 'red'],
};

export type AcceptorRole = 'acceptor' | 'upper' | 'commander' | 'bp';

export const ACCEPTOR_ROLE_LABEL: Record<AcceptorRole, string> = {
  acceptor: '指定验收人',
  upper: '上一层负责人',
  commander: '主帅',
  bp: '战略 BP',
};

export interface TaskAuthority {
  task: Task;
  pm: string;
  acceptor: string;
  /** 上一层负责人 */
  upper: string;
  /** 上一层是什么：上级任务 / 所属策略 */
  upperFrom: string;
  commander: string;
}

export const samePerson = (a?: string, b?: string): boolean => {
  const x = shortName(a);
  return Boolean(x) && x === shortName(b);
};

/** 在定稿快照里找到任务，并给出它的负责人、指定验收人、上一层负责人和主帅。 */
export function taskAuthority(snap: CampaignSnapshot | null | undefined, taskId: string): TaskAuthority | null {
  if (!snap) return null;
  const commander = snap.campaign?.owner || '';
  let found: TaskAuthority | null = null;
  const walkTasks = (tasks: Task[], battle: Battle, parent: Task | null) => {
    for (const task of tasks) {
      if (found) return;
      if (task.id === taskId) {
        found = {
          task,
          pm: task.pm || '',
          acceptor: task.acceptor || '',
          upper: parent ? parent.pm || '' : battle.owner || '',
          upperFrom: parent ? '上级任务' : '所属策略',
          commander,
        };
        return;
      }
      walkTasks(task.subtasks || [], battle, task);
    }
  };
  const walkBattles = (battles: Battle[]) => {
    for (const battle of battles) {
      if (found) return;
      walkTasks(battle.tasks || [], battle, null);
      for (const handoff of battle.handoffs || []) walkBattles(handoff.battles || []);
    }
  };
  walkBattles(snap.battles || []);
  return found;
}

/** 这个人对这个任务能以哪些身份给验收结论。负责人本人一律没有。 */
export function acceptRolesOf(
  auth: TaskAuthority,
  name: string,
  userRole?: UserRole | null,
): AcceptorRole[] {
  if (!shortName(name) || samePerson(name, auth.pm)) return [];
  const roles: AcceptorRole[] = [];
  if (samePerson(name, auth.acceptor)) roles.push('acceptor');
  if (samePerson(name, auth.upper)) roles.push('upper');
  if (samePerson(name, auth.commander)) roles.push('commander');
  if (userRole === 'bp' || userRole === 'admin') roles.push('bp');
  return roles;
}

/** 能复核改判的只有主帅和战略 BP（负责人本人除外）。 */
export function canReviewAs(roles: AcceptorRole[]): boolean {
  return roles.includes('commander') || roles.includes('bp');
}

/** 本地离线模式下没有登录身份，列出有权验收的人供选择（不含负责人本人）。 */
export function eligibleAcceptors(auth: TaskAuthority): Array<{ name: string; role: AcceptorRole }> {
  const list: Array<{ name: string; role: AcceptorRole }> = [];
  const add = (name: string, role: AcceptorRole) => {
    if (!shortName(name) || samePerson(name, auth.pm)) return;
    if (list.some((item) => samePerson(item.name, name))) return;
    list.push({ name, role });
  };
  add(auth.acceptor, 'acceptor');
  add(auth.upper, 'upper');
  add(auth.commander, 'commander');
  return list;
}

export function acceptanceList(rec?: TaskExecutionRecord | null): AcceptanceRecord[] {
  return Array.isArray(rec?.acceptances) ? rec!.acceptances! : [];
}

export function latestAcceptance(rec?: TaskExecutionRecord | null): AcceptanceRecord | undefined {
  const list = acceptanceList(rec);
  return list[list.length - 1];
}

/** 已经验收过几轮（复核不算新的一轮）。 */
export function acceptanceRounds(rec?: TaskExecutionRecord | null): number {
  return acceptanceList(rec).filter((item) => item.kind === 'accept').length;
}

export function verdictStatus(verdict: AcceptanceVerdict): 'passed' | 'failed' {
  return verdict === 'failed' ? 'failed' : 'passed';
}

/**
 * 服务端校验：本次提交里的验收变化是否合规。返回错误信息，合规返回空字符串。
 * - 已有验收记录不能改、不能删，只能在后面追加
 * - 新追加的记录必须是当前登录人本人给的，且他有对应身份（复核只能主帅、BP）
 * - 状态改成「验收通过 / 不通过」必须伴随一条新的验收或复核记录
 * - 已通过的任务改回其他状态，只能经由复核
 */
export function validateAcceptanceChanges(
  actor: AuthUser,
  existing: CampaignModel,
  incoming: CampaignModel,
): string {
  const snap = incoming.release?.snapshot || existing.release?.snapshot;
  const before = existing.execution?.tasks || {};
  const after = incoming.execution?.tasks || {};
  for (const taskId of Object.keys(after)) {
    const prev = before[taskId] || {};
    const next = after[taskId] || {};
    const oldList = acceptanceList(prev);
    const newList = acceptanceList(next);
    if (newList.length < oldList.length || oldList.some((item, i) => JSON.stringify(item) !== JSON.stringify(newList[i]))) {
      return '验收记录只能追加，不能修改或删除';
    }
    const added = newList.slice(oldList.length);
    const auth = taskAuthority(snap, taskId);
    const title = auth?.task.title || '该任务';
    for (const record of added) {
      if (!auth) return `找不到「${title}」，无法验收`;
      if (!samePerson(record.by, actor.name)) return `验收记录必须由本人提交（「${title}」）`;
      const roles = acceptRolesOf(auth, actor.name, actor.role);
      if (samePerson(actor.name, auth.pm)) return `不能验收自己负责的任务「${title}」`;
      if (record.kind === 'review' ? !canReviewAs(roles) : !roles.length) {
        return record.kind === 'review'
          ? `只有主帅或战略 BP 可以复核改判「${title}」`
          : `你不在「${title}」的验收人范围内（指定验收人、上一层负责人、主帅、战略 BP）`;
      }
    }
    const prevStatus = prev.status || 'todo';
    const nextStatus = next.status || 'todo';
    if (prevStatus === nextStatus) continue;
    if ((nextStatus === 'passed' || nextStatus === 'failed') && !added.length) {
      return `「${title}」的验收结论只能通过「验收」提交`;
    }
    if (prevStatus === 'passed' && !added.some((item) => item.kind === 'review')) {
      return `「${title}」已验收通过，改动需由主帅或战略 BP 复核`;
    }
  }
  return '';
}
