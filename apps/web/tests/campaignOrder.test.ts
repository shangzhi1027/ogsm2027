import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedStore, STORAGE_KEY } from '@ogsmt/domain';
import * as api from '../src/adapters/apiClient';
import { useCampaignStore } from '../src/store/useCampaignStore';

describe('campaign list ordering', () => {
  const storage = new Map<string, string>();
  const healthId = 'campaign-health';
  const travelId = 'campaign-travel';
  const financeId = 'campaign-finance';

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    });
    useCampaignStore.setState({
      store: { ...seedStore(), active: 1 },
      backendMode: 'local',
      currentUser: null,
      orderSaving: false,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('persists offline drag and pin order while keeping the active campaign', async () => {
    const { moveCampaign, setCampaignPinned } = useCampaignStore.getState();
    await setCampaignPinned(financeId, true);
    await moveCampaign(healthId, travelId, 'after');

    const { store } = useCampaignStore.getState();
    expect(store.campaigns.map((campaign) => campaign.id)).toEqual([financeId, travelId, healthId]);
    expect(store.campaigns[store.active].id).toBe(travelId);
    const saved = JSON.parse(storage.get(STORAGE_KEY)!);
    expect(saved.campaigns.map((campaign: { id: string }) => campaign.id)).toEqual([financeId, travelId, healthId]);
    expect(saved.campaigns[0].pinned).toBe(true);
    expect(saved.active).toBe(1);
  });

  it('merges online ordering metadata into the current drafts', async () => {
    const update = vi.spyOn(api, 'updateRemoteCampaignOrder').mockImplementation(async () => {
      const { store } = useCampaignStore.getState();
      const campaigns = [...store.campaigns];
      const selected = campaigns[store.active];
      campaigns[store.active] = { ...selected, campaign: { ...selected.campaign, purpose: '待同步的草稿' } };
      useCampaignStore.setState({ store: { ...store, campaigns } });
      return {
        ok: true,
        order: [
          { id: travelId, pinned: true },
          { id: healthId, pinned: false },
          { id: financeId, pinned: false },
        ],
      };
    });
    useCampaignStore.setState({
      backendMode: 'online',
      currentUser: { id: 'admin', email: 'admin@example.invalid', name: '管理员', role: 'admin', department: '' },
    });

    await useCampaignStore.getState().setCampaignPinned(travelId, true);

    const { store, orderSaving } = useCampaignStore.getState();
    expect(update).toHaveBeenCalledWith({ action: 'pin', campaignId: travelId, pinned: true });
    expect(store.active).toBe(0);
    expect(store.campaigns[0]).toMatchObject({ id: travelId, pinned: true, campaign: { purpose: '待同步的草稿' } });
    expect(orderSaving).toBe(false);
  });
});
