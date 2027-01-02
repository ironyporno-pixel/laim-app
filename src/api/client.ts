/**
 * 라임(LAIM) API 클라이언트 — Cloudflare Pages Functions(`/api/*`) + D1
 *
 * · 웹(laim.co.kr, *.pages.dev, 로컬 wrangler pages dev)에서는 같은 주소의 `/api` 를 부른다.
 * · 네이티브 앱에서는 EXPO_PUBLIC_API_URL 이 있으면 그 주소를, 없으면 https://laim.co.kr/api 를 쓴다.
 * · 서버가 없거나(로컬 Expo 개발 서버 등) 실패하면 호출한 쪽(AppStore)이 체험 모드로 남는다.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File as ExpoFile, UploadType } from 'expo-file-system';

import { resolveMediaUrl } from '@/domain/chatMedia';
import { homeLiveTokenErrorMessage } from '@/domain/homeLiveCall';
import { buildLiveTokenVoicePayload } from '@/domain/liveVoice';
import type { HomeConfig } from '@/domain/homeConfig';
import type { CallServerDto } from '@/domain/call';
import type { SiteDetail, SiteMember, SiteRole, SiteStatus, SiteSummary } from '@/domain/sites';
import type { MyCalendarResponse, ScheduleStatus, SiteSchedule } from '@/domain/schedules';
import type {
  InviteRole,
  SiteInvite,
  SiteLedgerEntry,
  SiteMaterialView,
  SiteMoneySummary,
  WalletResponse,
} from '@/domain/siteMoney';
import type { CommunityApiComment, CommunityApiPost } from '@/domain/community';
import type {
  PublicPortfolioItem,
  PublicProfileResponse,
  SelfProjectSummary,
} from '@/domain/publicProfile';
import type {
  AlertRule,
  AppNotice,
  Applicant,
  ChatRoom,
  ConfirmCard,
  Job,
  MyApplication,
  PayType,
  Process,
  Profile,
  RoomCancelKind,
  SeekerPost,
  WorkerRole,
} from '@/domain/types';

export class ApiClientError extends Error {
  status: number;
  code: string;
  /** 서버가 칸별 안내를 내려준 경우 (예: 자재 편집샵 주문 폼의 customerName·phone …) */
  fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const TOKEN_KEY = 'laim.auth.token.v1';

/* ───────────── 토큰 저장 (웹: localStorage / 네이티브: 메모리) ───────────── */

let memoryToken: string | null = null;

/** 앱(아이폰)에서 앱을 껐다 켜도 로그인이 유지되도록 저장된 토큰을 메모리로 불러온다 */
export async function hydrateStoredToken(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const saved = await AsyncStorage.getItem(TOKEN_KEY);
    if (saved && !memoryToken) memoryToken = saved;
  } catch {
    /* 무시 */
  }
}

export function getStoredToken(): string | null {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(TOKEN_KEY);
  } catch {
    /* 저장소에 접근할 수 없으면 메모리 값 사용 */
  }
  return memoryToken;
}

