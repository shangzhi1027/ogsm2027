import type { CampaignSnapshot, Gap, Goal, Handoff } from './types';
import { HANDOFF_STATUS, STEPS } from './types';
import { draftDate, formatDate, goalComparison, measureValue } from './utils';
import type { BattleBranch, HandoffEntry, TaskEntry } from './tree';
import { battlesOfGoal, destination, goalCode, indexTree, unassignedBattles } from './tree';
import type { CheckIssue } from './checks';
import { stepState } from './checks';

export interface DraftGoalGroup {
  goal: Goal;
  code: string;
  battles: BattleBranch[];
}

export interface DraftModel {
  campaign: CampaignSnapshot['campaign'];
  goals: DraftGoalGroup[];
  loose: BattleBranch[];
  lower: Array<{
    handoff: Handoff;
    branch: BattleBranch;
    goals: DraftGoalGroup[];
    loose: BattleBranch[];
  }>;
  gaps: Array<{ gap: Gap; branch: BattleBranch; task: TaskEntry | null }>;
  tasks: TaskEntry[];
  handoffs: HandoffEntry[];
  steps: Array<(typeof STEPS)[number] & { open: CheckIssue[] }>;
}

export function buildDraftModel(data: CampaignSnapshot): DraftModel {
  const tree = indexTree(data);
  const allBattles = Array.from(tree.battle.values());
  return {
    campaign: data.campaign,
    goals: data.goals.map((goal) => ({
      goal,
      code: goalCode(goal.id, data, tree),
      battles: battlesOfGoal(goal.id, data, tree)
        .map((battle) => tree.battle.get(battle.id)!)
        .filter(Boolean),
    })),
    loose: unassignedBattles(data)
      .map((battle) => tree.battle.get(battle.id)!)
      .filter(Boolean),
    lower: Array.from(tree.handoff.values())
      .filter(({ handoff }) => handoff.goals.length || handoff.battles.length)
      .map(({ handoff, branch }) => ({
        handoff,
        branch,
        goals: handoff.goals.map((goal) => ({
          goal,
          code: `${handoff.team} · ${goalCode(goal.id, data, tree)}`,
          battles: battlesOfGoal(goal.id, data, tree)
            .map((battle) => tree.battle.get(battle.id)!)
            .filter(Boolean),
        })),
        loose: unassignedBattles(data, handoff)
          .map((battle) => tree.battle.get(battle.id)!)
          .filter(Boolean),
      })),
    gaps: allBattles.flatMap((branch) =>
      branch.battle.gaps.map((gap) => ({
        gap,
        branch,
        task: gap.taskId ? tree.task.get(gap.taskId) || null : null,
      })),
    ),
    tasks: Array.from(tree.task.values()),
    handoffs: Array.from(tree.handoff.values()),
    steps: STEPS.map((step) => ({ ...step, open: stepState(data, step.no, tree).open })),
  };
}

export function draftOpenItems(model: DraftModel): string[] {
  return model.steps
    .flatMap((step) => step.open.map((item) => item.label))
    .sort((a, b) => Number(/^S\d/.test(b)) - Number(/^S\d/.test(a)) || a.localeCompare(b, 'zh-Hans-CN', { numeric: true }));
}

export function draftMarkdown(data: CampaignSnapshot): string {
  const model = buildDraftModel(data);
  const { campaign } = model;
  const cell = (value?: string) => String(value || '待补').replace(/\|/g, '/').replace(/\n/g, ' ');
  const table = (head: string[], rows: string[][]) =>
    [
      `| ${head.join(' | ')} |`,
      `| ${head.map(() => '---').join(' | ')} |`,
      ...rows.map((row) => `| ${row.map(cell).join(' | ')} |`),
    ].join('\n');
  const strategies = (branches: BattleBranch[]) =>
    branches.length
      ? table(
          ['编号', '策略 S', 'M 衡量', '负责人', '去向'],
          branches.map(({ battle, code }) => [
            code,
            battle.title,
            [measureValue(battle), battle.process && `过程指标：${battle.process}`].filter(Boolean).join('；'),
            battle.owner,
            destination(battle) || '待定',
          ]),
        )
      : '还没有策略';

  const parts: string[] = [
    `# ${campaign.title || '战役目的待填写'}`,
    `OGSM-T 解码稿 · ${draftDate()}`,
    campaign.purpose || '',
    `- 主帅：${cell(campaign.owner)}\n- 截止日期：${cell(campaign.deadline && formatDate(campaign.deadline))}\n- 战役标签：${cell(campaign.source)}\n- 是什么：${cell(campaign.scope)}\n- 不是什么：${cell(campaign.exclude)}\n- 成功时的样子：${cell(campaign.success)}`,
    '## G 目标与 S 策略',
    ...model.goals.flatMap(({ goal, code, battles }) => [
      `### ${code} ${goal.title}（${goalComparison(goal)}）`,
      `口径：${cell(goal.method)}；期限：${cell(goal.deadline && formatDate(goal.deadline))}；出数人：${cell(goal.dataOwner)}`,
      strategies(battles),
    ]),
    ...(model.loose.length ? ['### 待挂 G 的策略', strategies(model.loose)] : []),
  ];

  if (model.gaps.length) {
    parts.push(
      '## 资源保障与协同任务',
      table(
        ['策略', '类型', '保障事项', '需要配合', '转成的任务'],
        model.gaps.map(({ gap, branch, task }) => [
          branch.code,
          gap.type,
          gap.text,
          gap.owner,
          task ? `${branch.code} › ${task.code} ${task.task.title}` : '待转成任务',
        ]),
      ),
    );
  }

  parts.push(
    '## 关键任务 T',
    model.tasks.length
      ? table(
          ['编号', '任务', '负责人', '交付时间', '交付物', '验收标准', '验收人'],
          model.tasks.map(({ task, branch, code }) => [
            `${branch.code} › ${code}`,
            task.title,
            task.pm,
            task.due && formatDate(task.due),
            task.deliverable,
            task.acceptance,
            task.acceptor,
          ]),
        )
      : '还没有关键任务',
  );

  if (model.handoffs.length) {
    parts.push(
      '## 下级承接',
      table(
        ['来源策略', '承接组织', '承接人', '下级 O', '下级 G', '状态'],
        model.handoffs.map(({ handoff, branch }) => [
          branch.code,
          handoff.team,
          handoff.owner,
          handoff.objective,
          handoff.goals.map((g) => g.title).join('；'),
          HANDOFF_STATUS[handoff.status],
        ]),
      ),
    );
    model.lower.forEach(({ handoff, goals, loose }) => {
      parts.push(`### ${handoff.team}：${handoff.objective || '本层 O 待编制'}`);
      goals.forEach(({ goal, code, battles }) =>
        parts.push(
          `#### ${code} ${goal.title}（${goalComparison(goal)}）`,
          `口径：${cell(goal.method)}；期限：${cell(goal.deadline && formatDate(goal.deadline))}；出数人：${cell(goal.dataOwner)}`,
          strategies(battles),
        ),
      );
      if (loose.length) parts.push('#### 待挂 G 的策略', strategies(loose));
    });
  }

  const open = draftOpenItems(model).map((label) => `- ${label}`);
  if (open.length) parts.push('## 待补事项', open.join('\n'));

  return parts.filter(Boolean).join('\n\n') + '\n';
}
