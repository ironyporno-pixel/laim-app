/**
 * 라임(LAIM) API 클라이언트 — Cloudflare Pages Functions(`/api/*`) + D1
 *
 * · 웹(laim.co.kr, *.pages.dev, 로컬 wrangler pages dev)에서는 같은 주소의 `/api` 를 부른다.
 * · 네이티브 앱에서는 EXPO_PUBLIC_API_URL 이 있으면 그 주소를, 없으면 https://laim.co.kr/api 를 쓴다.
 * · 서버가 없거나(로컬 Expo 개발 서버 등) 실패하면 호출한 쪽(AppStore)이 체험 모드로 남는다.
 */

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { HomeConfig } from '@/domain/homeConfig';
import type { CallServerDto } from '@/domain/call';
import type { SiteDetail, SiteRole, SiteStatus, SiteSummary } from '@/domain/sites';
import type { CommunityApiComment, CommunityApiPost } from '@/domain/community';
import type {
  AppNotice,
  Applicant,
  ChatRoom,
  ConfirmCard,
  Job,
  MyApplication,
  PayType,
  Process,
  Profile,
  SeekerPost,
  WorkerRole,
} from '@/domain/types';

export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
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
      throw new ApiClientError(res.status, code, message);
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
}

export interface PublicConfigResponse {
  ok: true;
  themeSkin: 'black-lime' | 'white-lime';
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

/** 인증 서류 종류 — 사업자등록증(biz) · 자격증(license) */
export type VerifyKind = 'biz' | 'license';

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

export function apiRegister(input: { phone: string; name: string; pin: string }): Promise<{ token: string; profile: Profile }> {
  return request('/auth/register', { method: 'POST', body: input });
}

export function apiLogin(input: { phone: string; pin: string }): Promise<{ token: string; profile: Profile }> {
  return request('/auth/login', { method: 'POST', body: input });
}

export type OtpRequestResult = { ok: true; smsSent: boolean; devCode?: string };
export type OtpVerifyResult =
  | { ok: true; needsName: true }
  | { ok: true; needsName?: false; token: string; profile: Profile; isNew: boolean };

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

/** 회원 탈퇴 — 계정과 연결된 공고·지원·채팅·후기·사진을 서버에서 함께 삭제한다 */
export function apiDeleteMe(token: string): Promise<{ ok: true; deleted: true }> {
  return request('/me', { method: 'DELETE', token, timeoutMs: 20000 });
}

export function apiCreateJob(token: string, payload: NewJobPayload): Promise<{ job: Job }> {
  return request('/jobs', { method: 'POST', token, body: payload, timeoutMs: 30000 });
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

export function apiSendMessage(token: string, roomId: string, text: string): Promise<{ room: ChatRoom }> {
  return request(`/rooms/${encodeURIComponent(roomId)}/messages`, { method: 'POST', token, body: { text } });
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

/* ───────────── 커뮤니티 글 · 댓글 ───────────── */

export interface NewCommunityPostPayload {
  cat: string;
  title: string;
  body: string;
  images?: string[];
  process?: string;
  marketCategory?: string;
  price?: number;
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

/** POST /api/reports — 안전 · 신고 센터에서 신고 접수 (실서버 로그인 필요) */
export function apiCreateReport(token: string, payload: NewReportPayload): Promise<{ report: MyReport }> {
  return request('/reports', { method: 'POST', token, body: payload });
}

/** GET /api/reports — 내가 접수한 신고 내역 */
export function apiMyReports(token: string): Promise<{ reports: MyReport[] }> {
  return request('/reports', { token });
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
