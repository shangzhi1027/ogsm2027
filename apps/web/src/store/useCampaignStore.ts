import { create } from 'zustand';
import type {
  AcceptanceVerdict,
  AppMode,
  AuditLogEntry,
  AuthUser,
  Battle,
  CampaignModel,
  CampaignOrderAction,
  CampaignOrderEntry,
  CampaignStore,
  ContextDoc,
  ContextRecord,
  DecodeTab,
  DeletedCampaignSummary,
  EntityKind,
  FocusKind,
  FocusTarget,
  Gap,
  Goal,
  Handoff,
  HandoffStatus,
  ParsedBackup,
  RealtimeEvent,
  Task,
  UserRole,
} from '@ogsmt/domain';
import {
  applyCampaignOrder,
  blankBattle,
  blankCampaign,
  blankGap,
  blankGoal,
  blankHandoff,
  blankTask,
  canCreateCampaign,
  canManageCampaignOrder,
  canViewDashboard,
  clone,
  collectSubtreeIds,
  discardRevision,
  ensureKnowledge,
  ensureRelease,
  ENTITY_LABEL,
  execIndexOf,
  finalizeRelease,
  HANDOFF_NEXT,
  handoffTarget,
  indexTree,
  locateNode,
  makeId,
  outlineKey,
  pruneOrphanMeta,
  scopeId,
  serializeSingleCampaignPayload,
  serializeStorePayload,
  startRevision,
  taskBattleId,
} from '@ogsmt/domain';
import { defaultRepository } from '../adapters/localRepository';
import {
  checkApiHealth,
  createRemoteCampaign,
  deleteRemoteCampaign,
  fetchCurrentUser,
  fetchRemoteAuditLogs,
  fetchRemoteCampaigns,
  fetchRemoteDirectory,
  fetchRemoteTrash,
  importRemoteBackup,
  loginRemote,
  logoutRemote,
  registerRemote,
  restoreRemoteCampaign,
  subscribeRemoteEvents,
  updateRemoteCampaign,
  updateRemoteCampaignOrder,
  updateRemoteUserRole,
} from '../adapters/apiClient';
import { CampaignWriteQueue } from './syncQueue';

export type DrawerState =
  | null
  | {
      type: 'edit';
      kind: EntityKind;
      id: string;
      battle?: string;
      parent?: string;
      goal?: string;
      gap?: string;
    }
  | { type: 'create-campaign' }
  | { type: 'read-task'; id: string; battle: string }
  | { type: 'read-handoff'; id: string; battle: string }
  | { type: 'return-handoff'; id: string; battle: string }
  | { type: 'step'; step: number }
  | { type: 'release-ask' }
  | { type: 'release-history' }
  | { type: 'release-discard' }
  | {
      type: 'exec-edit';
      kind: 'goal' | 'measure' | 'task';
      id: string;
      campaignId?: string;
      intent?: 'acceptance' | 'review';
    }
  | { type: 'ctx-record'; id?: string }
  | { type: 'ctx-doc'; id?: string }
  | { type: 'ctx-prompt' }
  | { type: 'delete-node'; kind: 'goal' | 'battle' | 'task' | 'handoff'; id: string }
  | { type: 'delete-campaign'; index: number }
  | { type: 'import-backup'; parsed: ParsedBackup }
  | { type: 'audit-logs' }
  | { type: 'trash-bin' }
  | { type: 'member-roles' };

export interface UrlSyncParams {
  campaignId?: string;
  mode?: string;
  tab?: string;
  node?: string;
  person?: string;
}

export interface ToastState {
  message: string;
  undoable: boolean;
  seq: number;
}

interface UndoSnapshot {
  kind: 'campaign' | 'store' | 'remote-campaign-delete';
  payload: string;
  outlineTarget: string;
  deletedCampaignId?: string;
}

const SIGNAL_KEY = 'ogsm-v2-exec-signal';
const writeQueue = new CampaignWriteQueue();
let stopSseSubscription: (() => void) | null = null;

function readInitialSignal(): boolean {
  try {
    return window.localStorage.getItem(SIGNAL_KEY) !== '0';
  } catch {
    return true;
  }
}

export interface CampaignAppState {
  store: CampaignStore;
  mode: AppMode;
  tab: DecodeTab;
  outlineTarget: string;
  focus: FocusTarget;
  briefCollapsed: boolean;
  execSignalOn: boolean;
  ctxLower: boolean;
  feedbackOpen: boolean;
  feedbackFilter: 'pending' | 'all';
  feedbackActive: string;
  feedbackHighlightKey: string;
  /** 从驾驶舱点某位成员时，工作台默认打开这个人 */
  workbenchPerson: string;
  creatingCampaign: boolean;
  drawer: DrawerState;
  toast: ToastState | null;
  undoSnapshot: UndoSnapshot | null;
  saveStatus: string;
  mobileOutlineOpen: boolean;
  orderSaving: boolean;

  // Backend, Auth, Realtime & Admin state
  bootstrapReady: boolean;
  pendingUrlParams: UrlSyncParams | null;
  backendMode: 'online' | 'local';
  apiAvailable: boolean;
  currentUser: AuthUser | null;
  authModalOpen: boolean;
  directoryUsers: AuthUser[];
  directoryPeople: string[];
  conflictMessage: string;
  conflictLatest: CampaignModel | null;
  realtimeNotice: RealtimeEvent | null;
  auditLogs: AuditLogEntry[];
  auditLoading: boolean;
  trashCampaigns: DeletedCampaignSummary[];
  trashLoading: boolean;

