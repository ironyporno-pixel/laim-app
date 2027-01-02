/**
 * 라임 자재 편집샵 — 상품 Q&A · 시공 사진 리뷰 화면 순수 로직 (2027-01-02 · 5차 · 6차)
 *
 *  · 질문: 2~500자 · 비밀글 선택. 답변이 달린 질문은 '답변 완료'.
 *  · 리뷰: 별점 1~5 필수 · 후기 2~500자 · 사진 선택. 배송 완료된 내 주문에 그 상품(sku)이 있어야 쓸 수 있다.
 *    (서버도 같은 규칙으로 막는다 — 화면은 미리 안내만 한다)
 *  · React Native 를 쓰지 않는 순수 모듈 — 단위 테스트 `tests/shopCommunity.test.mjs`.
 */
import type { ShopOrderRecord } from './shopOrders.ts';

export const SHOP_QNA_APP_LIMITS = { bodyMin: 2, bodyMax: 500 } as const;
export const SHOP_REVIEW_APP_LIMITS = {
  bodyMin: 2,
  bodyMax: 500,
  ratingMin: 1,
  ratingMax: 5,
  /** 사진 최대 4장 · 한 장 300,000자 이하 · 합계 900,000자 이하 data URL (서버 shopReviews 와 같은 값 · 2027-01-02 · 0054) */
  photosMax: 4,
  photoEachMaxChars: 300_000,
  photosTotalMaxChars: 900_000,
} as const;

/** 리뷰 영상 버튼 안내 — R2 저장소가 아직 꺼져 있다(출시 전 열림) */
export const SHOP_REVIEW_VIDEO_NOTICE = '영상 저장소 준비 중(출시 전 열림)';

export interface ShopQnaForm {
  body: string;
  isSecret: boolean;
}

export const SHOP_QNA_FORM_EMPTY: ShopQnaForm = { body: '', isSecret: false };

export interface ShopReviewForm {
  rating: number;
  body: string;
  /** 옛 한 장 필드 — photos[0] 과 같게 유지한다(예전 호출 호환) */
  photoUrl: string;
  /** 시공 사진 — 최대 4장 (data URL 또는 https 주소) */
  photos: string[];
}

export const SHOP_REVIEW_FORM_EMPTY: ShopReviewForm = { rating: 0, body: '', photoUrl: '', photos: [] };

/** 리뷰 사진으로 쓸 수 있는 값인지 — https 주소 또는 data:image(jpeg·png·webp) data URL */
export function isShopReviewPhoto(v: unknown): boolean {
  const s = String(v ?? '').trim();
  if (!s) return false;
  if (/^https:\/\/[^\s]+$/i.test(s) && s.length <= 500) return true;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(s);
}

/** 리뷰에 실린 사진 목록 — 서버 응답의 photos 배열 우선, 없으면 옛 photoUrl 한 장 */
export function shopReviewPhotos(r: { photos?: unknown; photoUrl?: unknown } | null | undefined): string[] {
  if (!r) return [];
  const arr = Array.isArray(r.photos) ? (r.photos as unknown[]) : [];
  const out: string[] = [];
  for (const v of arr) {
    const s = typeof v === 'string' ? v.trim() : '';
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= SHOP_REVIEW_APP_LIMITS.photosMax) break;
  }
  if (out.length === 0) {
    const one = typeof r.photoUrl === 'string' ? r.photoUrl.trim() : '';
    if (one) out.push(one);
  }
  return out;
}

/** 사진 목록 검사 — 개수 · 한 장 길이 · 합계 길이. 문제가 없으면 오류 '' */
export function shopReviewPhotosError(photos: string[] | null | undefined): string {
  const L = SHOP_REVIEW_APP_LIMITS;
  const list = (photos || []).map((p) => String(p ?? '').trim()).filter(Boolean);
  if (list.length > L.photosMax) return `리뷰 사진은 최대 ${L.photosMax}장까지 올릴 수 있어요.`;
  let total = 0;
  for (const p of list) {
    if (!isShopReviewPhoto(p)) return '리뷰 사진은 이미지(jpeg · png · webp)만 올릴 수 있어요.';
    if (p.length > L.photoEachMaxChars) return '리뷰 사진이 너무 커요. 조금 작게 줄여서 다시 골라 주세요.';
    total += p.length;
  }
  if (total > L.photosTotalMaxChars) return '리뷰 사진 합계가 너무 커요. 장 수를 줄이거나 다시 골라 주세요.';
  return '';
}

/* ───────────── Q&A ───────────── */

export function validateShopQnaForm(input: Partial<ShopQnaForm> | null | undefined): { ok: boolean; error: string; value: ShopQnaForm } {
  const f = { ...SHOP_QNA_FORM_EMPTY, ...(input || {}) };
  const body = String(f.body ?? '').replace(/\r\n/g, '\n').trim();
  if (body.length < SHOP_QNA_APP_LIMITS.bodyMin) return { ok: false, error: '질문을 2자 이상 입력해 주세요.', value: { body, isSecret: !!f.isSecret } };
  if (body.length > SHOP_QNA_APP_LIMITS.bodyMax) return { ok: false, error: '질문은 500자 이하로 입력해 주세요.', value: { body: body.slice(0, SHOP_QNA_APP_LIMITS.bodyMax), isSecret: !!f.isSecret } };
  return { ok: true, error: '', value: { body, isSecret: !!f.isSecret } };
}

