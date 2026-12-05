import type { AuthUser, CampaignModel, CampaignSnapshot, UserRole } from './types';
import { validateAcceptanceChanges } from './acceptance';
import { flatten } from './tree';
import { shortName } from './utils';

export function isOfflineUser(user: AuthUser | null | undefined): boolean {
  return !user;
}

export function isFullPrivilegeRole(role?: UserRole | null): boolean {
  return role === 'admin' || role === 'bp';
}

export function canManageUsers(user: AuthUser | null | undefined): boolean {
  return isFullPrivilegeRole(user?.role);
}

export function canManageCampaignOrder(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return isFullPrivilegeRole(user.role);
}

export function canDeleteCampaign(user: AuthUser | null | undefined): boolean {
  if (!user) return true; // offline local mode
  return isFullPrivilegeRole(user.role);
}

export function canViewTrash(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return isFullPrivilegeRole(user.role);
}

export function canRestoreCampaign(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  return isFullPrivilegeRole(user.role);
}

export function canImportBackup(
  user: AuthUser | null | undefined,
  _strategy: 'append' | 'replace',
): boolean {
  if (!user) return true;
  return isFullPrivilegeRole(user.role);
}

export function canCreateCampaign(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return user.role === 'admin' || user.role === 'bp' || user.role === 'owner';
}

export function canEditDecode(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return user.role === 'admin' || user.role === 'bp' || user.role === 'owner';
}

export function canReleaseCampaign(
  user: AuthUser | null | undefined,
  model?: Pick<CampaignSnapshot, 'campaign'> | null,
): boolean {
  if (!user) return true;
  if (user.role === 'admin' || user.role === 'bp') return true;
  if (user.role === 'owner' && model?.campaign?.owner) {
    return shortName(user.name) === shortName(model.campaign.owner);
  }
  return false;
}

export function canViewDashboard(
  user: AuthUser | null | undefined,
  campaigns: readonly Pick<CampaignSnapshot, 'campaign'>[],
): boolean {
  return !user || isFullPrivilegeRole(user.role) || campaigns.some((campaign) => canReleaseCampaign(user, campaign));
}

export function canEditExecution(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return ['admin', 'bp', 'owner', 'member'].includes(user.role);
}

export function canEditContext(user: AuthUser | null | undefined): boolean {
  if (!user) return true;
  return ['admin', 'bp', 'owner', 'member'].includes(user.role);
}

export function isValidRole(role: string): role is UserRole {
  return role === 'admin' || role === 'bp' || role === 'owner' || role === 'member';
}

/**
 * 校验整场战役中是否存在「验收人与负责人为同一人」的违规任务。
 */
export function findSelfAcceptedTasks(model: CampaignSnapshot): Array<{ id: string; title: string; pm: string }> {
  const flat = flatten(model);
  const violations: Array<{ id: string; title: string; pm: string }> = [];
  for (const task of flat.task.values()) {
    const pm = (task.pm || '').trim();
    const acceptor = (task.acceptor || '').trim();
    if (pm && acceptor && pm === acceptor) {
      violations.push({ id: task.id, title: task.title || '未命名任务', pm });
    }
  }
  return violations;
}

/**
 * 服务端根据新旧战役对比，判断本次更新涉及哪些权限域并执行 RBAC 校验。
 */
export function authorizeCampaignUpdate(
  actor: AuthUser,
  existing: CampaignModel,
  incoming: CampaignModel,
): { ok: true } | { ok: false; message: string } {
  const decodeChanged =
    JSON.stringify({
      campaign: existing.campaign,
      goals: existing.goals,
      battles: existing.battles,
    }) !==
    JSON.stringify({
      campaign: incoming.campaign,
      goals: incoming.goals,
      battles: incoming.battles,
    });

  const releaseChanged =
    existing.release?.status !== incoming.release?.status ||
    existing.release?.version !== incoming.release?.version;

  const execChanged =
    JSON.stringify(existing.execution || null) !== JSON.stringify(incoming.execution || null) ||
    JSON.stringify(existing.feedback || null) !== JSON.stringify(incoming.feedback || null);

  const contextChanged =
    JSON.stringify(existing.knowledge || null) !== JSON.stringify(incoming.knowledge || null);

  if (releaseChanged && !canReleaseCampaign(actor, existing)) {
    return { ok: false, message: '仅管理员、战略 BP 或战役主帅可执行定稿与修订操作' };
  }

  if (decodeChanged && !canEditDecode(actor)) {
    return { ok: false, message: '当前角色为执行成员，仅支持执行回填与上下文记录，不能修改解码结构' };
  }

  if (execChanged && !canEditExecution(actor)) {
    return { ok: false, message: '当前账号无权提交执行回填' };
  }

  if (execChanged) {
    const acceptanceError = validateAcceptanceChanges(actor, existing, incoming);
    if (acceptanceError) return { ok: false, message: acceptanceError };
  }

  if (contextChanged && !canEditContext(actor)) {
    return { ok: false, message: '当前账号无权编辑战役上下文' };
  }

  if (decodeChanged) {
    const violations = findSelfAcceptedTasks(incoming);
    if (violations.length) {
      return {
        ok: false,
        message: `任务「${violations[0].title}」的验收人不能与负责人相同（${violations[0].pm}）`,
      };
    }
  }

  return { ok: true };
}
