import React from 'react';
import { formatDate, ROLE_NAMES, TASK_STATUS, taskRoleIssue } from '@ogsmt/domain';
import type { RoleKey, WorkbenchTaskItem } from '@ogsmt/domain';
import { Chip, OrText } from '../../components/ui';
import { WORKBENCH_CATEGORIES } from './WorkbenchProgressOverview';
import { useCampaignStore } from '../../store/useCampaignStore';
import type { CampaignAppState } from '../../store/useCampaignStore';

export type WorkbenchTaskListKind = 'owned' | 'acceptance' | 'collaboration';

interface WorkbenchCollaborationParticipation {
  role: RoleKey;
  note: string;
}

/**
 * The collaboration list adds participation details to the shared task row.
 * Keeping the field optional lets this list accept the domain's base task rows
 * for the owned and acceptance views as well.
 */
type WorkbenchTaskListItem = WorkbenchTaskItem & {
  participation?: readonly WorkbenchCollaborationParticipation[];
};

export interface WorkbenchTaskListProps {
  kind: WorkbenchTaskListKind;
  items: readonly WorkbenchTaskListItem[];
  emptyLabel?: string;
}

const EMPTY_LABELS: Record<WorkbenchTaskListKind, string> = {
  owned: '暂无你负责的任务。',
  acceptance: '暂无你担任验收人的任务。',
  collaboration: '暂无你协同的任务。',
};

function jumpToExecution(
  jumpToCampaignNode: CampaignAppState['jumpToCampaignNode'],
  item: WorkbenchTaskItem,
) {
  jumpToCampaignNode(item.campaignIndex, {
    mode: 'exec',
    focus: { kind: 'battle', id: item.battleId },
    node: item.battleId,
  });
}

function openTaskDrawer(
  openDrawer: CampaignAppState['openDrawer'],
  item: WorkbenchTaskItem,
  intent?: 'acceptance',
) {
  openDrawer({
    type: 'exec-edit',
    kind: 'task',
    id: item.task.id,
    campaignId: item.campaignId,
    ...(intent ? { intent } : {}),
  });
}

function jumpToDecode(
  jumpToCampaignNode: CampaignAppState['jumpToCampaignNode'],
  item: WorkbenchTaskItem,
) {
  jumpToCampaignNode(item.campaignIndex, {
    mode: 'decode',
    tab: 'work',
    node: item.task.id,
  });
}

function statusFor(item: WorkbenchTaskItem): [string, 'neutral' | 'blue' | 'green' | 'red'] {
  if (!item.released) return ['解码草稿', 'neutral'];
  return TASK_STATUS[item.status];
}

export function workbenchTaskIssue(item: WorkbenchTaskItem): 'failed' | 'late' | undefined {
  if (!item.released) return undefined;
  if (item.status === 'failed') return 'failed';
  return item.late > 0 ? 'late' : undefined;
}

function ParticipationDetails({ item }: { item: WorkbenchTaskListItem }) {
  if (!item.participation?.length) return <span className="muted">未填写协同事项</span>;

  return (
    <span className="wb-participation">
      {item.participation.map((entry, index) => (
        <span className="wb-participation-item" key={`${entry.role}-${index}`}>
          <span className="wb-role-label">{ROLE_NAMES[entry.role]}</span>
          {entry.note && <small>{entry.note}</small>}
        </span>
      ))}
    </span>
  );
}

