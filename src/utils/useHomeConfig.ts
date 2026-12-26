import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import {
  apiGetHomeConfig,
  type HomeSectionConfig,
  type HomeSectionKey,
} from '@/api/client';

/** 홈 섹션 최소·최대 개수 */
export const HOME_SECTION_MIN_COUNT = 1;
export const HOME_SECTION_MAX_COUNT = 10;

/** 서버 설정이 없거나 잘못됐을 때 쓰는 기본 배치 — 정보 → 도구 → 구인구직 → 커뮤니티 */
export const DEFAULT_HOME_SECTIONS: HomeSectionConfig[] = [
  { key: 'info', visible: true, count: 3 },
  { key: 'tools', visible: true, count: 3 },
  { key: 'jobs', visible: true, count: 3 },
  { key: 'community', visible: true, count: 2 },
];

const SECTION_KEYS: HomeSectionKey[] = ['info', 'tools', 'jobs', 'community'];

function isSectionKey(v: unknown): v is HomeSectionKey {
  return typeof v === 'string' && (SECTION_KEYS as string[]).includes(v);
}

function defaultOf(key: HomeSectionKey): HomeSectionConfig {
  return DEFAULT_HOME_SECTIONS.find((s) => s.key === key) ?? DEFAULT_HOME_SECTIONS[0];
}

function clampCount(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(HOME_SECTION_MAX_COUNT, Math.max(HOME_SECTION_MIN_COUNT, Math.round(n)));
}

/**
 * 서버가 내려 준 sections 를 화면에 쓸 수 있는 형태로 정리한다.
 * · 배열 순서 = 화면 순서 (모르는 key · 중복 key 는 버린다)
 * · 빠진 섹션은 기본값(보임 · 기본 개수)으로 뒤에 붙인다
 * · count 는 1~10 으로 맞춘다
 * · config 가 비었거나 보이는 섹션이 하나도 없으면 기본 배치로 통째로 폴백
 */
export function normalizeHomeSections(input: unknown): HomeSectionConfig[] {
  if (!Array.isArray(input)) return DEFAULT_HOME_SECTIONS;
  const seen = new Set<HomeSectionKey>();
  const out: HomeSectionConfig[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    if (!isSectionKey(r.key) || seen.has(r.key)) continue;
    const key = r.key;
    const def = defaultOf(key);
    seen.add(key);
    out.push({
      key,
      visible: r.visible !== false,
      count: clampCount(r.count, def.count),
    });
  }

  for (const def of DEFAULT_HOME_SECTIONS) {
    if (!seen.has(def.key)) out.push({ ...def });
  }

  if (out.length === 0 || !out.some((s) => s.visible)) return DEFAULT_HOME_SECTIONS;
  return out;
}

export interface HomeConfigState {
  /** 화면에 그릴 순서대로 정리된 홈 섹션 설정 (첫 렌더부터 기본값) */
  sections: HomeSectionConfig[];
  /** 서버 설정을 다시 받아 온다 — focus · 당겨서 새로고침에서 부른다 */
  reload: () => Promise<void>;
}

/**
 * 홈 대시보드 원격 배치 설정(/api/home-config).
 * · 첫 화면은 기본 배치로 바로 그리고, 서버 설정이 도착하면 그 순서·개수로 바꾼다
 * · 서버에 설정이 없거나 실패하면 조용히 기본값(또는 마지막으로 받은 설정)을 유지한다
 */
export function useHomeConfig(): HomeConfigState {
  const [sections, setSections] = useState<HomeSectionConfig[]>(DEFAULT_HOME_SECTIONS);
  const epochRef = useRef(0);

  const reload = useCallback(async () => {
    const epoch = ++epochRef.current;
    try {
      const res = await apiGetHomeConfig();
      if (epoch !== epochRef.current) return;
      setSections(normalizeHomeSections(res.config?.sections));
    } catch {
      // 설정을 못 받아도 화면은 그대로 — 기본값(또는 마지막 성공 설정) 유지
      if (epoch !== epochRef.current) return;
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
      return () => {
        epochRef.current += 1;
      };
    }, [reload]),
  );

  return { sections, reload };
}
