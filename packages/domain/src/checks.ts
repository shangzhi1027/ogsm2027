import type { CampaignSnapshot, EntityKind, Task } from './types';
import { HANDOFF_STATUS, VAGUE_TASK } from './types';
import { formatDate } from './utils';
import type { TreeIndex } from './tree';
import { goalCode, indexTree, supportingGoal } from './tree';

export interface CheckIssue {
  step: number;
  label: string;
  hint: boolean;
  kind?: EntityKind;
  id?: string;
  battle?: string;
  parent?: string;
  goal?: string;
  jump?: string;
  convert?: boolean;
  read?: boolean;
}

function missing(pairs: Array<[string, unknown]>): string {
  return pairs
    .filter(([, value]) => !value)
    .map(([label]) => label)
    .join('、');
}

export function checks(model: CampaignSnapshot, existingTree?: TreeIndex): CheckIssue[] {
  const tree = existingTree || indexTree(model);
  const list: CheckIssue[] = [];
  const add = (step: number, label: string, target: Partial<CheckIssue> = {}, hint = false) => {
    list.push({ step, label, hint, ...target });
  };

  const { campaign } = model;
  const campaignGap = missing([
    ['战役名称', campaign.title],
    ['战役目的', campaign.purpose],
    ['是什么', campaign.scope],
    ['不是什么', campaign.exclude],
    ['成功时的样子', campaign.success],
    ['主帅', campaign.owner],
    ['截止日期', campaign.deadline],
  ]);
  if (campaignGap) add(1, `O · 待补${campaignGap}`, { kind: 'campaign' });
  if (!model.goals.length) add(1, '还没有 G：先写做到什么算 O 达成', { kind: 'goal' });

  model.goals.forEach((goal) => {
    const gap = missing([
      ['基线', goal.baseline],
      ['目标值', goal.target],
      ['口径', goal.method],
      ['期限', goal.deadline],
      ['出数人', goal.dataOwner],
    ]);
    if (gap) add(1, `${goalCode(goal.id, model, tree)} ${goal.title} · 待补${gap}`, { kind: 'goal', id: goal.id });
  });
  if (model.goals.length > 4) {
    add(1, `G 有 ${model.goals.length} 个，建议 1 个结果型 + 不超过 3 个驱动型`, { kind: 'goal' }, true);
  }

  for (const { handoff, branch } of tree.handoff.values()) {
    const started =
      handoff.objective ||
      handoff.goals.length ||
      handoff.battles.length ||
      ['drafting', 'submitted', 'confirmed'].includes(handoff.status);
    if (!started) continue;
    const team = handoff.team;
    if (!handoff.objective) {
      add(1, `${team} · 下级 O 待编制`, { kind: 'handoff', id: handoff.id, battle: branch.battle.id });
    }
    if (!handoff.goals.length) add(1, `${team} · 还没有本层 G`, { kind: 'goal', parent: handoff.id });
    handoff.goals.forEach((goal) => {
      const gap = missing([
        ['基线', goal.baseline],
        ['目标值', goal.target],
        ['口径', goal.method],
        ['期限', goal.deadline],
        ['出数人', goal.dataOwner],
      ]);
      if (gap) {
        add(1, `${team} · ${goalCode(goal.id, model, tree)} ${goal.title} · 待补${gap}`, {
          kind: 'goal',
          id: goal.id,
          parent: handoff.id,
        });
      }
      if (!handoff.battles.some((battle) => battle.goalId === goal.id)) {
        add(2, `${team} · ${goalCode(goal.id, model, tree)} ${goal.title} · 下面还没有策略 S`, {
          kind: 'battle',
          parent: handoff.id,
          goal: goal.id,
        });
      }
    });
  }

  model.goals.forEach((goal) => {
    if (!model.battles.some((battle) => battle.goalId === goal.id)) {
      add(2, `${goalCode(goal.id, model, tree)} ${goal.title} · 下面还没有策略 S`, {
        kind: 'battle',
        goal: goal.id,
      });
    }
  });
  if (!model.battles.length) add(2, '还没有策略 S：为达成 G，选哪几条路？', { kind: 'battle' });
  if (model.battles.length && (model.battles.length < 3 || model.battles.length > 5)) {
    add(2, `本战役有 ${model.battles.length} 条 S，建议 3–5 条`, { kind: 'battle' }, true);
  }

  for (const branch of tree.battle.values()) {
    const { battle, code } = branch;
    const name = `${code} ${battle.title}`;
    const gap = missing([
      ['所属 G', supportingGoal(branch, model, tree)],
      ['负责人', battle.owner],
      ['M 效果指标', battle.measure],
      ['M 目标', battle.threshold],
    ]);
    if (gap) add(2, `${name} · 待补${gap}`, { kind: 'battle', id: battle.id });
    if (!battle.gaps.length && battle.guarantee !== 'clear') {
      add(3, `${name} · 还没对齐资源保障与协同：前提、能力、资源、权责缺不缺`, { jump: battle.id });
    }
    battle.gaps.forEach((item) => {
      if (item.owner && item.agreed !== 'yes') {
        add(3, `${name} · 保障事项「${item.text}」需要${item.owner}配合，对方还没答应`, {
          kind: 'gap',
          id: item.id,
          battle: battle.id,
        });
      }
      if (!item.taskId) {
        add(3, `${name} · 保障事项「${item.text}」还没转成任务`, {
          kind: 'gap',
          id: item.id,
          battle: battle.id,
          convert: true,
        });
      }
    });
    if (!battle.tasks.length && !battle.handoffs.length) {
      add(4, `${name} · 还没有去向：拆成 T，或交下级承接`, { kind: 'task', battle: battle.id });
    }
    if (battle.tasks.length > 3) {
      add(4, `${name} · 有 ${battle.tasks.length} 个 T，建议 1–3 个`, { kind: 'battle', id: battle.id }, true);
    }
    battle.handoffs
      .filter((handoff) => handoff.status !== 'confirmed')
      .forEach((handoff) => {
        add(4, `${handoff.team} · 下级承接：${HANDOFF_STATUS[handoff.status]}`, {
          kind: 'handoff',
          id: handoff.id,
          battle: battle.id,
          read: true,
        });
      });
  }

  for (const { handoff } of tree.handoff.values()) {
    handoff.goals.forEach((goal) => {
      if (goal.deadline && campaign.deadline && goal.deadline > campaign.deadline) {
        add(
          1,
          `${handoff.team} · ${goalCode(goal.id, model, tree)} 期限 ${formatDate(goal.deadline)} 晚于战役截止 ${formatDate(campaign.deadline)}`,
          { kind: 'goal', id: goal.id, parent: handoff.id },
        );
      }
    });
  }

  model.goals.forEach((goal) => {
    if (goal.deadline && campaign.deadline && goal.deadline > campaign.deadline) {
      add(
        1,
        `${goalCode(goal.id, model, tree)} ${goal.title} · 期限 ${formatDate(goal.deadline)} 晚于战役截止 ${formatDate(campaign.deadline)}`,
        { kind: 'goal', id: goal.id },
      );
    }
  });

  for (const { task, branch, code, parent } of tree.task.values()) {
    const name = `${branch.code} › ${code} ${task.title}`;
    const target: Partial<CheckIssue> = { kind: 'task', id: task.id, battle: branch.battle.id };
    const goal = supportingGoal(branch, model, tree);
    if (task.due && goal?.deadline && task.due > goal.deadline) {
      add(4, `${name} · 交付 ${formatDate(task.due)} 晚于 ${goal.code} 期限 ${formatDate(goal.deadline)}`, target);
    } else if (task.due && campaign.deadline && task.due > campaign.deadline) {
      add(4, `${name} · 交付 ${formatDate(task.due)} 晚于战役截止 ${formatDate(campaign.deadline)}`, target);
    }
    if (parent && task.due && parent.task.due && task.due > parent.task.due) {
      add(4, `${name} · 交付 ${formatDate(task.due)} 晚于上级任务 ${parent.code} 的 ${formatDate(parent.task.due)}`, target);
    }
    const gap = missing([
      ['负责人', task.pm],
      ['交付时间', task.due],
      ['交付物', task.deliverable],
      ['验收标准', task.acceptance],
      ['验收人', task.acceptor],
    ]);
    if (gap) add(4, `${name} · 待补${gap}`, target);
    if (task.pm && task.acceptor && task.pm === task.acceptor) {
      add(4, `${name} · 验收人不能是负责人`, target);
    }
    if (VAGUE_TASK.test(task.title)) {
      add(4, `${name} · 任务名不用「推进、跟进、配合」，写成动词 + 名词`, target);
    }
  }

  return list;
}

