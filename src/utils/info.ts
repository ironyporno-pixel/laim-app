import { Linking } from 'react-native';

import type { InfoItem } from '@/api/client';

/** 원문으로 열 안전한 https 주소만 돌려준다 (javascript: 같은 다른 스킴 · 빈 주소 차단) */
export function infoSafeUrl(url: string | null | undefined): string | null {
  const trimmed = (url ?? '').trim();
  return /^https:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

/** 정보 날짜 라벨 — 원문 게시일(없으면 수집일)을 '2026.12.26' 으로 */
export function infoDateLabel(item: Pick<InfoItem, 'publishedAt' | 'createdAt'>): string {
  const raw = item.publishedAt || item.createdAt;
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}.${m}.${day}`;
}

/** 현장 정보 원문 열기 — https 주소가 아니면 아무 일도 하지 않는다 */
export function openInfoUrl(url: string | null | undefined): void {
  const safe = infoSafeUrl(url);
  if (!safe) return;
  Linking.openURL(safe).catch(() => {});
}