export function setStoredToken(token: string | null): void {
  memoryToken = token;
  try {
    if (typeof localStorage !== 'undefined') {
      if (token) localStorage.setItem(TOKEN_KEY, token);
      else localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    /* 무시 */
  }
  if (Platform.OS !== 'web') {
    if (token) AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
    else AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
  }
}

/* ───────────── 기본 요청 ───────────── */

export function apiBaseUrl(): string {
  const envUrl =
    typeof process !== 'undefined' && process.env ? process.env.EXPO_PUBLIC_API_URL : undefined;
  if (envUrl) return String(envUrl).replace(/\/+$/, '');
  // 웹에서만 현재 주소의 /api 를 쓴다. 네이티브(Expo Go)는 window.location 이 개발 서버 주소를 가리킬 수 있어
  // (예: http://192.168.x.x:8081) 그대로 두면 /api 요청이 404 로 떨어지므로 플랫폼을 확인한다.
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location &&
    typeof window.location.origin === 'string' &&
    /^https?:\/\//.test(window.location.origin)
  ) {
    return `${window.location.origin}/api`;
  }
  return 'https://laim.co.kr/api';
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
  timeoutMs?: number;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token, timeoutMs = 15000 } = options;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(apiBaseUrl() + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    });

    const text = await res.text();
    let payload: Record<string, unknown> | null = null;
    try {
      payload = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      payload = null;
    }

    if (!res.ok || (payload && payload.ok === false)) {
      const code = typeof payload?.code === 'string' ? payload.code : `http_${res.status}`;
      const message =
        typeof payload?.error === 'string'
          ? payload.error
          : res.status >= 500
            ? '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.'
            : `요청을 처리하지 못했어요 (${res.status})`;
      const fields =
        payload && payload.fields && typeof payload.fields === 'object' && !Array.isArray(payload.fields)
          ? (payload.fields as Record<string, string>)
          : undefined;
      throw new ApiClientError(res.status, code, message, fields);
    }
    return (payload ?? {}) as T;
  } catch (err) {
    if (err instanceof ApiClientError) throw err;
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new ApiClientError(0, 'timeout', '서버 응답이 늦어요. 잠시 후 다시 시도해 주세요.');
    }
    throw new ApiClientError(0, 'network_error', '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/* ───────────── 응답 타입 ───────────── */

export interface SyncResponse {
  ok: true;
  serverTime: number;
  profile: Profile;
  jobs: Job[];
  myApplications: MyApplication[];
  applicants: Applicant[];
  rooms: ChatRoom[];
  seekerPosts: SeekerPost[];
  notices: AppNotice[];
  favorites: string[];
  /** 내가 찜한 구직글 id */
  seekerFavorites?: string[];
  /** 내가 찜한 커뮤니티 글 id (최신 찜 먼저) */
  communityFavorites?: string[];
}

export interface PublicConfigResponse {
  ok: true;
  themeSkin: 'black-lime' | 'white-lime' | 'laser';
  /** 채팅 영상 업로드 가능 여부 — R2(CHAT_MEDIA) 바인딩이 켜져 있을 때만 true */
  chatVideo?: boolean;
}

export interface NewReportPayload {
  reason: string;
  detail: string;
  targetType?: string;
  targetId?: string;
}

export interface MyReport {
  id: string;
  targetType?: string;
  targetId?: string;
  reason: string;
  detail: string;
  status: string;
  createdAt: number;
}

/* ── 1:1 문의 (2026-12-30 · POST /api/inquiries · GET /api/inquiries/mine) ── */

/** 보낼 문의 — 서버 검증과 같은 글자 (유형 4종 · 제목/내용 · 연락처 메모 선택) */
export interface NewInquiryPayload {
  category: string;
  title: string;
  body: string;
  contactNote?: string;
}

/** 서버가 돌려주는 문의 한 건 — 앱 화면은 domain/inquiry.ts 의 InquiryItem 모양과 같다 */
export interface ApiInquiry {
  id: string;
  category: string;
  title: string;
  body: string;
  status: 'open' | 'answered' | 'closed' | string;
  statusLabel: string;
  answered: boolean;
  adminReply: string;
  repliedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface InquiryListResponse {
  ok: true;
  inquiries: ApiInquiry[];
  count: number;
  /** 내 문의 중 아직 답변을 기다리는 건수 */
  openCount?: number;
}

/** 인증 서류 종류 — 사업자등록증(biz) · 자격증(license) */
export type VerifyKind = 'biz' | 'license' | 'safety';

/** 인증 신청 심사 상태 — 대기 · 승인 · 반려 */
export type VerifyStatus = '대기' | '승인' | '반려';

/** GET /api/me/verify-request 응답의 인증 신청 한 건 */
export interface VerifyRequest {
  id: string;
  kind: VerifyKind;
  kindLabel: string;
  note: string;
  status: VerifyStatus;
  /** 운영진 심사 메모 (POST 직후 응답에는 없을 수 있다) */
  adminNote?: string;
  createdAt: number;
  reviewedAt?: number | null;
}

export interface VerifyRequestListResponse {
  ok: true;
  latest: VerifyRequest | null;
  requests: VerifyRequest[];
}

/** 현장 정보(/api/info) 한 건 — 현장에 도움 되는 소식·교육·자격 등 외부에서 모은 헤드라인 */
export interface InfoItem {
  id: string;
  title: string;
  summary: string;
  category: string;
  source: string;
  url: string;
  /** 원문 게시일 (없을 수 있음) */
  publishedAt: string | null;
  /** 서버에 수집된 시각 */
  createdAt: string;
}

export interface InfoListResponse {
  ok: true;
  items: InfoItem[];
}

/** 홈 대시보드 설정 타입 — 실제 파싱·기본값은 src/domain/homeConfig.ts (순수 모듈, 단위 테스트 대상) */
export type {
  HomeConfig,
  HomeHeroBanner,
  HomeMenuVisuals,
  HomeSectionConfig,
  HomeSectionKey,
  HomeVisualStyle,
} from '@/domain/homeConfig';

export interface HomeConfigResponse {
  ok: true;
  config: HomeConfig;
}

export interface HealthResponse {
  ok: boolean;
  name?: string;
  version?: string;
  db?: string;
  time?: number;
}

export interface NewJobPayload {
  process: Process;
  /** 여러 개면 쉼표로 이은 문자열 */
  role: string;
  title: string;
  payType: PayType;
  payAmount: number;
  dongName: string;
  startInDays: number;
  urgent: boolean;
  site: string;
  memo: string;
  photos?: string[];
}

export interface ApplyPayload {
  message: string;
  available: string;
  proposedPay?: number;
}

export interface NewSeekerPayload {
  process: Process;
  role: WorkerRole;
  title: string;
  body: string;
  payType: PayType;
  payAmount: number;
  available: string;
}

/* ───────────── 엔드포인트 ───────────── */

export function apiHealth(): Promise<HealthResponse> {
  return request<HealthResponse>('/health', { timeoutMs: 5000 });
}

/** GET /api/config — 공개 설정 (현재 스킨: black-lime | white-lime) */
export function apiConfig(): Promise<PublicConfigResponse> {
  return request('/config', { timeoutMs: 6000 });
}

/** GET /api/info — 현장 정보(헤드라인) 목록 (로그인 없이 조회, limit 기본 20 · 최대 50) */
export function apiGetInfo(limit?: number): Promise<InfoListResponse> {
  const q = limit && limit > 0 ? `?limit=${Math.min(50, Math.round(limit))}` : '';
  return request<InfoListResponse>(`/info${q}`, { timeoutMs: 8000 });
}

/** GET /api/home-config — 관리자 콘솔에서 정한 홈 구성 (섹션 순서·개수 + 모션·히어로 배너·메뉴 비주얼·도구 이미지, 로그인 없이 조회) */
export function apiGetHomeConfig(): Promise<HomeConfigResponse> {
  return request<HomeConfigResponse>('/home-config', { timeoutMs: 6000 });
}

/**
 * GET /api/shop/orders?orderNo= — 자재 편집샵 주문/견적 요청 1건 요약 (2027-01-02)
 *  · 주문번호를 아는 사람만 한 건씩 조회 — 목록 API 없음, 연락처·주소·메모는 내려오지 않는다.
 *  · 앱 「내 주문」에서 접수 상태를 다시 확인할 때 쓴다.
 *  · phone(전체 또는 뒷자리 4자리)을 주면 다른 기기에서도 내 주문을 불러온다 — 다르면 403 phone_mismatch (2027-01-02 · 0043).
 */
export function apiGetShopOrder(orderNo: string, phone?: string): Promise<{ ok: true; order?: unknown }> {
  const q = `orderNo=${encodeURIComponent(orderNo)}${phone ? `&phone=${encodeURIComponent(phone)}` : ''}`;
  return request<{ ok: true; order?: unknown }>(`/shop/orders?${q}`, { timeoutMs: 8000 });
}

/**
 * GET /api/shop/products — 자재 편집샵 카탈로그 (20종 · 5카테고리, 가격은 참고가 예시) (2027-01-02)
 *  · 응답 모양은 parseShopCatalog(src/domain/shopCatalog.ts)가 다듬는다.
 */
export interface ShopProductsResponse {
  ok: true;
  items?: unknown;
  categories?: unknown;
  notice?: string;
  paymentNote?: string;
  count?: number;
  version?: string;
}

export function apiGetShopProducts(sort?: string): Promise<ShopProductsResponse> {
  const q = sort && sort !== 'recommended' ? `?sort=${encodeURIComponent(sort)}` : '';
  return request<ShopProductsResponse>(`/shop/products${q}`, { timeoutMs: 10000 });
}

/**
 * GET /api/shop/config — 자재 편집샵 공개 설정 (입금 계좌 · 결제 상태, 2027-01-02)
 *  · bank: 관리자 콘솔에서 저장한 입금 계좌 (비어 있으면 ready:false)
 *  · payment: 계좌이체 항상 켜짐 · 카드(PG)는 토스 키가 있을 때만 켜짐(지금은 준비 중)
 */
export interface ShopConfigResponse {
  ok: true;
  bank?: { bankName?: string; accountNumber?: string; accountHolder?: string; ready?: boolean };
  payment?: { bankTransfer?: boolean; card?: boolean; pgEnabled?: boolean; pgReason?: string };
  /** 배송비 설정 — 기본 배송비 · 무료배송 기준 금액 (2027-01-02 · 0043) */
  shipping?: { shippingFeeKrw?: number; freeShippingThresholdKrw?: number };
  /** 픽업 창고 · 공지 · 이벤트 세일 · 대량 할인 · 추가 배송비 · 기본 적립률 (0048~0053) — domain/shopFeed.parseShopFeedConfig 가 다듬는다 */
  pickup?: { address?: string; guide?: string; hours?: string; lat?: number; lng?: number; ready?: boolean; slots?: string[] };
  notice?: { text?: string; active?: boolean; start?: number; end?: number };
  event?: { name?: string; text?: string; active?: boolean; start?: number; end?: number };
  bulk?: { qty?: number; percent?: number; ruleText?: string };
  extraShipping?: { jeju?: number; island?: number };
  defaultPointRate?: number;
  updatedAt?: number;
}

export function apiGetShopConfig(): Promise<ShopConfigResponse> {
  return request<ShopConfigResponse>('/shop/config', { timeoutMs: 8000 });
}

/**
 * POST /api/shop/coupons/preview — 장바구니 미리보기 (쿠폰 · 대량 할인 · 배송비 · 추가 배송비 · 예상 적립)
 *  · 서버가 주문 접수와 같은 계산을 다시 한다. 잘못된 쿠폰은 400 { code:'invalid_coupon', error }.
 *  · 로그인 토큰이 있으면 1인 1회 사용 여부 확인 · 예상 적립금이 함께 온다.
 */
export function apiPreviewShopOrder(
  payload: { items: { sku: string; qty: number; options?: Record<string, string> }[]; deliveryType?: 'courier' | 'pickup'; couponCode?: string; siteAddress?: string },
  token?: string | null,
): Promise<unknown> {
  return request('/shop/coupons/preview', { method: 'POST', token: token || null, body: payload, timeoutMs: 12000 });
}

/** GET /api/me — 내 프로필 + 관리자 · 업체 담당자 여부 (isVendor · vendor) */
export interface MeResponse {
  ok: true;
  profile: Profile;
  isAdmin?: boolean;
  isVendor?: boolean;
  vendor?: { id: string; name: string } | null;
}

export function apiGetMe(token: string): Promise<MeResponse> {
  return request<MeResponse>('/me', { token, timeoutMs: 8000 });
}

/** POST /api/vendor/app-ticket — 업체 담당자 앱 계정으로 업체 콘솔(/vendor/#t=) 1회용 티켓 발급 (60초) */
export function apiVendorAppTicket(token: string): Promise<{ ok: true; ticket: string; expiresAt: number; vendor?: { id: string; name: string } }> {
  return request('/vendor/app-ticket', { method: 'POST', token, timeoutMs: 8000 });
}

/** GET /api/shop/vendor?id= — 공개 업체 페이지 (연락처 비노출 · 판매 중 상품 포함) */
export interface ShopVendorResponse {
  ok: true;
  vendor: { id: string; name: string; badge?: string; intro?: string; region?: string; logo?: string };
  categories?: { key: string; label: string }[];
  productCount?: number;
  items?: unknown;
  notice?: string;
}

export function apiGetShopVendor(id: string): Promise<ShopVendorResponse> {
  return request<ShopVendorResponse>(`/shop/vendor?id=${encodeURIComponent(id)}`, { timeoutMs: 10000 });
}

/** POST /api/shop/vendors/:id/inquiry — 판매자(업체)에게 문의 채팅 시작 → /room/shoproom_… */
export function apiShopVendorInquiry(
  token: string,
  vendorId: string,
  payload: { sku?: string; orderNo?: string } = {},
): Promise<{ ok: true; roomId: string; created: boolean; vendor: { id: string; name: string } }> {
  return request(`/shop/vendors/${encodeURIComponent(vendorId)}/inquiry`, {
    method: 'POST',
    token,
    body: payload,
    timeoutMs: 12000,
  });
}

/** POST /api/shop/products/:sku/restock — 품절 재입고 알림 신청 / DELETE — 취소 (로그인 필요) */
export function apiShopRestock(
  token: string,
  sku: string,
  on: boolean,
): Promise<{ ok: true; requested: boolean; sku: string; message?: string }> {
  return request(`/shop/products/${encodeURIComponent(sku)}/restock`, {
    method: on ? 'POST' : 'DELETE',
    token,
    timeoutMs: 10000,
  });
}

/** GET /api/me/shop-orders — 로그인 계정에 묶인 내 자재 주문 목록 (응답은 domain/shopOrders 가 다듬는다) */
export function apiGetMyShopOrders(token: string): Promise<{ ok: true; orders?: unknown; count?: number }> {
  return request('/me/shop-orders', { token, timeoutMs: 10000 });
}

/** GET /api/me/shop-points — 내 적립금 잔액 · 내역 */
export interface MyShopPointsResponse {
  ok: true;
  balance?: number;
  ledger?: { id?: number; orderNo?: string; amount?: number; type?: string; createdAt?: number }[];
}

export function apiGetMyShopPoints(token: string): Promise<MyShopPointsResponse> {
  return request<MyShopPointsResponse>('/me/shop-points', { token, timeoutMs: 8000 });
}

/** GET /api/me/shop-restock — 내 재입고 알림 신청 목록 */
export interface MyShopRestockResponse {
  ok: true;
  items?: { sku: string; name?: string; priceKrw?: number; image?: string; requestedAt?: number; notifiedAt?: number }[];
}

export function apiGetMyShopRestock(token: string): Promise<MyShopRestockResponse> {
  return request<MyShopRestockResponse>('/me/shop-restock', { token, timeoutMs: 8000 });
}

/** POST /api/shop/orders 본문 — 가격·합계는 보내지 않는다(서버가 카탈로그 단가로 다시 계산) */
export interface ShopOrderSubmitBody {
  items: { sku: string; qty: number; options?: Record<string, string> }[];
  customerName: string;
  phone: string;
  email: string;
  companyName: string;
  siteAddress: string;
  memo: string;
  /** 증빙 (세금계산서 · 현금영수증) — 신청 안 함이면 { type:'none' } */
  receipt?: { type: string; bizNo?: string; bizName?: string; email?: string; cashIdentify?: string; cashUsage?: string };
}

/** POST /api/shop/orders 응답 — 접수된 주문번호와 요약 (실제 결제 없음) */
export interface ShopOrderSubmitResponse {
  ok: true;
  orderNo: string;
  createdAt?: number;
  status?: string;
  statusLabel?: string;
  itemsSubtotalKrw?: number;
  shippingFeeKrw?: number;
  totalKrw?: number;
  summary?: unknown;
}

/**
 * POST /api/shop/orders — 자재 편집샵 주문/견적 요청 접수 (2027-01-02)
 *  · 합계는 서버가 카탈로그 참고가로 다시 계산한다. 실제 결제 없음.
 *  · 400 이면 ApiClientError.fields 에 칸별 안내가 온다.
 */
export function apiCreateShopOrder(input: ShopOrderSubmitBody): Promise<ShopOrderSubmitResponse> {
  return request<ShopOrderSubmitResponse>('/shop/orders', { method: 'POST', body: input, timeoutMs: 15000 });
}

/**
 * POST /api/shop/orders/:orderNo/cancel — 입금 전(접수·확인·입금 대기) 주문을 고객이 직접 취소한다 (2027-01-02 · 0042)
 *  · 휴대폰 번호(전체 또는 뒷자리 4자리)로 본인 확인. 입금 확인·발주 이후면 409 cancel_not_allowed.
 *  · 성공: { ok:true, order:{ orderNo, status:'cancelled', statusLabel, statusUpdatedAt } }
 */
export interface ShopCancelResponse {
  ok: true;
  order?: unknown;
  claim?: unknown;
}

export function apiCancelShopOrder(orderNo: string, input: { phone: string; reason?: string }): Promise<ShopCancelResponse> {
  return request<ShopCancelResponse>(`/shop/orders/${encodeURIComponent(orderNo)}/cancel`, {
    method: 'POST',
    body: input,
    timeoutMs: 12000,
  });
}

/**
 * POST /api/shop/orders/:orderNo/claims — 취소 요청(입금 후) · 반품 · 교환 접수 (2027-01-02 · 0042)
 *  · kind: 'cancel' | 'return' | 'exchange' · reason: 사유 목록 중 하나 · detail?: 500자 · phone
 *  · 성공 201: { ok:true, claim:{ id, kind, kindLabel, status, statusLabel, reason, createdAt }, order:{…} }
 */
export interface ShopClaimResponse {
  ok: true;
  claim?: unknown;
  order?: unknown;
}

export function apiCreateShopClaim(
  orderNo: string,
  input: { kind: 'cancel' | 'return' | 'exchange'; reason: string; detail?: string; phone: string },
): Promise<ShopClaimResponse> {
  return request<ShopClaimResponse>(`/shop/orders/${encodeURIComponent(orderNo)}/claims`, {
    method: 'POST',
    body: input,
    timeoutMs: 12000,
  });
}

/* ───────────── 자재 편집샵 상품 Q&A · 시공 사진 리뷰 (2027-01-02 · 5차 · 6차) ───────────── */

export interface ShopQnaAnswer {
  id: number;
  author: 'admin' | 'user';
  authorName: string;
  body: string;
  createdAt: number;
}

export interface ShopQnaQuestion {
  id: number;
  productId: string;
  authorName: string;
  body: string;
  isSecret: boolean;
  secretHidden: boolean;
  status: 'open' | 'answered';
  answerCount: number;
  createdAt: number;
  answers: ShopQnaAnswer[];
}

export interface ShopQnaListResponse {
  ok: true;
  productId: string;
  questions: ShopQnaQuestion[];
  total: number;
  answeredCount: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** GET /api/shop/products/:sku/qna — 공개 질문·답변 목록 (최신순 · 비밀글 제외) */
export function apiGetShopQna(sku: string, page = 1, limit = 10): Promise<ShopQnaListResponse> {
  return request<ShopQnaListResponse>(
    `/shop/products/${encodeURIComponent(sku)}/qna?page=${page}&limit=${limit}`,
    { timeoutMs: 8000 },
  );
}

/** POST /api/shop/products/:sku/qna — 질문 등록 (로그인 필요 · 2~500자) */
export function apiPostShopQna(
  token: string,
  sku: string,
  payload: { body: string; isSecret?: boolean },
): Promise<{ ok: true; question: ShopQnaQuestion; message?: string }> {
  return request(`/shop/products/${encodeURIComponent(sku)}/qna`, {
    method: 'POST',
    token,
    body: payload,
    timeoutMs: 12000,
  });
}

export interface ShopReviewSummary {
  average: number;
  count: number;
}

export interface ShopReviewItem {
  id: number;
  productId: string;
  authorName: string;
  rating: number;
  body: string;
  photoUrl: string;
  /** 0054 — 리뷰 사진 최대 4장 (없으면 photoUrl 한 장) */
  photos?: string[];
  verifiedPurchase: boolean;
  createdAt: number;
}

export interface ShopReviewsResponse {
  ok: true;
  productId: string;
  summary: ShopReviewSummary;
  reviews: ShopReviewItem[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

/** GET /api/shop/products/:sku/reviews — 공개 리뷰 목록 · 평균 별점 (승인된 글만) */
export function apiGetShopReviews(sku: string, page = 1, limit = 10): Promise<ShopReviewsResponse> {
  return request<ShopReviewsResponse>(
    `/shop/products/${encodeURIComponent(sku)}/reviews?page=${page}&limit=${limit}`,
    { timeoutMs: 8000 },
  );
}

/** POST /api/shop/reviews — 시공 사진 리뷰 쓰기 (로그인 · 배송 완료 주문의 주문자만 · 승인 후 게시) */
export function apiCreateShopReview(
  token: string,
  payload: { orderNo: string; sku: string; rating: number; body: string; photoUrl?: string; photos?: string[]; videoUrl?: string },
): Promise<{ ok: true; review: { id: number; status: string; rating: number }; message?: string }> {
  return request('/shop/reviews', { method: 'POST', token, body: payload, timeoutMs: 30000 });
}

export function apiRegister(input: { phone: string; name: string; pin: string }): Promise<{ token: string; profile: Profile }> {
  return request('/auth/register', { method: 'POST', body: input });
}

export function apiLogin(input: { phone: string; pin: string }): Promise<{ token: string; profile: Profile }> {
  return request('/auth/login', { method: 'POST', body: input });
}

export type OtpRequestResult = { ok: true; smsSent: boolean; devCode?: string };
export type OtpVerifyResult =
  | { ok: true; needsName: true }
  /** 탈퇴 유예 중인 번호 — 인증은 됐고, 10분짜리 ticket 으로 '복구 / 새 가입'을 고른다 (세션 없음) */
  | {
      ok: true;
      needsName?: false;
      withdrawPending: true;
      ticket: string;
      ticketExpiresAt: number;
      requestedAt: number;
      purgeAt: number;
      nameMasked: string;
    }
  | { ok: true; needsName?: false; withdrawPending?: false; token: string; profile: Profile; isNew: boolean };

export function apiOtpRequest(input: { phone: string }): Promise<OtpRequestResult> {
  return request('/auth/otp/request', { method: 'POST', body: input });
}

export function apiOtpVerify(input: {
  phone: string;
  code: string;
  name?: string;
  accountType?: string;
  role?: WorkerRole;
  /** 소셜 로그인 뒤 휴대폰 번호 확인 대기 티켓 — 있으면 가입/로그인과 함께 소셜 계정을 연결한다 */
  socialTicket?: string;
}): Promise<OtpVerifyResult> {
  return request('/auth/otp/verify', { method: 'POST', body: input });
}

/**
 * 탈퇴 유예 중인 번호를 OTP 로 확인한 뒤(verify 가 준 ticket) 계정 복구 또는 같은 번호로 새 계정 가입.
 *  · action: 'restore' → 계정 되살리기 (이름 · 전화번호 · 활동 기록 복구)
 *  · action: 'new'     → 탈퇴 계정은 바로 파기하고 새 계정 가입 (name 필요)
 */
export function apiRecoverWithdraw(input: {
  ticket: string;
  action: 'restore' | 'new';
  name?: string;
  accountType?: string;
  role?: WorkerRole;
}): Promise<{ ok: true; restored: boolean; isNew: boolean; token: string; profile: Profile }> {
  return request('/auth/recover', { method: 'POST', body: input, timeoutMs: 20000 });
}

/** 소셜 로그인(네이티브 SDK) 응답 — 이미 아는 계정이면 세션, 처음 보는 소셜이면 휴대폰 확인 티켓 */
export type SocialLoginResult =
  | { ok: true; needsPhone: false; token: string; profile: Profile; isNew: boolean }
  | {
      ok: true;
      needsPhone: true;
      ticket: string;
      provider: 'apple' | 'kakao' | 'naver' | 'google';
      email: string | null;
      name: string | null;
      picture: string | null;
    };

/** POST /api/auth/oauth/:provider — 네이티브 SDK 가 받아 온 신원 증명을 서버에서 검증한다 */
export function apiSocialLogin(provider: string, credential: Record<string, unknown>): Promise<SocialLoginResult> {
  return request('/auth/oauth/' + encodeURIComponent(provider), { method: 'POST', body: credential });
}

export function apiLogout(token: string): Promise<{ ok: true }> {
  return request('/auth/logout', { method: 'POST', token });
}

export function apiSync(token: string): Promise<SyncResponse> {
  return request('/sync', { token, timeoutMs: 20000 });
}

export function apiUpdateMe(token: string, patch: Partial<Profile>): Promise<{ profile: Profile }> {
  return request('/me', { method: 'PATCH', token, body: patch });
}

/** 회원 탈퇴 — 바로 지우지 않고 30일 유예로 접수한다(세션·푸시·소셜 연결과 개인정보는 즉시 정리,
 *  공고·지원·채팅·후기·사진은 30일 뒤 자동 삭제). 유예 안에 같은 번호로 다시 로그인하면 복구할 수 있다. */
export function apiDeleteMe(
  token: string,
  reason?: string,
): Promise<{ ok: true; deleted: true; withdrawn: true; requestedAt: number; purgeAt: number; graceDays: number }> {
  return request('/me', { method: 'DELETE', token, body: reason ? { reason } : {}, timeoutMs: 20000 });
}

export function apiCreateJob(token: string, payload: NewJobPayload): Promise<{ job: Job }> {
  return request('/jobs', { method: 'POST', token, body: payload, timeoutMs: 30000 });
}

/** PATCH /api/jobs/:id — 내 공고 수정 · 상태 변경(마감/모집중) */
export type PatchJobPayload = Partial<NewJobPayload> & { status?: '모집중' | '마감' };

export function apiPatchJob(token: string, jobId: string, payload: PatchJobPayload): Promise<{ ok: true; job: Job }> {
  return request(`/jobs/${encodeURIComponent(jobId)}`, { method: 'PATCH', token, body: payload, timeoutMs: 30000 });
}

/** DELETE /api/jobs/:id — 내 공고 삭제 */
export function apiDeleteJob(token: string, jobId: string): Promise<{ ok: true; deleted: string }> {
  return request(`/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE', token });
}

export function apiApply(
  token: string,
  jobId: string,
  payload: ApplyPayload,
): Promise<{ applicationId: string; roomId: string; alreadyApplied?: boolean }> {
  return request(`/jobs/${encodeURIComponent(jobId)}/apply`, { method: 'POST', token, body: payload });
}

export function apiApplicationChat(token: string, applicationId: string): Promise<{ roomId: string; room: ChatRoom }> {
  return request(`/applications/${encodeURIComponent(applicationId)}/chat`, { method: 'POST', token });
}

export function apiPatchApplication(
  token: string,
  applicationId: string,
  status: '다음에' | '지원완료',
): Promise<{ application: MyApplication }> {
  return request(`/applications/${encodeURIComponent(applicationId)}`, { method: 'PATCH', token, body: { status } });
}

export function apiGetRoom(token: string, roomId: string): Promise<{ room: ChatRoom }> {
  return request(`/rooms/${encodeURIComponent(roomId)}`, { token });
}

/** 채팅 메시지 본문 — 글 · 사진 data URL 배열 · 영상(업로드 후 받은 mediaId) */
export interface ChatMessageInput {
  text?: string;
  images?: string[];
  videoMediaId?: string;
}

/** POST /api/rooms/:roomId/messages — 글만(문자열) 또는 사진·영상 첨부까지 */
export function apiSendMessage(
  token: string,
  roomId: string,
  input: string | ChatMessageInput,
): Promise<{ room: ChatRoom }> {
  const payload: Record<string, unknown> =
    typeof input === 'string'
      ? { text: input }
      : {
          ...(input.text ? { text: input.text } : {}),
          ...(input.images && input.images.length ? { images: input.images } : {}),
          ...(input.videoMediaId ? { video: { mediaId: input.videoMediaId } } : {}),
        };
  // 사진 3장이면 본문이 1.5MB 안팎 — 기본 15초보다 넉넉히 기다린다
  return request(`/rooms/${encodeURIComponent(roomId)}/messages`, { method: 'POST', token, body: payload, timeoutMs: 45000 });
}

/* ───────────── 채팅 사진·영상 첨부 ───────────── */

/** 채팅 영상 재생 주소 — 서버 DTO 의 /api/chat-media/<id> 를 API 주소 기준 절대 주소로 */
export function absoluteMediaUrl(url: string): string {
  return resolveMediaUrl(url, apiBaseUrl());
}

export interface UploadedChatVideo {
  id: string;
  kind: 'video';
  url: string;
  durationMs: number;
  width: number;
  height: number;
  size: number;
  mime: string;
}

function apiErrorFromResponse(status: number, text: string): ApiClientError {
  let payload: Record<string, unknown> | null = null;
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    payload = null;
  }
  const code = typeof payload?.code === 'string' ? payload.code : `http_${status}`;
  const message =
    typeof payload?.error === 'string'
      ? payload.error
      : status >= 500
        ? '서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.'
        : `요청을 처리하지 못했어요 (${status})`;
  return new ApiClientError(status, code, message);
}

/**
 * POST /api/rooms/:roomId/media — 채팅 영상 올리기 (본문 = 영상 원본 바이트 · ≤ 30MB)
 *  · 네이티브: expo-file-system File.upload (BINARY_CONTENT, 진행률 콜백)
 *  · 웹: blob fetch → POST
 *  · 서버 R2(CHAT_MEDIA) 바인딩이 꺼져 있으면 503 media_not_configured
 */
export async function apiUploadChatVideo(
  token: string,
  roomId: string,
  input: {
    uri: string;
    mime: string;
    durationMs: number;
    width: number;
    height: number;
    onProgress?: (ratio: number) => void;
  },
): Promise<UploadedChatVideo> {
  const mime = input.mime || 'video/mp4';
  const qs =
    `?durationMs=${Math.max(0, Math.round(input.durationMs || 0))}` +
    `&width=${Math.max(0, Math.round(input.width || 0))}` +
    `&height=${Math.max(0, Math.round(input.height || 0))}`;
  const url = `${apiBaseUrl()}/rooms/${encodeURIComponent(roomId)}/media${qs}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': mime,
    Accept: 'application/json',
  };

  let status = 0;
  let text = '';
  try {
    if (Platform.OS === 'web') {
      const blobRes = await fetch(input.uri);
      const blob = await blobRes.blob();
      const res = await fetch(url, { method: 'POST', headers, body: blob });
      status = res.status;
      text = await res.text();
      input.onProgress?.(1);
    } else {
      const file = new ExpoFile(input.uri);
      const result = await file.upload(url, {
        httpMethod: 'POST',
        uploadType: UploadType.BINARY_CONTENT,
        headers,
        mimeType: mime,
        onProgress: ({ bytesSent, totalBytes }) => {
          if (totalBytes > 0) input.onProgress?.(Math.min(1, bytesSent / totalBytes));
        },
      });
      status = result.status;
      text = result.body;
    }
  } catch {
    throw new ApiClientError(0, 'network_error', '서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.');
  }

  if (status < 200 || status >= 300) throw apiErrorFromResponse(status, text);
  let payload: { media?: UploadedChatVideo } | null = null;
  try {
    payload = text ? (JSON.parse(text) as { media?: UploadedChatVideo }) : null;
  } catch {
    payload = null;
  }
  if (!payload?.media?.id) throw new ApiClientError(0, 'bad_response', '영상을 올리지 못했어요. 다시 시도해 주세요.');
  return payload.media;
}

export function apiConfirmRoom(token: string, roomId: string, card: ConfirmCard): Promise<{ room: ChatRoom }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/confirm`, { method: 'POST', token, body: { card } });
}

export function apiCompleteRoom(token: string, roomId: string): Promise<{ room: ChatRoom; me: Profile }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/complete`, { method: 'POST', token });
}

export function apiReviewRoom(
  token: string,
  roomId: string,
  tags: string[],
  note?: string,
): Promise<{ room: ChatRoom; me: Profile; delta: number }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/review`, {
    method: 'POST',
    token,
    body: { tags, note },
  });
}

export function apiReadRoom(token: string, roomId: string): Promise<{ room: ChatRoom }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/read`, { method: 'POST', token });
}

/**
 * POST /api/rooms/:roomId/cancel — 작업 확정 취소 · 상대 노쇼 신고
 *  · 작업확정 상태인 일반 공고 방에서만 성공한다 (그 밖은 409)
 *  · 서버가 공고를 다시 모집중으로 돌리고, 시스템 메시지 · 상대 알림/푸시 · 실시간 갱신까지 처리한다
 */
export function apiCancelRoom(
  token: string,
  roomId: string,
  payload: { kind: RoomCancelKind; reason: string },
): Promise<{ ok: true; kind: RoomCancelKind; status: '취소'; reportId?: string; room: ChatRoom }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/cancel`, { method: 'POST', token, body: payload });
}

/* ───────────── 앱 내 1:1 음성 통화 ───────────── */

/** POST /api/rooms/:roomId/call 본문 — invite 는 callId 없이, 나머지는 기존 통화 callId 를 붙인다 */
export type CallSignalPayload =
  | { action: 'invite' }
  | { action: 'accept' | 'reject' | 'end'; callId: string }
  | { action: 'cancel'; callId: string; reason?: 'timeout' };

export interface CallSignalResponse {
  ok: true;
  call: CallServerDto;
  room?: ChatRoom;
}

/** GET /api/rooms/:roomId/call — 이 방에 지금 걸려 있거나 통화 중인 통화 하나 (없으면 null) */
export function apiCallState(token: string, roomId: string): Promise<{ ok: true; call: CallServerDto | null }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/call`, { token, timeoutMs: 8000 });
}

