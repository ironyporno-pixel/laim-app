import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { Process, ProcessFilter } from '@/domain/types';
import { roleMeta } from '@/domain/roles';
import { getThemeSkin } from '@/theme/tokens';

export type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * 공정별 아이콘 — 24개 공정 + 전체
 * 모든 이름은 설치된 @expo/vector-icons Ionicons 글리프 메타데이터에서 실존 확인함
 * (목공·전기·타일·도배·설비·철거 + 필름·페인트·마루·장판·기타·가구·창호·금속·방수·미장·에어컨·양중·청소·폐기물·보양·유리·설계·디자인)
 */
export const PROCESS_ICON: Record<ProcessFilter, IoniconName> = {
  전체: 'grid-outline',
  // 목공은 공구(construct), 필름은 겹쳐 붙이는 시트(layers) — 예전 film-outline 은 영화 필름 모양이라 인테리어 필름과 맞지 않았다
  목공: 'construct-outline',
  전기: 'flash-outline',
  타일: 'apps-outline',
  도배: 'copy-outline',
  설비: 'water-outline',
  철거: 'hammer-outline',
  필름: 'layers-outline',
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

export function processIcon(process: Process | ProcessFilter): IoniconName {
  return PROCESS_ICON[process] ?? 'construct-outline';
}

/** 역할 아이콘 — domain/roles.ts 의 목록에서 찾는다 (작업자 5종 + 회원 유형 6종) */
export function roleIcon(role: string): IoniconName {
  return roleMeta(role).icon;
}

/* ───────────── 사진 없는 공고 카드 썸네일 틴트 ───────────── */

/** 공정별 대표 색 — 여기서 스킨(밝음/어두움)에 맞춰 은은한 배경·테두리·아이콘 색을 만든다 */
const PROCESS_HUE: Record<Process, string> = {
  목공: '#E0A458',
  전기: '#F2D14B',
  타일: '#4FB8E8',
  도배: '#8FA8F0',
  설비: '#4E8FE8',
  철거: '#F07A5A',
  필름: '#B18CF0',
  페인트: '#EE7FA6',
  마루: '#C48F6B',
  장판: '#4FB39B',
  가구: '#D0A06A',
  창호: '#7C9CC9',
  금속: '#9AA8B8',
  방수: '#3FA3D8',
  미장: '#BFAE92',
  에어컨: '#5CC9EE',
  양중: '#F0934E',
  청소: '#58C99A',
  폐기물: '#8F9A7A',
  보양: '#8A95E8',
  유리: '#6ACBD8',
  설계: '#9D84EA',
  디자인: '#E57CB0',
  기타: '#A6B46B',
};

export interface ProcessTint {
  /** 썸네일 바탕 — 은은한 틴트 */
  bg: string;
  /** 아이콘 칩 바탕 — 조금 더 진한 틴트 */
  chip: string;
  /** 썸네일 테두리·구분선 */
  border: string;
  /** 아이콘 색 */
  icon: string;
  /** 공정 라벨 글씨 색 */
  label: string;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

function mixHex(hex: string, target: string, amount: number): string {
  const [r1, g1, b1] = hexToRgb(hex);
  const [r2, g2, b2] = hexToRgb(target);
  const to = (a: number, b: number) => Math.round(a + (b - a) * amount);
  const h2 = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h2(to(r1, r2))}${h2(to(g1, g2))}${h2(to(b1, b2))}`;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** 공정별 썸네일 틴트 — 밝은 스킨(white-lime)은 글씨·아이콘을 어둡게, 어두운 스킨은 밝게 */
export function processTint(process: Process | ProcessFilter): ProcessTint {
  const hue = PROCESS_HUE[process as Process] ?? PROCESS_HUE.기타;
  const light = getThemeSkin() === 'white-lime';
  return {
    bg: rgba(hue, light ? 0.1 : 0.13),
    chip: rgba(hue, light ? 0.16 : 0.2),
    border: rgba(hue, light ? 0.34 : 0.36),
    icon: light ? mixHex(hue, '#1C1810', 0.42) : mixHex(hue, '#FFFFFF', 0.12),
    label: light ? mixHex(hue, '#1C1810', 0.46) : mixHex(hue, '#FFFFFF', 0.34),
  };
}