export function shopQnaStatusText(status: unknown): string {
  return status === 'answered' ? '답변 완료' : '';
}

export function shopQnaErrorText(status: number | undefined, code: string | undefined, message?: string): string {
  if (status === 401 || code === 'unauthorized' || code === 'session_expired') return '로그인이 필요해요. 로그인 후 질문을 남겨 주세요.';
  if (status === 429 || code === 'qna_rate_limited') return '질문을 너무 많이 남겼어요. 잠시 후 다시 시도해 주세요.';
  if (status === 400 && message) return message;
  return message || '질문을 남기지 못했어요. 잠시 후 다시 시도해 주세요.';
}

/* ───────────── 리뷰 ───────────── */

/** 별점 표기 — '★★★★★' / '★★★☆☆' */
export function shopReviewStars(rating: number): string {
  const r = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)));
  return '★'.repeat(r) + '☆'.repeat(5 - r);
}

/** 평균 별점 — '4.5' (정수도 '5.0') */
export function shopRatingAverageText(average: number): string {
  return (Number(average) || 0).toFixed(1);
}

/** 평균 별점 요약 한 줄 — 리뷰가 없으면 '' */
export function shopReviewSummaryLine(summary: { average?: number; count?: number } | null | undefined): string {
  const count = Math.max(0, Math.floor(Number(summary?.count) || 0));
  if (count <= 0) return '';
  return `★ ${shopRatingAverageText(Number(summary?.average) || 0)} · 리뷰 ${count}`;
}

export function validateShopReviewForm(input: Partial<ShopReviewForm> | null | undefined): {
  ok: boolean;
  errors: { rating?: string; body?: string; photos?: string };
  value: ShopReviewForm;
} {
  const f = { ...SHOP_REVIEW_FORM_EMPTY, ...(input || {}) };
  const errors: { rating?: string; body?: string; photos?: string } = {};
  const rating = Math.floor(Number(f.rating) || 0);
  if (rating < SHOP_REVIEW_APP_LIMITS.ratingMin || rating > SHOP_REVIEW_APP_LIMITS.ratingMax) {
    errors.rating = '별점을 1~5 중에서 골라 주세요.';
  }
  const body = String(f.body ?? '').replace(/\r\n/g, '\n').trim();
  if (body.length < SHOP_REVIEW_APP_LIMITS.bodyMin) errors.body = '후기를 2자 이상 적어 주세요.';
  if (body.length > SHOP_REVIEW_APP_LIMITS.bodyMax) errors.body = '후기는 500자 이하로 적어 주세요.';
  // 사진 — photos 배열 우선, 없으면 옛 photoUrl 한 장 (예전 호출 호환)
  const rawPhotos = Array.isArray(f.photos) && f.photos.length ? f.photos : f.photoUrl ? [f.photoUrl] : [];
  const photos = rawPhotos.map((p) => String(p ?? '').trim()).filter(Boolean).slice(0, SHOP_REVIEW_APP_LIMITS.photosMax + 1);
  const photosErr = shopReviewPhotosError(photos);
  if (photosErr) errors.photos = photosErr;
  const kept = photos.slice(0, SHOP_REVIEW_APP_LIMITS.photosMax);
  return {
    ok: Object.keys(errors).length === 0,
    errors,
    value: {
      rating: rating >= 1 && rating <= 5 ? rating : 0,
      body: body.slice(0, SHOP_REVIEW_APP_LIMITS.bodyMax),
      photoUrl: kept[0] ?? '',
      photos: kept,
    },
  };
}

/**
 * 리뷰를 쓸 수 있는 주문 — 내 주문 중 **배송 완료(completed)** 이면서 그 상품(sku)이 들어 있는 첫 주문번호.
 *  · 없으면 null (리뷰 쓰기 버튼을 숨긴다 · 서버도 403 으로 막는다)
 */
export function reviewEligibleOrderNo(orders: ShopOrderRecord[] | null | undefined, sku: string | null | undefined): string | null {
  const want = String(sku ?? '').trim().toUpperCase();
  if (!want) return null;
  for (const o of orders || []) {
    if (!o || o.status !== 'completed') continue;
    if ((o.items || []).some((it) => String(it.sku ?? '').trim().toUpperCase() === want)) return o.orderNo;
  }
  return null;
}

/** 리뷰를 쓸 수 있는 상품 코드 목록 — 완료된 주문들의 품목 sku */
export function reviewableSkus(orders: ShopOrderRecord[] | null | undefined): string[] {
  const set = new Set<string>();
  for (const o of orders || []) {
    if (!o || o.status !== 'completed') continue;
    for (const it of o.items || []) {
      const sku = String(it.sku ?? '').trim().toUpperCase();
      if (sku) set.add(sku);
    }
  }
  return Array.from(set);
}

export function shopReviewErrorText(status: number | undefined, code: string | undefined, message?: string): string {
  if (status === 401 || code === 'unauthorized' || code === 'session_expired') return '로그인이 필요해요. 로그인 후 리뷰를 써 주세요.';
  if (code === 'not_eligible') return '배송 완료된 주문에만 리뷰를 쓸 수 있어요.';
  if (code === 'not_owner') return '이 주문의 주문자만 리뷰를 쓸 수 있어요.';
  if (code === 'review_exists' || status === 409) return '이미 이 상품의 리뷰를 썼어요.';
  if (status === 400 && message) return message;
  return message || '리뷰를 등록하지 못했어요. 잠시 후 다시 시도해 주세요.';
}
