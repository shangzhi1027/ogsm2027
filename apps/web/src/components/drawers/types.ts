import type React from 'react';
import type { CampaignModel, TreeIndex } from '@ogsmt/domain';

export interface DrawerViewResult {
  title: string;
  context: string;
  body: React.ReactNode;
  foot: React.ReactNode;
}

export interface SharedDrawerProps {
  data: CampaignModel;
  tree: TreeIndex;
  locked: boolean;
  peopleDatalist: React.ReactNode;
  error: string;
  setError: (msg: string) => void;
}
