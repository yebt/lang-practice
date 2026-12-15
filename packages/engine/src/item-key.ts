import type { ItemRef } from '@lp/contracts';

export const itemKey = (ref: ItemRef): string => `${ref.itemType}:${ref.itemId}:${ref.direction}`;
