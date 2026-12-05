import { describe, expect, it } from 'vitest';
import { blankCampaign } from '@ogsmt/domain';
import type { CampaignModel } from '@ogsmt/domain';
import { CampaignWriteQueue } from '../src/store/syncQueue';
import type { RemoteUpdateResult } from '../src/adapters/apiClient';

describe('CampaignWriteQueue', () => {
  it('serializes rapid edits and carries updated revisionNo without self-colliding 409', async () => {
    const queue = new CampaignWriteQueue();
    const local: CampaignModel = { ...blankCampaign('测试战役'), id: 'c1', revisionNo: 1 };
    queue.seedRevision('c1', 1);

    const sentRevisions: Array<number | undefined> = [];
    const resolvers: Array<(res: RemoteUpdateResult) => void> = [];

    const send = (
      campaign: CampaignModel,
      expectedRevision: number | undefined,
    ): Promise<RemoteUpdateResult> => {
      sentRevisions.push(expectedRevision);
      return new Promise((resolve) => {
        resolvers.push(resolve);
      });
    };

    const syncedHistory: number[] = [];
    const callbacks = {
      getCampaign: () => local,
      send,
      onSuccess: (synced: CampaignModel) => {
        local.revisionNo = synced.revisionNo;
        syncedHistory.push(synced.revisionNo || 0);
      },
      onConflict: () => {
        throw new Error('Unexpected conflict');
      },
      onError: () => {
        throw new Error('Unexpected error');
      },
    };

    // Rapidly trigger 3 edits before the first request returns
    local.campaign.purpose = 'edit 1';
    queue.enqueue('c1', 'edit 1', 'SAVE_1', callbacks);

    local.campaign.purpose = 'edit 2';
    queue.enqueue('c1', 'edit 2', 'SAVE_2', callbacks);

    local.campaign.purpose = 'edit 3';
    queue.enqueue('c1', 'edit 3', 'SAVE_3', callbacks);

    // Only 1 request should be in-flight right now with revision 1
    expect(sentRevisions).toEqual([1]);
    expect(queue.isBusy('c1')).toBe(true);

    // Resolve first request -> returns r2
    resolvers[0]({ ok: true, campaign: { ...local, revisionNo: 2 } });
    await new Promise((r) => setTimeout(r, 0));

    // Coalesced follow-up request should automatically send expectedRevision=2!
    expect(sentRevisions).toEqual([1, 2]);
    resolvers[1]({ ok: true, campaign: { ...local, revisionNo: 3 } });
    await new Promise((r) => setTimeout(r, 0));

    expect(syncedHistory).toEqual([2, 3]);
    expect(queue.isBusy('c1')).toBe(false);
  });

  it('halts queued writes and surfaces latest version on true 409 conflict', async () => {
    const queue = new CampaignWriteQueue();
    const local: CampaignModel = { ...blankCampaign('测试战役'), id: 'c2', revisionNo: 1 };
    queue.seedRevision('c2', 1);

    let conflictSeen = '';
    const latestFromServer: CampaignModel = { ...blankCampaign('远端新版'), id: 'c2', revisionNo: 5 };

    queue.enqueue('c2', 'edit 1', 'SAVE_1', {
      getCampaign: () => local,
      send: async () => ({
        ok: false,
        conflict: true,
        message: '版本冲突',
        latest: latestFromServer,
      }),
      onSuccess: () => {
        throw new Error('Should not succeed');
      },
      onConflict: (msg) => {
        conflictSeen = msg;
      },
      onError: () => {
        throw new Error('Should not error');
      },
    });

    await new Promise((r) => setTimeout(r, 0));
    expect(conflictSeen).toBe('版本冲突');
    expect(queue.isBusy('c2')).toBe(false);
  });
});