/** POST /api/rooms/:roomId/call — 통화 신호 (invite · accept · reject · cancel · end) */
export function apiCallSignal(token: string, roomId: string, payload: CallSignalPayload): Promise<CallSignalResponse> {
  return request(`/rooms/${encodeURIComponent(roomId)}/call`, {
    method: 'POST',
    token,
    body: payload,
    timeoutMs: 10000,
  });
}

/**
 * 통화 오디오 WebSocket 입구 후보(티켓·callId 제외) — apiWsEndpointBases 와 같은 순서.
 * 1순위: 같은 주소 `/api/call-ws` (Cloudflare Pages Function → RoomHub DO `call:<callId>`)
 * 2순위: `laim-ws` Worker 직접 주소 (같은 티켓을 Worker 가 D1 에서 직접 검증)
 */
export function apiCallWsEndpointBases(): string[] {
  const base = apiBaseUrl();
  const same = `${base.replace(/^http/i, 'ws')}/call-ws`;
  const bases = [same];
  let isLocal = /localhost|127\.0\.0\.1/.test(base);
  try {
    if (typeof window !== 'undefined' && window.location) {
      const host = window.location.hostname;
      if (host === 'localhost' || host === '127.0.0.1') isLocal = true;
    }
  } catch {
    /* 무시 */
  }
  if (!isLocal) bases.push('wss://laim-ws.km9008.workers.dev/api/call-ws');
  return bases;
}

