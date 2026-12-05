import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@ogsmt/domain';
import { canViewDashboard, seedStore } from '@ogsmt/domain';
import { useCampaignStore } from '../src/store/useCampaignStore';

function account(role: AuthUser['role'], name: string): AuthUser {
  return { id: role, email: `${role}@example.invalid`, name, role, department: '' };
}

describe('role-based workspaces', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('allows the dashboard for portfolio roles and campaign commanders', () => {
    const { campaigns } = seedStore();
    expect(canViewDashboard(account('admin', '站点管理员'), [])).toBe(true);
    expect(canViewDashboard(account('bp', '林静'), [])).toBe(true);
    expect(canViewDashboard(account('owner', '陈然'), campaigns)).toBe(true);
    expect(canViewDashboard(account('owner', '王磊'), campaigns)).toBe(false);
    expect(canViewDashboard(account('member', '陈然'), campaigns)).toBe(false);
  });

  it('routes an ineligible menu action and saved dashboard link to the personal workspace', () => {
    vi.stubGlobal('window', { scrollTo: vi.fn() });
    useCampaignStore.setState({
      store: seedStore(),
      mode: 'decode',
      backendMode: 'online',
      currentUser: account('member', '执行成员'),
    });

    useCampaignStore.getState().setMode('dashboard');
    expect(useCampaignStore.getState().mode).toBe('my');

    useCampaignStore.setState({ mode: 'decode' });
    useCampaignStore.getState().syncFromUrl({ mode: 'dashboard' });
    expect(useCampaignStore.getState().mode).toBe('my');
  });
});
