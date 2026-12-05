import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  canImportBackup,
  canManageUsers,
  canViewDashboard,
  canViewTrash,
  parseDefaultBackup,
  ROLE_LABELS,
  serializeSingleCampaignPayload,
  serializeStorePayload,
  shortName,
} from '@ogsmt/domain';
import { useCampaignStore } from '../store/useCampaignStore';
import { downloadFile, todayStamp } from './ui';

export function TopBar() {
  const goHome = useCampaignStore((s) => s.goHome);
  const mode = useCampaignStore((s) => s.mode);
  const setMode = useCampaignStore((s) => s.setMode);
  const store = useCampaignStore((s) => s.store);
  const saveStatus = useCampaignStore((s) => s.saveStatus);
  const backendMode = useCampaignStore((s) => s.backendMode);
  const apiAvailable = useCampaignStore((s) => s.apiAvailable);
  const currentUser = useCampaignStore((s) => s.currentUser);
  const notify = useCampaignStore((s) => s.notify);
  const openDrawer = useCampaignStore((s) => s.openDrawer);
  const openAuditLogs = useCampaignStore((s) => s.openAuditLogs);
  const openTrashDrawer = useCampaignStore((s) => s.openTrashDrawer);
  const openMembersDrawer = useCampaignStore((s) => s.openMembersDrawer);
  const openAuthModal = useCampaignStore((s) => s.openAuthModal);
  const logout = useCampaignStore((s) => s.logout);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDetailsElement>(null);

  const currentCampaign = store.campaigns[store.active];
  const onlineUser = backendMode === 'online' ? currentUser : null;
  const allowImport = canImportBackup(backendMode === 'online' ? currentUser : null, 'append');
  const allowTrash = backendMode === 'online' && canViewTrash(currentUser);
  const allowMembers = backendMode === 'online' && canManageUsers(currentUser);
  const allowDashboard = canViewDashboard(onlineUser, store.campaigns);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current?.open && !menuRef.current.contains(e.target as Node)) {
        menuRef.current.open = false;
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  const closeMenu = () => {
    const menu = menuRef.current;
    if (!menu?.open) return;
    const restoreFocus = menu.contains(document.activeElement);
    menu.open = false;
    if (restoreFocus) menu.querySelector('summary')?.focus({ preventScroll: true });
  };

  const handleMenuKey = (event: React.KeyboardEvent<HTMLDetailsElement>) => {
    const menu = event.currentTarget;
    if (event.key === 'Escape' && menu.open) {
      event.preventDefault();
      event.stopPropagation();
      closeMenu();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    if (!menu.open && (event.key === 'Home' || event.key === 'End')) return;

    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (!items.length) return;
    menu.open = true;
    event.preventDefault();
    const current = items.findIndex((item) => item === document.activeElement);
    let next = 0;
    if (event.key === 'End' || (event.key === 'ArrowUp' && current <= 0)) next = items.length - 1;
    else if (event.key === 'ArrowUp') next = current - 1;
    else if (event.key === 'ArrowDown') next = (current + 1) % items.length;
    items[next].focus();
  };

  const handleHomeClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    closeMenu();
    goHome();
  };

  const handleDownloadFull = () => {
    closeMenu();
    downloadFile(
      `战役解码台-整库备份-${todayStamp()}.json`,
      serializeStorePayload(store),
      'application/json',
    );
    notify('整库备份已下载');
  };

  const handleDownloadSingle = () => {
    closeMenu();
    if (!currentCampaign) return;
    downloadFile(
      `${currentCampaign.campaign.title || '战役'}-单场备份-${todayStamp()}.json`,
      serializeSingleCampaignPayload(currentCampaign),
      'application/json',
    );
    notify('当前战役备份已下载');
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = parseDefaultBackup(JSON.parse(await file.text()));
      if (!parsed) {
        notify('无法识别这个文件，请选择本工具下载的备份（.json）。');
        return;
      }
      openDrawer({ type: 'import-backup', parsed });
    } catch {
      notify('无法识别这个文件，请选择本工具下载的备份（.json）。');
    }
  };

  return (
    <header className="topbar" aria-label="应用栏">
      <Link to="/" replace className="product-home" aria-label="战役解码台 · OGSM-T 首页" onClick={handleHomeClick}>
        <span className="product-mark" aria-hidden="true" />
        <strong className="product-name">战役解码台 · OGSM-T</strong>
      </Link>

      <nav className="mode-switch" aria-label="工作台导航">
        <button
          type="button"
          className="mode-tab"
          aria-pressed={mode === 'decode'}
          onClick={() => setMode('decode')}
        >
          战役解码
        </button>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={mode === 'exec'}
          onClick={() => setMode('exec')}
        >
          执行评价
        </button>
        <button
          type="button"
          className="mode-tab"
          aria-pressed={mode === 'context'}
          onClick={() => setMode('context')}
        >
          知识库
        </button>
      </nav>

      <div className="topbar-status" aria-label="当前状态">
        <span
          className="demo-label"
          data-online={backendMode === 'online' ? 'true' : undefined}
          title={saveStatus}
        >
          {backendMode === 'online' ? '云端协同' : '本地离线'}
        </span>
        <span className="save-indicator" role="status" aria-live="polite">
          {saveStatus}
        </span>
      </div>

      <div className="topbar-end">
        <details className="topbar-more" ref={menuRef} onKeyDown={handleMenuKey}>
          <summary className="topbar-button" id="workbench-menu-trigger" aria-haspopup="menu" aria-controls="workbench-menu" data-active-view={mode === 'my' || mode === 'dashboard' ? 'true' : undefined}>
            工作台与管理 ▾
          </summary>
          <div className="topbar-more-menu" id="workbench-menu" role="menu" aria-labelledby="workbench-menu-trigger">
            <button
              type="button"
              role="menuitem"
              className="topbar-menu-item"
              aria-current={mode === 'my' ? 'page' : undefined}
              onClick={() => {
                closeMenu();
                setMode('my');
              }}
            >
              我的工作台
            </button>
            {allowDashboard && (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                aria-current={mode === 'dashboard' ? 'page' : undefined}
                onClick={() => {
                  closeMenu();
                  setMode('dashboard');
                }}
              >
                驾驶舱
              </button>
            )}
            <hr className="topbar-menu-sep" />
            {backendMode === 'online' && (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                onClick={() => {
                  closeMenu();
                  void openAuditLogs();
                }}
              >
                审计日志
              </button>
            )}
            {allowTrash && (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                onClick={() => {
                  closeMenu();
                  void openTrashDrawer();
                }}
              >
                战役回收站
              </button>
            )}
            {allowMembers && (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                onClick={() => {
                  closeMenu();
                  void openMembersDrawer();
                }}
              >
                成员权限
              </button>
            )}
            {backendMode === 'online' && <hr className="topbar-menu-sep" />}
            <button
              type="button"
              role="menuitem"
              className="topbar-menu-item"
              onClick={handleDownloadSingle}
            >
              导出当前战役 JSON
            </button>
            <button
              type="button"
              role="menuitem"
              className="topbar-menu-item"
              onClick={handleDownloadFull}
            >
              导出整库备份
            </button>
            {allowImport && (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                onClick={() => {
                  closeMenu();
                  fileInputRef.current?.click();
                }}
              >
                导入备份文件
              </button>
            )}
            {(currentUser || apiAvailable) && <hr className="topbar-menu-sep" />}
            {currentUser ? (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                title={`${currentUser.name} (${currentUser.email}) · ${ROLE_LABELS[currentUser.role]}`}
                onClick={() => {
                  closeMenu();
                  void logout();
                }}
              >
                退出登录（{shortName(currentUser.name) || currentUser.name}）
              </button>
            ) : apiAvailable ? (
              <button
                type="button"
                role="menuitem"
                className="topbar-menu-item"
                onClick={() => {
                  closeMenu();
                  openAuthModal();
                }}
              >
                登录云端
              </button>
            ) : null}
          </div>
        </details>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={handleFileChange}
        />
      </div>
    </header>
  );
}