export function apiCreateSeeker(token: string, payload: NewSeekerPayload): Promise<{ post: SeekerPost }> {
  return request('/seekers', { method: 'POST', token, body: payload });
}

/** GET /api/seekers/:id — 구직글 상세 (숨김·내가 신고한 글이면 404) */
export function apiGetSeeker(id: string, token?: string | null): Promise<{ ok: true; seekerPost: SeekerPost }> {
  return request(`/seekers/${encodeURIComponent(id)}`, { token });
}

export function apiDeleteSeeker(token: string, id: string): Promise<{ ok: true }> {
  return request(`/seekers/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

/**
 * GET /api/users/:id — 다른 회원 공개 프로필 (프로필 · 받은 후기 · 올린 공고·구직글·커뮤니티 글 · counts)
 *  · 로그인하지 않아도 볼 수 있다(익명 글은 빠진다). 없는 회원·정지 회원은 404.
 *  · id 에 'me' 를 넣으면 로그인한 본인 프로필.
 */
export function apiGetPublicProfile(
  userId: string,
  token?: string | null,
  opts?: { portfolioOffset?: number; portfolioLimit?: number },
): Promise<PublicProfileResponse> {
  const q: string[] = [];
  if (opts?.portfolioOffset !== undefined) q.push(`portfolioOffset=${Math.max(0, Math.floor(opts.portfolioOffset))}`);
  if (opts?.portfolioLimit !== undefined) q.push(`portfolioLimit=${Math.max(1, Math.floor(opts.portfolioLimit))}`);
  return request(`/users/${encodeURIComponent(userId)}${q.length ? `?${q.join('&')}` : ''}`, { token });
}

/* ───────────── 프로필 페이지 v2 — 본인 꾸미기(커버 · 소개 · 시공 분야 · 공사 기록 · 포트폴리오) ───────────── */

export interface ProfilePagePatch {
  coverUrl?: string | null;
  headline?: string;
  specialties?: string[];
  selfProject?: Partial<SelfProjectSummary> | null;
}

export interface ProfilePageState {
  coverUrl: string | null;
  headline: string;
  specialties: string[];
  selfProject: SelfProjectSummary;
}

/** PATCH /api/me/profile-page — 내 프로필 꾸미기 (보낸 항목만 저장) */
export function apiUpdateProfilePage(
  token: string,
  patch: ProfilePagePatch,
): Promise<{ ok: true; profilePage: ProfilePageState }> {
  return request('/me/profile-page', { method: 'PATCH', token, body: patch, timeoutMs: 30000 });
}

/** POST /api/me/portfolio — 내 포트폴리오 사진 추가 */
export function apiAddPortfolioItem(
  token: string,
  payload: { imageUrl: string; caption?: string; title?: string; category?: string },
): Promise<{ ok: true; item: PublicPortfolioItem; counts: { portfolio: number } }> {
  return request('/me/portfolio', { method: 'POST', token, body: payload, timeoutMs: 40000 });
}

/** PATCH /api/me/portfolio/:id — 내 포트폴리오 항목 수정 (설명·제목·분류·순서·사진) */
export function apiUpdatePortfolioItem(
  token: string,
  id: string,
  patch: { caption?: string; title?: string; category?: string; sortOrder?: number; imageUrl?: string },
): Promise<{ ok: true; item: PublicPortfolioItem }> {
  return request(`/me/portfolio/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: patch, timeoutMs: 40000 });
}