  // Backend / Auth / Admin lifecycle
  bootstrap: (initialUrl?: UrlSyncParams) => Promise<void>;
  login: (email: string, password: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  register: (input: {
    email: string;
    name: string;
    password: string;
    department?: string;
  }) => Promise<{ ok: true } | { ok: false; message: string }>;
  logout: () => Promise<void>;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  useLocalOffline: () => void;
  refreshFromServer: () => Promise<void>;
  resolveConflictWithLatest: () => void;
  dismissRealtimeNotice: () => void;
  applyRealtimeRefresh: () => Promise<void>;
  openAuditLogs: () => Promise<void>;
  openTrashDrawer: () => Promise<void>;
  restoreDeletedCampaign: (id: string) => Promise<void>;
  openMembersDrawer: () => Promise<void>;
  changeUserRole: (userId: string, role: UserRole) => Promise<void>;

  // Navigation & shell
  goHome: () => void;
  setMode: (next: AppMode) => void;
  openWorkbenchFor: (name: string) => void;
  setWorkbenchPerson: (name: string) => void;
  setTab: (next: DecodeTab) => void;
  setFocus: (kind: FocusKind, id?: string) => void;
  selectNode: (target: string, switchToWork?: boolean) => void;
  switchCampaign: (index: number) => void;
  jumpToCampaignNode: (
    campaignIndex: number,
    opts?: {
      mode?: AppMode;
      tab?: DecodeTab;
      node?: string;
      focus?: FocusTarget;
      drawer?: DrawerState;
    },
  ) => void;
  addCampaign: () => void;
  submitNewCampaign: (
    values: CampaignModel['campaign'],
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  deleteCampaign: (index: number) => void;
  moveCampaign: (campaignId: string, targetId: string, position: 'before' | 'after') => Promise<void>;
  setCampaignPinned: (campaignId: string, pinned: boolean) => Promise<void>;
  toggleBriefCollapsed: (on?: boolean) => void;
  toggleExecSignal: () => void;
  setCtxLower: (on: boolean) => void;
  setMobileOutlineOpen: (on: boolean) => void;
  syncFromUrl: (params: UrlSyncParams) => void;

  // Feedback
  setFeedbackOpen: (open: boolean) => void;
  setFeedbackFilter: (filter: 'pending' | 'all') => void;
  setFeedbackActive: (key: string) => void;
  saveFeedbackNote: (key: string, note: string) => void;
  openFeedbackInExec: (key: string) => void;
  openFeedbackInDecode: (key: string, target: string) => void;

  // Drawer & Toast
  openDrawer: (drawer: DrawerState) => void;
  closeDrawer: () => void;
  notify: (message: string, undoable?: boolean) => void;
  clearToast: () => void;

  // Decode mutations
  saveEntity: (
    kind: EntityKind,
    id: string,
    values: Record<string, unknown>,
    meta: { battle?: string; parent?: string; gap?: string },
  ) => void;
  deleteNode: (kind: 'goal' | 'battle' | 'task' | 'handoff', id: string) => void;
  undoDelete: () => void;
  moveNode: (kind: 'goal' | 'battle' | 'task' | 'handoff', id: string, step: -1 | 1) => void;
  removeGap: (battleId: string, gapId: string) => void;
  setGuarantee: (battleId: string, value: string) => void;
  advanceHandoff: (id: string, battleId: string, reason?: string) => void;

  // Release & Execution mutations
  doRelease: (note: string) => void;
  reviseRelease: () => void;
  confirmDiscardRevision: () => void;
  setReviewDate: (date: string) => void;
  saveExecutionEntry: (
    kind: 'goal' | 'measure' | 'task',
    itemId: string,
    values: Record<string, string>,
    campaignId?: string,
  ) => void;
  saveAcceptance: (
    taskId: string,
    entry: { kind: 'accept' | 'review'; verdict: AcceptanceVerdict; opinion: string; by: string; byRole: string },
    campaignId?: string,
  ) => void;

  // Context mutations
  saveContextRecord: (id: string | undefined, entry: Omit<ContextRecord, 'id'>) => void;
  deleteContextRecord: (id: string) => void;
  saveContextDoc: (id: string | undefined, entry: Omit<ContextDoc, 'id'>) => void;
  deleteContextDoc: (id: string) => void;

  // Backup import
  confirmImportBackup: (parsed: ParsedBackup, strategy: 'replace' | 'append') => void;
}

function deriveFocusFromOutline(model: CampaignModel, target: string): FocusTarget {
  const tree = indexTree(model);
  if (!target || target === 'brief') return { kind: 'o', id: '' };
  const goal = tree.goal.get(target);
  if (goal) {
    return goal.handoff ? { kind: 'battle', id: goal.handoff.branch.battle.id } : { kind: 'goal', id: target };
  }
  if (tree.battle.get(target)) return { kind: 'battle', id: target };
  const task = tree.task.get(target);
  if (task) return { kind: 'battle', id: task.branch.battle.id };
  const transfer =
    tree.handoff.get(target) ||
    Array.from(tree.handoff.values()).find(({ handoff }) => scopeId(handoff) === target);
  if (transfer) return { kind: 'battle', id: transfer.branch.battle.id };
  return { kind: 'o', id: '' };
}

function accessibleMode(mode: AppMode, state: CampaignAppState): AppMode {
  return mode === 'dashboard' && state.backendMode === 'online' &&
    !canViewDashboard(state.currentUser, state.store.campaigns)
    ? 'my'
    : mode;
}

function connectRealtimeStream(
  get: () => CampaignAppState,
  set: (partial: Partial<CampaignAppState>) => void,
) {
  if (stopSseSubscription) {
    stopSseSubscription();
    stopSseSubscription = null;
  }
  stopSseSubscription = subscribeRemoteEvents((event) => {
    const state = get();
    if (!state.currentUser || state.backendMode !== 'online') return;
    if (event.type === 'campaigns_reordered' && event.order && !state.orderSaving) {
      set(campaignOrderPatch(state, event.order));
      return;
    }
    if (event.actorId === state.currentUser.id) return;
    set({ realtimeNotice: event });
  });
}

function disconnectRealtimeStream() {
  if (stopSseSubscription) {
    stopSseSubscription();
    stopSseSubscription = null;
  }
}

function syncCampaignToCloud(
  nextStore: CampaignStore,
  message: string,
  action: string,
  set: (partial: Partial<CampaignAppState>) => void,
  get: () => CampaignAppState,
  undoable = false,
  campaignIndex = nextStore.active,
) {
  const state = get();
  const seq = (state.toast?.seq || 0) + 1;

  if (state.backendMode === 'online' && state.currentUser) {
    const campaignId = nextStore.campaigns[campaignIndex]?.id;
    set({
      store: nextStore,
      saveStatus: '正在同步云端…',
      toast: { message, undoable, seq },
    });
    if (!campaignId) return;
    writeQueue.enqueue(campaignId, message, action, {
      getCampaign: (id) => get().store.campaigns.find((c) => c.id === id),
      send: updateRemoteCampaign,
      onSuccess: (syncedCampaign) => {
        const cur = get();
        const synced = clone(cur.store);
        const idx = synced.campaigns.findIndex((c) => c.id === syncedCampaign.id);
        if (idx >= 0) {
          // Only overwrite metadata (revisionNo / updatedAt / updatedBy) if more edits are queued,
          // otherwise sync full server payload cleanly.
          if (writeQueue.isBusy(campaignId)) {
            synced.campaigns[idx].revisionNo = syncedCampaign.revisionNo;
            synced.campaigns[idx].updatedAt = syncedCampaign.updatedAt;
            synced.campaigns[idx].updatedBy = syncedCampaign.updatedBy;
          } else {
            synced.campaigns[idx] = { ...syncedCampaign, pinned: synced.campaigns[idx].pinned };
          }
        }
        const keepConflict = cur.conflictMessage && cur.conflictLatest?.id !== campaignId;
        set({
          store: synced,
          saveStatus: keepConflict ? '存在并发冲突' : writeQueue.isBusy(campaignId)
            ? '正在同步云端…'
            : `云端已同步 · r${syncedCampaign.revisionNo || 1}`,
          ...(keepConflict ? {} : { conflictMessage: '', conflictLatest: null }),
        });
      },
      onConflict: (conflictMsg, latest) => {
        set({
          saveStatus: '存在并发冲突',
          conflictMessage: conflictMsg,
          conflictLatest: latest || null,
        });
      },
      onError: (errMsg) => {
        set({
          saveStatus: '云端同步失败',
          toast: { message: errMsg, undoable: false, seq: (get().toast?.seq || 0) + 1 },
        });
        // On 403 forbidden, refresh from server to revert unauthorized optimistic local change
        void get().refreshFromServer();
      },
    });
    return;
  }

  const ok = defaultRepository.save(nextStore);
  set({
    store: nextStore,
    saveStatus: ok ? '已保存到本机' : '本机存储不可用',
    toast: {
      message: ok ? message : '内容只保留在当前页面，本机存储不可用。',
      undoable,
      seq,
    },
  });
}

function updateActiveCampaign(
  get: () => CampaignAppState,
  updater: (draft: CampaignModel) => void,
): CampaignStore {
  const next = clone(get().store);
  const current = next.campaigns[next.active];
  if (current) {
    ensureRelease(current);
    ensureKnowledge(current);
    updater(current);
  }
  return next;
}

function storeWithCampaignOrder(store: CampaignStore, order: CampaignOrderEntry[]): CampaignStore {
  const activeId = store.campaigns[store.active]?.id;
  const remaining = new Map(store.campaigns.map((campaign) => [campaign.id, campaign]));
  const campaigns: CampaignModel[] = [];
  for (const { id, pinned } of order) {
    const campaign = remaining.get(id);
    if (!campaign) continue;
    campaigns.push(Boolean(campaign.pinned) === pinned ? campaign : { ...campaign, pinned });
    remaining.delete(id);
  }
  campaigns.push(...store.campaigns.filter((campaign) => remaining.has(campaign.id)));
  campaigns.sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  return { campaigns, active: Math.max(0, campaigns.findIndex((campaign) => campaign.id === activeId)) };
}

function campaignOrderPatch(state: CampaignAppState, order: CampaignOrderEntry[]): Partial<CampaignAppState> {
  const store = storeWithCampaignOrder(state.store, order);
  if (state.drawer?.type !== 'delete-campaign') return { store };

  const campaignId = state.store.campaigns[state.drawer.index]?.id;
  const index = campaignId ? store.campaigns.findIndex((campaign) => campaign.id === campaignId) : -1;
  return { store, drawer: index >= 0 ? { type: 'delete-campaign', index } : null };
}

async function saveCampaignOrder(
  action: CampaignOrderAction,
  set: (partial: Partial<CampaignAppState>) => void,
  get: () => CampaignAppState,
) {
  const state = get();
  const user = state.backendMode === 'online' ? state.currentUser : null;
  if (state.orderSaving || !canManageCampaignOrder(user)) return;
  const order = state.store.campaigns.flatMap((campaign) =>
    campaign.id ? [{ id: campaign.id, pinned: Boolean(campaign.pinned) }] : [],
  );
  const next = applyCampaignOrder(order, action);
  if (!next || next.every((entry, index) => entry.id === order[index]?.id && entry.pinned === order[index].pinned)) {
    return;
  }

  const message = action.action === 'move' ? '战役顺序已更新' : action.pinned ? '战役已置顶' : '已取消战役置顶';
  if (!user) {
    const store = storeWithCampaignOrder(state.store, next);
    const saved = defaultRepository.save(store);
    set({ store, saveStatus: saved ? '已保存到本机' : '本机存储不可用' });
    get().notify(saved ? message : '顺序仅保留在当前页面，本机存储不可用。');
    return;
  }

  set({ orderSaving: true });
  try {
    const result = await updateRemoteCampaignOrder(action);
    const current = get();
    if (current.backendMode !== 'online' || current.currentUser?.id !== user.id) return;
    if (result.ok) set(campaignOrderPatch(current, result.order));
    get().notify(result.ok ? message : result.message);
  } catch {
    if (get().backendMode === 'online' && get().currentUser?.id === user.id) {
      get().notify('保存战役顺序失败，请重试。');
    }
  } finally {
    set({ orderSaving: false });
  }
}

export const useCampaignStore = create<CampaignAppState>((set, get) => ({
  store: defaultRepository.load(),
  mode: 'decode',
  tab: 'map',
  outlineTarget: 'brief',
  focus: { kind: 'o', id: '' },
  briefCollapsed: false,
  execSignalOn: readInitialSignal(),
  ctxLower: true,
  feedbackOpen: false,
  feedbackFilter: 'pending',
  feedbackActive: '',
  feedbackHighlightKey: '',
  workbenchPerson: '',
  creatingCampaign: false,
  drawer: null,
  toast: null,
  undoSnapshot: null,
  saveStatus: '本机草稿',
  mobileOutlineOpen: false,
  orderSaving: false,

  bootstrapReady: false,
  pendingUrlParams: null,
  backendMode: 'local',
  apiAvailable: false,
  currentUser: null,
  authModalOpen: false,
  directoryUsers: [],
  directoryPeople: [],
  conflictMessage: '',
  conflictLatest: null,
  realtimeNotice: null,
  auditLogs: [],
  auditLoading: false,
  trashCampaigns: [],
  trashLoading: false,

  bootstrap: async (initialUrl) => {
    if (initialUrl) set({ pendingUrlParams: initialUrl });
    const healthy = await checkApiHealth();
    if (!healthy) {
      if (initialUrl) get().syncFromUrl(initialUrl);
      set({
        apiAvailable: false,
        backendMode: 'local',
        saveStatus: '本机模式',
        bootstrapReady: true,
        pendingUrlParams: null,
      });
      return;
    }
    set({ apiAvailable: true });
    const user = await fetchCurrentUser();
    if (!user) {
      if (initialUrl) get().syncFromUrl(initialUrl);
      set({
        authModalOpen: true,
        backendMode: 'local',
        saveStatus: '未登录云端',
        bootstrapReady: true,
      });
      return;
    }
    set({ currentUser: user, backendMode: 'online', authModalOpen: false });
    await get().refreshFromServer();
    const pending = get().pendingUrlParams || initialUrl;
    if (pending) get().syncFromUrl(pending);
    set({ bootstrapReady: true, pendingUrlParams: null });
    connectRealtimeStream(get, set);
  },

  refreshFromServer: async () => {
    try {
      const [campaigns, dir] = await Promise.all([fetchRemoteCampaigns(), fetchRemoteDirectory()]);
      campaigns.forEach((c) => {
        if (c.id) writeQueue.seedRevision(c.id, c.revisionNo);
      });
      const currentStore = get().store;
      const prevActiveId = currentStore.campaigns[currentStore.active]?.id;
      const nextIdx = prevActiveId
        ? Math.max(0, campaigns.findIndex((c) => c.id === prevActiveId))
        : 0;
      const activeRev = campaigns[nextIdx]?.revisionNo;
      set({
        store: { campaigns, active: nextIdx },
        directoryUsers: dir.users,
        directoryPeople: dir.people,
        saveStatus: activeRev ? `云端已同步 · r${activeRev}` : '云端已同步',
        conflictMessage: '',
        conflictLatest: null,
        realtimeNotice: null,
      });
    } catch {
      get().notify('拉取云端数据失败，请检查后端服务状态');
    }
  },

  login: async (email, password) => {
    const res = await loginRemote(email, password);
    if (!res.ok) return res;
    set({
      currentUser: res.user,
      backendMode: 'online',
      authModalOpen: false,
    });
    await get().refreshFromServer();
    const pending = get().pendingUrlParams;
    if (pending) {
      get().syncFromUrl(pending);
      set({ pendingUrlParams: null });
    }
    connectRealtimeStream(get, set);
    get().notify(`欢迎回来，${res.user.name}`);
    return { ok: true };
  },

  register: async (input) => {
    const res = await registerRemote(input);
    if (!res.ok) return res;
    set({
      currentUser: res.user,
      backendMode: 'online',
      authModalOpen: false,
    });
    await get().refreshFromServer();
    connectRealtimeStream(get, set);
    get().notify(`注册成功，已登录为 ${res.user.name}`);
    return { ok: true };
  },

  logout: async () => {
    disconnectRealtimeStream();
    writeQueue.clear();
    await logoutRemote();
    set({
      currentUser: null,
      backendMode: 'local',
      authModalOpen: get().apiAvailable,
      store: defaultRepository.load(),
      directoryUsers: [],
      directoryPeople: [],
      saveStatus: '未登录云端',
      realtimeNotice: null,
      feedbackOpen: false,
      drawer: null,
    });
    get().notify('已退出登录');
  },

  openAuthModal: () => set({ authModalOpen: true }),
  closeAuthModal: () => set({ authModalOpen: false }),

  useLocalOffline: () => {
    disconnectRealtimeStream();
    writeQueue.clear();
    set({
      backendMode: 'local',
      authModalOpen: false,
      store: defaultRepository.load(),
      saveStatus: '本地离线模式',
      realtimeNotice: null,
      bootstrapReady: true,
    });
    get().notify('已切换为本地离线模式，数据保存在当前浏览器');
  },

  resolveConflictWithLatest: () => {
    const state = get();
    if (!state.conflictLatest) {
      void state.refreshFromServer();
      return;
    }
    const nextStore = clone(state.store);
    const idx = nextStore.campaigns.findIndex((c) => c.id === state.conflictLatest!.id);
    if (idx >= 0) {
      nextStore.campaigns[idx] = { ...state.conflictLatest, pinned: nextStore.campaigns[idx].pinned };
    }
    if (state.conflictLatest.id) {
      writeQueue.seedRevision(state.conflictLatest.id, state.conflictLatest.revisionNo);
    }
    set({
      store: nextStore,
      conflictLatest: null,
      conflictMessage: '',
      realtimeNotice: null,
      saveStatus: `云端已同步 · r${state.conflictLatest.revisionNo || 1}`,
    });
    get().notify('已拉取云端最新版本');
  },

  dismissRealtimeNotice: () => set({ realtimeNotice: null }),

  applyRealtimeRefresh: async () => {
    await get().refreshFromServer();
    get().notify('已同步团队最新改动');
  },

  openAuditLogs: async () => {
    set({ drawer: { type: 'audit-logs' }, auditLoading: true });
    const activeId = get().store.campaigns[get().store.active]?.id;
    const logs = await fetchRemoteAuditLogs(activeId);
    set({ auditLogs: logs, auditLoading: false });
  },

  openTrashDrawer: async () => {
    set({ drawer: { type: 'trash-bin' }, trashLoading: true });
    const trashCampaigns = await fetchRemoteTrash();
    set({ trashCampaigns, trashLoading: false });
  },

  restoreDeletedCampaign: async (id) => {
    const restored = await restoreRemoteCampaign(id);
    if (!restored) {
      get().notify('恢复战役失败，请确认权限后重试');
      return;
    }
    await get().refreshFromServer();
    const trashCampaigns = await fetchRemoteTrash();
    set({ trashCampaigns });
    get().notify(`已从回收站恢复「${restored.campaign.title || '未命名战役'}」`);
  },

  openMembersDrawer: async () => {
    set({ drawer: { type: 'member-roles' } });
    const dir = await fetchRemoteDirectory();
    set({ directoryUsers: dir.users, directoryPeople: dir.people });
  },

  changeUserRole: async (userId, role) => {
    const res = await updateRemoteUserRole(userId, role);
    if (!res.ok) {
      get().notify(res.message);
      return;
    }
    const dir = await fetchRemoteDirectory();
    const curUser = get().currentUser;
    set({
      directoryUsers: dir.users,
      directoryPeople: dir.people,
      currentUser: curUser && curUser.id === res.user.id ? res.user : curUser,
    });
    get().notify(`已更新「${res.user.name}」的角色权限`);
  },

  goHome: () => {
    get().switchCampaign(0);
    set({ mode: 'decode', tab: 'map', briefCollapsed: false, feedbackOpen: false });
  },

  setMode: (next) => {
    const state = get();
    const mode = accessibleMode(next, state);
    if (mode === state.mode) return;
    const activeCampaign = state.store.campaigns[state.store.active];
    const nextFocus =
      state.mode === 'decode' && activeCampaign
        ? deriveFocusFromOutline(activeCampaign, state.outlineTarget)
        : state.focus;
    set({
      mode,
      focus: nextFocus,
      outlineTarget: nextFocus.kind === 'o' ? 'brief' : nextFocus.id,
      drawer: null,
      feedbackOpen: mode === 'my' || mode === 'dashboard' ? false : state.feedbackOpen,
    });
    window.scrollTo({ top: 0 });
  },

  openWorkbenchFor: (name) => {
    set({ workbenchPerson: name });
    get().setMode('my');
  },

  setWorkbenchPerson: (name) => set({ workbenchPerson: name }),

  setTab: (next) => {
    set({ tab: next, mobileOutlineOpen: false });
    window.scrollTo({ top: 0 });
  },

  setFocus: (kind, id = '') => {
    set({
      focus: { kind, id },
      outlineTarget: kind === 'o' ? 'brief' : id,
      mobileOutlineOpen: false,
    });
  },

  selectNode: (target, switchToWork = false) => {
    const state = get();
    const model = state.store.campaigns[state.store.active];
    if (!model) return;
    const tree = indexTree(model);
    const key = outlineKey(target, tree);
    const nextFocus = deriveFocusFromOutline(model, key);
    set({
      outlineTarget: key,
      focus: nextFocus,
      tab: switchToWork ? 'work' : state.tab,
      mobileOutlineOpen: false,
      drawer: null,
    });
  },

  switchCampaign: (index) => {
    const state = get();
    const clamped = Math.max(0, Math.min(index, state.store.campaigns.length - 1));
    const nextStore = { ...state.store, active: clamped };
    if (state.backendMode === 'local') defaultRepository.save(nextStore);
    const rev = nextStore.campaigns[clamped]?.revisionNo;
    set({
      store: nextStore,
      outlineTarget: 'brief',
      focus: { kind: 'o', id: '' },
      drawer: null,
      feedbackHighlightKey: '',
      mobileOutlineOpen: false,
      saveStatus: state.backendMode === 'online' ? `云端已同步 · r${rev || 1}` : state.saveStatus,
    });
    window.scrollTo({ top: 0 });
  },

  jumpToCampaignNode: (campaignIndex, opts = {}) => {
    const state = get();
    const clamped = Math.max(0, Math.min(campaignIndex, state.store.campaigns.length - 1));
    const targetModel = state.store.campaigns[clamped];
    if (!targetModel) return;
    const nextStore = { ...state.store, active: clamped };
    if (state.backendMode === 'local') defaultRepository.save(nextStore);

    const nextMode = accessibleMode(opts.mode || state.mode, state);
    const nextTab = opts.tab || state.tab;
    const node = opts.node || 'brief';
    const nextFocus = opts.focus || deriveFocusFromOutline(targetModel, node);

    set({
      store: nextStore,
      mode: nextMode,
      tab: nextTab,
      outlineTarget: node,
      focus: nextFocus,
      drawer: opts.drawer ?? null,
      mobileOutlineOpen: false,
    });
    window.scrollTo({ top: 0 });
  },

  moveCampaign: (campaignId, targetId, position) =>
    saveCampaignOrder({ action: 'move', campaignId, targetId, position }, set, get),

  setCampaignPinned: (campaignId, pinned) =>
    saveCampaignOrder({ action: 'pin', campaignId, pinned }, set, get),

  addCampaign: () => {
    const { backendMode, currentUser, creatingCampaign } = get();
    if (creatingCampaign) return;
    if (backendMode === 'online' && (!currentUser || !canCreateCampaign(currentUser))) {
      get().notify('当前账号无权新增战役。');
      return;
    }
    set({ drawer: { type: 'create-campaign' }, mobileOutlineOpen: false });
  },

  submitNewCampaign: async (values) => {
    const state = get();
    const { drawer, backendMode, currentUser } = state;
    if (drawer?.type !== 'create-campaign' || state.creatingCampaign) {
      return { ok: false, message: '当前无法提交新战役。' };
    }
    if (backendMode === 'online' && (!currentUser || !canCreateCampaign(currentUser))) {
      return { ok: false, message: '当前账号无权新增战役。' };
    }
    const title = values.title.trim();
    if (!title) return { ok: false, message: '请输入战役名称。' };

    const draft = blankCampaign(title);
    const defaultOwner = backendMode === 'online' ? currentUser?.name ?? '' : '';
    draft.campaign = { ...values, title, owner: values.owner.trim() || defaultOwner };

    set({ creatingCampaign: true });
    try {
      let created = draft;
      if (backendMode === 'online') {
        const result = await createRemoteCampaign(draft).catch(() => ({
          ok: false as const,
          message: '暂时无法确认创建结果，请先核对战役列表再重试。',
        }));
        if (!result.ok) return result;
        created = result.campaign;
      }

      const current = get();
      if (current.backendMode !== backendMode || current.currentUser?.id !== currentUser?.id) {
        return { ok: false, message: '登录状态已变化，请核对战役列表。' };
      }
      const campaigns = current.store.campaigns.slice();
      let index = campaigns.findIndex((campaign) => campaign.id === created.id);
      if (index === -1) {
        index = campaigns.length;
        campaigns.push(created);
      }
      const selected = campaigns[index];
      const stillCreating = current.drawer === drawer;
      const nextStore = { campaigns, active: stillCreating ? index : current.store.active };
      if (backendMode === 'local' && !defaultRepository.save(nextStore)) {
        return { ok: false, message: '本机存储不可用，请检查浏览器设置后重试。' };
      }
      if (backendMode === 'online' && selected.id) {
        writeQueue.seedRevision(selected.id, selected.revisionNo);
      }

      if (stillCreating) {
        set({
          store: nextStore,
          mode: 'decode',
          tab: 'work',
          outlineTarget: 'brief',
          focus: { kind: 'o', id: '' },
          feedbackOpen: false,
          feedbackHighlightKey: '',
          drawer: null,
          saveStatus: backendMode === 'online' ? `云端已同步 · r${selected.revisionNo || 1}` : '已保存到本机',
        });
        window.scrollTo({ top: 0 });
      } else {
        set({ store: nextStore });
      }
      get().notify(`已创建战役「${title}」`);
      return { ok: true };
    } finally {
      set({ creatingCampaign: false });
    }
  },

  deleteCampaign: (index) => {
    const state = get();
    if (state.store.campaigns.length < 2) return;
    const target = state.store.campaigns[index];
    if (!target) return;

    if (state.backendMode === 'online' && state.currentUser && target.id) {
      const deletedId = target.id;
      void deleteRemoteCampaign(deletedId).then((res) => {
        if (!res.ok) {
          get().notify(res.message);
          return;
        }
        writeQueue.clear(deletedId);
        const cur = get();
        const nextStore = clone(cur.store);
        const idx = nextStore.campaigns.findIndex((c) => c.id === deletedId);
        if (idx >= 0) nextStore.campaigns.splice(idx, 1);
        nextStore.active = Math.min(cur.store.active, nextStore.campaigns.length - 1);
        set({
          store: nextStore,
          drawer: null,
          outlineTarget: 'brief',
          focus: { kind: 'o', id: '' },
          undoSnapshot: {
            kind: 'remote-campaign-delete',
            payload: '',
            outlineTarget: 'brief',
            deletedCampaignId: deletedId,
          },
        });
        get().notify(`已删除战役「${target.campaign.title || '未命名战役'}」`, true);
      });
      return;
    }

    const undo: UndoSnapshot = {
      kind: 'store',
      payload: JSON.stringify(state.store),
      outlineTarget: state.outlineTarget,
    };
    const nextStore = clone(state.store);
    nextStore.campaigns.splice(index, 1);
    nextStore.active = Math.min(state.store.active, nextStore.campaigns.length - 1);
    set({
      undoSnapshot: undo,
      drawer: null,
      outlineTarget: 'brief',
      focus: { kind: 'o', id: '' },
    });
    syncCampaignToCloud(
      nextStore,
      `已删除战役「${target.campaign.title || '未命名战役'}」`,
      'CAMPAIGN_DELETED',
      set,
      get,
      true,
    );
  },

  toggleBriefCollapsed: (on) =>
    set((s) => ({ briefCollapsed: typeof on === 'boolean' ? on : !s.briefCollapsed })),

  toggleExecSignal: () => {
    const next = !get().execSignalOn;
    try {
      window.localStorage.setItem(SIGNAL_KEY, next ? '1' : '0');
    } catch {
      /* ignore */
    }
    set({ execSignalOn: next });
  },

  setCtxLower: (on) => set({ ctxLower: on }),
  setMobileOutlineOpen: (on) => set({ mobileOutlineOpen: on }),

  syncFromUrl: ({ campaignId, mode, tab, node, person }) => {
    const state = get();
    const partial: Partial<CampaignAppState> = {};
    let activeIdx = state.store.active;
    if (campaignId) {
      const idx = state.store.campaigns.findIndex((c) => c.id === campaignId);
      if (idx >= 0 && idx !== state.store.active) {
        activeIdx = idx;
        partial.store = { ...state.store, active: idx };
      }
    }
    if (mode === 'decode' || mode === 'exec' || mode === 'context' || mode === 'my' || mode === 'dashboard') {
      partial.mode = accessibleMode(mode, state);
    }
    if (tab && ['map', 'work', 'overview', 'people', 'draft', 'house'].includes(tab)) {
      partial.tab = tab as DecodeTab;
    }
    if (node) {
      const model = state.store.campaigns[activeIdx];
      if (model) {
        const nextFocus = deriveFocusFromOutline(model, node);
        partial.outlineTarget = node;
        partial.focus = nextFocus;
      }
    }
    if (person) partial.workbenchPerson = person;
    if (Object.keys(partial).length) set(partial);
  },

  setFeedbackOpen: (open) => set({ feedbackOpen: open }),
  setFeedbackFilter: (filter) => set({ feedbackFilter: filter }),
  setFeedbackActive: (key) => set({ feedbackActive: key }),

  saveFeedbackNote: (key, note) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      draft.feedback ||= {};
      draft.feedback[key] = { ...(draft.feedback[key] || {}), note: note.trim() };
    });
    syncCampaignToCloud(nextStore, '已保存处理说明', 'FEEDBACK_NOTE_UPDATED', set, get);
  },

  openFeedbackInExec: (key) => {
    const state = get();
    const model = state.store.campaigns[state.store.active];
    const idx = model ? execIndexOf(model) : null;
    const [kind, itemId] = key.split(':');
    let focus: FocusTarget = { kind: 'o', id: '' };
    if (idx) {
      if (kind === 'measure') focus = { kind: 'battle', id: itemId };
      else if (kind === 'task') {
        const bId = taskBattleId(idx, itemId);
        focus = bId ? { kind: 'battle', id: bId } : { kind: 'o', id: '' };
      } else if (idx.top.groups.some(({ goal }) => goal.id === itemId)) {
        focus = { kind: 'goal', id: itemId };
      } else {
        for (const { node } of idx.nodes.values()) {
          if (node.lowers.some((lower) => lower.groups.some(({ goal }) => goal.id === itemId))) {
            focus = { kind: 'battle', id: node.battle.id };
            break;
          }
        }
      }
    }
    set({
      mode: 'exec',
      focus,
      outlineTarget: focus.kind === 'o' ? 'brief' : focus.id,
      feedbackActive: key,
      feedbackHighlightKey: key,
      drawer: null,
    });
  },

  openFeedbackInDecode: (key, target) => {
    const state = get();
    const model = state.store.campaigns[state.store.active];
    if (!model) return;
    const tree = indexTree(model);
    const exists = Boolean(tree.goal.get(target) || tree.battle.get(target) || tree.task.get(target));
    const nextTarget = exists ? target : 'brief';
    set({
      mode: 'decode',
      tab: 'work',
      outlineTarget: nextTarget,
      focus: deriveFocusFromOutline(model, nextTarget),
      feedbackActive: key,
      drawer: null,
    });
    if (!exists) get().notify('当前解码里已经没有这一项（可能在修订中删掉了）。');
  },

  openDrawer: (drawer) => set({ drawer }),
  closeDrawer: () => {
    const { drawer, creatingCampaign } = get();
    if (drawer?.type === 'create-campaign' && creatingCampaign) return;
    set({ drawer: null });
  },

  notify: (message, undoable = false) =>
    set((s) => ({ toast: { message, undoable, seq: (s.toast?.seq || 0) + 1 } })),

  clearToast: () => set({ toast: null }),

  saveEntity: (kind, id, values, { battle = '', parent = '', gap: gapId = '' }) => {
    let nextTarget = id || 'brief';
    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      const current = id || kind === 'campaign' ? locateNode(draft, tree, kind, id) : undefined;
      if (current && typeof current === 'object') {
        Object.assign(current, values);
        if (kind === 'gap' && battle) nextTarget = battle;
      } else {
        const newId = makeId(kind);
        nextTarget = newId;
        if (kind === 'goal') {
          const entry: Goal = { ...blankGoal(newId), ...(values as Partial<Goal>), id: newId };
          const owner = parent ? (locateNode(draft, tree, 'handoff', parent) as Handoff | undefined) : undefined;
          (owner ? owner.goals : draft.goals).push(entry);
        } else if (kind === 'battle') {
          const entry: Battle = { ...blankBattle(newId), ...(values as Partial<Battle>), id: newId, tasks: [], handoffs: [], gaps: [] };
          const handoff = parent ? (locateNode(draft, tree, 'handoff', parent) as Handoff | undefined) : undefined;
          (handoff ? handoff.battles : draft.battles).push(entry);
        } else if (kind === 'task') {
          const entry: Task = { ...blankTask(newId), ...(values as Partial<Task>), id: newId, subtasks: [] };
          const parentTask = parent ? (locateNode(draft, tree, 'task', parent) as Task | undefined) : undefined;
          if (parentTask) parentTask.subtasks.push(entry);
          else {
            const ownerBattle = locateNode(draft, tree, 'battle', battle) as Battle | undefined;
            ownerBattle?.tasks.push(entry);
          }
          if (gapId) {
            const gapObj = locateNode(draft, tree, 'gap', gapId) as Gap | undefined;
            if (gapObj) gapObj.taskId = newId;
          }
        } else if (kind === 'handoff') {
          const entry: Handoff = { ...blankHandoff(newId), ...(values as Partial<Handoff>), id: newId, goals: [], battles: [] };
          const ownerBattle = locateNode(draft, tree, 'battle', battle) as Battle | undefined;
          ownerBattle?.handoffs.push(entry);
        } else if (kind === 'gap') {
          const entry: Gap = { ...blankGap(newId), ...(values as Partial<Gap>), id: newId };
          const ownerBattle = locateNode(draft, tree, 'battle', battle) as Battle | undefined;
          ownerBattle?.gaps.push(entry);
          nextTarget = battle;
        }
      }
    });

