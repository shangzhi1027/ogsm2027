import type { CampaignStore } from '@ogsmt/domain';
import {
  clone,
  isModel,
  readDefaultStore,
  seedStore,
  STORAGE_KEY,
  STORE_VERSION,
} from '@ogsmt/domain';
import type { CampaignRepository } from './repository';

export class LocalStorageRepository implements CampaignRepository {
  private readonly key: string;

  constructor(key = STORAGE_KEY) {
    this.key = key;
  }

  load(): CampaignStore {
    try {
      const raw = window.localStorage.getItem(this.key);
      if (!raw) return seedStore();
      const loaded = readDefaultStore(JSON.parse(raw));
      return loaded ? clone(loaded) : seedStore();
    } catch {
      return seedStore();
    }
  }

  save(all: CampaignStore): boolean {
    if (!all || !Array.isArray(all.campaigns) || !all.campaigns.length) return false;
    if (!all.campaigns.every(isModel)) return false;
    try {
      window.localStorage.setItem(
        this.key,
        JSON.stringify({
          version: STORE_VERSION,
          samples: 3,
          active: all.active,
          campaigns: all.campaigns,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }
}

export const defaultRepository: CampaignRepository = new LocalStorageRepository();
