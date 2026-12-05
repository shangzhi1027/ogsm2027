import { afterEach, describe, expect, it, vi } from 'vitest';
import { blankCampaign, seedStore } from '@ogsmt/domain';
import { createRemoteCampaign } from '../src/adapters/apiClient';
import { useCampaignStore } from '../src/store/useCampaignStore';

vi.mock('../src/adapters/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/adapters/apiClient')>(),
  createRemoteCampaign: vi.fn(),
}));

const originalState = useCampaignStore.getState();
const admin = {
  id: 'admin',
  email: 'admin@example.invalid',
  name: '战略管理员',
  department: '',
  role: 'admin',
} as const;

function setup(online = false) {
  const store = seedStore();
  const localSave = vi.fn();
  vi.stubGlobal('window', { localStorage: { setItem: localSave }, scrollTo: vi.fn() });
  useCampaignStore.setState({
    store,
    mode: 'exec',
    backendMode: online ? 'online' : 'local',
    currentUser: online ? admin : null,
    drawer: null,
  });
  return { store, localSave };
}

describe('creating a campaign from the form', () => {
  afterEach(() => {
    useCampaignStore.setState(originalState);
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it('leaves the current campaign and its view intact when cancelled locally or online', () => {
    for (const online of [false, true]) {
      const { store, localSave } = setup(online);
      useCampaignStore.getState().addCampaign();
      expect(useCampaignStore.getState().drawer).toEqual({ type: 'create-campaign' });
      expect(useCampaignStore.getState().store).toBe(store);
      useCampaignStore.getState().closeDrawer();
      expect(useCampaignStore.getState()).toMatchObject({ drawer: null, mode: 'exec' });
      expect(useCampaignStore.getState().store).toBe(store);
      expect(localSave).not.toHaveBeenCalled();
      expect(createRemoteCampaign).not.toHaveBeenCalled();
    }
  });

  it('requires a real title and saves the completed local model once', async () => {
    const { store, localSave } = setup();
    useCampaignStore.getState().addCampaign();
    expect((await useCampaignStore.getState().submitNewCampaign(blankCampaign('  ').campaign)).ok).toBe(false);
    expect(useCampaignStore.getState().store).toBe(store);
    expect(localSave).not.toHaveBeenCalled();

    const values = { ...blankCampaign(' 用户增长战役 ').campaign, purpose: '提高新客转化' };
    expect(await useCampaignStore.getState().submitNewCampaign(values)).toEqual({ ok: true });
    const state = useCampaignStore.getState();
    expect(state).toMatchObject({ drawer: null, mode: 'decode', tab: 'work' });
    expect(state.store.campaigns).toHaveLength(store.campaigns.length + 1);
    expect(state.store.campaigns[state.store.active].campaign).toMatchObject({
      title: '用户增长战役',
      purpose: '提高新客转化',
    });
    expect(localSave).toHaveBeenCalledOnce();
  });

  it('keeps the form open on rejection and only sends one cloud write for a pending submission', async () => {
    const { store, localSave } = setup(true);
    const values = { ...blankCampaign('交付提速').campaign, purpose: '缩短交付周期' };
    const created = { ...blankCampaign(values.title), id: 'created', revisionNo: 1 };
    vi.mocked(createRemoteCampaign).mockResolvedValueOnce({ ok: false, message: '服务暂不可用' });
    let complete!: (result: { ok: true; campaign: typeof created }) => void;
    vi.mocked(createRemoteCampaign).mockImplementationOnce(
      () => new Promise((resolve) => { complete = resolve; }),
    );

    useCampaignStore.getState().addCampaign();
    expect(await useCampaignStore.getState().submitNewCampaign(values)).toEqual({
      ok: false, message: '服务暂不可用',
    });
    expect(useCampaignStore.getState().drawer?.type).toBe('create-campaign');
    expect(useCampaignStore.getState().store).toBe(store);

    const saving = useCampaignStore.getState().submitNewCampaign(values);
    useCampaignStore.getState().closeDrawer();
    expect(useCampaignStore.getState().drawer?.type).toBe('create-campaign');
    expect((await useCampaignStore.getState().submitNewCampaign(values)).ok).toBe(false);
    expect(createRemoteCampaign).toHaveBeenCalledTimes(2);
    expect(createRemoteCampaign).toHaveBeenLastCalledWith(expect.objectContaining({
      campaign: expect.objectContaining({ title: '交付提速', purpose: '缩短交付周期', owner: admin.name }),
    }));

    // A refresh can see the new campaign before this request resolves.
    useCampaignStore.setState({ store: { ...store, campaigns: [...store.campaigns, created] } });
    complete({ ok: true, campaign: created });
    expect(await saving).toEqual({ ok: true });
    const state = useCampaignStore.getState();
    expect(state.store.campaigns.filter(({ id }) => id === created.id)).toHaveLength(1);
    expect(state.store.campaigns[state.store.active].id).toBe(created.id);
    expect(state.drawer).toBeNull();
    expect(localSave).not.toHaveBeenCalled();
  });
});
