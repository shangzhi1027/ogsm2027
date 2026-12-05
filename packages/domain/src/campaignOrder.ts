import type { CampaignOrderAction, CampaignOrderEntry } from './types';

function canonicalGroups(entries: CampaignOrderEntry[]): {
  pinned: CampaignOrderEntry[];
  ordinary: CampaignOrderEntry[];
} | null {
  const seen = new Set<string>();
  const pinned: CampaignOrderEntry[] = [];
  const ordinary: CampaignOrderEntry[] = [];

  for (const entry of entries) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      typeof entry.pinned !== 'boolean' ||
      seen.has(entry.id)
    ) {
      return null;
    }
    seen.add(entry.id);
    (entry.pinned ? pinned : ordinary).push(entry);
  }
  return { pinned, ordinary };
}

function flattenGroups(groups: { pinned: CampaignOrderEntry[]; ordinary: CampaignOrderEntry[] }): CampaignOrderEntry[] {
  return [...groups.pinned, ...groups.ordinary];
}

/**
 * Apply a list-order intent without mutating the input list.
 *
 * Pinned campaigns are always kept ahead of ordinary campaigns. Moves are
 * intentionally limited to one group so a move cannot implicitly change pin
 * state; pin/unpin is the only operation that changes that state.
 */
export function applyCampaignOrder(
  entries: CampaignOrderEntry[],
  action: CampaignOrderAction,
): CampaignOrderEntry[] | null {
  if (!Array.isArray(entries)) return null;
  const groups = canonicalGroups(entries);
  if (!groups || !action || typeof action !== 'object') return null;

  if (action.action === 'move') {
    if (typeof action.campaignId !== 'string' || typeof action.targetId !== 'string') return null;
    if (action.position !== 'before' && action.position !== 'after') return null;

    const moved = entries.find((entry) => entry.id === action.campaignId);
    const target = entries.find((entry) => entry.id === action.targetId);
    if (!moved || !target || Boolean(moved.pinned) !== Boolean(target.pinned)) return null;
    if (moved.id === target.id) return flattenGroups(groups);

    const sourceGroup = moved.pinned ? groups.pinned : groups.ordinary;
    const nextGroup = sourceGroup.filter((entry) => entry.id !== action.campaignId);
    const targetIndex = nextGroup.findIndex((entry) => entry.id === action.targetId);
    if (targetIndex < 0) return null;
    nextGroup.splice(targetIndex + (action.position === 'after' ? 1 : 0), 0, moved);

    return moved.pinned
      ? flattenGroups({ pinned: nextGroup, ordinary: groups.ordinary })
      : flattenGroups({ pinned: groups.pinned, ordinary: nextGroup });
  }

  if (action.action === 'pin') {
    if (typeof action.campaignId !== 'string' || typeof action.pinned !== 'boolean') return null;
    const moved = entries.find((entry) => entry.id === action.campaignId);
    if (!moved) return null;
    if (Boolean(moved.pinned) === action.pinned) return flattenGroups(groups);

    const nextEntry: CampaignOrderEntry = { id: moved.id, pinned: action.pinned };
    const currentGroup = moved.pinned ? groups.pinned : groups.ordinary;
    const nextCurrent = currentGroup.filter((entry) => entry.id !== moved.id);
    const nextPinned = action.pinned ? [nextEntry, ...groups.pinned] : nextCurrent;
    const nextOrdinary = action.pinned ? nextCurrent : [nextEntry, ...groups.ordinary];
    return flattenGroups({
      pinned: nextPinned,
      ordinary: nextOrdinary,
    });
  }

  return null;
}
