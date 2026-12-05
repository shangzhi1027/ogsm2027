import type { CampaignModel } from '@ogsmt/domain';
import type { RemoteUpdateResult } from '../adapters/apiClient';

export interface QueuedSyncCallbacks {
  getCampaign: (campaignId: string) => CampaignModel | undefined;
  send: (
    campaign: CampaignModel,
    expectedRevision: number | undefined,
    summary: string,
    action: string,
  ) => Promise<RemoteUpdateResult>;
  onSuccess: (synced: CampaignModel) => void;
  onConflict: (message: string, latest?: CampaignModel) => void;
  onError: (message: string) => void;
}

interface PendingJob {
  summary: string;
  action: string;
  callbacks: QueuedSyncCallbacks;
}

/**
 * 按战役 ID 串行化的云端写队列：
 * - 正在请求期间的新编辑会合并为下一次最新状态写入；
 * - 上一次写入返回新 revisionNo 后，下一次写入自动携带最新 revisionNo，彻底杜绝连续操作自我撞 409。
 */
export class CampaignWriteQueue {
  private readonly inFlight = new Set<string>();
  private readonly pending = new Map<string, PendingJob>();
  private readonly latestRevisions = new Map<string, number>();

  seedRevision(campaignId: string, revisionNo?: number) {
    if (typeof revisionNo === 'number') {
      this.latestRevisions.set(campaignId, revisionNo);
    }
  }

  enqueue(campaignId: string, summary: string, action: string, callbacks: QueuedSyncCallbacks): void {
    this.pending.set(campaignId, { summary, action, callbacks });
    if (!this.inFlight.has(campaignId)) {
      void this.drain(campaignId);
    }
  }

  isBusy(campaignId?: string): boolean {
    if (campaignId) return this.inFlight.has(campaignId) || this.pending.has(campaignId);
    return this.inFlight.size > 0 || this.pending.size > 0;
  }

  clear(campaignId?: string): void {
    if (campaignId) {
      this.pending.delete(campaignId);
      this.latestRevisions.delete(campaignId);
    } else {
      this.pending.clear();
      this.latestRevisions.clear();
    }
  }

  private async drain(campaignId: string): Promise<void> {
    this.inFlight.add(campaignId);
    try {
      while (this.pending.has(campaignId)) {
        const job = this.pending.get(campaignId)!;
        this.pending.delete(campaignId);

        const current = job.callbacks.getCampaign(campaignId);
        if (!current) continue;

        const expectedRevision = this.latestRevisions.get(campaignId) ?? current.revisionNo;
        const result = await job.callbacks.send(current, expectedRevision, job.summary, job.action);

        if (result.ok) {
          if (typeof result.campaign.revisionNo === 'number') {
            this.latestRevisions.set(campaignId, result.campaign.revisionNo);
          }
          job.callbacks.onSuccess(result.campaign);
        } else if (result.conflict) {
          if (typeof result.latest?.revisionNo === 'number') {
            this.latestRevisions.set(campaignId, result.latest.revisionNo);
          }
          this.pending.delete(campaignId);
          job.callbacks.onConflict(result.message, result.latest);
          break;
        } else {
          this.pending.delete(campaignId);
          job.callbacks.onError(result.message);
          break;
        }
      }
    } finally {
      this.inFlight.delete(campaignId);
    }
  }
}