/** DELETE /api/me/portfolio/:id — 내 포트폴리오 항목 삭제(소프트 삭제) */
export function apiDeletePortfolioItem(
  token: string,
  id: string,
): Promise<{ ok: true; deleted: true; counts: { portfolio: number } }> {
  return request(`/me/portfolio/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

/* ───────────── 커뮤니티 글 · 댓글 ───────────── */

export interface NewCommunityPostPayload {
  cat: string;
  title: string;
  body: string;
  images?: string[];
  process?: string;
  marketCategory?: string;
  price?: number;
  /** 익명으로 올리기 (현장톡 · 단가·일당 · 주의·미수금만) */
  anon?: boolean;
}

/** GET /api/community — 커뮤니티 글 목록 (내가 신고한 글 · 숨김 글 제외) */
export function apiGetCommunity(token?: string | null): Promise<{ ok: true; posts: CommunityApiPost[]; count?: number }> {
  return request('/community', { token });
}

/** GET /api/community/:id — 커뮤니티 글 상세 */
export function apiGetCommunityPost(id: string, token?: string | null): Promise<{ ok: true; post: CommunityApiPost }> {
  return request(`/community/${encodeURIComponent(id)}`, { token });
}

/** POST /api/community — 커뮤니티 글쓰기 */
export function apiCreateCommunityPost(token: string, payload: NewCommunityPostPayload): Promise<{ ok: true; post: CommunityApiPost }> {
  return request('/community', { method: 'POST', token, body: payload, timeoutMs: 30000 });
}

/** PATCH /api/community/:id — 내 장터·나눔 글 수정 · 거래완료 표시 */
export interface PatchCommunityPostPayload {
  title?: string;
  body?: string;
  images?: string[];
  price?: number | null;
  marketCategory?: string;
  closed?: boolean;
}

export function apiUpdateCommunityPost(
  token: string,
  id: string,
  payload: PatchCommunityPostPayload,
): Promise<{ ok: true; post: CommunityApiPost }> {
  return request(`/community/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: payload, timeoutMs: 30000 });
}

