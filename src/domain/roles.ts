import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

import type { AccountType, AnyRole, MemberRole, WorkerRole } from './types';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

/**
 * 라임이 아는 모든 역할의 유일한 목록.
 * 작업자(현장 인력 5종)와 회원 유형(인테리어 업체 · 건축가·설계자 · 디자이너 등)을 한곳에 둔다.
 * 새 역할을 추가할 때는 여기에 한 줄만 더하면 마이 · 프로필 · 구인글 · 서버 검증까지 따라온다.
 */

/** 회원가입 때 고르는 회원 유형 — 작업자면 현장 역할 5종 중 하나를, 아니면 유형 자체가 역할이 된다 */
export const ACCOUNT_TYPES: AccountType[] = [
  '작업자',
  '인테리어 업체',
  '건축업체',
  '건축가·설계자',
  '디자이너',
  '발주자',
  '기타',
];

/** 현장 인력 역할 5종 — 공고 모집 역할 · 홈 역할 필터 */
export const WORKER_ROLES: WorkerRole[] = ['반장/팀', '기공', '준기공', '조공', '인부'];

/** 작업자가 아닌 회원의 역할 — 회원 유형에서 '작업자'를 뺀 것 */
export const MEMBER_ROLES: MemberRole[] = ACCOUNT_TYPES.filter(
  (t): t is MemberRole => t !== '작업자',
);

/** 앱이 아는 모든 역할 (작업자 5종 + 회원 유형 6종) */
export const ALL_ROLES: AnyRole[] = [...WORKER_ROLES, ...MEMBER_ROLES];

export interface RoleMeta {
  label: string;
  full: string;
  hint: string;
  icon: IoniconName;
}

export const ROLE_META: Record<AnyRole, RoleMeta> = {
  '반장/팀': { label: '반장/팀', full: '반장 · 팀장', hint: '팀을 꾸려 현장 전체를 책임져요', icon: 'people-outline' },
  기공: { label: '기공', full: '기공', hint: '혼자서 처음부터 끝까지 마감해요', icon: 'construct-outline' },
  준기공: { label: '준기공', full: '준기공', hint: '기공 지시를 받아 주요 작업을 해요', icon: 'build-outline' },
  조공: { label: '조공', full: '조공 · 보조', hint: '재단 · 운반 · 정리 · 보양을 보조해요', icon: 'hand-left-outline' },
  인부: { label: '인부', full: '인부', hint: '자재 운반 · 폐기물 · 현장 청소를 맡아요', icon: 'arrow-up-circle-outline' },
  '인테리어 업체': { label: '인테리어 업체', full: '인테리어 업체', hint: '현장 전체를 맡아 진행해요', icon: 'storefront-outline' },
  건축업체: { label: '건축업체', full: '건축업체', hint: '건축 현장을 책임지고 진행해요', icon: 'business-outline' },
  '건축가·설계자': { label: '건축가·설계자', full: '건축가 · 설계자', hint: '설계도와 도면으로 현장과 함께 일해요', icon: 'compass-outline' },
  디자이너: { label: '디자이너', full: '디자이너', hint: '공간 디자인과 마감을 정해요', icon: 'color-palette-outline' },
  발주자: { label: '발주자', full: '발주자', hint: '현장을 의뢰하고 함께 관리해요', icon: 'briefcase-outline' },
  기타: { label: '기타', full: '기타', hint: '다른 역할로 라임을 이용해요', icon: 'ellipsis-horizontal-circle-outline' },
};

export function isKnownRole(role: string | null | undefined): role is AnyRole {
  return !!role && (ALL_ROLES as string[]).includes(role);
}

export function isWorkerRole(role: string | null | undefined): role is WorkerRole {
  return !!role && (WORKER_ROLES as string[]).includes(role);
}

/** 모르는 값이 들어와도 앱이 꺼지지 않도록 기본값(기공) 설명으로 대신한다 */
export function roleMeta(role: string | null | undefined): RoleMeta {
  return ROLE_META[isKnownRole(role) ? role : '기공'];
}