function TaskAction({
  kind,
  item,
  jumpToCampaignNode,
  openDrawer,
}: {
  kind: WorkbenchTaskListKind;
  item: WorkbenchTaskListItem;
  jumpToCampaignNode: CampaignAppState['jumpToCampaignNode'];
  openDrawer: CampaignAppState['openDrawer'];
}) {
  if (!item.released) {
    return (
      <button type="button" className="button quiet small" onClick={() => jumpToDecode(jumpToCampaignNode, item)}>
        {kind === 'acceptance' ? '去解码' : '看解码'}
      </button>
    );
  }

  if (kind === 'collaboration') {
    return (
      <button
        type="button"
        className="button quiet small"
        onClick={() => jumpToExecution(jumpToCampaignNode, item)}
      >
        查看执行
      </button>
    );
  }

  if (kind === 'acceptance') {
    const isDelivered = item.status === 'delivered';
    return (
      <button
        type="button"
        className={`button small ${isDelivered ? 'primary' : 'quiet'}`}
        onClick={() => openTaskDrawer(openDrawer, item, isDelivered ? 'acceptance' : undefined)}
      >
        {isDelivered ? '去验收' : '查看回填'}
      </button>
    );
  }

  return (
    <span className="wb-row-actions">
      {item.status !== 'passed' && (
        <button
          type="button"
          className="button primary small"
          onClick={() => openTaskDrawer(openDrawer, item)}
        >
          回填
        </button>
      )}
      <button type="button" className="button quiet small" onClick={() => jumpToDecode(jumpToCampaignNode, item)}>
        看解码
      </button>
    </span>
  );
}

export function WorkbenchTaskList({ kind, items, emptyLabel }: WorkbenchTaskListProps) {
  const jumpToCampaignNode = useCampaignStore((state) => state.jumpToCampaignNode);
  const openDrawer = useCampaignStore((state) => state.openDrawer);
  const tableLabel = `${WORKBENCH_CATEGORIES[kind]}列表`;

  if (!items.length) {
    return <p className="empty-state">{emptyLabel || EMPTY_LABELS[kind]}</p>;
  }

  return (
    <div className="exec-table-wrap" role="region" tabIndex={0} aria-label={tableLabel}>
      <table className="exec-table" aria-label={tableLabel}>
        <thead>
          <tr>
            <th scope="col">所属战役 / 策略</th>
            <th scope="col">任务与交付物</th>
            <th scope="col">{kind === 'collaboration' ? '负责人 / 我的参与' : kind === 'owned' ? '验收人' : '负责人'}</th>
            <th scope="col">期限 / 状态</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const [statusLabel, statusTone] = statusFor(item);
            const issue = workbenchTaskIssue(item);
            return (
              <tr key={`${item.campaignId}-${item.task.id}`} data-late={issue === 'late' ? 'true' : undefined}>
                <td>
                  <strong>{item.campaignTitle}</strong>
                  <small>
                    {item.battleCode} {item.battleTitle}
                  </small>
                </td>
                <td>
                  <strong className="wb-task-title" data-issue={issue}>
                    {item.taskCode} {item.task.title}
                  </strong>
                  {item.task.deliverable && <small>交付物：{item.task.deliverable}</small>}
                  {kind === 'acceptance' && item.task.acceptance && <small>标准：{item.task.acceptance}</small>}
                </td>
                <td>
                  {kind === 'collaboration' ? (
                    <>
                      <span className="wb-owner-line">
                        负责人 <OrText value={item.task.pm} placeholder="待定" />
                      </span>
                      <ParticipationDetails item={item} />
                    </>
                  ) : (
                    <OrText value={kind === 'owned' ? item.task.acceptor : item.task.pm} placeholder="待定" />
                  )}
                </td>
                <td>
                  <span className="wb-deadline">{formatDate(item.task.due)}</span>
                  <span className="exec-status">
                    <Chip text={statusLabel} tone={statusTone} />
                    {issue === 'late' && <Chip text={`逾期 ${item.late} 天`} tone="red" />}
                    {item.released && taskRoleIssue(item.task) && <Chip text={taskRoleIssue(item.task)} tone="amber" />}
                  </span>
                  {item.released && item.daysLeft !== null && !issue && (item.status === 'todo' || item.status === 'doing') && (
                    <small>{item.daysLeft === 0 ? '今天到期' : `剩余 ${item.daysLeft} 天`}</small>
                  )}
                </td>
                <td className="exec-act">
                  <TaskAction
                    kind={kind}
                    item={item}
                    jumpToCampaignNode={jumpToCampaignNode}
                    openDrawer={openDrawer}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
