import React from 'react';
import { formatDate, MEASURE_JUDGE, unitText } from '@ogsmt/domain';
import type {
  WorkbenchBattleItem,
  WorkbenchGapItem,
  WorkbenchGoalItem,
} from '@ogsmt/domain';
import { Chip } from '../../components/ui';
import { useCampaignStore } from '../../store/useCampaignStore';

function ResponsibilityTable({
  label,
  columns,
  children,
}: {
  label: string;
  columns: string[];
  children: React.ReactNode;
}) {
  return (
    <div className="exec-table-wrap" role="region" aria-label={label} tabIndex={0}>
      <table className="exec-table">
        <thead>
          <tr>
            {columns.map((column) => <th key={column} scope="col">{column}</th>)}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function GoalList({ items, emptyLabel = '暂无由你出数的指标。' }: {
  items: readonly WorkbenchGoalItem[];
  emptyLabel?: string;
}) {
  const jump = useCampaignStore((s) => s.jumpToCampaignNode);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  if (!items.length) return <p className="empty-state">{emptyLabel}</p>;

  return (
    <ResponsibilityTable label="出数指标清单" columns={['所属战役', '指标', '目标值', '实际值', '期限', '操作']}>
      {items.map((item) => (
        <tr key={`${item.campaignId}-${item.goal.id}`}>
          <td>{item.campaignTitle}</td>
          <td>
            <strong>{item.goalCode} {item.goal.title}</strong>
            {item.behind && <small className="wb-cell-status"><Chip text="进度落后" tone="red" /></small>}
          </td>
          <td>{unitText(item.goal.target, item.goal.unit) || '待定'}</td>
          <td>{item.actual !== '' ? unitText(item.actual, item.goal.unit) : '待回填'}</td>
          <td className="nowrap">{formatDate(item.goal.deadline)}</td>
          <td className="exec-act">
            {item.released ? (
              <button
                type="button"
                className="button quiet small"
                onClick={() => openDrawer({
                  type: 'exec-edit',
                  kind: 'goal',
                  id: item.goal.id,
                  campaignId: item.campaignId,
                })}
              >
                回填实际值
              </button>
            ) : (
              <button
                type="button"
                className="button quiet small"
                onClick={() => jump(item.campaignIndex, { mode: 'decode', tab: 'work', node: item.goal.id })}
              >
                看解码
              </button>
            )}
          </td>
        </tr>
      ))}
    </ResponsibilityTable>
  );
}

export function StrategyList({ items, emptyLabel = '暂无由你负责的策略。' }: {
  items: readonly WorkbenchBattleItem[];
  emptyLabel?: string;
}) {
  const jump = useCampaignStore((s) => s.jumpToCampaignNode);
  if (!items.length) return <p className="empty-state">{emptyLabel}</p>;

  return (
    <ResponsibilityTable label="负责策略清单" columns={['所属战役', '策略', '衡量指标', '执行进展', '操作']}>
      {items.map((item) => {
        const judge = item.judge ? MEASURE_JUDGE[item.judge] : undefined;

        return (
          <tr key={`${item.campaignId}-${item.battle.id}`}>
            <td>{item.campaignTitle}</td>
            <td><strong>{item.battleCode} {item.battle.title}</strong></td>
            <td>
              {item.battle.measure || '待定义'}
              {item.battle.threshold && <small>目标 {item.battle.threshold}</small>}
            </td>
            <td>
              {item.released ? (
                <>
                  <div>{item.actual || '待回填'}</div>
                  {judge && <Chip text={judge[0]} tone={judge[1]} />}
                  {item.taskStats && <small>任务通过 {item.taskStats.passed}/{item.taskStats.total}</small>}
                </>
              ) : <Chip text="未定稿" tone="neutral" />}
            </td>
            <td className="exec-act">
              <div className="wb-row-actions">
                {item.released && (
                  <button
                    type="button"
                    className="button quiet small"
                    onClick={() => jump(item.campaignIndex, {
                      mode: 'exec',
                      focus: { kind: 'battle', id: item.battle.id },
                      node: item.battle.id,
                    })}
                  >
                    查看执行
                  </button>
                )}
                <button
                  type="button"
                  className="button quiet small"
                  onClick={() => jump(item.campaignIndex, { mode: 'decode', tab: 'work', node: item.battle.id })}
                >
                  看解码
                </button>
              </div>
            </td>
          </tr>
        );
      })}
    </ResponsibilityTable>
  );
}

export function GapList({ items, emptyLabel = '暂无由你负责的保障事项。' }: {
  items: readonly WorkbenchGapItem[];
  emptyLabel?: string;
}) {
  const jump = useCampaignStore((s) => s.jumpToCampaignNode);
  if (!items.length) return <p className="empty-state">{emptyLabel}</p>;

  return (
    <ResponsibilityTable label="协同保障清单" columns={['所属战役／策略', '保障事项', '确认', '转任务', '操作']}>
      {items.map((item) => (
        <tr key={`${item.campaignId}-${item.gap.id}`}>
          <td>
            <strong>{item.campaignTitle}</strong>
            <small>{item.battleCode} {item.battleTitle}</small>
          </td>
          <td>
            <strong>{item.gap.text}</strong>
            {item.gap.type && <small>{item.gap.type}</small>}
          </td>
          <td><Chip text={item.gap.agreed === 'yes' ? '已答应' : '待答应'} tone={item.gap.agreed === 'yes' ? 'green' : 'amber'} /></td>
          <td><Chip text={item.gap.taskId ? '已转任务' : '待转任务'} tone={item.gap.taskId ? 'green' : 'amber'} /></td>
          <td className="exec-act">
            <button
              type="button"
              className="button quiet small"
              onClick={() => jump(item.campaignIndex, { mode: 'decode', tab: 'work', node: item.battleId })}
            >
              查看保障
            </button>
          </td>
        </tr>
      ))}
    </ResponsibilityTable>
  );
}
