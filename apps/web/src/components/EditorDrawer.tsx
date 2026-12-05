import React, { useEffect, useMemo, useRef, useState } from 'react';
import { allPeople, canEditDecode, indexTree } from '@ogsmt/domain';
import type { CampaignModel } from '@ogsmt/domain';
import { useModalFocus } from '../lib/useModalFocus';
import { useCampaignStore } from '../store/useCampaignStore';
import { useDecodeDrawer } from './drawers/DecodeDrawers';
import { useReleaseExecDrawer } from './drawers/ReleaseExecDrawers';
import { useContextDrawer } from './drawers/ContextDrawers';
import { useAdminDrawer } from './drawers/AdminDrawers';

export function EditorDrawer({ data }: { data: CampaignModel }) {
  const drawer = useCampaignStore((s) => s.drawer);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const directoryPeople = useCampaignStore((s) => s.directoryPeople);
  const closeDrawer = useCampaignStore((s) => s.closeDrawer);
  const creatingCampaign = useCampaignStore((s) => s.creatingCampaign);
  const panelRef = useRef<HTMLDivElement>(null);

  const tree = useMemo(() => indexTree(data), [data]);
  const peopleList = useMemo(() => {
    const merged = new Set<string>([...directoryPeople, ...allPeople(data, tree)]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  }, [data, tree, directoryPeople]);

  const locked =
    data.release?.status === 'final' || !canEditDecode(backendMode === 'online' ? currentUser : null);

  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
  }, [drawer]);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawer, closeDrawer]);

  const peopleDatalist = (
    <datalist id="ogsm-people-list">
      {peopleList.map((name) => (
        <option key={name} value={name} />
      ))}
    </datalist>
  );

  const shared = { data, tree, locked, peopleDatalist, error, setError };
  const decodeView = useDecodeDrawer(shared);
  const releaseExecView = useReleaseExecDrawer(shared);
  const contextView = useContextDrawer(shared);
  const adminView = useAdminDrawer(shared);

  const activeView = decodeView || releaseExecView || contextView || adminView;
  const fallbackFocus = drawer?.type === 'exec-edit' && drawer.campaignId !== undefined
    ? 'workbench-detail-title'
    : 'view';
  useModalFocus(panelRef, Boolean(drawer && activeView), fallbackFocus);
  if (!drawer || !activeView) return null;

  return (
    <div
      className="drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <div ref={panelRef} className="drawer-panel" tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="editor-title">
        <header className="editor-head">
          <div>
            {activeView.context && <p className="editor-context">{activeView.context}</p>}
            <h2 id="editor-title">{activeView.title}</h2>
          </div>
          <button
            type="button"
            className="button icon-button"
            aria-label="关闭"
            disabled={drawer.type === 'create-campaign' && creatingCampaign}
            onClick={closeDrawer}
          >
            关闭
          </button>
        </header>
        <div className="editor-body">{activeView.body}</div>
        {activeView.foot && <footer className="editor-foot">{activeView.foot}</footer>}
      </div>
    </div>
  );
}