/** DELETE /api/community/:id — 내 커뮤니티 글 삭제 */
export function apiDeleteCommunityPost(token: string, id: string): Promise<{ ok: true; deleted: string }> {
  return request(`/community/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

/** GET /api/community/:id/comments — 댓글 목록 */
export function apiGetCommunityComments(
  postId: string,
  token?: string | null,
): Promise<{ ok: true; comments: CommunityApiComment[]; count: number }> {
  return request(`/community/${encodeURIComponent(postId)}/comments`, { token });
}

/** POST /api/community/:id/like — 좋아요 누르기 · 다시 누르면 취소 (사람마다 한 번) */
export function apiToggleCommunityLike(
  token: string,
  postId: string,
): Promise<{ ok: true; liked: boolean; likes: number }> {
  return request(`/community/${encodeURIComponent(postId)}/like`, { method: 'POST', token });
}

/** POST /api/community/:id/favorite — 커뮤니티 글 찜(북마크) 토글 (좋아요와 별개) */
export function apiToggleCommunityFavorite(token: string, postId: string): Promise<{ ok: true; favorited: boolean }> {
  return request(`/community/${encodeURIComponent(postId)}/favorite`, { method: 'POST', token });
}

/** POST /api/community/:id/comments — 댓글 쓰기 */
export function apiCreateCommunityComment(
  token: string,
  postId: string,
  body: string,
): Promise<{ ok: true; comment: CommunityApiComment; count: number }> {
  return request(`/community/${encodeURIComponent(postId)}/comments`, { method: 'POST', token, body: { body } });
}

/** DELETE /api/community/:id/comments/:commentId — 내 댓글 삭제 */
export function apiDeleteCommunityComment(
  token: string,
  postId: string,
  commentId: string,
): Promise<{ ok: true; deleted: string; count: number }> {
  return request(`/community/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`, {
    method: 'DELETE',
    token,
  });
}

export function apiToggleFavorite(token: string, jobId: string): Promise<{ favorite: boolean }> {
  return request(`/favorites/${encodeURIComponent(jobId)}`, { method: 'POST', token });
}

/** 구직글 찜 토글 */
export function apiToggleSeekerFavorite(token: string, seekerId: string): Promise<{ ok: true; favorite: boolean }> {
  return request(`/seekers/${encodeURIComponent(seekerId)}/favorite`, { method: 'POST', token });
}

/** POST /api/seekers/:id/contact — 구직자에게 채팅으로 일 제안 (제안 전용 방을 만들거나 기존 방에 이어 보낸다) */
export interface ContactSeekerPayload {
  message?: string;
  proposedPay?: number;
  payType?: '일당' | '도급';
  available?: string;
}

export function apiContactSeeker(
  token: string,
  seekerId: string,
  payload: ContactSeekerPayload,
): Promise<{ ok: true; roomId: string; reused: boolean; room: ChatRoom }> {
  return request(`/seekers/${encodeURIComponent(seekerId)}/contact`, {
    method: 'POST',
    token,
    body: payload,
    timeoutMs: 30000,
  });
}

/** POST /api/reports — 안전 · 신고 센터에서 신고 접수 (실서버 로그인 필요) */
export function apiCreateReport(token: string, payload: NewReportPayload): Promise<{ report: MyReport }> {
  return request('/reports', { method: 'POST', token, body: payload });
}

/** GET /api/reports — 내가 접수한 신고 내역 */
export function apiMyReports(token: string): Promise<{ reports: MyReport[] }> {
  return request('/reports', { token });
}

/** GET /api/blocks — 내가 차단한 회원 목록 (서버 user_blocks) */
export interface ApiBlockItem {
  blockedId: string;
  name: string;
  initial: string;
  dong: string;
  role: string;
  photoUri: string | null;
  createdAt: number;
}

export function apiGetBlocks(token: string): Promise<{ ok: true; blocks: ApiBlockItem[]; count: number }> {
  return request('/blocks', { token });
}

/** POST /api/blocks — 회원 차단 (blockedId = 상대 계정 id) */
export function apiBlockUser(token: string, blockedId: string): Promise<{ ok: true; blockedId: string }> {
  return request('/blocks', { method: 'POST', token, body: { blockedId } });
}

/** DELETE /api/blocks/:id — 차단 해제 (:id = 차단한 회원의 user id) */
export function apiUnblockUser(token: string, blockedId: string): Promise<{ ok: true; unblocked: string }> {
  return request(`/blocks/${encodeURIComponent(blockedId)}`, { method: 'DELETE', token });
}

/** POST /api/inquiries — 1:1 문의 등록 (로그인한 사용자 본인) */
export function apiCreateInquiry(token: string, payload: NewInquiryPayload): Promise<{ ok: true; inquiry: ApiInquiry }> {
  return request('/inquiries', { method: 'POST', token, body: payload });
}

/** GET /api/inquiries/mine — 내가 남긴 1:1 문의 목록 + 관리자 답변 (최신 순) */
export function apiMyInquiries(token: string): Promise<InquiryListResponse> {
  return request('/inquiries/mine', { token });
}

/** GET /api/me/verify-request — 내 사업자 · 자격 인증 서류 신청 현황 (최신 5건) */
export function apiGetVerifyRequests(token: string): Promise<VerifyRequestListResponse> {
  return request<VerifyRequestListResponse>('/me/verify-request', { token });
}

/** POST /api/me/verify-request — 사업자 · 자격 인증 서류 접수 (진행 중인 '대기' 신청이 있으면 409) */
export function apiSubmitVerifyRequest(
  token: string,
  payload: { kind: VerifyKind; docDataUrl: string; note?: string },
): Promise<{ ok: true; request: VerifyRequest }> {
  return request('/me/verify-request', { method: 'POST', token, body: payload, timeoutMs: 30000 });
}

export function apiRegisterPushToken(
  token: string,
  payload: { token: string; platform: 'ios' | 'android' },
): Promise<{ ok: true }> {
  return request<{ ok: true }>('/push/register', { method: 'POST', token, body: payload });
}

export function apiUnregisterPushToken(token: string, pushToken?: string): Promise<{ ok: true }> {
  return request<{ ok: true }>('/push/register', {
    method: 'DELETE',
    token,
    body: pushToken ? { token: pushToken } : {},
  });
}

export function apiReadNotices(token: string, opts: { id?: string; all?: boolean }): Promise<{ ok: true }> {
  return request('/notices/read', { method: 'POST', token, body: opts });
}

/* ───────────── 키워드·공정 알림 기준 (서버 저장 · 서버 매칭) ───────────── */

export function apiGetAlerts(token: string): Promise<{ ok: true; alerts: AlertRule[] }> {
  return request('/alerts', { token });
}

export interface NewAlertPayload {
  scope: AlertRule['scope'];
  keyword: string;
  process: AlertRule['process'];
  radiusKm: number;
  withinDays: number;
  enabled?: boolean;
}

export function apiCreateAlert(token: string, payload: NewAlertPayload): Promise<{ ok: true; alert: AlertRule }> {
  return request('/alerts', { method: 'POST', token, body: payload });
}

export function apiPatchAlert(token: string, id: string, enabled: boolean): Promise<{ ok: true; alert: AlertRule }> {
  return request(`/alerts/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: { enabled } });
}

