import React from 'react';
import {
  CTX_STAGES,
  ctxIndexOf,
  ctxPromptText,
  ctxScope,
  ctxWhere,
  DOC_STAGE,
  DOC_TYPES,
  docStage,
  isoToday,
} from '@ogsmt/domain';
import type { ContextDocType, ContextStage } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import type { DrawerViewResult, SharedDrawerProps } from './types';
import { useCtxTask } from '../../features/context/ctxTaskStore';

export function useContextDrawer({ data, peopleDatalist }: SharedDrawerProps): DrawerViewResult | null {
  const drawer = useCampaignStore((s) => s.drawer);
  const focus = useCampaignStore((s) => s.focus);
  const ctxLower = useCampaignStore((s) => s.ctxLower);
  const closeDrawer = useCampaignStore((s) => s.closeDrawer);
  const notify = useCampaignStore((s) => s.notify);
  const taskId = useCtxTask((s) => s.taskId);
  const saveContextDoc = useCampaignStore((s) => s.saveContextDoc);
  const deleteContextDoc = useCampaignStore((s) => s.deleteContextDoc);

  if (!drawer) return null;

  if (drawer.type === 'ctx-doc') {
    const idx = ctxIndexOf(data);
    const scope = ctxScope(idx, focus, ctxLower, taskId);
    const targetOptions: Array<[string, string]> = [];
    if (scope.withO) targetOptions.push(['o:', '战役（整体）']);
    if (scope.taskId) {
      // 只看一个 T 时，挂到这个 T 或它的子任务
      scope.tasks.forEach((id) => {
        const row = idx.tasks.get(id);
        if (row) targetOptions.push([`task:${id}`, `${ctxWhere({ kind: 'task', target: id }, idx)} ${row.task.title}`]);
      });
    }
    idx.nodes.forEach((entry, battleId) => {
      if (!scope.battles.has(battleId)) return;
      const prefix = entry.org ? `${entry.org.team} · ` : '';
      targetOptions.push([`battle:${battleId}`, `${prefix}${entry.node.code} ${entry.node.battle.title}`]);
      entry.node.tasks.forEach(({ task, code, depth }) => {
        targetOptions.push([
          `task:${task.id}`,
          `${'　'.repeat(depth + 1)}${prefix}${entry.node.code} › ${code} ${task.title}`,
        ]);
      });
    });
    const defaultWhere = scope.taskId ? `task:${scope.taskId}` : focus.kind === 'battle' ? `battle:${focus.id}` : 'o:';
    const context = `${data.campaign.title} · 战役上下文`;

    const doc = data.knowledge?.docs.find((d) => d.id === drawer.id);
    const where = doc ? `${doc.kind}:${doc.target}` : defaultWhere;
    if (where && !targetOptions.some(([k]) => k === where)) {
      targetOptions.unshift([where, '（当前范围之外的节点）']);
    }
    return {
      title: drawer.id ? '编辑资料' : '添加资料',
      context,
      body: (
        <>
          {peopleDatalist}
          <p className="work-note ctx-form-help">
            原件留在飞书、钉钉或网盘，这里登记标题、日期和链接。日期决定它在时间轴上的位置；挂到具体的 S 或 T 后，O、G、S 页面会自动汇总。
          </p>
          <form
            id="ctx-doc-form"
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const fd = new FormData(e.currentTarget);
              const whereVal = String(fd.get('where') || 'o:');
              const [k, ...rest] = whereVal.split(':');
              saveContextDoc(drawer.id, {
                type: String(fd.get('type') || 'weekly') as ContextDocType,
                date: String(fd.get('date') || isoToday()).trim(),
                title: String(fd.get('title') || '').trim(),
                url: String(fd.get('url') || '').trim(),
                kind: (k || 'o') as 'o' | 'battle' | 'task',
                target: rest.join(':'),
                by: String(fd.get('by') || '').trim(),
                stage: String(fd.get('stage') || 'execute') as ContextStage,
                note: String(fd.get('note') || '').trim(),
              });
            }}
          >
            <label className="field">
              <span>类型</span>
              <select
                name="type"
                defaultValue={doc?.type || 'weekly'}
                onChange={(e) => {
                  // 新建资料时，换类型顺带把阶段换成这个类型的默认阶段；编辑旧资料时不动用户选过的阶段。
                  if (doc) return;
                  const stageSelect = e.currentTarget.form?.elements.namedItem('stage') as HTMLSelectElement | null;
                  if (stageSelect) stageSelect.value = DOC_STAGE[e.currentTarget.value as ContextDocType] || 'execute';
                }}
              >
                {Object.entries(DOC_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>阶段</span>
              <select name="stage" defaultValue={doc ? docStage(doc) : DOC_STAGE.weekly}>
                {CTX_STAGES.map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>日期 *</span>
              <input type="date" name="date" defaultValue={doc?.date || isoToday()} required />
            </label>
            <label className="field wide">
              <span>标题 *</span>
              <input name="title" defaultValue={doc?.title || ''} required />
            </label>
            <label className="field wide">
              <span>链接</span>
              <input type="url" name="url" defaultValue={doc?.url || ''} placeholder="https://..." />
            </label>
            <label className="field wide">
              <span>挂到 *</span>
              <select name="where" defaultValue={where} required>
                {targetOptions.map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>提交人</span>
              <input name="by" list="ogsm-people-list" defaultValue={doc?.by || ''} />
            </label>
            <label className="field wide">
              <span>要点（选填）</span>
              <textarea
                name="note"
                rows={2}
                defaultValue={doc?.note || ''}
                placeholder="一句话：这份材料里定了什么、改了什么，或交付了什么"
              />
            </label>
          </form>
        </>
      ),
      foot: (
        <>
          {drawer.id && (
            <button
              type="button"
              className="button quiet ctx-danger"
              onClick={() => deleteContextDoc(drawer.id!)}
            >
              删除
            </button>
          )}
          <button type="button" className="button quiet" onClick={closeDrawer}>
            取消
          </button>
          <button type="submit" form="ctx-doc-form" className="button primary">
            保存
          </button>
        </>
      ),
    };
  }

  if (drawer.type === 'ctx-prompt') {
    const prompt = ctxPromptText(data, focus, ctxLower, taskId);
    return {
      title: '复制 AI 提示词',
      context: `${data.campaign.title} · 战役上下文`,
      body: (
        <>
          <p className="work-note ctx-form-help">
            提示词包含当前范围的结构、自动汇总和战役时间轴（标题、日期、要点），不含资料原文。
          </p>
          <textarea className="ctx-prompt" rows={18} readOnly value={prompt} />
        </>
      ),
      foot: (
        <>
          <button type="button" className="button quiet" onClick={closeDrawer}>
            关闭
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => {
              navigator.clipboard?.writeText(prompt).then(
                () => notify('已复制'),
                () => notify('请手动复制文本框内容'),
              );
            }}
          >
            复制
          </button>
        </>
      ),
    };
  }

  return null;
}
