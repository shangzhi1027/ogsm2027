import React, { useMemo } from 'react';
import {
  buildDraftModel,
  destination,
  draftDate,
  draftMarkdown,
  draftOpenItems,
  formatDate,
  goalComparison,
  HANDOFF_STATUS,
  measureValue,
} from '@ogsmt/domain';
import type { BattleBranch } from '@ogsmt/domain';
import { useCampaignStore } from '../../store/useCampaignStore';
import { downloadFile } from '../../components/ui';

export function DraftView() {
  const store = useCampaignStore((s) => s.store);
  const data = store.campaigns[store.active];
  const model = useMemo(() => buildDraftModel(data), [data]);
  const openItems = useMemo(() => draftOpenItems(model), [model]);
  const { campaign } = model;

  const Cell = ({ value, placeholder = '待补' }: { value?: string; placeholder?: string }) =>
    value ? <>{value}</> : <span className="draft-missing">{placeholder}</span>;

  const StrategyTable = ({ branches }: { branches: BattleBranch[] }) =>
    branches.length ? (
      <div className="draft-table-wrap" role="region" tabIndex={0} aria-label="策略表">
        <table className="draft-table">
          <thead>
            <tr>
              <th>编号</th>
              <th>策略 S</th>
              <th>M 衡量</th>
              <th>负责人</th>
              <th>去向</th>
            </tr>
          </thead>
          <tbody>
            {branches.map(({ battle, code }) => (
              <tr key={battle.id}>
                <td className="draft-code">{code}</td>
                <td>
                  <strong>{battle.title}</strong>
                  {battle.description && (
                    <>
                      <br />
                      <small>{battle.description}</small>
                    </>
                  )}
                </td>
                <td>
                  <Cell value={measureValue(battle)} />
                  {battle.process && (
                    <>
                      <br />
                      <small>过程指标：{battle.process}</small>
                    </>
                  )}
                </td>
                <td>
                  <Cell value={battle.owner} />
                </td>
                <td>
                  <Cell value={destination(battle)} placeholder="待定" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <p className="draft-missing">暂无策略</p>
    );

  const handleDownloadMd = () => {
    downloadFile(
      `${campaign.title || '战役'}-解码稿.md`,
      draftMarkdown(data),
      'text/markdown;charset=utf-8',
    );
  };

  return (
    <article className="draft-doc" aria-label="解码稿">
      <div className="draft-toolbar">
        <p>
          {openItems.length
            ? `待补 ${openItems.length} 项`
            : '信息已填齐'}
        </p>
        <div>
          <button type="button" className="button quiet" onClick={() => window.print()}>
            打印 / 存为 PDF
          </button>
          <button type="button" className="button primary" onClick={handleDownloadMd}>
            下载 Markdown
          </button>
        </div>
      </div>

      <header className="draft-head">
        <p className="draft-kicker">OGSM-T 解码稿 · {draftDate()}</p>
        <h2>
          <Cell value={campaign.title} placeholder="战役名称待填写" />
        </h2>
        {campaign.purpose && <p>{campaign.purpose}</p>}
        <dl className="draft-meta">
          <div>
            <dt>主帅</dt>
            <dd>
              <Cell value={campaign.owner} />
            </dd>
          </div>
          <div>
            <dt>截止日期</dt>
            <dd>
              <Cell value={campaign.deadline ? formatDate(campaign.deadline) : ''} />
            </dd>
          </div>
          <div>
            <dt>战役标签</dt>
            <dd>
              <Cell value={campaign.source} />
            </dd>
          </div>
        </dl>
        <dl className="draft-meta draft-overview">
          <div>
            <dt>是什么</dt>
            <dd>
              <Cell value={campaign.scope} />
            </dd>
          </div>
          <div>
            <dt>不是什么</dt>
            <dd>
              <Cell value={campaign.exclude} />
            </dd>
          </div>
          <div>
            <dt>成功时的样子</dt>
            <dd>
              <Cell value={campaign.success} />
            </dd>
          </div>
        </dl>
      </header>

      <section>
        <h3>G 目标与 S 策略</h3>
        {model.goals.length ? (
          model.goals.map(({ goal, code, battles }) => (
            <div className="draft-goal" key={goal.id}>
              <h4>
                {code} {goal.title}　<span>{goalComparison(goal)}</span>
              </h4>
              <p className="draft-sub">
                口径：<Cell value={goal.method} />　期限：
                <Cell value={goal.deadline ? formatDate(goal.deadline) : ''} />　出数人：
                <Cell value={goal.dataOwner} />
              </p>
              <StrategyTable branches={battles} />
            </div>
          ))
        ) : (
          <p className="draft-missing">暂无目标</p>
        )}
        {model.loose.length > 0 && (
          <div className="draft-goal">
            <h4>未关联目标的策略</h4>
            <StrategyTable branches={model.loose} />
          </div>
        )}
      </section>

      {model.gaps.length > 0 && (
        <section>
          <h3>资源保障与协同任务</h3>
          <div className="draft-table-wrap" role="region" tabIndex={0} aria-label="资源保障与协同任务表">
            <table className="draft-table">
              <thead>
                <tr>
                  <th>策略</th>
                  <th>类型</th>
                  <th>保障事项</th>
                  <th>需要配合</th>
                  <th>转成的任务</th>
                </tr>
              </thead>
              <tbody>
                {model.gaps.map(({ gap, branch, task }) => (
                  <tr key={gap.id}>
                    <td className="draft-code">{branch.code}</td>
                    <td>{gap.type}</td>
                    <td>{gap.text}</td>
                    <td>
                      <Cell value={gap.owner} />
                    </td>
                    <td>
                      {task ? (
                        `${branch.code} › ${task.code} ${task.task.title}`
                      ) : (
                        <span className="draft-missing">待转成任务</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section>
        <h3>关键任务 T</h3>
        {model.tasks.length ? (
          <div className="draft-table-wrap" role="region" tabIndex={0} aria-label="关键任务表">
            <table className="draft-table">
              <thead>
                <tr>
                  <th>编号</th>
                  <th>任务</th>
                  <th>负责人</th>
                  <th>交付时间</th>
                  <th>交付物</th>
                  <th>验收标准</th>
                  <th>验收人</th>
                </tr>
              </thead>
              <tbody>
                {model.tasks.map(({ task, branch, code }) => (
                  <tr key={task.id}>
                    <td className="draft-code">
                      {branch.code} › {code}
                    </td>
                    <td>{task.title}</td>
                    <td>
                      <Cell value={task.pm} />
                    </td>
                    <td className="draft-nowrap">
                      <Cell value={task.due ? formatDate(task.due) : ''} />
                    </td>
                    <td>
                      <Cell value={task.deliverable} />
                    </td>
                    <td>
                      <Cell value={task.acceptance} />
                    </td>
                    <td>
                      {task.pm && task.pm === task.acceptor ? (
                        <span className="draft-missing">不能是负责人</span>
                      ) : (
                        <Cell value={task.acceptor} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="draft-missing">暂无关键任务</p>
        )}
      </section>

      {model.handoffs.length > 0 && (
        <section>
          <h3>下级承接</h3>
          <div className="draft-table-wrap" role="region" tabIndex={0} aria-label="下级承接表">
            <table className="draft-table">
              <thead>
                <tr>
                  <th>来源策略</th>
                  <th>承接组织</th>
                  <th>承接人</th>
                  <th>下级 O</th>
                  <th>下级 G</th>
                  <th>状态</th>
                </tr>
              </thead>
              <tbody>
                {model.handoffs.map(({ handoff, branch }) => (
                  <tr key={handoff.id}>
                    <td className="draft-code">{branch.code}</td>
                    <td>{handoff.team}</td>
                    <td>
                      <Cell value={handoff.owner} />
                    </td>
                    <td>
                      <Cell value={handoff.objective} />
                    </td>
                    <td>
                      <Cell value={handoff.goals.map((g) => g.title).join('；')} />
                    </td>
                    <td className="draft-nowrap">{HANDOFF_STATUS[handoff.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {model.lower.map(({ handoff, goals, loose }) => (
            <div className="draft-lower" key={handoff.id}>
              <h4 className="draft-lower-title">
                {handoff.team}　O：<Cell value={handoff.objective} />
              </h4>
              {goals.length ? (
                goals.map(({ goal, code, battles }) => (
                  <div className="draft-goal" key={goal.id}>
                    <h4>
                      {code} {goal.title}　<span>{goalComparison(goal)}</span>
                    </h4>
                    <p className="draft-sub">
                      口径：<Cell value={goal.method} />　期限：
                      <Cell value={goal.deadline ? formatDate(goal.deadline) : ''} />　出数人：
                      <Cell value={goal.dataOwner} />
                    </p>
                    <StrategyTable branches={battles} />
                  </div>
                ))
              ) : (
                <p className="draft-missing">本层 G 待编制</p>
              )}
              {loose.length > 0 && (
                <div className="draft-goal">
                  <h4>未关联目标的策略</h4>
                  <StrategyTable branches={loose} />
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {openItems.length > 0 && (
        <section>
          <h3>待补事项</h3>
          <ol className="draft-issues">
            {openItems.map((label, idx) => (
              <li key={idx}>{label}</li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
