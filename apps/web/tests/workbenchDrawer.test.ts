import { afterEach, describe, expect, it, vi } from 'vitest';
import { clone, execIndexOf, seedStore } from '@ogsmt/domain';
import { updateRemoteCampaign } from '../src/adapters/apiClient';
import { useCampaignStore } from '../src/store/useCampaignStore';

vi.mock('../src/adapters/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/adapters/apiClient')>(),
  updateRemoteCampaign: vi.fn(),
}));

const originalState = useCampaignStore.getState();

function setupCampaigns() {
  const first = { ...seedStore().campaigns[0], id: 'workbench-first' };
  const second = { ...clone(first), id: 'workbench-second' };
  const taskId = execIndexOf(first)!.all[0].task.id;
  useCampaignStore.setState({
    store: { campaigns: [first, second], active: 0 },
    mode: 'my',
    backendMode: 'local',
    currentUser: null,
    drawer: null,
  });
  return { first, second, taskId };
}

describe('workbench execution drawer', () => {
  afterEach(() => {
    useCampaignStore.setState(originalState);
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('closes back to the workbench and saves the correct campaign after the list is reordered', () => {
    const localSave = vi.fn();
    vi.stubGlobal('window', { localStorage: { setItem: localSave } });
    const { first, second, taskId } = setupCampaigns();
    const { openDrawer, closeDrawer, saveExecutionEntry } = useCampaignStore.getState();
    const drawer = { type: 'exec-edit', kind: 'task', id: taskId, campaignId: second.id } as const;

    openDrawer(drawer);
    expect(useCampaignStore.getState()).toMatchObject({ mode: 'my', store: { active: 0 } });
    closeDrawer();
    expect(localSave).not.toHaveBeenCalled();

    openDrawer(drawer);
    useCampaignStore.setState({ store: { campaigns: [second, first], active: 1 } });
    saveExecutionEntry('task', taskId, { evidence: '跨战役回填' }, second.id);

    const { drawer: savedDrawer, mode, store } = useCampaignStore.getState();
    expect(savedDrawer).toBeNull();
    expect(mode).toBe('my');
    expect(store.campaigns[store.active]).toBe(first);
    expect(store.campaigns[0].execution?.tasks[taskId].evidence).toBe('跨战役回填');
    expect(localSave).toHaveBeenCalledOnce();
  });

  it('sends back-to-back saves to their own cloud campaigns without switching the active campaign', async () => {
    const { first, second, taskId } = setupCampaigns();
    useCampaignStore.setState({
      backendMode: 'online',
      currentUser: { id: 'member', email: 'member@example.invalid', name: '执行成员', department: '', role: 'member' },
    });
    vi.mocked(updateRemoteCampaign).mockImplementation(async (campaign) => ({
      ok: true,
      campaign: { ...campaign, revisionNo: 2 },
    }));
    const { saveExecutionEntry } = useCampaignStore.getState();
    saveExecutionEntry('task', taskId, { evidence: '第二场' }, second.id);
    saveExecutionEntry('task', taskId, { evidence: '第一场' }, first.id);

    expect(vi.mocked(updateRemoteCampaign).mock.calls.map(([campaign]) => [
      campaign.id,
      campaign.execution?.tasks[taskId].evidence,
    ])).toEqual([[second.id, '第二场'], [first.id, '第一场']]);

    await vi.waitFor(() => {
      const { mode, store } = useCampaignStore.getState();
      expect(mode).toBe('my');
      expect(store.active).toBe(0);
      expect(store.campaigns.map((campaign) => campaign.execution?.tasks[taskId].evidence))
        .toEqual(['第一场', '第二场']);
      expect(store.campaigns.every((campaign) => campaign.revisionNo === 2)).toBe(true);
    });
  });
});
