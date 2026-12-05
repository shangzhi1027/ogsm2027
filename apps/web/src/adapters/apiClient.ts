import type {
  AuditLogEntry,
  AuthUser,
  CampaignModel,
  CampaignOrderAction,
  CampaignOrderEntry,
  DeletedCampaignSummary,
  RealtimeEvent,
  UserRole,
} from '@ogsmt/domain';
import { withBasePath } from '../lib/basePath';

export type RemoteUpdateResult =
  | { ok: true; campaign: CampaignModel }
  | { ok: false; conflict: true; message: string; latest?: CampaignModel }
  | { ok: false; conflict: false; message: string; status: number };

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  return fetch(withBasePath(input), {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
}

export async function checkApiHealth(): Promise<boolean> {
  try {
    const res = await fetch(withBasePath('/api/health'), { credentials: 'include' });
    if (!res.ok) return false;
    const body = (await res.json()) as { status?: string };
    return body.status === 'ok';
  } catch {
    return false;
  }
}

export async function fetchCurrentUser(): Promise<AuthUser | null> {
  const res = await apiFetch('/api/auth/me', { method: 'GET' });
  if (!res.ok) return null;
  const body = (await res.json()) as { user: AuthUser };
  return body.user;
}

export async function loginRemote(
  email: string,
  password: string,
): Promise<{ ok: true; user: AuthUser } | { ok: false; message: string }> {
  const res = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const body = (await res.json()) as { user?: AuthUser; error?: { message?: string } };
  if (!res.ok || !body.user) {
    return { ok: false, message: body.error?.message || '登录失败' };
  }
  return { ok: true, user: body.user };
}

export async function registerRemote(input: {
  email: string;
  name: string;
  password: string;
  department?: string;
}): Promise<{ ok: true; user: AuthUser } | { ok: false; message: string }> {
  const res = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json()) as { user?: AuthUser; error?: { message?: string } };
  if (!res.ok || !body.user) {
    return { ok: false, message: body.error?.message || '注册失败' };
  }
  return { ok: true, user: body.user };
}

export async function logoutRemote(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
}

export async function fetchRemoteCampaigns(): Promise<CampaignModel[]> {
  const res = await apiFetch('/api/campaigns', { method: 'GET' });
  if (!res.ok) throw new Error('FETCH_CAMPAIGNS_FAILED');
  const body = (await res.json()) as { campaigns: CampaignModel[] };
  return body.campaigns;
}

export async function updateRemoteCampaignOrder(
  action: CampaignOrderAction,
): Promise<{ ok: true; order: CampaignOrderEntry[] } | { ok: false; message: string }> {
  const res = await apiFetch('/api/campaigns/order', {
    method: 'PATCH',
    body: JSON.stringify(action),
  });
  const body = (await res.json()) as { order?: CampaignOrderEntry[]; error?: { message?: string } };
  if (!res.ok || !body.order) {
    return { ok: false, message: body.error?.message || '保存战役顺序失败' };
  }
  return { ok: true, order: body.order };
}

export async function fetchRemoteTrash(): Promise<DeletedCampaignSummary[]> {
  const res = await apiFetch('/api/campaigns/trash', { method: 'GET' });
  if (!res.ok) return [];
  const body = (await res.json()) as { campaigns: DeletedCampaignSummary[] };
  return body.campaigns;
}

export async function fetchRemoteDirectory(): Promise<{ users: AuthUser[]; people: string[] }> {
  const res = await apiFetch('/api/directory', { method: 'GET' });
  if (!res.ok) return { users: [], people: [] };
  return (await res.json()) as { users: AuthUser[]; people: string[] };
}

