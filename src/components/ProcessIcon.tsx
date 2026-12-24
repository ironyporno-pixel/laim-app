import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { Process, ProcessFilter, WorkerRole } from '@/domain/types';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * 공정별 아이콘 — 24개 공정 + 전체
 * 모든 이름은 설치된 @expo/vector-icons Ionicons 글리프 메타데이터에서 실존 확인함
 * (목공·전기·타일·도배·설비·철거 + 필름·페인트·마루·장판·기타·가구·창호·금속·방수·미장·에어컨·양중·청소·폐기물·보양·유리·설계·디자인)
 */
export const PROCESS_ICON: Record<ProcessFilter, IoniconName> = {
  전체: 'grid-outline',
  목공: 'layers-outline',
  전기: 'flash-outline',
  타일: 'apps-outline',
  도배: 'copy-outline',
  설비: 'water-outline',
  철거: 'hammer-outline',
  필름: 'film-outline',
  페인트: 'color-fill-outline',
  마루: 'reorder-four-outline',
  장판: 'albums-outline',
  가구: 'cube-outline',
  창호: 'browsers-outline',
  금속: 'cog-outline',
  방수: 'umbrella-outline',
  미장: 'brush-outline',
  에어컨: 'snow-outline',
  양중: 'arrow-up-circle-outline',
  청소: 'sparkles-outline',
  폐기물: 'trash-outline',
  보양: 'shield-outline',
  유리: 'diamond-outline',
  설계: 'compass-outline',
  디자인: 'color-palette-outline',
  기타: 'ellipsis-horizontal-circle-outline',
};

/** 역할 5종 아이콘 */
export const ROLE_ICON: Record<WorkerRole, IoniconName> = {
  '반장/팀': 'people-outline',
  기공: 'construct-outline',
  준기공: 'build-outline',
  조공: 'hand-left-outline',
  인부: 'arrow-up-circle-outline',
};

export function processIcon(process: Process | ProcessFilter): IoniconName {
  return PROCESS_ICON[process] ?? 'construct-outline';
}

export function roleIcon(role: WorkerRole): IoniconName {
  return ROLE_ICON[role] ?? 'person-outline';
}
