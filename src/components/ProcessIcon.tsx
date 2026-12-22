import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { Process, ProcessFilter } from '@/domain/types';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** 공정별 아이콘 — 전체 · 목공 · 전기 · 타일 · 도배 · 설비 · 철거 */
export const PROCESS_ICON: Record<ProcessFilter, IoniconName> = {
  전체: 'grid-outline',
  목공: 'layers-outline',
  전기: 'flash-outline',
  타일: 'apps-outline',
  도배: 'brush-outline',
  설비: 'water-outline',
  철거: 'hammer-outline',
};

export function processIcon(process: Process | ProcessFilter): IoniconName {
  return PROCESS_ICON[process] ?? 'construct-outline';
}