export function issues(model: CampaignSnapshot, tree?: TreeIndex): CheckIssue[] {
  return checks(model, tree).filter((item) => !item.hint);
}

export function stepState(
  model: CampaignSnapshot,
  no: number,
  tree?: TreeIndex,
): { open: CheckIssue[]; hints: CheckIssue[] } {
  const items = checks(model, tree).filter((item) => item.step === no);
  return {
    open: items.filter((item) => !item.hint),
    hints: items.filter((item) => item.hint),
  };
}

export function openCountById(model: CampaignSnapshot, tree?: TreeIndex): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (id?: string) => {
    if (!id) return;
    counts.set(id, (counts.get(id) || 0) + 1);
  };
  for (const item of issues(model, tree)) {
    if (item.kind === 'campaign') bump('campaign');
    else if (item.kind === 'gap' && item.battle) bump(item.battle);
    else if (item.id) bump(item.id);
    else if (item.jump) bump(item.jump);
    else if (item.goal) bump(item.goal);
    else if (item.battle) bump(item.battle);
    else if (item.parent) bump(item.parent);
  }
  return counts;
}

export function skeletonOpenCounts(model: CampaignSnapshot, tree?: TreeIndex): Map<string, number> {
  const own = openCountById(model, tree);
  const counts = new Map(own);
  for (const battle of model.battles) {
    let total = 0;
    const visitTasks = (list: Task[]) => {
      list.forEach((task) => {
        total += own.get(task.id) || 0;
        visitTasks(task.subtasks || []);
      });
    };
    const visit = (item: typeof battle) => {
      total += own.get(item.id) || 0;
      visitTasks(item.tasks || []);
      (item.handoffs || []).forEach((handoff) => {
        total += own.get(handoff.id) || 0;
        (handoff.goals || []).forEach((goal) => {
          total += own.get(goal.id) || 0;
        });
        (handoff.battles || []).forEach(visit);
      });
    };
    visit(battle);
    counts.set(battle.id, total);
  }
  return counts;
}