export function apiDeleteAlert(token: string, id: string): Promise<{ ok: true; deleted: string }> {
  return request(`/alerts/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

/* ───────────── 실시간 채팅 (WebSocket) ───────────── */

/** 1회용 WebSocket 연결 티켓(60초) 발급 — 브라우저 WebSocket 은 헤더를 못 넣어서 쿼리로 쓴다 */
export function apiWsTicket(token: string): Promise<{ ticket: string; expiresAt: number }> {
  return request('/ws-ticket', { method: 'POST', token, timeoutMs: 8000 });
}

/**
 * 운영 콘솔(/ops-k9m2/) 바로 입장용 1회용 티켓(60초) 발급 — 관리자 세션 필요.
 * 받은 티켓을 `/ops-k9m2/#t=<ticket>` 로 넘기면 콘솔이 세션 토큰과 바꿔 로그인 화면 없이 열린다.
 */
export function apiOpsTicket(token: string): Promise<{ ok: true; ticket: string; expiresAt: number }> {
  return request('/admin/ops-ticket', { method: 'POST', token, timeoutMs: 6000 });
}

/**
 * 실시간 WebSocket 입구 후보(티켓 제외)
 * 1순위: 같은 주소 `/api/ws` (Cloudflare Pages Function → Durable Object)
 * 2순위: `laim-ws` Worker 직접 주소 (같은 티켓을 Worker 가 D1 에서 직접 검증)
 * 로컬 개발(localhost)에서는 같은 주소만 쓴다.
 */
export function apiWsEndpointBases(): string[] {
  const base = apiBaseUrl();
  const same = `${base.replace(/^http/i, 'ws')}/ws`;
  const bases = [same];
  let isLocal = /localhost|127\.0\.0\.1/.test(base);
  try {
    if (typeof window !== 'undefined' && window.location) {
      const host = window.location.hostname;
      if (host === 'localhost' || host === '127.0.0.1') isLocal = true;
    }
  } catch {
    /* 무시 */
  }
  if (!isLocal) bases.push('wss://laim-ws.km9008.workers.dev/api/ws');
  return bases;
}

/* ───────────── 홈 하이브리드 AI 검색 · 음성 커맨드 (2단계) ───────────── */

export interface HomeCommandApiResponse {
  ok: true;
  action: string;
  query?: string;
  dong?: string;
  process?: string;
  role?: string;
  urgent?: boolean;
  toolId?: string;
  tab?: string;
  draftTitle?: string;
  draftPay?: number;
  draftDate?: string;
  dateFilter?: string;
  reply?: string;
  model?: string;
  latencyMs?: number;
}

/**
 * POST /api/home/command — 복잡한 자연어 의도 해석 (laim-web · Gemini 3.5 Flash Lite).
 * · 앱 안 규칙 파서(domain/homeCommand.ts)가 먼저 처리하면 이 API 는 부르지 않는다.
 * · 429 · 503 · 타임아웃 · 네트워크 오류는 ApiClientError 로 던진다 — 호출한 홈 커맨드 시트가
 *   기존 글자 검색 결과 + 안내 문구로 폴백한다.
 */
export function apiHomeCommand(text: string): Promise<HomeCommandApiResponse> {
  return request<HomeCommandApiResponse>('/home/command', { method: 'POST', body: { text }, timeoutMs: 14000 });
}

export interface HomeTranscribeApiResponse {
  ok: true;
  transcript: string;
  engine: string;
  model?: string;
  latencyMs?: number;
}

/**
 * POST /api/home/transcribe — 짧은 음성 녹음을 글로 받아쓰기.
 * · 서버는 Workers AI Whisper(env.AI)를 먼저 쓰고, 없거나 실패하면 Gemini 오디오 전사로 폴백한다.
 */
export function apiHomeTranscribe(audioBase64: string, mimeType: string): Promise<HomeTranscribeApiResponse> {
  return request<HomeTranscribeApiResponse>('/home/transcribe', {
    method: 'POST',
    body: { audioBase64, mimeType },
    timeoutMs: 30000,
  });
}

/* ───────────── 홈 AI 비서 실시간 음성 통화 (POST /api/home/live-token · 2027-01-01) ───────────── */

/** Gemini Live WebSocket 기본 주소 (서버 응답에 wsUrl 이 없을 때) */
const HOME_LIVE_WS_URL =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained';

export interface HomeLiveTokenResponse {
  ok: true;
  /** 15분짜리 일회용 임시 토큰 — auth_tokens/ 로 시작한다 (GEMINI_API_KEY 는 앱에 오지 않는다) */
  token: string;
  model: string;
  /** Gemini Live WebSocket 주소 (access_token 은 붙이기 전) */
  wsUrl: string;
  expireTime?: string;
  newSessionExpireTime?: string;
  expiresInSec?: number;
  newSessionExpiresInSec?: number;
  /** 토큰에 잠긴 AI 비서 지시문 (앱은 보내지 않는다 — 참고용) */
  systemInstruction?: string;
  /** 토큰에 잠긴 목소리 ID */
  voice?: string;
  setupLocked?: boolean;
  latencyMs?: number;
}

/**
 * POST /api/home/live-token — 라임 AI 비서 실시간 음성 통화용 15분 일회용 토큰.
 *  · voice 는 지원하는 목소리 ID 일 때만 보낸다 (빈 값 · 미지원이면 서버 기본 목소리 ko-kr-concierge-1)
 *  · context(선택)는 AI 비서가 아는 짧은 정보 — userName ≤24자 · dong ≤20자 로 다듬어 보낸다
 *  · 실패는 ApiClientError(한국어 message) 로 던진다 — 통화 화면이 그 문구를 그대로 보여 준다
 */
export async function apiHomeLiveToken(
  voice?: string,
  context?: { userName?: string; dong?: string },
): Promise<HomeLiveTokenResponse> {
  const body: Record<string, unknown> = {};
  const voicePayload = buildLiveTokenVoicePayload(voice);
  if (voicePayload.voice) body.voice = voicePayload.voice;
  const clean = (value: unknown, max: number): string =>
    typeof value === 'string'
      ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim()
      : '';
  const ctx: Record<string, string> = {};
  const userName = clean(context?.userName, 24);
  const dong = clean(context?.dong, 20);
  if (userName) ctx.userName = userName;
  if (dong) ctx.dong = dong;
  if (Object.keys(ctx).length > 0) body.context = ctx;

  let res: HomeLiveTokenResponse;
  try {
    res = await request<HomeLiveTokenResponse>('/home/live-token', { method: 'POST', body, timeoutMs: 20000 });
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw new ApiClientError(err.status, err.code, homeLiveTokenErrorMessage(err.status, err.code, err.message));
    }
    throw new ApiClientError(0, 'network_error', homeLiveTokenErrorMessage(0, 'network_error'));
  }
  const token = typeof res?.token === 'string' ? res.token.trim() : '';
  if (!res || res.ok !== true || !token.startsWith('auth_tokens/')) {
    throw new ApiClientError(502, 'gemini_invalid_response', homeLiveTokenErrorMessage(502, 'gemini_invalid_response'));
  }
  return {
    ...res,
    token,
    model: typeof res.model === 'string' && res.model.trim() ? res.model.trim() : 'models/gemini-live-1',
    wsUrl: typeof res.wsUrl === 'string' && res.wsUrl.trim() ? res.wsUrl.trim() : HOME_LIVE_WS_URL,
  };
}

/* ───────────── 현장 노트 (1단계 · 2026-12-29) ───────────── */

export interface SiteListResponse {
  ok: true;
  sites: SiteSummary[];
}

export interface SiteDetailResponse {
  ok: true;
  site: SiteDetail;
}

export interface NewSitePayload {
  title: string;
  address?: string;
  area_pyeong?: number | null;
  status?: SiteStatus;
  start_date?: string;
  end_date?: string;
  quote_amount?: number | null;
}

/** GET /api/sites — 내 현장 목록 (로그인 필요) */
export function apiListSites(token: string): Promise<SiteListResponse> {
  return request<SiteListResponse>('/sites', { token });
}

/** POST /api/sites — 현장 만들기 (만든 사람이 자동 관리자) */
export function apiCreateSite(token: string, payload: NewSitePayload): Promise<SiteDetailResponse> {
  return request<SiteDetailResponse>('/sites', { method: 'POST', token, body: payload });
}

/** GET /api/sites/:id — 현장 상세 (붙은 3D 스캔 · 사람 · 내 역할) */
export function apiGetSite(token: string, id: string): Promise<SiteDetailResponse> {
  return request<SiteDetailResponse>(`/sites/${encodeURIComponent(id)}`, { token });
}

/** PATCH /api/sites/:id — 현장 이름·주소·평수·상태·기간 편집 (관리자만) */
export function apiUpdateSite(
  token: string,
  id: string,
  patch: Partial<NewSitePayload>,
): Promise<SiteDetailResponse> {
  return request<SiteDetailResponse>(`/sites/${encodeURIComponent(id)}`, { method: 'PATCH', token, body: patch });
}

/** DELETE /api/sites/:id — 현장 삭제 (관리자만 · 붙인 링크만 지우고 3D 결과는 남는다) */
export function apiDeleteSite(token: string, id: string): Promise<{ ok: true; deleted: string }> {
  return request<{ ok: true; deleted: string }>(`/sites/${encodeURIComponent(id)}`, { method: 'DELETE', token });
}

/** POST /api/sites/:id/splats — 현장에 3D 스캔 붙이기 (관리자·작업자) */
export function apiAttachSiteSplat(
  token: string,
  siteId: string,
  jobId: string,
  roomLabel?: string,
): Promise<SiteDetailResponse> {
  const body: Record<string, unknown> = { job_id: jobId };
  if (roomLabel && roomLabel.trim()) body.room_label = roomLabel.trim();
  return request<SiteDetailResponse>(`/sites/${encodeURIComponent(siteId)}/splats`, {
    method: 'POST',
    token,
    body,
  });
}

/** DELETE /api/sites/:id/splats/:jobId — 현장에서 3D 스캔 떼기 (관리자·작업자) */
export function apiDetachSiteSplat(token: string, siteId: string, jobId: string): Promise<SiteDetailResponse> {
  return request<SiteDetailResponse>(`/sites/${encodeURIComponent(siteId)}/splats/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
    token,
  });
}

/** PATCH /api/sites/:id/role — 「이 현장에서 나는?」 내 역할 설정 (관리자 · 작업자 · 발주자) */
export function apiSetSiteRole(token: string, siteId: string, role: SiteRole): Promise<SiteDetailResponse> {
  return request<SiteDetailResponse>(`/sites/${encodeURIComponent(siteId)}/role`, {
    method: 'PATCH',
    token,
    body: { role },
  });
}

/* ───────────── 현장 노트 2단계 — 일정 · 내 달력 (2026-12-29) ───────────── */

export interface SiteScheduleListResponse {
  ok: true;
  schedules: SiteSchedule[];
  month: string | null;
}

export interface SiteScheduleResponse {
  ok: true;
  schedule: SiteSchedule;
}

export interface SiteSchedulePresetResponse {
  ok: true;
  created: number;
  schedules: SiteSchedule[];
}

export interface SiteSchedulePayload {
  title?: string;
  process_code?: string | null;
  work_date: string;
  end_date?: string;
  assignee_name?: string;
  memo?: string;
}

/** GET /api/sites/:id/schedules — 현장 일정 목록 (month 를 빼면 전체) */
export function apiListSiteSchedules(token: string, siteId: string, month?: string): Promise<SiteScheduleListResponse> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return request<SiteScheduleListResponse>(`/sites/${encodeURIComponent(siteId)}/schedules${q}`, { token });
}

/** POST /api/sites/:id/schedules — 일정 1건 추가 (관리자) */
export function apiCreateSiteSchedule(
  token: string,
  siteId: string,
  payload: SiteSchedulePayload & { status?: ScheduleStatus },
): Promise<SiteScheduleResponse> {
  return request<SiteScheduleResponse>(`/sites/${encodeURIComponent(siteId)}/schedules`, {
    method: 'POST',
    token,
    body: payload,
  });
}

/** POST /api/sites/:id/schedules { preset: 'auto21' } — 공정 21종 기본 일정 채우기 (관리자) */
export function apiCreateSiteSchedulePreset(
  token: string,
  siteId: string,
  startDate?: string,
  replace?: boolean,
): Promise<SiteSchedulePresetResponse> {
  const body: Record<string, unknown> = { preset: 'auto21' };
  if (startDate) body.start_date = startDate;
  if (replace) body.replace = true;
  return request<SiteSchedulePresetResponse>(`/sites/${encodeURIComponent(siteId)}/schedules`, {
    method: 'POST',
    token,
    body,
  });
}

/** PATCH /api/sites/:id/schedules/:scheduleId — 일정 편집 (관리자) · 상태만은 작업자도 */
export function apiUpdateSiteSchedule(
  token: string,
  siteId: string,
  scheduleId: string,
  patch: Partial<SiteSchedulePayload> & { status?: ScheduleStatus; process_code?: string | null },
): Promise<SiteScheduleResponse> {
  return request<SiteScheduleResponse>(
    `/sites/${encodeURIComponent(siteId)}/schedules/${encodeURIComponent(scheduleId)}`,
    { method: 'PATCH', token, body: patch },
  );
}

/** DELETE /api/sites/:id/schedules/:scheduleId — 일정 삭제 (관리자) */
export function apiDeleteSiteSchedule(
  token: string,
  siteId: string,
  scheduleId: string,
): Promise<{ ok: true; deleted: string }> {
  return request<{ ok: true; deleted: string }>(
    `/sites/${encodeURIComponent(siteId)}/schedules/${encodeURIComponent(scheduleId)}`,
    { method: 'DELETE', token },
  );
}

/** GET /api/my/calendar?month=YYYY-MM — 내가 속한 모든 현장의 일정을 날짜별로 */
export function apiGetMyCalendar(token: string, month?: string): Promise<MyCalendarResponse> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return request<MyCalendarResponse>(`/my/calendar${q}`, { token });
}

/* ───────────── 현장 노트 3단계 — 자재 발주 · 돈 원장 · 내 지갑 (2026-12-29) ───────────── */

export interface SiteMaterialListResponse {
  ok: true;
  materials: SiteMaterialView[];
  /** 관리자 응답에만 있다 */
  total?: number;
}

export interface SiteMaterialPayload {
  name?: string;
  unit_price?: number;
  qty?: number;
  arrival_date?: string;
  process_code?: string | null;
  status?: 'ordered' | 'received';
  vendor?: string;
  memo?: string;
}

/** GET /api/sites/:id/materials — 관리자는 단가·금액 포함 전체, 작업자는 이름·도착일·공정·상태만 */
export function apiListSiteMaterials(token: string, siteId: string): Promise<SiteMaterialListResponse> {
  return request<SiteMaterialListResponse>(`/sites/${encodeURIComponent(siteId)}/materials`, { token });
}

export function apiCreateSiteMaterial(
  token: string,
  siteId: string,
  payload: SiteMaterialPayload,
): Promise<{ ok: true; material: SiteMaterialView }> {
  return request<{ ok: true; material: SiteMaterialView }>(`/sites/${encodeURIComponent(siteId)}/materials`, {
    method: 'POST',
    token,
    body: payload,
  });
}

export function apiUpdateSiteMaterial(
  token: string,
  siteId: string,
  materialId: string,
  patch: SiteMaterialPayload,
): Promise<{ ok: true; material: SiteMaterialView }> {
  return request<{ ok: true; material: SiteMaterialView }>(
    `/sites/${encodeURIComponent(siteId)}/materials/${encodeURIComponent(materialId)}`,
    { method: 'PATCH', token, body: patch },
  );
}

export function apiDeleteSiteMaterial(
  token: string,
  siteId: string,
  materialId: string,
): Promise<{ ok: true; deleted: string }> {
  return request<{ ok: true; deleted: string }>(
    `/sites/${encodeURIComponent(siteId)}/materials/${encodeURIComponent(materialId)}`,
    { method: 'DELETE', token },
  );
}

export interface SiteLedgerResponse {
  ok: true;
  entries: SiteLedgerEntry[];
  summary: SiteMoneySummary;
}

export interface SiteLedgerPayload {
  kind?: SiteLedgerEntry['kind'];
  title?: string;
  amount?: number;
  work_date?: string;
  schedule_id?: string | null;
  user_id?: string | null;
  paid?: boolean;
  memo?: string;
}

/** GET /api/sites/:id/ledger — 돈 원장 + 요약 (관리자 전용) */
export function apiListSiteLedger(token: string, siteId: string): Promise<SiteLedgerResponse> {
  return request<SiteLedgerResponse>(`/sites/${encodeURIComponent(siteId)}/ledger`, { token });
}

export function apiCreateSiteLedgerEntry(
  token: string,
  siteId: string,
  payload: SiteLedgerPayload & { kind: SiteLedgerEntry['kind']; title: string; amount: number },
): Promise<{ ok: true; entry: SiteLedgerEntry; summary: SiteMoneySummary }> {
  return request<{ ok: true; entry: SiteLedgerEntry; summary: SiteMoneySummary }>(
    `/sites/${encodeURIComponent(siteId)}/ledger`,
    { method: 'POST', token, body: payload },
  );
}

export function apiUpdateSiteLedgerEntry(
  token: string,
  siteId: string,
  entryId: string,
  patch: SiteLedgerPayload,
): Promise<{ ok: true; entry: SiteLedgerEntry; summary: SiteMoneySummary }> {
  return request<{ ok: true; entry: SiteLedgerEntry; summary: SiteMoneySummary }>(
    `/sites/${encodeURIComponent(siteId)}/ledger/${encodeURIComponent(entryId)}`,
    { method: 'PATCH', token, body: patch },
  );
}

export function apiDeleteSiteLedgerEntry(
  token: string,
  siteId: string,
  entryId: string,
): Promise<{ ok: true; deleted: string; summary: SiteMoneySummary }> {
  return request<{ ok: true; deleted: string; summary: SiteMoneySummary }>(
    `/sites/${encodeURIComponent(siteId)}/ledger/${encodeURIComponent(entryId)}`,
    { method: 'DELETE', token },
  );
}

/** GET /api/my/wallet?month=YYYY-MM — 행위 기반 내 지갑 */
export function apiGetMyWallet(token: string, month?: string): Promise<WalletResponse> {
  const q = month ? `?month=${encodeURIComponent(month)}` : '';
  return request<WalletResponse>(`/my/wallet${q}`, { token });
}

/** PATCH /api/my/wallet/:entryId — 입금 완료/대기 토글 (관리자 또는 내 명의 행) */
export function apiSetWalletEntryPaid(
  token: string,
  entryId: string,
  paid: boolean,
): Promise<{ ok: true; id: string; paid: boolean }> {
  return request<{ ok: true; id: string; paid: boolean }>(`/my/wallet/${encodeURIComponent(entryId)}`, {
    method: 'PATCH',
    token,
    body: { paid },
  });
}

/* ───────────── 현장 노트 4단계 — 초대 코드 · 멤버 · 코드로 합류 (2026-12-29) ───────────── */

export interface SiteInviteListResponse {
  ok: true;
  invites: SiteInvite[];
}

export interface SiteInviteResponse {
  ok: true;
  invite: SiteInvite;
}

/** GET /api/sites/:id/invites — 활성 초대 코드 목록 (관리자) */
export function apiListSiteInvites(token: string, siteId: string): Promise<SiteInviteListResponse> {
  return request<SiteInviteListResponse>(`/sites/${encodeURIComponent(siteId)}/invites`, { token });
}

/** POST /api/sites/:id/invites — 초대 코드 생성 (관리자) */
export function apiCreateSiteInvite(
  token: string,
  siteId: string,
  payload: { role: InviteRole; expires_in_days?: number; max_uses?: number | null },
): Promise<SiteInviteResponse> {
  return request<SiteInviteResponse>(`/sites/${encodeURIComponent(siteId)}/invites`, {
    method: 'POST',
    token,
    body: payload,
  });
}

/** DELETE /api/sites/:id/invites/:code — 초대 코드 폐기 (관리자) */
export function apiRevokeSiteInvite(token: string, siteId: string, code: string): Promise<{ ok: true; revoked: string }> {
  return request<{ ok: true; revoked: string }>(
    `/sites/${encodeURIComponent(siteId)}/invites/${encodeURIComponent(code)}`,
    { method: 'DELETE', token },
  );
}

export interface JoinSiteResponse {
  ok: true;
  joined: boolean;
  already_member: boolean;
  role: SiteRole;
  site: SiteDetail;
}

/** POST /api/sites/join { code } — 초대 코드로 현장에 합류 (작업자 · 발주자 계정) */
export function apiJoinSiteByCode(token: string, code: string): Promise<JoinSiteResponse> {
  return request<JoinSiteResponse>('/sites/join', { method: 'POST', token, body: { code } });
}

/** GET /api/sites/:id/members — 현장 사람 목록 (역할·이름만) */
export function apiListSiteMembers(token: string, siteId: string): Promise<{ ok: true; members: SiteMember[] }> {
  return request<{ ok: true; members: SiteMember[] }>(`/sites/${encodeURIComponent(siteId)}/members`, { token });
}
