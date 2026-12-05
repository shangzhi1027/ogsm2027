import React, { useMemo } from 'react';
import { computeFeedbackItems, execIndexOf, formatDate } from '@ogsmt/domain';
import { useCampaignStore } from '../store/useCampaignStore';
import { Chip } from './ui';

export function FeedbackDrawer() {
  const store = useCampaignStore((s) => s.store);
  const execSignalOn = useCampaignStore((s) => s.execSignalOn);
  const feedbackOpen = useCampaignStore((s) => s.feedbackOpen);
  const feedbackFilter = useCampaignStore((s) => s.feedbackFilter);
  const feedbackActive = useCampaignStore((s) => s.feedbackActive);
  const setFeedbackOpen = useCampaignStore((s) => s.setFeedbackOpen);
  const setFeedbackFilter = useCampaignStore((s) => s.setFeedbackFilter);
  const setFeedbackActive = useCampaignStore((s) => s.setFeedbackActive);
  const saveFeedbackNote = useCampaignStore((s) => s.saveFeedbackNote);
  const openFeedbackInExec = useCampaignStore((s) => s.openFeedbackInExec);
  const openFeedbackInDecode = useCampaignStore((s) => s.openFeedbackInDecode);

  const data = store.campaigns[store.active];
  const hasSnapshot = Boolean(execSignalOn && execIndexOf(data));

  const items = useMemo(() => {
    if (!hasSnapshot) return [];
    return computeFeedbackItems(data).items;
  }, [data, hasSnapshot]);

  if (!feedbackOpen || !hasSnapshot) return null;

  const openItems = items.filter((item) => !item.closed);
  const shown = (feedbackFilter === 'pending' ? openItems : items)
    .slice()
    .sort((a, b) => Number(a.closed) - Number(b.closed));

  return (
    <aside className="feedback-panel" id="feedback-panel" aria-label="执行反馈">
      <header className="feedback-head">
        <div>
          <h2>执行反馈</h2>
          <p className="work-note">定稿 v{data.release?.version}</p>
        </div>
        <button
          type="button"
          className="button icon-button"
          onClick={() => setFeedbackOpen(false)}
        >
          关闭
        </button>
      </header>

      <div className="feedback-filter" role="group" aria-label="筛选">
        <button
          type="button"
          className={`button small ${feedbackFilter === 'pending' ? 'is-on' : 'quiet'}`}
          onClick={() => setFeedbackFilter('pending')}
        >
          待处理 {openItems.length}
        </button>
        <button
          type="button"
          className={`button small ${feedbackFilter === 'all' ? 'is-on' : 'quiet'}`}
          onClick={() => setFeedbackFilter('all')}
        >
          全部 {items.length}
        </button>
      </div>

      <ol className="feedback-list">
        {shown.length ? (
          shown.map((item) => {
            const active = feedbackActive === item.key;
            const meta = [
              item.source + (item.date ? ` · ${formatDate(item.date)}` : ''),
              item.revisedText,
              item.note && !active ? `说明：${item.note}` : '',
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <li
                key={item.key}
                className="feedback-item"
                data-closed={item.closed ? 'true' : 'false'}
                data-active={active ? 'true' : undefined}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, input, a')) return;
                  setFeedbackActive(item.key);
                }}
              >
                <div className="feedback-row">
                  <button
                    type="button"
                    className="feedback-where"
                    title="查看执行记录"
                    onClick={() => openFeedbackInExec(item.key)}
                  >
                    <span
                      className={`node-tag ${
                        item.kind === 'goal'
                          ? 'exec-tag-goal'
                          : item.kind === 'battle'
                            ? 'exec-tag-s'
                            : 'exec-tag-t'
                      }`}
                    >
                      {item.code}
                    </span>
                    <span className="feedback-where-title">{item.title}</span>
                  </button>
                  <span className="feedback-chips">
                    {item.closed ? (
                      <Chip text={`已关闭 · ${item.why}`} tone="green" />
                    ) : (
                      item.chips.map(([label, tone], idx) => (
                        <Chip key={idx} text={label} tone={tone} />
                      ))
                    )}
                  </span>
                </div>
                <p className="feedback-text">{item.text}</p>
                <p className="feedback-meta">
                  <span className="feedback-meta-text">{meta}</span>
                  <span className="feedback-links">
                    <button
                      type="button"
                      className="button text-link small"
                      onClick={() => openFeedbackInExec(item.key)}
                    >
                      执行记录
                    </button>
                    <button
                      type="button"
                      className="button text-link small"
                      onClick={() => openFeedbackInDecode(item.key, item.target)}
                    >
                      去解码处理
                    </button>
                  </span>
                </p>
                {active && (
                  <input
                    className="feedback-note"
                    defaultValue={item.note}
                    placeholder="处理说明（选填）"
                    aria-label="处理说明"
                    onBlur={(e) => {
                      if (e.target.value.trim() !== item.note) {
                        saveFeedbackNote(item.key, e.target.value);
                      }
                    }}
                  />
                )}
              </li>
            );
          })
        ) : (
          <li className="feedback-empty">
            {feedbackFilter === 'pending'
              ? '暂无待处理反馈。'
              : '暂无执行反馈。'}
          </li>
        )}
      </ol>
    </aside>
  );
}