    const activeModel = nextStore.campaigns[nextStore.active];
    set({
      drawer: null,
      outlineTarget: nextTarget,
      focus: deriveFocusFromOutline(activeModel, nextTarget),
    });
    syncCampaignToCloud(nextStore, `已保存${ENTITY_LABEL[kind]}`, `SAVE_${kind.toUpperCase()}`, set, get);
  },

  deleteNode: (kind, id) => {
    const state = get();
    const active = state.store.campaigns[state.store.active];
    if (!active) return;
    const undo: UndoSnapshot = {
      kind: 'campaign',
      payload: JSON.stringify(active),
      outlineTarget: state.outlineTarget,
    };

    let deletedLabel = '';
    let parentTarget = 'brief';
    let fallbackCtx: { kind: 'o' | 'battle' | 'task'; target: string } = { kind: 'o', target: '' };

    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      const item = locateNode(draft, tree, kind, id) as Goal | Battle | Task | Handoff | undefined;
      if (!item) return;

      let container: Array<{ id: string }> | null = null;
      if (kind === 'goal') {
        const gEntry = tree.goal.get(id)!;
        container = gEntry.handoff ? gEntry.handoff.handoff.goals : draft.goals;
        parentTarget = gEntry.handoff ? handoffTarget(gEntry.handoff.handoff) : 'brief';
        deletedLabel = (item as Goal).title;
      } else if (kind === 'battle') {
        const bEntry = tree.battle.get(id)!;
        container = bEntry.source ? bEntry.source.handoff.battles : draft.battles;
        parentTarget = bEntry.source ? handoffTarget(bEntry.source.handoff) : (item as Battle).goalId || 'brief';
        fallbackCtx = bEntry.source
          ? { kind: 'battle', target: bEntry.source.branch.battle.id }
          : { kind: 'o', target: '' };
        deletedLabel = (item as Battle).title;
      } else if (kind === 'task') {
        const tEntry = tree.task.get(id)!;
        container = tEntry.parent ? tEntry.parent.task.subtasks : tEntry.branch.battle.tasks;
        parentTarget = tEntry.parent?.task.id || tEntry.branch.battle.id;
        fallbackCtx = tEntry.parent
          ? { kind: 'task', target: tEntry.parent.task.id }
          : { kind: 'battle', target: tEntry.branch.battle.id };
        deletedLabel = (item as Task).title;
      } else if (kind === 'handoff') {
        const hEntry = tree.handoff.get(id)!;
        container = hEntry.branch.battle.handoffs;
        parentTarget = hEntry.branch.battle.id;
        fallbackCtx = { kind: 'battle', target: hEntry.branch.battle.id };
        deletedLabel = (item as Handoff).team;
      }

      if (!container) return;
      const removed = collectSubtreeIds(kind, item);
      const idx = container.findIndex((entry) => entry.id === id);
      if (idx >= 0) container.splice(idx, 1);

      if (kind === 'goal') {
        const owner = tree.goal.get(id)?.handoff?.handoff;
        (owner ? owner.battles : draft.battles).forEach((b) => {
          if (b.goalId === id) b.goalId = '';
        });
      }

      for (const { battle } of tree.battle.values()) {
        battle.gaps.forEach((gap) => {
          if (removed.tasks.has(gap.taskId)) gap.taskId = '';
        });
      }

      const knowledge = ensureKnowledge(draft);
      const reparent = (entry: { kind: 'o' | 'battle' | 'task'; target: string }) => {
        if (
          (entry.kind === 'battle' && removed.battles.has(entry.target)) ||
          (entry.kind === 'task' && removed.tasks.has(entry.target))
        ) {
          entry.kind = fallbackCtx.kind;
          entry.target = fallbackCtx.target;
        }
      };
      knowledge.records.forEach(reparent);
      knowledge.docs.forEach(reparent);
      pruneOrphanMeta(draft);
    });

    const nextActive = nextStore.campaigns[nextStore.active];
    set({
      undoSnapshot: undo,
      drawer: null,
      outlineTarget: parentTarget,
      focus: deriveFocusFromOutline(nextActive, parentTarget),
    });
    syncCampaignToCloud(
      nextStore,
      `已删除${ENTITY_LABEL[kind]}「${deletedLabel || '未命名'}」`,
      `DELETE_${kind.toUpperCase()}`,
      set,
      get,
      true,
    );
  },

  undoDelete: () => {
    const state = get();
    const snap = state.undoSnapshot;
    if (!snap) return;
    if (snap.kind === 'remote-campaign-delete' && snap.deletedCampaignId) {
      const id = snap.deletedCampaignId;
      set({ undoSnapshot: null });
      void restoreRemoteCampaign(id).then(async (restored) => {
        if (restored) {
          await get().refreshFromServer();
          get().notify('已撤销删除并恢复战役');
        }
      });
      return;
    }
    if (snap.kind === 'store') {
      const restoredStore = JSON.parse(snap.payload) as CampaignStore;
      set({ undoSnapshot: null, outlineTarget: 'brief', focus: { kind: 'o', id: '' } });
      syncCampaignToCloud(restoredStore, '已撤销删除', 'UNDO_DELETE', set, get);
      return;
    }
    const restoredCampaign = JSON.parse(snap.payload) as CampaignModel;
    const nextStore = clone(state.store);
    restoredCampaign.revisionNo = nextStore.campaigns[nextStore.active]?.revisionNo;
    nextStore.campaigns[nextStore.active] = restoredCampaign;
    set({
      undoSnapshot: null,
      outlineTarget: snap.outlineTarget,
      focus: deriveFocusFromOutline(restoredCampaign, snap.outlineTarget),
    });
    syncCampaignToCloud(nextStore, '已撤销删除', 'UNDO_DELETE', set, get);
  },

  moveNode: (kind, id, step) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      let list: Array<{ id: string; goalId?: string }> | null = null;
      if (kind === 'goal') {
        const entry = tree.goal.get(id);
        list = entry ? (entry.handoff ? entry.handoff.handoff.goals : draft.goals) : null;
      } else if (kind === 'battle') {
        const branch = tree.battle.get(id);
        list = branch ? (branch.source ? branch.source.handoff.battles : draft.battles) : null;
      } else if (kind === 'task') {
        const entry = tree.task.get(id);
        list = entry ? (entry.parent ? entry.parent.task.subtasks : entry.branch.battle.tasks) : null;
      } else if (kind === 'handoff') {
        list = tree.handoff.get(id)?.branch.battle.handoffs || null;
      }
      if (!list) return;
      const siblings =
        kind === 'battle'
          ? list.filter((item) => item.goalId === list!.find((b) => b.id === id)?.goalId)
          : list;
      const pos = siblings.findIndex((item) => item.id === id);
      const neighbour = siblings[pos + step];
      if (pos < 0 || !neighbour) return;
      const a = list.indexOf(siblings[pos]);
      const b = list.indexOf(neighbour);
      [list[a], list[b]] = [list[b], list[a]];
    });
    syncCampaignToCloud(nextStore, step < 0 ? '已上移' : '已下移', 'REORDER_NODE', set, get);
  },

  removeGap: (battleId, gapId) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      const battle = locateNode(draft, tree, 'battle', battleId) as Battle | undefined;
      if (battle) battle.gaps = battle.gaps.filter((g) => g.id !== gapId);
    });
    syncCampaignToCloud(nextStore, '已删除保障事项', 'DELETE_GAP', set, get);
  },

  setGuarantee: (battleId, value) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      const battle = locateNode(draft, tree, 'battle', battleId) as Battle | undefined;
      if (battle) battle.guarantee = value;
    });
    syncCampaignToCloud(
      nextStore,
      value ? '已标记：资源保障与协同已对齐，无需保障' : '已撤销',
      'UPDATE_GUARANTEE',
      set,
      get,
    );
  },

  advanceHandoff: (id, battleId, reason = '') => {
    let nextLabel = '';
    const nextStore = updateActiveCampaign(get, (draft) => {
      const tree = indexTree(draft);
      const handoff = locateNode(draft, tree, 'handoff', id) as Handoff | undefined;
      if (!handoff) return;
      if (reason) {
        handoff.status = 'returned';
        handoff.reason = reason;
        nextLabel = '已退回承接';
        return;
      }
      const next = HANDOFF_NEXT[handoff.status];
      if (!next) return;
      handoff.status = next[1] as HandoffStatus;
      nextLabel = `状态已更新：${next[0]}`;
    });
    set({ drawer: { type: 'read-handoff', id, battle: battleId } });
    if (nextLabel) syncCampaignToCloud(nextStore, nextLabel, 'HANDOFF_STATUS_CHANGED', set, get);
  },

  doRelease: (note) => {
    const state = get();
    const nextStore = clone(state.store);
    const updated = finalizeRelease(nextStore.campaigns[nextStore.active], note);
    nextStore.campaigns[nextStore.active] = updated;
    set({ drawer: null });
    syncCampaignToCloud(
      nextStore,
      `已定稿 v${updated.release?.version}，解码改为只读`,
      'RELEASE_FINALIZED',
      set,
      get,
    );
  },

  reviseRelease: () => {
    const state = get();
    const nextStore = clone(state.store);
    const updated = startRevision(nextStore.campaigns[nextStore.active]);
    nextStore.campaigns[nextStore.active] = updated;
    syncCampaignToCloud(
      nextStore,
      `已发起修订：改完点「定稿 v${(updated.release?.version || 0) + 1}」`,
      'RELEASE_REVISING',
      set,
      get,
    );
  },

  confirmDiscardRevision: () => {
    const state = get();
    const nextStore = clone(state.store);
    const updated = discardRevision(nextStore.campaigns[nextStore.active]);
    nextStore.campaigns[nextStore.active] = updated;
    set({ drawer: null, outlineTarget: 'brief', focus: { kind: 'o', id: '' } });
    syncCampaignToCloud(
      nextStore,
      `已放弃修订，恢复到 v${updated.release?.version}`,
      'RELEASE_REVISION_DISCARDED',
      set,
      get,
    );
  },

  setReviewDate: (date) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      ensureRelease(draft);
      draft.execution!.reviewDate = date;
    });
    syncCampaignToCloud(nextStore, '已更新检视日期', 'EXECUTION_REVIEW_DATE', set, get);
  },

  saveExecutionEntry: (kind, itemId, values, campaignId) => {
    const { store, drawer, notify } = get();
    const campaignIndex = campaignId === undefined
      ? store.active
      : store.campaigns.findIndex((campaign) => campaign.id === campaignId);
    const campaign = store.campaigns[campaignIndex];
    if (!campaign?.release?.snapshot) {
      notify('该战役的定稿已不可用');
      return;
    }

    const draft = clone(campaign);
    ensureRelease(draft);
    const bucket = kind === 'task' ? 'tasks' : kind === 'measure' ? 'measures' : 'goals';
    const targetMap = draft.execution![bucket] as Record<string, Record<string, string>>;
    targetMap[itemId] = { ...(targetMap[itemId] || {}), ...values };
    const campaigns = store.campaigns.slice();
    campaigns[campaignIndex] = draft;

    set({ drawer: null });
    syncCampaignToCloud(
      { ...store, campaigns },
      drawer?.type === 'exec-edit' && drawer.intent === 'acceptance' ? '已保存验收结果' : '已保存回填结果',
      `EXECUTION_${kind.toUpperCase()}_UPDATED`,
      set,
      get,
      false,
      campaignIndex,
    );
  },

  saveAcceptance: (taskId, entry, campaignId) => {
    const { store, notify } = get();
    const campaignIndex = campaignId === undefined
      ? store.active
      : store.campaigns.findIndex((campaign) => campaign.id === campaignId);
    const campaign = store.campaigns[campaignIndex];
    if (!campaign?.release?.snapshot) {
      notify('该战役的定稿已不可用');
      return;
    }
    const draft = clone(campaign);
    ensureRelease(draft);
    const rec = { ...(draft.execution!.tasks[taskId] || {}) };
    const list = (rec.acceptances || []).slice();
    const last = list[list.length - 1];
    const accepts = list.filter((a) => a.kind === 'accept').length;
    const today = new Date().toISOString().slice(0, 10);
    list.push({
      id: makeId('acc'),
      kind: entry.kind,
      round: entry.kind === 'accept' ? accepts + 1 : Math.max(accepts, 1),
      verdict: entry.verdict,
      opinion: entry.opinion,
      by: entry.by,
      byRole: entry.byRole,
      at: today,
      ...(entry.kind === 'review' && last ? { prev: last.verdict } : {}),
    });
    rec.acceptances = list;
    rec.status = entry.verdict === 'failed' ? 'failed' : 'passed';
    rec.result = entry.opinion;
    draft.execution!.tasks[taskId] = rec;
    const campaigns = store.campaigns.slice();
    campaigns[campaignIndex] = draft;
    set({ drawer: null });
    syncCampaignToCloud(
      { ...store, campaigns },
      entry.kind === 'review' ? '已记录复核结论' : '已记录验收结论',
      entry.kind === 'review' ? 'EXECUTION_TASK_REVIEWED' : 'EXECUTION_TASK_ACCEPTED',
      set,
      get,
      false,
      campaignIndex,
    );
  },

  saveContextRecord: (id, entry) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const k = ensureKnowledge(draft);
      const normalized: ContextRecord = {
        ...entry,
        id: id || makeId('kr'),
        status: entry.type === 'blocker' ? entry.status || 'open' : '',
      };
      const existing = id ? k.records.find((r) => r.id === id) : undefined;
      if (existing) Object.assign(existing, normalized);
      else k.records.push(normalized);
    });
    set({ drawer: null });
    syncCampaignToCloud(nextStore, '已记下这一条', 'CONTEXT_RECORD_SAVED', set, get);
  },

  deleteContextRecord: (id) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const k = ensureKnowledge(draft);
      k.records = k.records.filter((r) => r.id !== id);
    });
    set({ drawer: null });
    syncCampaignToCloud(nextStore, '已删除这条记录', 'CONTEXT_RECORD_DELETED', set, get);
  },

  saveContextDoc: (id, entry) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const k = ensureKnowledge(draft);
      const normalized: ContextDoc = { ...entry, id: id || makeId('kd') };
      const existing = id ? k.docs.find((d) => d.id === id) : undefined;
      if (existing) Object.assign(existing, normalized);
      else k.docs.push(normalized);
    });
    set({ drawer: null });
    syncCampaignToCloud(nextStore, '已挂上资料', 'CONTEXT_DOC_SAVED', set, get);
  },

  deleteContextDoc: (id) => {
    const nextStore = updateActiveCampaign(get, (draft) => {
      const k = ensureKnowledge(draft);
      k.docs = k.docs.filter((d) => d.id !== id);
    });
    set({ drawer: null });
    syncCampaignToCloud(nextStore, '已删除这条资料', 'CONTEXT_DOC_DELETED', set, get);
  },

  confirmImportBackup: (parsed, strategy) => {
    const state = get();
    if (state.backendMode === 'online' && state.currentUser) {
      const payload =
        parsed.kind === 'store'
          ? JSON.parse(serializeStorePayload(parsed.store))
          : JSON.parse(serializeSingleCampaignPayload(parsed.campaign));
      set({ drawer: null });
      void importRemoteBackup(payload, strategy).then((res) => {
        if (!res.ok) {
          get().notify(res.message);
          return;
        }
        const campaigns = res.campaigns;
        campaigns.forEach((c) => {
          if (c.id) writeQueue.seedRevision(c.id, c.revisionNo);
        });
        set({
          store: { campaigns, active: campaigns.length - 1 },
          outlineTarget: 'brief',
          focus: { kind: 'o', id: '' },
          saveStatus: `云端已同步 · r${campaigns[campaigns.length - 1]?.revisionNo || 1}`,
        });
        get().notify(strategy === 'append' ? '已追加导入到云端' : '已全量替换云端战役');
      });
      return;
    }

    let nextStore: CampaignStore;
    if (parsed.kind === 'store' && strategy === 'replace') {
      nextStore = clone(parsed.store);
    } else if (parsed.kind === 'store' && strategy === 'append') {
      nextStore = clone(state.store);
      parsed.store.campaigns.forEach((c) => {
        const copy = clone(c);
        copy.id = makeId('campaign');
        nextStore.campaigns.push(copy);
      });
      nextStore.active = nextStore.campaigns.length - 1;
    } else {
      const single = clone((parsed as { kind: 'single'; campaign: CampaignModel }).campaign);
      single.id = makeId('campaign');
      if (strategy === 'replace') {
        nextStore = { campaigns: [single], active: 0 };
      } else {
        nextStore = clone(state.store);
        nextStore.campaigns.push(single);
        nextStore.active = nextStore.campaigns.length - 1;
      }
    }
    set({ drawer: null, outlineTarget: 'brief', focus: { kind: 'o', id: '' } });
    syncCampaignToCloud(
      storeWithCampaignOrder(nextStore, []),
      strategy === 'append' ? '已追加导入战役' : '已导入备份',
      'BACKUP_IMPORTED',
      set,
      get,
    );
  },
}));
