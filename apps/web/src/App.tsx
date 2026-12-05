import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { blankCampaign, canCreateCampaign, canEditDecode, canViewDashboard } from '@ogsmt/domain';
import { useCampaignStore } from './store/useCampaignStore';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { FeedbackDrawer } from './components/FeedbackDrawer';
import { EditorDrawer } from './components/EditorDrawer';
import { AuthModal } from './components/AuthModal';
import { Toast } from './components/Toast';
import { DecodePage } from './features/decode/DecodePage';
import { routerBasename } from './lib/basePath';

const ExecutionPage = lazy(() =>
  import('./features/execution/ExecutionPage').then((m) => ({ default: m.ExecutionPage })),
);
const ContextPage = lazy(() =>
  import('./features/context/ContextPage').then((m) => ({ default: m.ContextPage })),
);
const MyWorkbenchPage = lazy(() =>
  import('./features/workbench/MyWorkbenchPage').then((m) => ({ default: m.MyWorkbenchPage })),
);
const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const emptyCampaign = blankCampaign();

function WorkspaceShell() {
  const [searchParams, setSearchParams] = useSearchParams();
  const bootedRef = useRef(false);

  const store = useCampaignStore((s) => s.store);
  const requestedMode = useCampaignStore((s) => s.mode);
  const tab = useCampaignStore((s) => s.tab);
  const outlineTarget = useCampaignStore((s) => s.outlineTarget);
  const bootstrapReady = useCampaignStore((s) => s.bootstrapReady);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const conflictMessage = useCampaignStore((s) => s.conflictMessage);
  const realtimeNotice = useCampaignStore((s) => s.realtimeNotice);
  const workbenchPerson = useCampaignStore((s) => s.workbenchPerson);

  const bootstrap = useCampaignStore((s) => s.bootstrap);
  const resolveConflictWithLatest = useCampaignStore((s) => s.resolveConflictWithLatest);
  const applyRealtimeRefresh = useCampaignStore((s) => s.applyRealtimeRefresh);
  const dismissRealtimeNotice = useCampaignStore((s) => s.dismissRealtimeNotice);
  const addCampaign = useCampaignStore((s) => s.addCampaign);
  const setMode = useCampaignStore((s) => s.setMode);

  const activeCampaign = store.campaigns[store.active];
  const editorCampaign = useCampaignStore(({ store: current, drawer }) =>
    drawer?.type === 'exec-edit' && drawer.campaignId !== undefined
      ? current.campaigns.find((campaign) => campaign.id === drawer.campaignId)
      : current.campaigns[current.active],
  );
  const onlineUser = backendMode === 'online' ? currentUser : null;
  const mode = requestedMode === 'dashboard' && !canViewDashboard(onlineUser, store.campaigns)
    ? 'my'
    : requestedMode;
  const campaignView = mode === 'decode' || mode === 'exec' || mode === 'context';
  const locked =
    mode === 'decode' &&
    (activeCampaign?.release?.status === 'final' || !canEditDecode(onlineUser));

  useEffect(() => {
    if (mode !== requestedMode) setMode(mode);
  }, [mode, requestedMode, setMode]);

  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    const initialUrl = {
      campaignId: searchParams.get('campaign') || undefined,
      mode: searchParams.get('mode') || undefined,
      tab: searchParams.get('tab') || undefined,
      node: searchParams.get('node') || undefined,
      person: searchParams.get('person') || undefined,
    };
    const hasInitial = Boolean(
      initialUrl.campaignId || initialUrl.mode || initialUrl.tab || initialUrl.node || initialUrl.person,
    );
    void bootstrap(hasInitial ? initialUrl : undefined);
  }, [bootstrap, searchParams]);

  // 等待 bootstrap 完成后再将状态写回 URL，防止云端列表尚未拉回时覆盖分享深链接
  useEffect(() => {
    if (!bootstrapReady) return;
    const next = new URLSearchParams();
    if (campaignView || mode === 'dashboard') {
      if (activeCampaign?.id) next.set('campaign', activeCampaign.id);
    }
    next.set('mode', mode);
    // 工作台带上查看的人，刷新和分享都停在同一个人
    if (mode === 'my' && workbenchPerson) next.set('person', workbenchPerson);
    if (mode === 'decode') next.set('tab', tab);
    if (
      campaignView &&
      outlineTarget &&
      outlineTarget !== 'brief'
    ) {
      next.set('node', outlineTarget);
    }

    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [bootstrapReady, activeCampaign?.id, campaignView, mode, tab, outlineTarget, workbenchPerson, searchParams, setSearchParams]);

  useEffect(() => {
    document.documentElement.classList.toggle('exec-mode', mode === 'exec');
    document.documentElement.classList.toggle('ctx-mode', mode === 'context');
    document.documentElement.classList.toggle('decode-locked', locked);
  }, [mode, locked]);

  return (
    <div className={campaignView ? 'app-shell' : 'app-shell app-shell--full-width'}>
      <TopBar />
      {campaignView && <Sidebar data={activeCampaign || emptyCampaign} />}
      <main className="main-area" id="view" tabIndex={-1}>
        {conflictMessage && (
          <div className="conflict-banner" role="alert">
            <span>{conflictMessage}</span>
            <button
              type="button"
              className="button primary small"
              onClick={resolveConflictWithLatest}
            >
              拉取最新版本
            </button>
          </div>
        )}
        {!conflictMessage && realtimeNotice && (
          <div className="realtime-banner" role="status" aria-live="polite">
            <span>
              <strong>{realtimeNotice.actorName}</strong> 刚刚同步了更新：{realtimeNotice.summary}
            </span>
            <span className="realtime-banner-actions">
              <button
                type="button"
                className="button primary small"
                onClick={() => void applyRealtimeRefresh()}
              >
                立即同步最新
              </button>
              <button
                type="button"
                className="button quiet small"
                onClick={dismissRealtimeNotice}
              >
                稍后
              </button>
            </span>
          </div>
        )}
        {!activeCampaign && campaignView && (
          <div className="view-wrap">
            <h1 className="page-heading">暂无战役</h1>
            {canCreateCampaign(onlineUser) && (
              <button type="button" className="button primary" onClick={addCampaign}>
                新增首场战役
              </button>
            )}
          </div>
        )}
        {activeCampaign && mode === 'decode' && <DecodePage />}
        <Suspense fallback={<div className="view-wrap"><p className="empty-state">正在加载视图…</p></div>}>
          {activeCampaign && mode === 'exec' && <ExecutionPage />}
          {activeCampaign && mode === 'context' && <ContextPage />}
          {mode === 'my' && <MyWorkbenchPage key={onlineUser?.id || 'local'} />}
          {mode === 'dashboard' && <DashboardPage />}
        </Suspense>
      </main>
      {activeCampaign && campaignView && <FeedbackDrawer />}
      <EditorDrawer data={editorCampaign || emptyCampaign} />
      <AuthModal />
      <Toast />
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter basename={routerBasename}>
      <Routes>
        <Route path="/" element={<WorkspaceShell />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
