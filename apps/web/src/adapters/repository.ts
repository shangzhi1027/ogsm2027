import type { CampaignStore } from '@ogsmt/domain';

/**
 * 统一的数据仓库抽象层：
 * - Phase 1 使用 LocalStorageRepository（兼容现有浏览器 ogsm-v2 数据）
 * - Phase 2 替换为 HttpApiRepository 接入 @ogsmt/api + PostgreSQL，UI 层零改动
 */
export interface CampaignRepository {
  load(): CampaignStore;
  save(store: CampaignStore): boolean;
}