export async function updateRemoteUserRole(
  userId: string,
  role: UserRole,
): Promise<{ ok: true; user: AuthUser } | { ok: false; message: string }> {
  const res = await apiFetch(`/api/users/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
  const body = (await res.json()) as { user?: AuthUser; error?: { message?: string } };
  if (!res.ok || !body.user) {
    return { ok: false, message: body.error?.message || '更新角色失败' };
  }
  return { ok: true, user: body.user };
}

export async function createRemoteCampaign(
  input: string | CampaignModel,
): Promise<{ ok: true; campaign: CampaignModel } | { ok: false; message: string }> {
  const requestBody = typeof input === 'string' ? { title: input } : { campaign: input };
  const res = await apiFetch('/api/campaigns', {
    method: 'POST',
    body: JSON.stringify(requestBody),
  });
  const body = (await res.json()) as { campaign?: CampaignModel; error?: { message?: string } };
  if (!res.ok || !body.campaign) {
    return { ok: false, message: body.error?.message || '创建战役失败' };
  }
  return { ok: true, campaign: body.campaign };
}

export async function updateRemoteCampaign(
  campaign: CampaignModel,
  expectedRevision: number | undefined,
  summary: string,
  action = 'CAMPAIGN_UPDATED',
): Promise<RemoteUpdateResult> {
  const res = await apiFetch(`/api/campaigns/${encodeURIComponent(campaign.id || '')}`, {
    method: 'PUT',
    body: JSON.stringify({
      campaign,
      expectedRevision,
      summary,
      action,
    }),
  });
  const body = (await res.json()) as {
    campaign?: CampaignModel;
    latest?: CampaignModel;
    error?: { code?: string; message?: string };
  };
  if (res.status === 409) {
    return {
      ok: false,
      conflict: true,
      message: body.error?.message || '检测到多人并发修改冲突，请刷新最新版本',
      latest: body.latest,
    };
  }
  if (!res.ok || !body.campaign) {
    return {
      ok: false,
      conflict: false,
      status: res.status,
      message: body.error?.message || '云端保存失败',
    };
  }
  return { ok: true, campaign: body.campaign };
}

export async function deleteRemoteCampaign(
  id: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const res = await apiFetch(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (res.ok) return { ok: true };
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
  return { ok: false, message: body.error?.message || '删除失败' };
}

export async function restoreRemoteCampaign(id: string): Promise<CampaignModel | null> {
  const res = await apiFetch(`/api/campaigns/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { campaign: CampaignModel };
  return body.campaign;
}

export async function importRemoteBackup(
  payload: unknown,
  strategy: 'append' | 'replace',
): Promise<{ ok: true; campaigns: CampaignModel[] } | { ok: false; message: string }> {
  const res = await apiFetch('/api/campaigns/import', {
    method: 'POST',
    body: JSON.stringify({ payload, strategy }),
  });
  const body = (await res.json()) as { campaigns?: CampaignModel[]; error?: { message?: string } };
  if (!res.ok || !body.campaigns) {
    return { ok: false, message: body.error?.message || '导入失败' };
  }
  return { ok: true, campaigns: body.campaigns };
}

export async function fetchRemoteAuditLogs(campaignId?: string): Promise<AuditLogEntry[]> {
  const query = campaignId ? `?campaignId=${encodeURIComponent(campaignId)}&limit=100` : '?limit=100';
  const res = await apiFetch(`/api/audit-logs${query}`, { method: 'GET' });
  if (!res.ok) return [];
  const body = (await res.json()) as { logs: AuditLogEntry[] };
  return body.logs;
}

export function subscribeRemoteEvents(onEvent: (event: RealtimeEvent) => void): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {};
  }
  const source = new EventSource(withBasePath('/api/events'), { withCredentials: true });
  const handler = (msg: MessageEvent) => {
    try {
      const parsed = JSON.parse(String(msg.data)) as RealtimeEvent;
      onEvent(parsed);
    } catch {
      /* ignore malformed frame */
    }
  };
  source.addEventListener('ogsmt', handler as EventListener);
  return () => {
    source.removeEventListener('ogsmt', handler as EventListener);
    source.close();
  };
}
