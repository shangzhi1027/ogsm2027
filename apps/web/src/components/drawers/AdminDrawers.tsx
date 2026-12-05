import React from 'react';
import { canImportBackup, canRestoreCampaign, ROLE_LABELS } from '@ogsmt/domain';
import type { UserRole } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { Chip } from '../ui';
import type { DrawerViewResult, SharedDrawerProps } from './types';

export function useAdminDrawer({ data }: SharedDrawerProps): DrawerViewResult | null {
  const drawer = useCampaignStore((s) => s.drawer);
  const store = useCampaignStore((s) => s.store);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const auditLogs = useCampaignStore((s) => s.auditLogs);
  const auditLoading = useCampaignStore((s) => s.auditLoading);
  const trashCampaigns = useCampaignStore((s) => s.trashCampaigns);
  const trashLoading = useCampaignStore((s) => s.trashLoading);
  const directoryUsers = useCampaignStore((s) => s.directoryUsers);

  const closeDrawer = useCampaignStore((s) => s.closeDrawer);
  const confirmImportBackup = useCampaignStore((s) => s.confirmImportBackup);
  const restoreDeletedCampaign = useCampaignStore((s) => s.restoreDeletedCampaign);
  const changeUserRole = useCampaignStore((s) => s.changeUserRole);

  if (!drawer) return null;

  if (drawer.type === 'import-backup') {
    const { parsed } = drawer;
    const onlineUser = backendMode === 'online' ? currentUser : null;
    const allowReplace = canImportBackup(onlineUser, 'replace');
    const incomingTitles =
      parsed.kind === 'store'
        ? parsed.store.campaigns.map((c) => c.campaign.title || '未命名战役')
        : [parsed.campaign.campaign.title || '未命名战役'];
    return {
      title: parsed.kind === 'single' ? '导入单场战役备份' : '导入整库备份',
      context: '',
      body: (
        <>
          <p>追加导入会保留现有战役。</p>
          {!allowReplace && <p>仅管理员或战略 BP 可全量替换。</p>}
          {allowReplace && (
            <p>{backendMode === 'online' ? '全量替换会将现有战役移入回收站。' : '全量替换会覆盖本机战役。'}</p>
          )}
          <dl className="work-facts" style={{ marginTop: 12 }}>
            <div>
              <dt>备份里的战役（{incomingTitles.length}）</dt>
              <dd>{incomingTitles.join('、')}</dd>
            </div>
            <div>
              <dt>当前的战役（{store.campaigns.length}）</dt>
              <dd>{store.campaigns.map((c) => c.campaign.title || '未命名战役').join('、')}</dd>
            </div>
          </dl>
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          {allowReplace && (
            <button
              type="button"
              className="button"
              onClick={() => confirmImportBackup(parsed, 'replace')}
            >
              全量替换
            </button>
          )}
          <button
            type="button"
            className="button primary"
            onClick={() => confirmImportBackup(parsed, 'append')}
          >
            追加导入
          </button>
        </>
      ),
    };
  }

  if (drawer.type === 'audit-logs') {
    return {
      title: '服务端审计日志',
      context: `${data.campaign.title || '战役'} · 只追加不可篡改`,
      body: auditLoading ? (
        <p className="work-note">正在加载审计记录…</p>
      ) : auditLogs.length ? (
        <ol className="audit-list">
          {auditLogs.map((log) => (
            <li className="audit-item" key={log.id}>
              <div className="audit-head">
                <strong>{log.actorName}</strong>
                <Chip text={log.action} tone="neutral" />
                {log.revisionNo !== null && <Chip text={`r${log.revisionNo}`} tone="blue" />}
                <span className="audit-time">{new Date(log.createdAt).toLocaleString('zh-CN')}</span>
              </div>
              <p className="audit-summary">{log.summary}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-state">暂无审计日志。</p>
      ),
      foot: (
        <button type="button" className="button quiet" onClick={closeDrawer}>
          关闭
        </button>
      ),
    };
  }

  if (drawer.type === 'trash-bin') {
    const canRestore = canRestoreCampaign(currentUser);
    return {
      title: '战役回收站',
      context: '软删除，可恢复，保留历史数据与定稿记录',
      body: trashLoading ? (
        <p className="work-note">正在加载回收站…</p>
      ) : trashCampaigns.length ? (
        <ul className="audit-list">
          {trashCampaigns.map((item) => (
            <li className="audit-item trash-item" key={item.id}>
              <div className="audit-head">
                <strong>{item.title || '未命名战役'}</strong>
                <Chip
                  text={
                    item.releaseStatus === 'final'
                      ? `v${item.releaseVersion}`
                      : item.releaseStatus === 'revising'
                        ? `v${item.releaseVersion} 修订中`
                        : '草稿'
                  }
                  tone="neutral"
                />
                <span className="audit-time">{new Date(item.deletedAt).toLocaleString('zh-CN')}</span>
              </div>
              <div className="trash-item-foot">
                <span className="work-note">
                  主帅 {item.ownerName || '待定'} · 由 {item.updatedBy} 删除
                </span>
                {canRestore && (
                  <button
                    type="button"
                    className="button primary small"
                    onClick={() => void restoreDeletedCampaign(item.id)}
                  >
                    恢复战役
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty-state">回收站为空。</p>
      ),
      foot: (
        <button type="button" className="button quiet" onClick={closeDrawer}>
          关闭
        </button>
      ),
    };
  }

  if (drawer.type === 'member-roles') {
    return {
      title: '成员与角色管理',
      context: '权限实时生效并写入服务端审计日志',
      body: (
        <>
          <div className="role-legend">
            <p className="work-note">
              <b>管理员 / 主帅 &amp; 战略 BP</b>：全部权限（删战役、回收站恢复、定稿/修订、全量导入、成员角色管理）；<b>策略负责人</b>：拆解解码、本人主帅战役定稿、执行回填；<b>执行成员</b>：只读解码、执行进度和上下文回填。
            </p>
          </div>
          <ul className="audit-list" style={{ marginTop: 12 }}>
            {directoryUsers.map((u) => (
              <li className="audit-item member-role-row" key={u.id}>
                <div className="member-role-info">
                  <strong>
                    {u.name}
                    {currentUser?.id === u.id && <span className="muted">（当前登录）</span>}
                  </strong>
                  <span className="work-note">
                    {u.email}
                    {u.department ? ` · ${u.department}` : ''}
                  </span>
                </div>
                <select
                  aria-label={`${u.name} 的角色`}
                  value={u.role}
                  onChange={(e) => void changeUserRole(u.id, e.target.value as UserRole)}
                >
                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((roleKey) => (
                    <option key={roleKey} value={roleKey}>
                      {ROLE_LABELS[roleKey]}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </>
      ),
      foot: (
        <button type="button" className="button quiet" onClick={closeDrawer}>
          关闭
        </button>
      ),
    };
  }

  return null;
}
