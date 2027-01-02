import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Animated, AppState as RNAppState, Platform, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  AUTO_REPLIES,
  COUNTER_REVIEW_TAGS,
  DONG_LIST,
  DEFAULT_DONG_ID,
  ME_SEED,
  buildSeedApplicants,
  buildSeedJobs,
  buildSeedMyApplications,
  buildSeedCommunity,
  buildSeedCommunityComments,
  buildSeedNotices,
  buildSeedRooms,
  buildSeedSeekerPosts,
} from '@/data/seed';
import type {
  AlertRule,
  AppNotice,
  Applicant,
  ApplicantStatus,
  CommunityKind,
  CommunityComment,
  CommunityPost,
  ChatMessage,
  ChatRoom,
  ConfirmCard,
  DateFilter,
  Dong,
  Job,
  JobImageKey,
  MarketCategory,
  MyApplication,
  MyApplicationStatus,
  PendingChatVideo,
  SeekerPost,
  PayType,
  Process,
  ProcessFilter,
  Profile,
  RoleFilter,
  RoomCancelKind,
  RoomStatus,
  WorkerRole,
} from '@/domain/types';
import {
  COMPLETE_DELTA,
  REHIRE_TAG,
  clampTemp,
  levelOf,
  levelSpec,
  reviewDelta,
} from '@/domain/levels';
import { clockLabel, formatNumber, formatPay, haversineKm, splitRoles } from '@/domain/format';
import { sortJobItems } from '@/domain/jobSort';
import {
  appendComment,
  communityCommentFromApi,
  communityPostFromApi,
  mergeCommentMap,
  removeComment,
} from '@/domain/community';
import { localReportBlockReason } from '@/domain/reports';
import { cancelSystemText, isRoomCancelled } from '@/domain/roomFlow';
import { CHAT_MAX_PHOTOS, chatMessageFingerprint, demoReplyForMedia } from '@/domain/chatMedia';import * as api from '@/api/client';
import { publishCallSignal } from '@/call/callSignals';
import { registerPushTokenForSession, unregisterPushTokenForSession } from '@/utils/push';
import { cancelWorkReminders, scheduleWorkReminders } from '@/utils/workReminders';
import type { SyncResponse } from '@/api/client';
import { currentOAuthClientConfig, isSocialCancel, runNativeSocialLogin, socialLoginErrorText } from '@/auth/socialAuth';
import {
  SOCIAL_PROVIDER_LABEL,
  isSocialProviderConfigured,
  socialLoginErrorMessage,
  type SocialPending,
  type SocialProvider,
} from '@/domain/socialAuth';
import {
  applyThemeSkin,
  colors,
  getThemeSkin,
  normalizeThemePref,
  radius,
  resolveThemeSkin,
  shadow,
  sp,
  type,
  themedStyles,
  useThemeVersion,
  THEME_PREF_KEY,
} from '@/theme/tokens';
import type { ThemePref, ThemeSkin } from '@/theme/tokens';

export type AppMode = 'demo' | 'live';

/* ───────────── 단골 작업자 · 수입/미수금 · 차단 목록 · 신고 (로컬 상태) ───────────── */

/** 단골 작업자 · 팀 — 다시 부르고 싶은 사람 */
export interface RegularWorker {
  id: string;
  name: string;
  role: WorkerRole;
  process: Process;
  temp: number;
  note: string;
  lastWorkedAt?: number;
}

export type LedgerStatus = '입금완료' | '미수금';

/** 수입 · 미수금 메모 한 줄 */
export interface LedgerEntry {
  id: string;
  site: string;
  amount: number;
  /** 'YYYY-MM-DD' */
  date: string;
  status: LedgerStatus;
  createdAt: number;
}

/** 차단 목록 */
export interface BlockedUser {
  /** 앱 안 항목 id — 실서버(live) 차단은 상대 계정 id(blockedId)와 같다 */
  id: string;
  /** 실서버 user_blocks 의 차단 대상 계정 id (특히 live 에서만 채워진다) */
  userId?: string;
  name: string;
  reason: string;
  blockedAt: number;
}

/** 서버 GET /api/blocks 항목 → 앱 차단 목록 항목 */
export function blockedUserFromApi(b: api.ApiBlockItem): BlockedUser {
  return {
    id: b.blockedId,
    userId: b.blockedId,
    name: b.name,
    reason: '차단한 회원',
    blockedAt: b.createdAt,
  };
}

/** 안전 · 신고 센터에서 접수한 내 신고 내역 */
export interface MyReportItem {
  id: string;
  reason: string;
  detail: string;
  status: string;
  targetType?: string;
  targetId?: string;
  createdAt: number;
}

function todayDateString(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const p = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function defaultRegulars(): RegularWorker[] {
  const now = Date.now();
  return [
    {
      id: 'reg-sample-1',
      name: '김성수 반장',
      role: '반장/팀',
      process: '목공',
      temp: 52.4,
      note: '잠실·송파 목공 마감 팀 · 3회 함께 작업',
      lastWorkedAt: now - 6 * 86400000,
    },
    {
      id: 'reg-sample-2',
      name: '박지훈 기공',
      role: '기공',
      process: '전기',
      temp: 44.8,
      note: '다운라이트 · 분전함 작업 · 2회 함께 작업',
      lastWorkedAt: now - 19 * 86400000,
    },
  ];
}

function defaultLedger(): LedgerEntry[] {
  const now = Date.now();
  return [
    { id: 'led-sample-1', site: '잠실 리센츠 34평 목공', amount: 3800000, date: todayDateString(-3), status: '입금완료', createdAt: now - 3 * 86400000 },
    { id: 'led-sample-2', site: '가락 헬리오시티 전기', amount: 2100000, date: todayDateString(-9), status: '미수금', createdAt: now - 9 * 86400000 },
  ];
}

function defaultBlocked(): BlockedUser[] {
  return [
    { id: 'blk-sample-1', name: '이OO 기공', reason: '노쇼 — 약속 시간에 연락 없이 미도착', blockedAt: Date.now() - 12 * 86400000 },
  ];
}

const LS_KEYS = {
  profile: 'laim.profile.v1',
  regulars: 'laim.regulars.v1',
  ledger: 'laim.ledger.v1',
  blocked: 'laim.blocked.v1',
  reports: 'laim.reports.v1',
  alerts: 'laim.alerts.v1',
  seenAlerts: 'laim.alerts.seen.v1',
  communityComments: 'laim.community.comments.v1',
  /** 마이 탭 [다크 | 라이트] 화면 테마 선택 — 값 'dark' | 'light' */
  themePref: THEME_PREF_KEY,
} as const;

function loadLocal<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function saveLocal(key: string, value: unknown): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장할 수 없는 환경(네이티브 메모리 등)에서는 조용히 넘어간다 */
  }
}

/** 내 프로필(사진·공정·경력 등) — 체험 모드에서도 앱을 껐다 켜면 남아 있게 저장한다 */
async function loadProfileLocal(): Promise<Partial<Profile> | null> {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(LS_KEYS.profile);
      return raw ? (JSON.parse(raw) as Partial<Profile>) : null;
    }
    const raw = await AsyncStorage.getItem(LS_KEYS.profile);
    return raw ? (JSON.parse(raw) as Partial<Profile>) : null;
  } catch {
    return null;
  }
}

function saveProfileLocal(patch: Partial<Profile>): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const prev = JSON.parse(localStorage.getItem(LS_KEYS.profile) || '{}') as Record<string, unknown>;
      localStorage.setItem(LS_KEYS.profile, JSON.stringify({ ...prev, ...patch }));
      return;
    }
    AsyncStorage.getItem(LS_KEYS.profile)
      .then((raw) => {
        const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
        return AsyncStorage.setItem(LS_KEYS.profile, JSON.stringify({ ...prev, ...patch }));
      })
      .catch(() => {});
  } catch {
    /* 무시 */
  }
}

function clearProfileLocal(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_KEYS.profile);
    else AsyncStorage.removeItem(LS_KEYS.profile).catch(() => {});
  } catch {
    /* 무시 */
  }
}

/** 화면 테마 선택(다크/라이트) — 웹은 localStorage, 아이폰은 AsyncStorage. 값은 'dark' | 'light' 그대로 저장한다 */
function readThemePrefSync(): ThemePref | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return normalizeThemePref(localStorage.getItem(LS_KEYS.themePref));
  } catch {
    return null;
  }
}

async function loadThemePref(): Promise<ThemePref | null> {
  try {
    if (typeof localStorage !== 'undefined') return normalizeThemePref(localStorage.getItem(LS_KEYS.themePref));
    return normalizeThemePref(await AsyncStorage.getItem(LS_KEYS.themePref));
  } catch {
    return null;
  }
}

function saveThemePrefLocal(pref: ThemePref): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_KEYS.themePref, pref);
    else AsyncStorage.setItem(LS_KEYS.themePref, pref).catch(() => {});
  } catch {
    /* 무시 */
  }
}

// 웹: 첫 렌더 전에 저장된 화면 테마 선택을 먼저 적용해 깜빡임을 막는다 (SSR·네이티브에서는 아무 일도 하지 않는다)
if (Platform.OS === 'web') {
  const bootPref = readThemePrefSync();
  if (bootPref) applyThemeSkin(resolveThemeSkin(getThemeSkin(), bootPref));
}

/** 커뮤니티 댓글 맵 — 웹은 localStorage, 아이폰은 AsyncStorage 에 남겨 앱을 다시 열어도 유지된다 */
async function loadStoredCommentMap(): Promise<Record<string, CommunityComment[]> | null> {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(LS_KEYS.communityComments)
        : await AsyncStorage.getItem(LS_KEYS.communityComments);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, CommunityComment[]>;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function saveStoredCommentMap(map: Record<string, CommunityComment[]>): void {
  try {
    const raw = JSON.stringify(map);
    if (typeof localStorage !== 'undefined') localStorage.setItem(LS_KEYS.communityComments, raw);
    else AsyncStorage.setItem(LS_KEYS.communityComments, raw).catch(() => {});
  } catch {
    /* 저장할 수 없는 환경에서는 조용히 넘어간다 */
  }
}

/** 실시간(WebSocket) 연결 상태 — 'open' 일 때만 화면이 폴링을 멈춘다 */
export type RealtimeState = 'offline' | 'connecting' | 'open';

interface RealtimeRoomEvent {
  type: 'room';
  event: string;
  room: ChatRoom;
  notices?: AppNotice[];
  messageId?: string;
}

/** 서버가 준 채팅방 DTO 를 상태에 합친다 — 아직 서버 확인 전인 낙관적(tmp-) 메시지는 지우지 않는다 */
function mergeServerRoom(prevRoom: ChatRoom | undefined, serverRoom: ChatRoom): ChatRoom {
  if (!prevRoom) return serverRoom;
  const pending = prevRoom.messages.filter((m) => m.id.startsWith('tmp-'));
  if (!pending.length) return serverRoom;
  // 글 · 사진 · 영상 지문으로 맞춘다 — 사진·영상 메시지는 글(text)이 비어 있어도 서로 구분된다
  const confirmed = new Set(
    serverRoom.messages.filter((m) => m.from === 'me').map((m) => chatMessageFingerprint(m)),
  );
  const keep = pending.filter((m) => !confirmed.has(chatMessageFingerprint(m)));
  if (!keep.length) return serverRoom;
  return {
    ...serverRoom,
    messages: [...serverRoom.messages, ...keep],
    updatedAt: Math.max(serverRoom.updatedAt, ...keep.map((k) => k.createdAt)),
  };
}

function mergeServerRooms(prevRooms: ChatRoom[], serverRooms: ChatRoom[]): ChatRoom[] {
  return serverRooms.map((r) => mergeServerRoom(prevRooms.find((p) => p.id === r.id), r));
}

/* ────────────────────────────── 상태 ────────────────────────────── */

export interface AppState {
  me: Profile;
  dongId: string;
  radiusKm: number;
  dateFilter: DateFilter;
  process: ProcessFilter;
  role: RoleFilter;
  urgentOnly: boolean;
  /** 동네 이름 필터 (빈 배열 = 전체) — 홈 커맨드의 "송파 도배" 같은 필터가 채운다 */
  dongFilter: string[];
  sortMode: '추천순' | '가까운 순' | '날짜 순';
  query: string;
  jobs: Job[];
  applicants: Applicant[];
  myApplications: MyApplication[];
  /** 내가 올린 구직글 */
  seekerPosts: SeekerPost[];
  favorites: string[];
  /** 내가 찜한 구직글 id */
  seekerFavorites: string[];
  rooms: ChatRoom[];
  /** 커뮤니티 게시글 · 광고 */
  community: CommunityPost[];
  /** 내가 찜한 커뮤니티 글 id (최신 찜 먼저) */
  communityFavorites: string[];
  /** 커뮤니티 댓글 — 글 id 별 댓글 배열 (서버 · 로컬 저장) */
  communityComments: Record<string, CommunityComment[]>;
  /** 종합 알림 */
  notices: AppNotice[];
  /** 키워드 알림 기준 */
  alerts: AlertRule[];
}

export function createInitialState(): AppState {
  const now = Date.now();
  return {
    me: { ...ME_SEED, tagsReceived: [...ME_SEED.tagsReceived], processes: [...ME_SEED.processes] },
    dongId: DEFAULT_DONG_ID,
    radiusKm: 5,
    dateFilter: '전체',
    process: '전체',
    role: '전체',
    urgentOnly: false,
    dongFilter: [],
    sortMode: '가까운 순',
    query: '',
    jobs: buildSeedJobs(now),
    applicants: buildSeedApplicants(),
    myApplications: buildSeedMyApplications(now),
    seekerPosts: buildSeedSeekerPosts(now),
    favorites: ['j6'],
    seekerFavorites: [],
    rooms: buildSeedRooms(now),
    community: buildSeedCommunity(now),
    communityFavorites: [],
    communityComments: buildSeedCommunityComments(now),
    notices: buildSeedNotices(now),
    alerts: loadLocal<AlertRule[]>(LS_KEYS.alerts, []),
  };
}

/* ───────────────────────── 파생 선택자 ───────────────────────── */

export interface JobItem {
  job: Job;
  distanceKm: number;
}

export function getDong(state: AppState): Dong {
  return DONG_LIST.find((d) => d.id === state.dongId) ?? DONG_LIST[0];
}

export function getJob(state: AppState, jobId: string | undefined): Job | undefined {
  return state.jobs.find((j) => j.id === jobId);
}

export function getRoom(state: AppState, roomId: string | undefined): ChatRoom | undefined {
  return state.rooms.find((r) => r.id === roomId);
}

export function getApplicant(state: AppState, applicantId: string | undefined): Applicant | undefined {
  return state.applicants.find((a) => a.id === applicantId);
}

export function myApplicationForJob(state: AppState, jobId: string): MyApplication | undefined {
  return state.myApplications.find((a) => a.jobId === jobId);
}

export function jobsWithDistance(state: AppState): JobItem[] {
  const dong = getDong(state);
  return state.jobs.map((job) => ({
    job,
    distanceKm: haversineKm(dong.lat, dong.lng, job.lat, job.lng),
  }));
}

/** 홈 피드: 동네 반경 · 공정 · 날짜 · 급구 · 검색 필터 + 정렬(채용이 끝난 공고는 항상 맨 아래) */
export function filteredJobItems(state: AppState): JobItem[] {
  const q = state.query.trim().toLowerCase();
  const items = jobsWithDistance(state).filter(({ job, distanceKm }) => {
    // 마감·완료 공고도 목록에 남긴다 (2026-12-28 — 채용 완료 표시를 달고 맨 아래로 내려간다)
    // 동네 필터가 걸리면(홈 커맨드 "송파 도배") 내 위치 반경과 무관하게 그 동네 공고를 보여 준다
    if (state.dongFilter.length > 0) {
      if (!state.dongFilter.includes(job.dong)) return false;
    } else if (distanceKm > state.radiusKm) return false;
    if (state.process !== '전체' && job.process !== state.process) return false;
    if (state.role !== '전체' && !splitRoles(job.role).includes(state.role)) return false;
    if (state.urgentOnly && !job.urgent) return false;
    if (state.dateFilter === '오늘' && job.startInDays !== 0) return false;
    if (state.dateFilter === '내일' && job.startInDays !== 1) return false;
    if (state.dateFilter === '이번 주' && job.startInDays > 7) return false;
    if (q) {
      const hay = `${job.title} ${job.site} ${job.dong} ${job.process} ${job.role} ${job.contractor}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return sortJobItems(items, state.sortMode);
}

/* ───────────────────────── 구직글 정렬 ───────────────────────── */

export type SeekerSortMode = '추천순' | '신뢰도 순' | '경력 순' | '날짜 순';

/**
 * 구직 추천 점수
 *   = (신뢰도 − 36.5) × 1.0  +  받은 추천 태그 수 × 1.2  +  경력(년) × 1.5
 * 값이 없는 구직글(서버 이전 데이터 등)은 신뢰도 36.5 · 태그 0 · 경력 0으로 간주한다.
 * 추천순은 이 점수가 높은 순, 동점이면 최신 글 순.
 */
export function seekerScore(p: SeekerPost): number {
  const temp = typeof p.temp === 'number' ? p.temp : 36.5;
  const tags = typeof p.tagsCount === 'number' ? p.tagsCount : 0;
  const career = typeof p.careerYears === 'number' ? p.careerYears : 0;
  return (temp - 36.5) * 1.0 + tags * 1.2 + career * 1.5;
}

/** 구직글 목록 — 공정 · 검색 필터 (동네 반경은 구직글에 적용하지 않는다) */
export function filteredSeekerPosts(state: AppState): SeekerPost[] {
  const q = state.query.trim().toLowerCase();
  let list = state.process === '전체' ? state.seekerPosts : state.seekerPosts.filter((p) => p.process === state.process);
  if (state.dongFilter.length > 0) list = list.filter((p) => state.dongFilter.includes(p.dong ?? ''));
  if (q) {
    list = list.filter((p) =>
      [p.name, p.title, p.body, p.process, p.role, p.dong].some((v) => (v ?? '').toLowerCase().includes(q)),
    );
  }
  return list;
}

/** 구직글 정렬 — 추천순(기본) · 신뢰도 순 · 경력 순 · 날짜 순 */
export function sortedSeekerPosts(state: AppState, sortMode: SeekerSortMode): SeekerPost[] {
  const list = [...filteredSeekerPosts(state)];
  const tempOf = (p: SeekerPost) => (typeof p.temp === 'number' ? p.temp : 36.5);
  list.sort((a, b) => {
    if (sortMode === '신뢰도 순') return tempOf(b) - tempOf(a) || b.createdAt - a.createdAt;
    if (sortMode === '경력 순') return b.careerYears - a.careerYears || b.createdAt - a.createdAt;
    if (sortMode === '날짜 순') return b.createdAt - a.createdAt;
    return seekerScore(b) - seekerScore(a) || b.createdAt - a.createdAt;
  });
  return list;
}

/** 지원자 목록: 프로 이상 우선 표시(plan §4-B), '다음에'는 뒤로 */
export function applicantsForJob(state: AppState, jobId: string): Applicant[] {
  const list = state.applicants.filter((a) => a.jobId === jobId);
  return [...list].sort((a, b) => {
    const aPassed = a.status === '다음에' ? 1 : 0;
    const bPassed = b.status === '다음에' ? 1 : 0;
    if (aPassed !== bPassed) return aPassed - bPassed;
    const lvDiff = levelSpec(levelOf(b)).lv - levelSpec(levelOf(a)).lv;
    if (lvDiff !== 0) return lvDiff;
    return b.temp - a.temp;
  });
}

export function unreadNoticeCount(state: AppState): number {
  return state.notices.filter((n) => !n.read).length;
}

export function unreadTotal(state: AppState): number {
  return state.rooms.reduce((sum, r) => sum + r.unread, 0);
}

/** 채팅 목록 정렬: 최근 메시지 순 */
export function sortedRooms(state: AppState): ChatRoom[] {
  return [...state.rooms].sort((a, b) => b.updatedAt - a.updatedAt);
}

/* ───────────────────────── 액션 타입 ───────────────────────── */

export interface ApplyInput {
  message: string;
  available: string;
  proposedPay?: number;
}

export interface NewSeekerInput {
  process: Process;
  role: WorkerRole;
  title: string;
  body: string;
  payType: PayType;
  payAmount: number;
  available: string;
}

export interface NewJobInput {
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

interface AppContextValue {
  state: AppState;
  /** demo = 체험 모드(시드 데이터), live = Cloudflare D1 실서버에 로그인한 상태 */
  mode: AppMode;
  /** 앱을 열 때 저장된 로그인 토큰으로 서버 상태를 불러오는 중인지 */
  booting: boolean;
  /** 현재 스킨 — 사용자 선택(themePref) > 서버 /api/config.themeSkin > black-lime 순으로 정해진다 */
  themeSkin: ThemeSkin;
  /** 마이 탭 [다크 | 라이트] 스위치로 고른 화면 테마 — null 이면 고르지 않은 것(서버 스킨을 따라간다) */
  themePref: ThemePref | null;
  /** 화면 테마 스위치 — 누르는 즉시 저장하고 앱 전체 스킨을 바꾼다 (3초 /api/config 폴링이 덮어쓰지 않는다) */
  setThemePref: (pref: ThemePref) => void;
  /** 단골 작업자 · 팀 (다시 부르기) */
  regulars: RegularWorker[];
  /** 수입 · 미수금 메모 */
  ledger: LedgerEntry[];
  /** 차단 목록 */
  blocked: BlockedUser[];
  /** 내가 접수한 신고 내역 */
  myReports: MyReportItem[];
  addRegular: (input: { name: string; role: WorkerRole; process: Process; note?: string; temp?: number }) => void;
  removeRegular: (id: string) => void;
  addLedgerEntry: (input: { site: string; amount: number; date: string; status: LedgerStatus }) => void;
  toggleLedgerStatus: (id: string) => void;
  removeLedgerEntry: (id: string) => void;
  /** 회원 차단 — live 는 서버 /api/blocks 에 저장하고, userId 가 없으면(이름만 입력) 체험 모드에서만 저장한다 */
  blockUser: (input: { name: string; reason: string; userId?: string }) => Promise<void>;
  unblockUser: (id: string) => Promise<void>;
  submitReport: (input: { reason: string; detail: string; targetType?: string; targetId?: string }) => Promise<{ demo: boolean }>;
  loadMyReports: () => Promise<void>;
  /** 단골과의 채팅방을 연다 — 있으면 그 방, 데모 모드면 새로 만든다 (없으면 null) */
  openRegularChat: (regularId: string) => Promise<string | null>;
  /** 실시간 채팅(WebSocket) 연결 상태 — 'open' 이면 폴링 대신 즉시 푸시로 갱신된다 */
  realtime: RealtimeState;
  /** 채팅 영상 보내기 가능 여부 — 서버 /api/config 의 chatVideo (R2 CHAT_MEDIA 바인딩이 켜지면 true) */
  chatVideoEnabled: boolean;
  toast: { id: number; text: string } | null;
  notify: (text: string) => void;
  /** 휴대폰 번호 + PIN 로그인 → 실서버 모드로 전환 */
  login: (phone: string, pin: string) => Promise<void>;
  /** 휴대폰 번호 + 이름 + PIN 회원가입 → 바로 로그인 */
  register: (phone: string, name: string, pin: string) => Promise<void>;
  /** 휴대폰 번호로 6자리 인증번호 요청 (문자 미연동 동안에는 devCode 도 돌려준다) */
  requestOtp: (phone: string) => Promise<{ smsSent: boolean; devCode?: string }>;
  /** 인증번호 확인 → 기존 번호면 로그인, 새 번호면 needsName:true (그 뒤 이름과 함께 다시 부르면 가입 완료)
   *  탈퇴 유예 중인 번호면 withdrawPending(ticket · purgeAt · nameMasked)을 돌려준다 → 복구 화면으로 */
  verifyOtp: (
    phone: string,
    code: string,
    name?: string,
    accountType?: string,
    role?: WorkerRole,
    socialTicket?: string,
  ) => Promise<{
    needsName: boolean;
    isNew?: boolean;
    withdrawPending?: { ticket: string; ticketExpiresAt: number; requestedAt: number; purgeAt: number; nameMasked: string };
  }>;
  /** 탈퇴 유예 중인 계정 되살리기('restore') 또는 탈퇴 계정을 버리고 같은 번호로 새 가입('new') */
  recoverAccount: (
    ticket: string,
    action: 'restore' | 'new',
    opts?: { name?: string; accountType?: string; role?: WorkerRole },
  ) => Promise<{ isNew: boolean; restored: boolean }>;
  /**
   * 소셜 로그인(네이티브 SDK) 시작.
   *  · 'signed-in'  — 바로 로그인 완료(실서버 모드)
   *  · 'needs-phone' — 처음 보는 소셜 계정: socialPending 에 티켓이 담기고 LoginSheet 의 휴대폰 확인 단계를 연다
   *  · 'dismissed'  — 사용자가 취소했거나 실패(문구는 notify 로 안내)
   *  · 'not-ready'  — 이 빌드에 SDK 키가 없어 준비 중
   */
  startSocialLogin: (provider: SocialProvider) => Promise<'signed-in' | 'needs-phone' | 'dismissed' | 'not-ready'>;
  /** 새 소셜 계정의 휴대폰 번호 확인 대기 정보 (없으면 null) */
  socialPending: SocialPending | null;
  clearSocialPending: () => void;
  /** 로그아웃 → 체험 모드로 돌아간다 */
  logout: () => Promise<void>;
  /** 회원 탈퇴 — 30일 유예로 접수하고 체험 모드로 돌아간다 (유예 안에 같은 번호로 다시 로그인하면 복구) */
  deleteAccount: (reason?: string) => Promise<void>;
  /** 실서버 상태를 다시 불러온다 (채팅방·알림 새로고침) */
  refresh: () => Promise<void>;
  /** 채팅방 하나만 새로고침 (채팅 화면 폴링) */
  refreshRoom: (roomId: string) => Promise<void>;
  setDong: (dongId: string) => void;
  setRadius: (km: number) => void;
  setDateFilter: (f: DateFilter) => void;
  setProcess: (p: ProcessFilter) => void;
  setRole: (r: RoleFilter) => void;
  setUrgentOnly: (v: boolean) => void;
  /** 동네 이름 필터 설정 (빈 배열 = 전체) */
  setDongFilter: (dongs: string[]) => void;
  setSortMode: (m: '추천순' | '가까운 순' | '날짜 순') => void;
  setQuery: (q: string) => void;
  toggleFavorite: (jobId: string) => void;
  /** 구직글 찜 토글 (live 는 서버 저장) */
  toggleSeekerFavorite: (seekerId: string) => void;
  /** 구직자에게 채팅으로 일 제안 — 방 id 를 돌려준다 */
  contactSeeker: (seekerId: string, input: { message?: string; proposedPay?: number; available?: string }) => Promise<string>;
  applyToJob: (jobId: string, input: ApplyInput) => Promise<string>;
  addJob: (input: NewJobInput) => Promise<Job>;
  /** 내 공고 수정 · 조기 마감/다시 모집 */
  updateJob: (jobId: string, patch: JobEditPatch) => Promise<Job>;
  /** 내 공고 삭제 */
  deleteJob: (jobId: string) => Promise<void>;
  addSeekerPost: (input: NewSeekerInput) => Promise<SeekerPost>;
  removeSeekerPost: (id: string) => void;
  chatWithApplicant: (applicantId: string) => Promise<string | null>;
  passApplicant: (applicantId: string) => void;
  confirmJob: (roomId: string, card: ConfirmCard) => Promise<void>;
  /** 작업 확정 취소 · 상대 노쇼 신고 (live: POST /api/rooms/:id/cancel) */
  cancelJob: (roomId: string, input: { kind: RoomCancelKind; reason: string }) => Promise<void>;
  completeJob: (roomId: string) => Promise<void>;
  submitReview: (roomId: string, tags: string[], note?: string) => Promise<void>;
  sendMessage: (roomId: string, text: string, media?: { images?: string[]; video?: PendingChatVideo }) => void;
  /** 전송 실패한 사진·영상 메시지를 다시 보낸다 (tmp- 메시지 id) */
  retryMessage: (roomId: string, messageId: string) => void;
  /** 전송 실패한 tmp- 메시지를 목록에서 지운다 */
  discardMessage: (roomId: string, messageId: string) => void;
  setActiveRoom: (roomId: string | null) => void;
  markRoomRead: (roomId: string) => void;
  updateProfile: (patch: Partial<Profile>) => void;
  markAllNoticesRead: () => void;
  markNoticeRead: (id: string) => void;
  toggleCommunityLike: (id: string) => void;
  /** 커뮤니티 글 찜(북마크) 토글 — 좋아요와 별개 (live 는 서버 저장) */
  toggleCommunityFavorite: (id: string) => void;
  /** 커뮤니티 글 새로고침 (live — 서버 목록 + 내 신고 내역 갱신) */
  refreshCommunity: () => Promise<void>;
  /** 커뮤니티 글 하나 불러오기 (state 에 없으면 live 에서 GET) */
  loadCommunityPost: (id: string) => Promise<CommunityPost | null>;
  /** 커뮤니티 글쓰기 — live 는 서버 저장, 데모는 로컬 */
  addCommunityPost: (input: NewCommunityInput) => Promise<CommunityPost>;
  /** 내 커뮤니티 글 삭제 (live 는 서버 소프트 삭제) */
  deleteCommunityPost: (id: string) => Promise<void>;
  /** 내 장터·나눔 글 수정 (title · body · images · price · marketCategory) */
  updateCommunityPost: (
    id: string,
    patch: { title?: string; body?: string; photos?: string[]; price?: number; marketCategory?: MarketCategory },
  ) => Promise<CommunityPost>;
  /** 내 장터·나눔 글 거래완료 표시 켜기/끄기 */
  setCommunityClosed: (id: string, closed: boolean) => Promise<void>;
  /** 댓글 불러오기 (live 는 API 댓글 목록) */
  loadCommunityComments: (postId: string) => Promise<void>;
  /** 댓글 쓰기 — live 는 서버 저장 · 데모는 앱에 남기고 기기에 저장 */
  addCommunityComment: (postId: string, body: string) => Promise<void>;
  /** 내 댓글 삭제 */
  removeCommunityComment: (postId: string, commentId: string) => Promise<void>;
  /** 구직글 상세 — state 에 없으면 live 에서 GET /api/seekers/:id */
  fetchSeekerPost: (id: string) => Promise<SeekerPost | null>;
  /** 키워드 알림 기준 저장 · 삭제 · 켜기/끄기 */
  addAlert: (input: Omit<AlertRule, 'id' | 'createdAt' | 'enabled'>) => AlertRule;
  removeAlert: (id: string) => void;
  toggleAlert: (id: string) => void;
  resetDemo: () => void;
}

export interface NewCommunityInput {
  kind: CommunityKind;
  process?: Process;
  marketCategory?: MarketCategory;
  title: string;
  body: string;
  price?: number;
  photos?: string[];
  /** 익명으로 올리기 (현장톡 · 단가·일당 · 주의·미수금만) */
  anon?: boolean;
}

/** 내 공고 수정에서 바꿀 수 있는 칸 (서버 PATCH /api/jobs/:id 와 같다) */
export interface JobEditPatch {
  process?: Process;
  role?: string;
  title?: string;
  payType?: PayType;
  payAmount?: number;
  dongName?: string;
  startInDays?: number;
  urgent?: boolean;
  site?: string;
  memo?: string;
  photos?: string[];
  status?: '모집중' | '마감';
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  // 스킨이 바뀌면 useApp 을 쓰는 모든 화면이 다시 그려지도록 구독한다
  useThemeVersion();
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}

let seq = 0;
function uid(prefix: string): string {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq}`;
}

const PROCESS_IMAGE: Record<Process, JobImageKey> = {
  목공: 'sub-mok-kitchen',
  전기: 'sub-elec-light',
  타일: 'sub-tile-bath',
  도배: 'sub-paper-silk',
  설비: 'sub-plumb-faucet',
  철거: 'sub-demo-full',
  필름: 'sub-film-kitchen',
  페인트: 'sub-paper-hapji',
  마루: 'sub-mok-floor',
  장판: 'sub-mok-floor',
  가구: 'sub-mok-door',
  창호: 'sub-film-door',
  금속: 'sub-mok-door',
  방수: 'sub-plumb-leak',
  미장: 'sub-paper-hapji',
  에어컨: 'sub-elec-panel',
  양중: 'sub-demo-waste',
  청소: 'sub-demo-full',
  폐기물: 'sub-demo-waste',
  보양: 'sub-demo-full',
  유리: 'sub-film-door',
  설계: 'sub-mok-kitchen',
  디자인: 'sub-film-kitchen',
  기타: 'sub-demo-full',
};

function nowClock(): string {
  return clockLabel(new Date());
}

/* ───────────────────────── Provider ───────────────────────── */

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AppState>(() => createInitialState());
  const [mode, setMode] = useState<AppMode>('demo');
  // 네이티브(아이폰)는 저장된 로그인 토큰이 AsyncStorage 에 있어 첫 렌더에서 알 수 없다 →
  // 토큰 확인(hydrate)과 세션 복원이 끝날 때까지 booting=true 로 시작한다.
  // (2026-12-29) 이 사이에 웰컴(둘러보기)이 잠깐 비치던 문제 → 시작 화면은 로딩(LaimLaserLoader)만 보여 준다.
  // 저장된 토큰이 없으면 hydrate 직후 곧바로 booting=false 로 내려가 웰컴 화면이 나온다.
  const [booting, setBooting] = useState<boolean>(() => (Platform.OS === 'web' ? !!api.getStoredToken() : true));
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [realtime, setRealtime] = useState<RealtimeState>('offline');
  const [themeSkin, setThemeSkin] = useState<ThemeSkin>(() => getThemeSkin());
  /** 화면 테마 선택 — 웹은 첫 렌더 전에 localStorage 에서 읽어 둔 값으로 시작한다 */
  const [themePref, setThemePrefState] = useState<ThemePref | null>(() => (Platform.OS === 'web' ? readThemePrefSync() : null));
  const themePrefRef = useRef<ThemePref | null>(themePref);
  themePrefRef.current = themePref;
  /** 서버(/api/config)가 마지막으로 내려 준 themeSkin — 스위치를 누를 때 이 값과 상관없이 선택이 이긴다 */
  const serverSkinRef = useRef<string | undefined>(undefined);
  /** 사용자가 스위치를 직접 눌렀으면 늦게 끝난 저장값 복원이 선택을 덮지 않는다 */
  const themeTouchedRef = useRef(false);
  const [chatVideoEnabled, setChatVideoEnabled] = useState(false);
  const [regulars, setRegulars] = useState<RegularWorker[]>(() => loadLocal(LS_KEYS.regulars, defaultRegulars()));
  const [ledger, setLedger] = useState<LedgerEntry[]>(() => loadLocal(LS_KEYS.ledger, defaultLedger()));
  const [blocked, setBlocked] = useState<BlockedUser[]>(() => loadLocal(LS_KEYS.blocked, defaultBlocked()));
  const [myReports, setMyReports] = useState<MyReportItem[]>(() => loadLocal(LS_KEYS.reports, [] as MyReportItem[]));
  /** 새 소셜 계정이 휴대폰 번호 확인(OTP)을 기다리는 중이면 그 티켓 정보 — LoginSheet 가 확인 단계를 연다 */
  const [socialPending, setSocialPending] = useState<SocialPending | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const modeRef = useRef<AppMode>('demo');
  modeRef.current = mode;
  const regularsRef = useRef<RegularWorker[]>(regulars);
  regularsRef.current = regulars;
  const blockedRef = useRef<BlockedUser[]>(blocked);
  blockedRef.current = blocked;
  const tokenRef = useRef<string | null>(null);
  /** 로그인/로그아웃이 일어날 때마다 올라간다 — 늦게 도착한 토큰 복원 응답이 새 세션을 덮어쓰지 않도록 */
  const sessionEpochRef = useRef(0);
  const activeRoomRef = useRef<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshSoonRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (refreshSoonRef.current) clearTimeout(refreshSoonRef.current);
    };
  }, []);

  // 로컬 상태(단골 · 수입/미수금 · 차단 · 신고)를 웹에서는 localStorage 에 보존한다
  useEffect(() => {
    saveLocal(LS_KEYS.regulars, regulars);
  }, [regulars]);
  useEffect(() => {
    saveLocal(LS_KEYS.ledger, ledger);
  }, [ledger]);
  // 차단 목록은 체험 모드에서만 기기에 저장한다 — live 차단은 서버(user_blocks)가 기준이라 데모 저장소를 덮지 않는다
  useEffect(() => {
    if (mode !== 'live') saveLocal(LS_KEYS.blocked, blocked);
  }, [blocked, mode]);
  useEffect(() => {
    saveLocal(LS_KEYS.reports, myReports);
  }, [myReports]);

  // 커뮤니티 댓글 — 기기에 저장해 둔 댓글 맵을 앱을 열 때 불러와 합친다 (데모·live 공통, 같은 기기) */
  const commentsHydratedRef = useRef(false);
  useEffect(() => {
    let alive = true;
    loadStoredCommentMap()
      .then((saved) => {
        if (!alive) return;
        commentsHydratedRef.current = true;
        if (saved) {
          setState((prev) => ({ ...prev, communityComments: mergeCommentMap(prev.communityComments, saved) }));
        }
      })
      .catch(() => {
        commentsHydratedRef.current = true;
      });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!commentsHydratedRef.current) return;
    saveStoredCommentMap(state.communityComments);
  }, [state.communityComments]);

  // 화면 테마 선택(다크/라이트) — 저장된 선택을 먼저 적용하고, /api/config 폴링과 겹치지 않게 resolveThemeSkin 으로 합친다
  const setThemePref = useCallback((pref: ThemePref) => {
    const next = normalizeThemePref(pref);
    if (!next) return;
    themeTouchedRef.current = true;
    themePrefRef.current = next;
    setThemePrefState(next);
    saveThemePrefLocal(next);
    const applied = applyThemeSkin(resolveThemeSkin(serverSkinRef.current, next));
    setThemeSkin(applied);
  }, []);

  // 스킨(테마) — 앱 진입 시 /api/config 를 읽어 적용하고, 바뀌면 실시간으로 따라간다
  // 사용자가 로컬에서 고른 선택(themePref)이 있으면 서버 값보다 그 선택이 우선한다
  useEffect(() => {
    let cancelled = false;
    const syncTheme = async () => {
      try {
        const cfg = await api.apiConfig();
        if (cancelled) return;
        serverSkinRef.current = cfg.themeSkin;
        const applied = applyThemeSkin(resolveThemeSkin(cfg.themeSkin, themePrefRef.current));
        setThemeSkin(applied);
        setChatVideoEnabled(cfg.chatVideo === true);
      } catch {
        /* 서버에 닿지 않으면 기본 스킨(black-lime) 유지 */
      }
    };
    syncTheme();
    const timer = setInterval(syncTheme, 3000);
    const onVisible = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') syncTheme();
    };
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisible);
    }
    const appSub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') syncTheme();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', onVisible);
      }
      appSub.remove();
    };
  }, []);

  const notify = useCallback((text: string) => {
    setToast({ id: Date.now(), text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  /** 서버(/api/sync) 응답을 앱 상태로 반영 — 화면 필터(반경·정렬·검색)는 그대로 둔다 */
  const applySync = useCallback((data: SyncResponse, prev: AppState): AppState => {
    const dong = DONG_LIST.find((d) => d.name === data.profile.dong);
    return {
      ...prev,
      // GET /api/sync 프로필에는 없는 표시용 닉네임 · 업체 담당자 여부(isVendor — GET /api/me)는 직전 값을 지킨다 (2027-01-02 · 0047)
      me: {
        ...data.profile,
        nickname: data.profile.nickname ?? prev.me.nickname,
        isVendor: data.profile.isVendor ?? prev.me.isVendor,
      },
      dongId: dong ? dong.id : prev.dongId,
      jobs: data.jobs,
      applicants: data.applicants,
      myApplications: data.myApplications,
      seekerPosts: data.seekerPosts,
      favorites: data.favorites,
      seekerFavorites: Array.isArray(data.seekerFavorites) ? data.seekerFavorites : prev.seekerFavorites,
      communityFavorites: Array.isArray(data.communityFavorites) ? data.communityFavorites : prev.communityFavorites,
      rooms: mergeServerRooms(prev.rooms, data.rooms),
      notices: data.notices,
    };
  }, []);

  /** 로그인 토큰으로 실서버 상태를 불러와 live 모드로 전환 */
  const enterLive = useCallback(
    async (token: string) => {
      sessionEpochRef.current += 1;
      const epoch = sessionEpochRef.current;
      const [data, communityRes, reportsRes, alertsResInit, blocksRes, meRes] = await Promise.all([
        api.apiSync(token),
        api.apiGetCommunity(token).catch(() => null),
        api.apiMyReports(token).catch(() => null),
        api.apiGetAlerts(token).catch(() => null),
        api.apiGetBlocks(token).catch(() => null),
        api.apiGetMe(token).catch(() => null),
      ]);
      // GET /api/me — 업체 담당자(isVendor) · 관리자 여부는 이 응답에만 온다 (2027-01-02 · 0047)
      if (meRes) {
        data.profile = {
          ...data.profile,
          isVendor: meRes.isVendor === true,
          isAdmin: meRes.isAdmin === true || data.profile.isAdmin === true,
        };
      }
      // 서버에 알림 기준이 아직 없으면 이 기기에 저장돼 있던 기준을 서버로 올린다 (한 번 옮기기)
      let alertsRes = alertsResInit;
      if (alertsRes && alertsRes.alerts.length === 0) {
        const localAlerts = stateRef.current.alerts;
        if (localAlerts.length) {
          const uploaded: AlertRule[] = [];
          for (const a of localAlerts) {
            try {
              const r = await api.apiCreateAlert(token, {
                scope: a.scope,
                keyword: a.keyword,
                process: a.process,
                radiusKm: a.radiusKm,
                withinDays: a.withinDays,
                enabled: a.enabled,
              });
              uploaded.unshift(r.alert);
            } catch {
              /* 하나가 실패해도 나머지는 올린다 */
            }
          }
          if (uploaded.length) alertsRes = { ok: true as const, alerts: uploaded };
        }
      }
      if (epoch !== sessionEpochRef.current) return;
      tokenRef.current = token;
      api.setStoredToken(token);
      setState((prev) => ({
        ...applySync(data, prev),
        community: communityRes ? (communityRes.posts ?? []).map(communityPostFromApi) : prev.community,
        alerts: alertsRes ? alertsRes.alerts : prev.alerts,
      }));
      if (reportsRes) setMyReports(reportsRes.reports ?? []);
      // 차단 목록은 서버(user_blocks)가 기준 — 다른 기기에서 차단한 사람도 함께 온다
      if (blocksRes) setBlocked(blocksRes.blocks.map(blockedUserFromApi));
      setMode('live');
    },
    [applySync],
  );

  const leaveLive = useCallback(() => {
    sessionEpochRef.current += 1;
    tokenRef.current = null;
    api.setStoredToken(null);
    setMode('demo');
    commentsHydratedRef.current = false;
    setState(createInitialState());
    setBlocked(loadLocal(LS_KEYS.blocked, defaultBlocked()));
    // 데모로 돌아가도 기기에 저장해 둔 댓글은 다시 불러온다
    loadStoredCommentMap()
      .then((saved) => {
        if (saved) setState((prev) => ({ ...prev, communityComments: mergeCommentMap(prev.communityComments, saved) }));
        commentsHydratedRef.current = true;
      })
      .catch(() => {
        commentsHydratedRef.current = true;
      });
  }, []);

  const login = useCallback(
    async (phone: string, pin: string) => {
      const res = await api.apiLogin({ phone, pin });
      await enterLive(res.token);
    },
    [enterLive],
  );

  const register = useCallback(
    async (phone: string, name: string, pin: string) => {
      const res = await api.apiRegister({ phone, name, pin });
      await enterLive(res.token);
    },
    [enterLive],
  );

  const requestOtp = useCallback(async (phone: string) => {
    const res = await api.apiOtpRequest({ phone });
    return { smsSent: res.smsSent, devCode: res.devCode };
  }, []);

  const verifyOtp = useCallback(
    async (phone: string, code: string, name?: string, accountType?: string, role?: WorkerRole, socialTicket?: string) => {
      const res = await api.apiOtpVerify({ phone, code, name, accountType, role, socialTicket });
      if (res.needsName === true) return { needsName: true };
      if ('withdrawPending' in res && res.withdrawPending) {
        return {
          needsName: false,
          withdrawPending: {
            ticket: res.ticket,
            ticketExpiresAt: res.ticketExpiresAt,
            requestedAt: res.requestedAt,
            purgeAt: res.purgeAt,
            nameMasked: res.nameMasked,
          },
        };
      }
      if (!('token' in res) || !res.token) return { needsName: false };
      await enterLive(res.token);
      setSocialPending(null);
      return { needsName: false, isNew: res.isNew };
    },
    [enterLive],
  );

  const recoverAccount = useCallback(
    async (ticket: string, action: 'restore' | 'new', opts: { name?: string; accountType?: string; role?: WorkerRole } = {}) => {
      const res = await api.apiRecoverWithdraw({
        ticket,
        action,
        name: opts.name,
        accountType: opts.accountType,
        role: opts.role,
      });
      await enterLive(res.token);
      setSocialPending(null);
      return { isNew: res.isNew, restored: res.restored };
    },
    [enterLive],
  );

  const clearSocialPending = useCallback(() => setSocialPending(null), []);

  const startSocialLogin = useCallback(
    async (provider: SocialProvider): Promise<'signed-in' | 'needs-phone' | 'dismissed' | 'not-ready'> => {
      const cfg = currentOAuthClientConfig();
      if (!isSocialProviderConfigured(provider, cfg)) {
        notify(`${SOCIAL_PROVIDER_LABEL[provider]} 로그인은 준비 중이에요. 지금은 휴대폰 번호로 로그인해 주세요.`);
        return 'not-ready';
      }
      try {
        const outcome = await runNativeSocialLogin(provider, cfg);
        if (outcome.kind === 'session') {
          await enterLive(outcome.token);
          setSocialPending(null);
          notify(outcome.isNew ? '가입 완료! 라임을 시작해요' : '로그인했어요 · 라임 서버에 연결됐어요');
          return 'signed-in';
        }
        if (outcome.kind === 'needs-phone') {
          setSocialPending(outcome.pending);
          return 'needs-phone';
        }
        notify(socialLoginErrorMessage(undefined));
        return 'dismissed';
      } catch (err) {
        if (isSocialCancel(err)) return 'dismissed';
        notify(socialLoginErrorText(err));
        return 'dismissed';
      }
    },
    [enterLive, notify],
  );

  const logout = useCallback(async () => {
    const token = tokenRef.current;
    const wasLive = modeRef.current === 'live';
    if (token) {
      unregisterPushTokenForSession(token).catch(() => {});
      api.apiLogout(token).catch(() => {});
    }
    leaveLive();
    notify(wasLive ? '로그아웃했어요' : '체험 모드에서 나왔어요');
  }, [leaveLive, notify]);

  const deleteAccount = useCallback(
    async (reason?: string) => {
      const token = tokenRef.current;
      if (!token) throw new Error('로그인 상태가 아니에요');
      unregisterPushTokenForSession(token).catch(() => {});
      await api.apiDeleteMe(token, reason);
      leaveLive();
      notify('탈퇴 신청을 접수했어요 · 30일 안에 같은 번호로 다시 로그인하면 복구할 수 있어요');
    },
    [leaveLive, notify],
  );

  const refresh = useCallback(async () => {
    const token = tokenRef.current;
    if (!token || modeRef.current !== 'live') return;
    try {
      const [data, reportsRes, communityRes, meRes] = await Promise.all([
        api.apiSync(token),
        api.apiMyReports(token).catch(() => null),
        api.apiGetCommunity(token).catch(() => null),
        api.apiGetMe(token).catch(() => null),
      ]);
      if (tokenRef.current !== token) return;
      if (meRes) {
        data.profile = {
          ...data.profile,
          isVendor: meRes.isVendor === true,
          isAdmin: meRes.isAdmin === true || data.profile.isAdmin === true,
        };
      }
      setState((prev) => ({
        ...applySync(data, prev),
        community: communityRes ? (communityRes.posts ?? []).map(communityPostFromApi) : prev.community,
      }));
      if (reportsRes) setMyReports(reportsRes.reports ?? []);
    } catch (err) {
      if (err instanceof api.ApiClientError && err.status === 401) {
        leaveLive();
        notify('로그인이 만료됐어요. 다시 로그인해 주세요.');
      }
    }
  }, [applySync, leaveLive, notify]);

  const refreshRoom = useCallback(async (roomId: string) => {
    const token = tokenRef.current;
    if (!token || modeRef.current !== 'live') return;
    try {
      const res = await api.apiGetRoom(token, roomId);
      setState((prev) => ({
        ...prev,
        rooms: prev.rooms.some((r) => r.id === roomId)
          ? prev.rooms.map((r) => (r.id === roomId ? mergeServerRoom(r, res.room) : r))
          : [res.room, ...prev.rooms],
      }));
    } catch {
      /* 폴링 실패는 조용히 넘긴다 */
    }
  }, []);

  /** 실시간 푸시를 받은 뒤 잠시 뒤 전체 상태를 다시 불러온다 (신뢰도·지원자 목록 등 파생 값 동기화) */
  const scheduleRefresh = useCallback(() => {
    if (refreshSoonRef.current) return;
    refreshSoonRef.current = setTimeout(() => {
      refreshSoonRef.current = null;
      refresh().catch(() => {});
    }, 300);
  }, [refresh]);

  /** 서버가 WebSocket 으로 밀어 준 채팅방 이벤트를 상태에 즉시 반영 */
  const applyRealtimeRoom = useCallback(
    (data: RealtimeRoomEvent) => {
      const room = data.room;
      if (!room || typeof room.id !== 'string') return;
      const isNew = !stateRef.current.rooms.some((r) => r.id === room.id);
      setState((prev) => {
        const existing = prev.rooms.find((r) => r.id === room.id);
        const merged = mergeServerRoom(existing, room);
        return {
          ...prev,
          rooms: existing
            ? prev.rooms.map((r) => (r.id === room.id ? merged : r))
            : [merged, ...prev.rooms],
          notices: Array.isArray(data.notices) ? data.notices : prev.notices,
        };
      });
      if (isNew || data.event === 'confirm' || data.event === 'complete' || data.event === 'review') {
        scheduleRefresh();
      }
    },
    [scheduleRefresh],
  );

  // 실시간 채팅·알림 — 로그인(live) 상태면 WebSocket 연결을 유지하고, 끊기면 백오프로 재연결한다.
  // 연결이 없을 때('open' 이 아니면) 채팅 화면들은 기존 4초/8초 폴링으로 자연스럽게 폴백한다.
  useEffect(() => {
    if (mode !== 'live') {
      setRealtime('offline');
      return;
    }
    if (typeof WebSocket === 'undefined') return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let retry = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let awaitingPong = false;
    let everConnected = false;
    let attemptId = 0;
    let preferredEndpoint = 0;
    const endpointBases = api.apiWsEndpointBases();

    const setStatus = (next: RealtimeState) => {
      if (!disposed) setRealtime(next);
    };

    const scheduleReconnect = (immediate = false) => {
      if (disposed) return;
      setStatus('offline');
      if (retryTimer) return;
      const delay = immediate
        ? 0
        : Math.min(30000, 1000 * 2 ** Math.min(retry, 5)) + Math.floor(Math.random() * 400);
      if (!immediate) retry += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, delay);
    };

    const attach = (socket: WebSocket, reconnected: boolean) => {
      ws = socket;
      setStatus('open');
      awaitingPong = false;
      if (pingTimer) clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (socket.readyState !== 1) return;
        if (awaitingPong) {
          // pong 이 오지 않으면 죽은 연결로 보고 끊어 재연결
          try {
            socket.close();
          } catch {
            /* 무시 */
          }
          return;
        }
        awaitingPong = true;
        try {
          socket.send(JSON.stringify({ type: 'ping' }));
        } catch {
          /* 무시 */
        }
      }, 25000);

      socket.onopen = null;
      socket.onmessage = (ev) => {
        if (disposed) return;
        awaitingPong = false;
        let data: unknown;
        try {
          data = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!data || typeof data !== 'object') return;
        const msg = data as { type?: string };
        if (msg.type === 'room') applyRealtimeRoom(data as RealtimeRoomEvent);
        else if (msg.type === 'sync') scheduleRefresh();
        // 앱 내 1:1 통화 신호(invite · accept · reject · cancel · end) — CallProvider 가 구독해 처리한다
        else if (msg.type === 'call') publishCallSignal(data);
      };
      socket.onclose = () => {
        if (ws === socket) ws = null;
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!disposed) scheduleReconnect();
      };
      socket.onerror = () => {
        try {
          socket.close();
        } catch {
          /* 무시 */
        }
      };

      if (reconnected) scheduleRefresh(); // 끊긴 동안 놓친 메시지 따라잡기
    };

    const connect = async () => {
      if (disposed) return;
      const token = tokenRef.current;
      if (!token || modeRef.current !== 'live') return;
      if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;

      const myAttempt = ++attemptId;
      setStatus('connecting');

      for (let n = 0; n < endpointBases.length; n += 1) {
        if (disposed || myAttempt !== attemptId || tokenRef.current !== token) return;
        const endpointIndex = (preferredEndpoint + n) % endpointBases.length;

        let ticket: string;
        try {
          const res = await api.apiWsTicket(token);
          ticket = res.ticket;
        } catch (err) {
          if (err instanceof api.ApiClientError && err.status === 401) {
            if (!disposed) {
              leaveLive();
              notify('로그인이 만료됐어요. 다시 로그인해 주세요.');
            }
            return;
          }
          break; // 티켓 발급 실패(네트워크 등) → 백오프 재시도
        }
        if (disposed || myAttempt !== attemptId || tokenRef.current !== token) return;

        const url = `${endpointBases[endpointIndex]}?ticket=${encodeURIComponent(ticket)}`;
        try {
          const socket = await new Promise<WebSocket>((resolve, reject) => {
            let s: WebSocket;
            try {
              s = new WebSocket(url);
            } catch (err) {
              reject(err);
              return;
            }
            let settled = false;
            const finish = (ok: boolean, err?: unknown) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              if (ok) resolve(s);
              else reject(err);
            };
            const timer = setTimeout(() => finish(false, new Error('ws_ready_timeout')), 4500);
            s.onopen = () => {
              /* 서버가 ready 를 보내야 이 입구가 실제로 동작한다고 판단 */
            };
            s.onmessage = (ev) => {
              try {
                const d = JSON.parse(String(ev.data)) as { type?: string };
                if (d && d.type === 'ready') finish(true);
              } catch {
                /* 무시 */
              }
            };
            s.onerror = () => finish(false, new Error('ws_error'));
            s.onclose = () => finish(false, new Error('ws_closed'));
          });

          if (disposed || myAttempt !== attemptId) {
            try {
              socket.close();
            } catch {
              /* 무시 */
            }
            return;
          }
          preferredEndpoint = endpointIndex;
          retry = 0;
          const reconnected = everConnected;
          everConnected = true;
          attach(socket, reconnected);
          return;
        } catch {
          // 이 입구 실패 → 다음 입구를 새 티켓으로 시도
        }
      }

      if (!disposed && myAttempt === attemptId) scheduleReconnect();
    };

    const onAppStateChange = (next: string) => {
      if (disposed || next !== 'active') return;
      if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
        if (ws.readyState === 1) scheduleRefresh();
        return;
      }
      retry = 0;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      void connect();
    };
    const appStateSub = RNAppState.addEventListener('change', onAppStateChange);

    const onOnline = () => {
      if (disposed) return;
      if (!ws || ws.readyState >= 2) {
        retry = 0;
        if (retryTimer) {
          clearTimeout(retryTimer);
          retryTimer = null;
        }
        void connect();
      }
    };
    const hasWindow = typeof window !== 'undefined' && typeof window.addEventListener === 'function';
    if (hasWindow) window.addEventListener('online', onOnline);

    void connect();

    return () => {
      disposed = true;
      attemptId += 1;
      appStateSub.remove();
      if (hasWindow) window.removeEventListener('online', onOnline);
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (ws) {
        const s = ws;
        ws = null;
        s.onopen = null;
        s.onmessage = null;
        s.onclose = null;
        s.onerror = null;
        try {
          s.close(1000, 'bye');
        } catch {
          /* 무시 */
        }
      }
      setRealtime('offline');
    };
  }, [mode, leaveLive, notify, scheduleRefresh, applyRealtimeRoom]);

  // 실서버 로그인 상태일 때 푸시 알림 토큰을 등록한다
  useEffect(() => {
    if (mode !== 'live') return;
    const token = tokenRef.current;
    if (!token) return;
    registerPushTokenForSession(token).catch(() => {});
  }, [mode]);

  // 앱을 열 때 저장된 로그인 토큰이 있으면 실서버 상태를 불러온다
  useEffect(() => {
    let cancelled = false;
    const epoch = sessionEpochRef.current;
    (async () => {
      await api.hydrateStoredToken();
      // 저장된 화면 테마 선택을 먼저 읽어 적용한다 — 첫 화면(로딩 → 웰컴/홈) 깜빡임 방지
      const savedPref = await loadThemePref();
      if (savedPref && !cancelled && !themeTouchedRef.current) {
        themePrefRef.current = savedPref;
        setThemePrefState(savedPref);
        setThemeSkin(applyThemeSkin(resolveThemeSkin(serverSkinRef.current, savedPref)));
      }
      const savedMe = await loadProfileLocal();
      if (savedMe && !cancelled) {
        setState((prev) => ({ ...prev, me: { ...prev.me, ...savedMe } }));
      }
      const token = api.getStoredToken();
      if (!token) {
        if (!cancelled) setBooting(false);
        return;
      }
      try {
        // 저장된 토큰으로 다시 열 때도 GET /api/me 를 함께 불러 업체 담당자(isVendor) · 관리자 여부를 채운다 (2027-01-02 · 0047)
        const [data, meRes] = await Promise.all([api.apiSync(token), api.apiGetMe(token).catch(() => null)]);
        // 기다리는 사이 로그아웃/로그인이 일어났다면 이 응답은 버린다
        if (cancelled || sessionEpochRef.current !== epoch) return;
        if (meRes) {
          data.profile = {
            ...data.profile,
            isVendor: meRes.isVendor === true,
            isAdmin: meRes.isAdmin === true || data.profile.isAdmin === true,
          };
        }
        tokenRef.current = token;
        setState((prev) => applySync(data, prev));
        setMode('live');
      } catch (err) {
        if (err instanceof api.ApiClientError && err.status === 401) {
          api.setStoredToken(null);
        }
        // 네트워크 오류면 토큰을 지우지 않고 체험 모드로 연다 (다음에 다시 시도)
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applySync]);

  const setDong = useCallback((dongId: string) => {
    setState((prev) => ({ ...prev, dongId }));
  }, []);
  const setRadius = useCallback((km: number) => setState((prev) => ({ ...prev, radiusKm: km })), []);
  const setDateFilter = useCallback((f: DateFilter) => setState((prev) => ({ ...prev, dateFilter: f })), []);
  const setProcess = useCallback((p: ProcessFilter) => setState((prev) => ({ ...prev, process: p })), []);
  const setRole = useCallback((r: RoleFilter) => setState((prev) => ({ ...prev, role: r })), []);
  const setUrgentOnly = useCallback((v: boolean) => setState((prev) => ({ ...prev, urgentOnly: v })), []);
  const setDongFilter = useCallback((dongs: string[]) => setState((prev) => ({ ...prev, dongFilter: [...dongs] })), []);
  const setSortMode = useCallback(
    (m: '추천순' | '가까운 순' | '날짜 순') => setState((prev) => ({ ...prev, sortMode: m })),
    [],
  );
  const setQuery = useCallback((q: string) => setState((prev) => ({ ...prev, query: q })), []);

  const toggleFavorite = useCallback((jobId: string) => {
    setState((prev) => {
      const has = prev.favorites.includes(jobId);
      return {
        ...prev,
        favorites: has ? prev.favorites.filter((id) => id !== jobId) : [jobId, ...prev.favorites],
      };
    });
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      api.apiToggleFavorite(token, jobId).catch(() => refresh());
    }
  }, [refresh]);

  const toggleSeekerFavorite = useCallback((seekerId: string) => {
    const flip = (list: string[]) => (list.includes(seekerId) ? list.filter((id) => id !== seekerId) : [seekerId, ...list]);
    setState((prev) => ({ ...prev, seekerFavorites: flip(prev.seekerFavorites) }));
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      api.apiToggleSeekerFavorite(token, seekerId).catch(() => refresh());
    }
  }, [refresh]);

  /** 구직 상세 → 「채팅으로 제안」 — 제안 전용 채팅방을 만들고(이미 있으면 이어 보냄) 방 id 를 돌려준다 */
  const contactSeeker = useCallback(
    async (
      seekerId: string,
      input: { message?: string; proposedPay?: number; available?: string },
    ): Promise<string> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiContactSeeker(token, seekerId, {
          message: input.message,
          proposedPay: input.proposedPay,
          available: input.available,
        });
        await refresh();
        return res.roomId;
      }
      // 체험(데모) 모드 — 상태에 제안 방을 만들어 채팅방으로 들어가게 한다
      const current = stateRef.current;
      const post = current.seekerPosts.find((p) => p.id === seekerId);
      if (!post) return '';
      const existing = current.rooms.find((r) => r.kind === 'proposal' && r.seekerPostId === seekerId);
      const now = Date.now();
      const proposedPay = input.proposedPay && input.proposedPay >= 10000 ? input.proposedPay : undefined;
      const intro = input.message?.trim() || `안녕하세요, 「${post.title}」 구직글 보고 연락드렸어요.`;
      const parts = [intro];
      if (proposedPay) parts.push(`제안 급여 · ${formatNumber(proposedPay)}원`);
      parts.push(`가능일 · ${input.available?.trim() || post.available || '날짜 협의'}`);
      const text = parts.join('\n\n');
      if (existing) {
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) =>
            r.id === existing.id
              ? {
                  ...r,
                  updatedAt: now,
                  messages: [
                    ...r.messages,
                    { id: uid('msg'), from: 'me', kind: 'text', text, time: clockLabel(new Date(now)), createdAt: now },
                  ],
                }
              : r,
          ),
        }));
        return existing.id;
      }
      const roomId = uid('room');
      const room: ChatRoom = {
        id: roomId,
        jobId: '',
        kind: 'proposal',
        seekerPostId: post.id,
        peerName: post.name,
        peerInitial: post.initial,
        peerTemp: post.temp ?? 36.5,
        peerRole: 'applicant',
        jobTitle: post.title,
        payLabel: proposedPay ? formatPay('일당', proposedPay) : formatPay(post.payType, post.payAmount),
        status: '채팅중',
        unread: 0,
        updatedAt: now,
        messages: [
          { id: uid('msg'), from: 'me', kind: 'text', text, time: clockLabel(new Date(now)), createdAt: now },
        ],
      };
      setState((prev) => ({
        ...prev,
        rooms: [room, ...prev.rooms],
        notices: [
          {
            id: uid('notice'),
            kind: 'apply' as const,
            title: '구직 제안을 보냈어요',
            body: `${post.title} · ${post.name}`,
            link: `/room/${roomId}`,
            createdAt: now,
            read: false,
          },
          ...prev.notices,
        ],
      }));
      return roomId;
    },
    [refresh],
  );

  const applyToJob = useCallback(
    async (jobId: string, input: ApplyInput): Promise<string> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiApply(token, jobId, input);
        await refresh();
        return res.roomId;
      }
      const current = stateRef.current;
      const job = current.jobs.find((j) => j.id === jobId);
      if (!job) return '';
      const existing = current.myApplications.find((a) => a.jobId === jobId);
      if (existing) return existing.roomId;

      const now = Date.now();
      const roomId = uid('room');
      const appId = uid('app');
      const proposedPay = input.proposedPay && input.proposedPay >= 10000 ? input.proposedPay : undefined;
      const firstMessageText = proposedPay
        ? `${input.message}\n\n제시 급여 · ${formatNumber(proposedPay)}원`
        : input.message;
      const room: ChatRoom = {
        id: roomId,
        jobId,
        peerName: job.contractor,
        peerInitial: job.contractor.charAt(0),
        peerTemp: job.contractorTemp,
        peerRole: 'contractor',
        jobTitle: job.title,
        payLabel: formatPay(job.payType, job.payAmount),
        status: '지원완료',
        unread: 0,
        updatedAt: now,
        myApplicationId: appId,
        messages: [
          {
            id: uid('msg'),
            from: 'me',
            kind: 'text',
            text: firstMessageText,
            time: clockLabel(new Date(now)),
            createdAt: now,
          },
        ],
      };
      const app: MyApplication = {
        id: appId,
        jobId,
        roomId,
        status: '지원완료',
        message: input.message,
        available: input.available,
        proposedPay,
        createdAt: now,
      };
      setState((prev) => ({
        ...prev,
        myApplications: [app, ...prev.myApplications],
        rooms: [room, ...prev.rooms],
        jobs: prev.jobs.map((j) => (j.id === jobId ? { ...j, applicants: j.applicants + 1 } : j)),
        notices: [
          {
            id: uid('notice'),
            kind: 'apply' as const,
            title: '지원을 보냈어요',
            body: `${job.title} · ${job.contractor}`,
            createdAt: now,
            read: false,
          },
          ...prev.notices,
        ],
      }));
      return roomId;
    },
    [refresh],
  );

  const addSeekerPost = useCallback(async (input: NewSeekerInput): Promise<SeekerPost> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiCreateSeeker(token, input);
      await refresh();
      return res.post;
    }
    const current = stateRef.current;
    const dong = DONG_LIST.find((d) => d.name === current.me.dong) ?? getDong(current);
    const post: SeekerPost = {
      id: uid('seek'),
      name: current.me.name,
      initial: current.me.initial,
      dong: current.me.dong || dong.name,
      careerYears: current.me.careerYears,
      process: input.process,
      role: input.role,
      title: input.title.trim(),
      body: input.body.trim(),
      payType: input.payType,
      payAmount: input.payAmount,
      available: input.available,
      temp: current.me.temp,
      tagsCount: current.me.tagsCount,
      createdAt: Date.now(),
      mine: true,
    };
    setState((prev) => ({
      ...prev,
      seekerPosts: [post, ...prev.seekerPosts],
      notices: [
        {
          id: uid('notice'),
          kind: 'community' as const,
          title: '구직글을 올렸어요',
          body: post.title,
          createdAt: post.createdAt,
          read: false,
        },
        ...prev.notices,
      ],
    }));
    return post;
  }, [refresh]);

  const removeSeekerPost = useCallback(
    (id: string) => {
      setState((prev) => ({ ...prev, seekerPosts: prev.seekerPosts.filter((p) => p.id !== id) }));
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        api.apiDeleteSeeker(token, id).catch(() => refresh());
      }
    },
    [refresh],
  );

  const addJob = useCallback(async (input: NewJobInput): Promise<Job> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiCreateJob(token, {
        process: input.process,
        role: input.role,
        title: input.title.trim(),
        payType: input.payType,
        payAmount: input.payAmount,
        dongName: input.dongName,
        startInDays: input.startInDays,
        urgent: input.urgent,
        site: input.site.trim(),
        memo: input.memo.trim(),
        photos: input.photos ?? [],
      });
      const job: Job = { ...res.job, justCreated: true };
      setState((prev) => ({
        ...prev,
        jobs: [job, ...prev.jobs.filter((j) => j.id !== job.id)],
        process: '전체',
        role: '전체',
        dateFilter: '전체',
        urgentOnly: false,
        dongFilter: [],
        sortMode: '가까운 순',
        query: '',
        notices: [
          {
            id: uid('notice'),
            kind: 'job' as const,
            title: '구인을 등록했어요',
            body: `${job.dong} · ${job.title}`,
            createdAt: job.createdAt,
            read: false,
          },
          ...prev.notices,
        ],
      }));
      return job;
    }
    const current = stateRef.current;
    const now = Date.now();
    const dong = DONG_LIST.find((d) => d.name === input.dongName) ?? getDong(current);
    const jitterLat = (Math.random() - 0.5) * 0.004;
    const jitterLng = (Math.random() - 0.5) * 0.004;
    const job: Job = {
      id: uid('my'),
      urgent: input.urgent,
      process: input.process,
      role: input.role,
      title: input.title.trim(),
      shortTitle: input.title.trim(),
      site: input.site.trim(),
      dong: input.dongName,
      lat: dong.lat + jitterLat,
      lng: dong.lng + jitterLng,
      startInDays: input.startInDays,
      periodDays: 1,
      timeRange: '08:00~17:00',
      payType: input.payType,
      payAmount: input.payAmount,
      contractor: current.me.name,
      contractorTemp: current.me.temp,
      contractorBiz: current.me.verifiedBiz,
      contractorResponseRate: current.me.responseRate,
      applicants: 0,
      minsAgo: 0,
      imageKey: input.photos?.length ? undefined : PROCESS_IMAGE[input.process],
      photos: input.photos?.length ? input.photos : undefined,
      memo: input.memo.trim() || '작업 내용은 채팅으로 협의해 주세요.',
      mine: true,
      status: '모집중',
      justCreated: true,
      createdAt: now,
    };
    // 방금 등록한 공고가 홈 피드 맨 위에 보이도록 필터를 초기화한다
    setState((prev) => ({
      ...prev,
      jobs: [job, ...prev.jobs],
      process: '전체',
      role: '전체',
      dateFilter: '전체',
      urgentOnly: false,
      dongFilter: [],
      sortMode: '가까운 순',
      query: '',
      notices: [
        {
          id: uid('notice'),
          kind: 'job' as const,
          title: '구인을 등록했어요',
          body: `${job.dong} · ${job.title}`,
          createdAt: now,
          read: false,
        },
        ...prev.notices,
      ],
    }));
    return job;
  }, []);

  const updateJob = useCallback(async (jobId: string, patch: JobEditPatch): Promise<Job> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiPatchJob(token, jobId, patch as Parameters<typeof api.apiPatchJob>[2]);
      setState((prev) => ({
        ...prev,
        jobs: prev.jobs.map((j) => (j.id === jobId ? { ...j, ...res.job } : j)),
      }));
      return res.job;
    }
    let updated: Job | null = null;
    setState((prev) => ({
      ...prev,
      jobs: prev.jobs.map((j) => {
        if (j.id !== jobId) return j;
        updated = { ...j, ...patch } as Job;
        return updated;
      }),
    }));
    return updated ?? (stateRef.current.jobs.find((j) => j.id === jobId) as Job);
  }, []);

  const deleteJob = useCallback(async (jobId: string): Promise<void> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      await api.apiDeleteJob(token, jobId);
    }
    setState((prev) => ({ ...prev, jobs: prev.jobs.filter((j) => j.id !== jobId) }));
  }, []);

  const chatWithApplicant = useCallback(async (applicantId: string): Promise<string | null> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const current = stateRef.current;
      const existing = current.rooms.find((r) => r.applicantId === applicantId);
      if (existing) return existing.id;
      try {
        const res = await api.apiApplicationChat(token, applicantId);
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.some((r) => r.id === res.roomId)
            ? prev.rooms.map((r) => (r.id === res.roomId ? mergeServerRoom(r, res.room) : r))
            : [res.room, ...prev.rooms],
          applicants: prev.applicants.map((a) =>
            a.id === applicantId
              ? {
                  ...a,
                  roomId: res.roomId,
                  status: a.status === '지원완료' ? ('채팅중' as ApplicantStatus) : a.status,
                }
              : a,
          ),
        }));
        return res.roomId;
      } catch (err) {
        notify(err instanceof Error ? err.message : '채팅방을 열지 못했어요.');
        return null;
      }
    }
    const current = stateRef.current;
    const applicant = current.applicants.find((a) => a.id === applicantId);
    if (!applicant) return null;
    const existing = current.rooms.find((r) => r.applicantId === applicantId);
    if (existing) return existing.id;

    const job = current.jobs.find((j) => j.id === applicant.jobId);
    const now = Date.now();
    const roomId = uid('room');
    const room: ChatRoom = {
      id: roomId,
      jobId: applicant.jobId,
      peerName: applicant.name,
      peerInitial: applicant.initial,
      peerTemp: applicant.temp,
      peerLevel: levelOf(applicant),
      peerRole: 'applicant',
      jobTitle: job?.title ?? '내 공고',
      payLabel: job ? formatPay(job.payType, job.payAmount) : '',
      status: '채팅중',
      unread: 0,
      updatedAt: now,
      applicantId,
      messages: [
        {
          id: uid('msg'),
          from: 'them',
          kind: 'text',
          text: `안녕하세요, 지원한 ${applicant.name}입니다.\n${applicant.message}`,
          time: clockLabel(new Date(now)),
          createdAt: now,
        },
      ],
    };
    setState((prev) => ({
      ...prev,
      rooms: [room, ...prev.rooms],
      applicants: prev.applicants.map((a) =>
        a.id === applicantId
          ? { ...a, roomId, status: a.status === '지원완료' ? ('채팅중' as ApplicantStatus) : a.status }
          : a,
      ),
      notices: [
        {
          id: uid('notice'),
          kind: 'chat' as const,
          title: '지원자와 채팅방이 열렸어요',
          body: `${applicant.name} · ${applicant.processLabel}`,
          createdAt: room.updatedAt,
          read: false,
        },
        ...prev.notices,
      ],
    }));
    return roomId;
  }, [notify]);

  const passApplicant = useCallback(
    (applicantId: string) => {
      setState((prev) => ({
        ...prev,
        applicants: prev.applicants.map((a) =>
          a.id === applicantId ? { ...a, status: '다음에' as ApplicantStatus } : a,
        ),
      }));
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        api.apiPatchApplication(token, applicantId, '다음에').catch(() => refresh());
      }
    },
    [refresh],
  );

  const confirmJob = useCallback(async (roomId: string, card: ConfirmCard): Promise<void> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      await api.apiConfirmRoom(token, roomId, card);
      await refresh();
      const info = stateRef.current.rooms.find((r) => r.id === roomId);
      void scheduleWorkReminders(roomId, card, {
        jobTitle: info?.jobTitle ?? '작업',
        peerName: info?.peerName ?? '상대',
      });
      return;
    }
    const now = Date.now();
    const time = clockLabel(new Date(now));
    const demoRoom = stateRef.current.rooms.find((r) => r.id === roomId);
    void scheduleWorkReminders(roomId, card, {
      jobTitle: demoRoom?.jobTitle ?? '작업',
      peerName: demoRoom?.peerName ?? '상대',
    });
    setState((prev) => {
      const room = prev.rooms.find((r) => r.id === roomId);
      if (!room) return prev;
      const newMsgs: ChatMessage[] = [
        {
          id: uid('msg'),
          from: 'me',
          kind: 'confirm',
          text: '작업 확정',
          time,
          createdAt: now,
          confirm: card,
        },
        {
          id: uid('msg'),
          from: 'system',
          kind: 'system',
          text: '작업이 확정됐어요. 양쪽 내 활동에 표시됩니다.',
          time,
          createdAt: now + 1,
        },
      ];
      const rooms = prev.rooms.map((r) =>
        r.id === roomId
          ? { ...r, status: '작업확정' as RoomStatus, messages: [...r.messages, ...newMsgs], updatedAt: now }
          : r,
      );
      const applicants = room.applicantId
        ? prev.applicants.map((a) =>
            a.id === room.applicantId ? { ...a, status: '작업확정' as ApplicantStatus } : a,
          )
        : prev.applicants;
      const myApplications = room.myApplicationId
        ? prev.myApplications.map((a) =>
            a.id === room.myApplicationId ? { ...a, status: '작업확정' as MyApplicationStatus } : a,
          )
        : prev.myApplications;
      const jobs = prev.jobs.map((j) =>
        j.id === room.jobId && j.mine
          ? { ...j, status: '마감' as const, confirmedWith: room.peerName }
          : j,
      );
      return {
        ...prev,
        rooms,
        applicants,
        myApplications,
        jobs,
        notices: [
          {
            id: uid('notice'),
            kind: 'hired' as const,
            title: '작업을 확정했어요',
            body: `${room.jobTitle} · ${card.dateLabel} ${card.timeLabel}`,
            createdAt: Date.now(),
            read: false,
          },
          ...prev.notices,
        ],
      };
    });
    // 상대가 잠시 뒤 수락 메시지를 보낸다
    setTimeout(() => {
      setState((prev) => appendAutoReply(prev, roomId, 'confirmed', activeRoomRef.current));
    }, 1300);
  }, [refresh]);

  /** 작업 확정 취소 · 상대 노쇼 신고 — live 는 서버 cancel.ts, 데모는 같은 규칙으로 방을 '취소'로 닫는다 */
  const cancelJob = useCallback(
    async (roomId: string, input: { kind: RoomCancelKind; reason: string }): Promise<void> => {
      const reason = input.reason.trim();
      if (reason.length < 2) throw new Error('사유를 두 글자 이상 적어 주세요.');
      void cancelWorkReminders(roomId);
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiCancelRoom(token, roomId, { kind: input.kind, reason });
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) => (r.id === roomId ? mergeServerRoom(r, res.room) : r)),
        }));
        notify(
          input.kind === 'noshow'
            ? '노쇼 신고를 접수했어요 · 운영진이 확인한 뒤 처리돼요'
            : '작업 확정을 취소했어요 · 공고가 다시 모집중으로 바뀌어요',
        );
        refresh().catch(() => {});
        return;
      }
      const before = stateRef.current.rooms.find((r) => r.id === roomId);
      if (!before || before.kind === 'proposal' || isRoomCancelled(before) || before.status !== '작업확정') {
        throw new Error('작업 확정 상태일 때만 취소할 수 있어요.');
      }
      const now = Date.now();
      const time = clockLabel(new Date(now));
      setState((prev) => {
        const room = prev.rooms.find((r) => r.id === roomId);
        if (!room) return prev;
        const newMsgs: ChatMessage[] = [
          {
            id: uid('msg'),
            from: 'system',
            kind: 'system',
            text: cancelSystemText(input.kind, reason),
            time,
            createdAt: now,
          },
        ];
        const rooms = prev.rooms.map((r) =>
          r.id === roomId
            ? {
                ...r,
                status: '취소' as RoomStatus,
                cancelled: true,
                cancelKind: input.kind,
                cancelReason: reason,
                messages: [...r.messages, ...newMsgs],
                updatedAt: now,
              }
            : r,
        );
        const jobs = prev.jobs.map((j) =>
          j.id === room.jobId && j.mine ? { ...j, status: '모집중' as const, confirmedWith: undefined } : j,
        );
        return { ...prev, rooms, jobs };
      });
      notify(
        input.kind === 'noshow'
          ? '노쇼 신고를 접수했어요 · 운영진이 확인한 뒤 처리돼요'
          : '작업 확정을 취소했어요 · 공고가 다시 모집중으로 바뀌어요',
      );
    },
    [notify, refresh],
  );

  const completeJob = useCallback(
    async (roomId: string): Promise<void> => {
      void cancelWorkReminders(roomId);
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        try {
          const res = await api.apiCompleteRoom(token, roomId);
          setState((prev) => ({
            ...prev,
            me: res.me,
            rooms: prev.rooms.map((r) => (r.id === roomId ? mergeServerRoom(r, res.room) : r)),
            applicants: prev.applicants.map((a) =>
              res.room.applicantId === a.id && a.status === '작업확정'
                ? { ...a, status: '작업완료' as ApplicantStatus }
                : a,
            ),
            myApplications: prev.myApplications.map((a) =>
              a.id === res.room.myApplicationId ? { ...a, status: '작업완료' as MyApplicationStatus } : a,
            ),
            jobs: prev.jobs.map((j) =>
              j.id === res.room.jobId && j.mine ? { ...j, status: '완료' as const } : j,
            ),
          }));
          notify(`작업 완료! 신뢰도 ${res.me.temp.toFixed(1)}°`);
          refresh().catch(() => {});
        } catch (err) {
          notify(err instanceof Error ? err.message : '작업을 완료 처리하지 못했어요.');
        }
        return;
      }
      const before = stateRef.current.me.temp;
      const after = clampTemp(before + COMPLETE_DELTA);
      const now = Date.now();
      const time = clockLabel(new Date(now));
      setState((prev) => {
        const room = prev.rooms.find((r) => r.id === roomId);
        if (!room || room.status !== '작업확정') return prev;
        const newMsgs: ChatMessage[] = [
          {
            id: uid('msg'),
            from: 'system',
            kind: 'system',
            text: `작업이 완료됐어요 · 신뢰도 +${COMPLETE_DELTA.toFixed(1)}° (${before.toFixed(1)}° → ${after.toFixed(1)}°)`,
            time,
            createdAt: now,
          },
          {
            id: uid('msg'),
            from: 'them',
            kind: 'text',
            text: '수고하셨습니다! 오늘 작업 어떠셨나요? 평판을 남겨 주세요.',
            time,
            createdAt: now + 1,
          },
        ];
        const rooms = prev.rooms.map((r) =>
          r.id === roomId
            ? { ...r, status: '작업완료' as RoomStatus, messages: [...r.messages, ...newMsgs], updatedAt: now }
            : r,
        );
        const applicants = room.applicantId
          ? prev.applicants.map((a) =>
              a.id === room.applicantId ? { ...a, status: '작업완료' as ApplicantStatus } : a,
            )
          : prev.applicants;
        const myApplications = room.myApplicationId
          ? prev.myApplications.map((a) =>
              a.id === room.myApplicationId ? { ...a, status: '작업완료' as MyApplicationStatus } : a,
            )
          : prev.myApplications;
        const jobs = prev.jobs.map((j) =>
          j.id === room.jobId && j.mine ? { ...j, status: '완료' as const } : j,
        );
        return {
          ...prev,
          rooms,
          applicants,
          myApplications,
          jobs,
          me: { ...prev.me, temp: after, completedJobs: prev.me.completedJobs + 1 },
        };
      });
      notify(`작업 완료! 신뢰도 ${before.toFixed(1)}° → ${after.toFixed(1)}°`);
    },
    [notify, refresh],
  );

  const submitReview = useCallback(
    async (roomId: string, tags: string[], note?: string): Promise<void> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiReviewRoom(token, roomId, tags, note);
        setState((prev) => ({
          ...prev,
          me: res.me,
          rooms: prev.rooms.map((r) => (r.id === roomId ? mergeServerRoom(r, res.room) : r)),
        }));
        refresh().catch(() => {});
        return;
      }
      const current = stateRef.current;
      const room = current.rooms.find((r) => r.id === roomId);
      if (!room || room.reviewedByMe) return;
      const now = Date.now();
      const time = clockLabel(new Date(now));
      const delta = reviewDelta(tags);
      const peerBefore = room.peerTemp;
      const peerAfter = clampTemp(peerBefore + delta);
      const tags2 = Array.from(new Set(tags));

      setState((prev) => {
        const r0 = prev.rooms.find((r) => r.id === roomId);
        if (!r0 || r0.reviewedByMe) return prev;
        const newMsgs: ChatMessage[] = [
          {
            id: uid('msg'),
            from: 'me',
            kind: 'review',
            text: '평판을 남겼어요',
            time,
            createdAt: now,
            review: { tags: tags2, delta, direction: 'to-them', note },
          },
          {
            id: uid('msg'),
            from: 'system',
            kind: 'system',
            text: `${r0.peerName}님의 신뢰도가 ${peerBefore.toFixed(1)}° → ${peerAfter.toFixed(1)}°가 됐어요 (+${delta.toFixed(1)}°)`,
            time,
            createdAt: now + 1,
          },
        ];
        const rooms = prev.rooms.map((r) =>
          r.id === roomId
            ? {
                ...r,
                peerTemp: peerAfter,
                reviewedByMe: true,
                messages: [...r.messages, ...newMsgs],
                updatedAt: now,
              }
            : r,
        );
        const applicants = r0.applicantId
          ? prev.applicants.map((a) =>
              a.id === r0.applicantId
                ? {
                    ...a,
                    temp: peerAfter,
                    completedJobs: a.completedJobs + 1,
                    rehires: a.rehires + (tags2.includes(REHIRE_TAG) ? 1 : 0),
                    tagsCount: a.tagsCount + tags2.length,
                    tags: Array.from(new Set([...tags2, ...a.tags])).slice(0, 3),
                  }
                : a,
            )
          : prev.applicants;
        const jobs = r0.peerRole === 'contractor'
          ? prev.jobs.map((j) => (j.id === r0.jobId ? { ...j, contractorTemp: peerAfter } : j))
          : prev.jobs;
        return { ...prev, rooms, applicants, jobs };
      });

      // 상대도 잠시 뒤 나에게 추천 태그를 남긴다 (신뢰도 반영 시뮬레이션)
      const counterTags: string[] = tags2.includes(REHIRE_TAG)
        ? ['시간 약속을 잘 지켜요', REHIRE_TAG]
        : [...COUNTER_REVIEW_TAGS];
      const counterDelta = reviewDelta(counterTags);
      setTimeout(() => {
        const before = stateRef.current.me.temp;
        const after = clampTemp(before + counterDelta);
        setState((prev) => {
          const r0 = prev.rooms.find((r) => r.id === roomId);
          if (!r0 || !r0.reviewedByMe || r0.reviewedByThem) return prev;
          const t = clockLabel(new Date());
          const tNow = Date.now();
          const newMsgs: ChatMessage[] = [
            {
              id: uid('msg'),
              from: 'them',
              kind: 'text',
              text: '감사합니다! 저도 평판 남겼어요.',
              time: t,
              createdAt: tNow,
            },
            {
              id: uid('msg'),
              from: 'them',
              kind: 'review',
              text: '평판을 남겼어요',
              time: t,
              createdAt: tNow + 1,
              review: { tags: counterTags, delta: counterDelta, direction: 'to-me' },
            },
            {
              id: uid('msg'),
              from: 'system',
              kind: 'system',
              text: `내 신뢰도가 ${before.toFixed(1)}° → ${after.toFixed(1)}°가 됐어요 (+${counterDelta.toFixed(1)}°)`,
              time: t,
              createdAt: tNow + 2,
            },
          ];
          return {
            ...prev,
            rooms: prev.rooms.map((r) =>
              r.id === roomId
                ? { ...r, reviewedByThem: true, messages: [...r.messages, ...newMsgs], updatedAt: tNow }
                : r,
            ),
            me: {
              ...prev.me,
              temp: after,
              rehires: prev.me.rehires + (counterTags.includes(REHIRE_TAG) ? 1 : 0),
              tagsReceived: [...counterTags, ...prev.me.tagsReceived],
            },
          };
        });
        notify(`나도 평판을 받았어요! 신뢰도 ${before.toFixed(1)}° → ${after.toFixed(1)}°`);
      }, 1600);
    },
    [notify, refresh],
  );

  /** 낙관적(tmp-) 사진·영상 메시지를 서버로 보낸다 — 실패하면 tmp 메시지를 'failed' 로 남겨 다시 보낼 수 있게 한다 */
  const deliverTempMessage = useCallback(
    async (
      token: string,
      roomId: string,
      tempId: string,
      payload: { text: string; images: string[]; video?: PendingChatVideo },
    ) => {
      const setPending = (patch: Partial<ChatMessage>) => {
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) =>
            r.id === roomId
              ? { ...r, messages: r.messages.map((m) => (m.id === tempId ? { ...m, ...patch } : m)) }
              : r,
          ),
        }));
      };
      try {
        let videoMediaId: string | undefined;
        if (payload.video) {
          setPending({ pending: 'uploading', pendingError: undefined, uploadRatio: 0 });
          const uploaded = await api.apiUploadChatVideo(token, roomId, {
            ...payload.video,
            onProgress: (ratio) => {
              setState((prev) => ({
                ...prev,
                rooms: prev.rooms.map((r) =>
                  r.id === roomId
                    ? { ...r, messages: r.messages.map((m) => (m.id === tempId ? { ...m, uploadRatio: ratio } : m)) }
                    : r,
                ),
              }));
            },
          });
          videoMediaId = uploaded.id;
          setPending({
            pending: 'sending',
            uploadRatio: 1,
            video: {
              id: uploaded.id,
              url: uploaded.url,
              durationMs: uploaded.durationMs,
              width: uploaded.width,
              height: uploaded.height,
              size: uploaded.size,
              mime: uploaded.mime,
            },
          });
        } else {
          setPending({ pending: 'sending' });
        }
        const res = await api.apiSendMessage(token, roomId, {
          text: payload.text || undefined,
          images: payload.images.length ? payload.images : undefined,
          videoMediaId,
        });
        setState((prev) => ({
          ...prev,
          rooms: prev.rooms.map((r) => {
            if (r.id !== roomId) return r;
            const merged = mergeServerRoom(r, res.room);
            // 서버 확인본이 들어왔으니 tmp- 는 지운다
            return { ...merged, messages: merged.messages.filter((m) => m.id !== tempId) };
          }),
        }));
      } catch (err) {
        const hasImages = payload.images.length > 0;
        const fallback = payload.video
          ? '영상을 보내지 못했어요. 다시 시도해 주세요.'
          : hasImages
            ? '사진을 보내지 못했어요. 다시 시도해 주세요.'
            : '메시지를 보내지 못했어요.';
        const message = err instanceof Error && err.message ? err.message : fallback;
        setPending({ pending: 'failed', pendingError: message });
        notify(message);
      }
    },
    [notify],
  );

  /**
   * 메시지 보내기 — 글만(text) 또는 사진(data URL 배열)·영상(로컬 파일) 첨부까지.
   *  · live: 낙관적 tmp- 메시지를 먼저 띄우고, 영상이면 업로드 → 메시지 전송 (실패 시 tmp 를 'failed' 로 남김)
   *  · demo: 체험 데이터에 바로 붙이고 사진·영상이면 맞춤 자동 답장
   */
  const sendMessage = useCallback(
    (roomId: string, text: string, media?: { images?: string[]; video?: PendingChatVideo }) => {
      const body = text.trim();
      const images = (media?.images ?? []).filter(Boolean).slice(0, CHAT_MAX_PHOTOS);
      const video = media?.video;
      if (!body && images.length === 0 && !video) return;
      // 취소된 방은 서버가 409 로 거절한다 — 실패 말풍선이 남지 않게 여기서 먼저 막는다
      const targetRoom = stateRef.current.rooms.find((r) => r.id === roomId);
      if (isRoomCancelled(targetRoom)) {
        notify('취소된 작업의 채팅방에는 메시지를 보낼 수 없어요.');
        return;
      }
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const now = Date.now();
        const tempId = `tmp-${now}-${Math.random().toString(36).slice(2, 6)}`;
        setState((prev) => {
          const room = prev.rooms.find((r) => r.id === roomId);
          if (!room) return prev;
          const msg: ChatMessage = {
            id: tempId,
            from: 'me',
            kind: 'text',
            text: body,
            time: clockLabel(new Date(now)),
            createdAt: now,
            ...(images.length ? { images } : {}),
            ...(video
              ? {
                  video: {
                    id: 'tmp-local',
                    url: video.uri,
                    durationMs: video.durationMs,
                    width: video.width,
                    height: video.height,
                    mime: video.mime,
                  },
                  localVideo: video,
                  pending: 'uploading' as const,
                  uploadRatio: 0,
                }
              : { pending: 'sending' as const }),
          };
          const nextStatus: RoomStatus = room.status === '지원완료' ? '채팅중' : room.status;
          return {
            ...prev,
            rooms: prev.rooms.map((r) =>
              r.id === roomId
                ? { ...r, status: nextStatus, messages: [...r.messages, msg], updatedAt: now, unread: 0 }
                : r,
            ),
            applicants: room.applicantId
              ? prev.applicants.map((a) =>
                  a.id === room.applicantId && a.status === '지원완료'
                    ? { ...a, status: '채팅중' as ApplicantStatus }
                    : a,
                )
              : prev.applicants,
            myApplications: room.myApplicationId
              ? prev.myApplications.map((a) =>
                  a.id === room.myApplicationId && a.status === '지원완료'
                    ? { ...a, status: '채팅중' as MyApplicationStatus }
                    : a,
                )
              : prev.myApplications,
          };
        });
        void deliverTempMessage(token, roomId, tempId, { text: body, images, video });
        return;
      }
      const now = Date.now();
      setState((prev) => {
        const room = prev.rooms.find((r) => r.id === roomId);
        if (!room) return prev;
        const msg: ChatMessage = {
          id: uid('msg'),
          from: 'me',
          kind: 'text',
          text: body,
          time: clockLabel(new Date(now)),
          createdAt: now,
          ...(images.length ? { images } : {}),
          ...(video
            ? {
                video: {
                  id: `local-${now}`,
                  url: video.uri,
                  durationMs: video.durationMs,
                  width: video.width,
                  height: video.height,
                  mime: video.mime,
                },
              }
            : {}),
        };
        const nextStatus: RoomStatus = room.status === '지원완료' ? '채팅중' : room.status;
        return {
          ...prev,
          rooms: prev.rooms.map((r) =>
            r.id === roomId ? { ...r, status: nextStatus, messages: [...r.messages, msg], updatedAt: now } : r,
          ),
          applicants: room.applicantId
            ? prev.applicants.map((a) =>
                a.id === room.applicantId && a.status === '지원완료'
                  ? { ...a, status: '채팅중' as ApplicantStatus }
                  : a,
              )
            : prev.applicants,
          myApplications: room.myApplicationId
            ? prev.myApplications.map((a) =>
                a.id === room.myApplicationId && a.status === '지원완료'
                  ? { ...a, status: '채팅중' as MyApplicationStatus }
                  : a,
              )
            : prev.myApplications,
        };
      });
      const mediaReply = demoReplyForMedia(!!video, images.length);
      setTimeout(() => {
        setState((prev) => appendAutoReply(prev, roomId, undefined, activeRoomRef.current, mediaReply ?? undefined));
      }, 900 + Math.round(Math.random() * 500));
    },
    [deliverTempMessage],
  );

  /** 실패한 사진·영상(tmp-) 메시지 다시 보내기 */
  const retryMessage = useCallback(
    (roomId: string, messageId: string) => {
      const room = stateRef.current.rooms.find((r) => r.id === roomId);
      const msg = room?.messages.find((m) => m.id === messageId);
      const token = tokenRef.current;
      if (!msg || !token || modeRef.current !== 'live' || msg.pending !== 'failed') return;
      const payload = { text: msg.text, images: msg.images ?? [], video: msg.localVideo };
      if (!payload.text && payload.images.length === 0 && !payload.video) return;
      setState((prev) => ({
        ...prev,
        rooms: prev.rooms.map((r) =>
          r.id === roomId
            ? {
                ...r,
                messages: r.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        pending: payload.video ? ('uploading' as const) : ('sending' as const),
                        pendingError: undefined,
                        uploadRatio: 0,
                      }
                    : m,
                ),
              }
            : r,
        ),
      }));
      void deliverTempMessage(token, roomId, messageId, payload);
    },
    [deliverTempMessage],
  );

  /** 실패한 tmp- 메시지를 목록에서 지운다 */
  const discardMessage = useCallback((roomId: string, messageId: string) => {
    if (!messageId.startsWith('tmp-')) return;
    setState((prev) => ({
      ...prev,
      rooms: prev.rooms.map((r) =>
        r.id === roomId ? { ...r, messages: r.messages.filter((m) => m.id !== messageId) } : r,
      ),
    }));
  }, []);

  const markRoomRead = useCallback((roomId: string) => {
    setState((prev) =>
      prev.rooms.some((r) => r.id === roomId && r.unread > 0)
        ? { ...prev, rooms: prev.rooms.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)) }
        : prev,
    );
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      api
        .apiReadRoom(token, roomId)
        .then((res) => {
          setState((prev) => ({
            ...prev,
            rooms: prev.rooms.map((r) => (r.id === roomId ? mergeServerRoom(r, res.room) : r)),
          }));
        })
        .catch(() => {});
    }
  }, []);

  const setActiveRoom = useCallback(
    (roomId: string | null) => {
      activeRoomRef.current = roomId;
      if (roomId) markRoomRead(roomId);
    },
    [markRoomRead],
  );

  const updateProfile = useCallback(
    (patch: Partial<Profile>) => {
      setState((prev) => ({ ...prev, me: { ...prev.me, ...patch } }));
      saveProfileLocal(patch);
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        // 서버가 바꿀 수 있는 항목만 보낸다 (신뢰도·등급·인증 배지는 서버가 계산)
        const allowed: Partial<Profile> = {};
        if (patch.name !== undefined) allowed.name = patch.name;
        if (patch.dong !== undefined) allowed.dong = patch.dong;
        if (patch.processes !== undefined) allowed.processes = patch.processes;
        if (patch.role !== undefined) allowed.role = patch.role;
        if (patch.accountType !== undefined) allowed.accountType = patch.accountType;
        if (patch.careerYears !== undefined) allowed.careerYears = patch.careerYears;
        if (patch.bio !== undefined) allowed.bio = patch.bio;
        if (patch.equipment !== undefined) allowed.equipment = patch.equipment;
        if (patch.photoUri !== undefined) allowed.photoUri = patch.photoUri;
        api
          .apiUpdateMe(token, allowed)
          .then((res) => setState((prev) => ({ ...prev, me: { ...prev.me, ...res.profile } })))
          .catch((err) => {
            notify(err instanceof Error ? err.message : '프로필을 저장하지 못했어요.');
            refresh().catch(() => {});
          });
      }
    },
    [notify, refresh],
  );

  const markAllNoticesRead = useCallback(() => {
    setState((prev) => ({ ...prev, notices: prev.notices.map((n) => ({ ...n, read: true })) }));
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      api.apiReadNotices(token, { all: true }).catch(() => refresh());
    }
  }, [refresh]);

  const markNoticeRead = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        notices: prev.notices.map((n) => (n.id === id ? { ...n, read: true } : n)),
      }));
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        api.apiReadNotices(token, { id }).catch(() => refresh());
      }
    },
    [refresh],
  );

  const toggleCommunityLike = useCallback(
    (id: string) => {
      const flip = (list: typeof state.community) =>
        list.map((c) => (c.id === id ? { ...c, liked: !c.liked, likes: Math.max(0, c.likes + (c.liked ? -1 : 1)) } : c));
      // 화면은 먼저 바꾸고, live 모드면 서버에 저장한 뒤 결과로 맞춘다 (실패하면 되돌림)
      setState((prev) => ({ ...prev, community: flip(prev.community) }));
      const token = tokenRef.current;
      if (modeRef.current !== 'live' || !token) return;
      api
        .apiToggleCommunityLike(token, id)
        .then((res) => {
          setState((prev) => ({
            ...prev,
            community: prev.community.map((c) => (c.id === id ? { ...c, liked: res.liked, likes: res.likes } : c)),
          }));
        })
        .catch(() => {
          setState((prev) => ({ ...prev, community: flip(prev.community) }));
          notify('좋아요를 저장하지 못했어요');
        });
    },
    [notify],
  );

  /** 커뮤니티 글 찜(북마크) 토글 — 좋아요와 별개, live 모드면 서버에 저장 */
  const toggleCommunityFavorite = useCallback(
    (id: string) => {
      const flipList = (list: string[]) => (list.includes(id) ? list.filter((x) => x !== id) : [id, ...list]);
      const flipPosts = (list: typeof state.community) =>
        list.map((c) => (c.id === id ? { ...c, favorited: !c.favorited } : c));
      // 화면은 먼저 바꾸고, live 모드면 서버에 저장한 뒤 결과로 맞춘다 (실패하면 되돌림)
      setState((prev) => ({
        ...prev,
        communityFavorites: flipList(prev.communityFavorites),
        community: flipPosts(prev.community),
      }));
      const token = tokenRef.current;
      if (modeRef.current !== 'live' || !token) return;
      api
        .apiToggleCommunityFavorite(token, id)
        .then((res) => {
          setState((prev) => ({
            ...prev,
            communityFavorites: res.favorited
              ? prev.communityFavorites.includes(id)
                ? prev.communityFavorites
                : [id, ...prev.communityFavorites]
              : prev.communityFavorites.filter((x) => x !== id),
            community: prev.community.map((c) => (c.id === id ? { ...c, favorited: res.favorited } : c)),
          }));
        })
        .catch(() => {
          setState((prev) => ({
            ...prev,
            communityFavorites: flipList(prev.communityFavorites),
            community: flipPosts(prev.community),
          }));
          notify('찜을 저장하지 못했어요');
        });
    },
    [notify],
  );

  /** 커뮤니티 글 새로고침 — live 모드에서 서버 목록 + 내 신고 내역을 다시 받아 온다 */
  const refreshCommunity = useCallback(async () => {
    const token = tokenRef.current;
    if (modeRef.current !== 'live' || !token) return;
    try {
      const [res, reportsRes] = await Promise.all([
        api.apiGetCommunity(token),
        api.apiMyReports(token).catch(() => null),
      ]);
      if (tokenRef.current !== token) return;
      setState((prev) => ({ ...prev, community: (res.posts ?? []).map(communityPostFromApi) }));
      if (reportsRes) setMyReports(reportsRes.reports ?? []);
    } catch (err) {
      if (err instanceof api.ApiClientError && err.status === 401) {
        leaveLive();
        notify('로그인이 만료됐어요. 다시 로그인해 주세요.');
      }
    }
  }, [leaveLive, notify]);

  /** 커뮤니티 글 하나 — state 에 없으면 live 에서 GET /api/community/:id */
  const loadCommunityPost = useCallback(async (id: string): Promise<CommunityPost | null> => {
    const cached = stateRef.current.community.find((c) => c.id === id);
    if (cached) return cached;
    const token = tokenRef.current;
    if (modeRef.current !== 'live' || !token) return null;
    try {
      const res = await api.apiGetCommunityPost(id, token);
      const post = communityPostFromApi(res.post);
      setState((prev) =>
        prev.community.some((c) => c.id === post.id) ? prev : { ...prev, community: [post, ...prev.community] },
      );
      return post;
    } catch {
      return null;
    }
  }, []);

  const addCommunityPost = useCallback(
    async (input: NewCommunityInput): Promise<CommunityPost> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiCreateCommunityPost(token, {
          cat: input.kind,
          title: input.title.trim(),
          body: input.body.trim(),
          images: input.photos && input.photos.length ? input.photos : undefined,
          process: input.kind === 'market' ? undefined : input.process,
          marketCategory: input.kind === 'market' ? input.marketCategory : undefined,
          price: input.kind === 'market' ? input.price : undefined,
          anon: input.anon ? true : undefined,
        });
        const post = communityPostFromApi(res.post);
        setState((prev) => ({ ...prev, community: [post, ...prev.community.filter((c) => c.id !== post.id)] }));
        notify('커뮤니티에 글을 올렸어요');
        return post;
      }
      const now = Date.now();
      const post: CommunityPost = {
        id: uid('c'),
        kind: input.kind,
        process: input.process,
        marketCategory: input.kind === 'market' ? input.marketCategory : undefined,
        author: input.anon
          ? `익명의 ${input.process ? `${input.process} 작업자` : '현장 작업자'}`
          : stateRef.current.me.name,
        initial: input.anon
          ? '익'
          : stateRef.current.me.initial || stateRef.current.me.name.charAt(0) || '나',
        anon: input.anon ? true : undefined,
        title: input.title.trim(),
        body: input.body.trim(),
        likes: 0,
        comments: 0,
        liked: false,
        mine: true,
        sponsor: input.kind === 'promo' ? stateRef.current.me.name : undefined,
        price: input.kind === 'market' ? input.price : undefined,
        photos: input.photos && input.photos.length ? input.photos : undefined,
        createdAt: now,
      };
      setState((prev) => ({ ...prev, community: [post, ...prev.community] }));
      notify('커뮤니티에 글을 올렸어요');
      return post;
    },
    [notify],
  );

  const deleteCommunityPost = useCallback(
    async (id: string) => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        await api.apiDeleteCommunityPost(token, id);
      }
      setState((prev) => ({
        ...prev,
        community: prev.community.filter((c) => c.id !== id),
        communityComments: Object.fromEntries(Object.entries(prev.communityComments).filter(([k]) => k !== id)),
      }));
      notify('글을 삭제했어요');
    },
    [notify],
  );

  const updateCommunityPost = useCallback(
    async (
      id: string,
      patch: { title?: string; body?: string; photos?: string[]; price?: number; marketCategory?: MarketCategory },
    ): Promise<CommunityPost> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiUpdateCommunityPost(token, id, {
          title: patch.title,
          body: patch.body,
          images: patch.photos,
          price: patch.price,
          marketCategory: patch.marketCategory,
        });
        const post = communityPostFromApi(res.post);
        setState((prev) => ({ ...prev, community: prev.community.map((c) => (c.id === id ? post : c)) }));
        return post;
      }
      let updated: CommunityPost | null = null;
      setState((prev) => ({
        ...prev,
        community: prev.community.map((c) => {
          if (c.id !== id) return c;
          updated = {
            ...c,
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.body !== undefined ? { body: patch.body } : {}),
            ...(patch.photos !== undefined ? { photos: patch.photos.length ? patch.photos : undefined } : {}),
            ...(patch.price !== undefined ? { price: patch.price } : {}),
            ...(patch.marketCategory !== undefined ? { marketCategory: patch.marketCategory } : {}),
          };
          return updated;
        }),
      }));
      return updated ?? (stateRef.current.community.find((c) => c.id === id) as CommunityPost);
    },
    [],
  );

  const setCommunityClosed = useCallback(async (id: string, closed: boolean): Promise<void> => {
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiUpdateCommunityPost(token, id, { closed });
      const post = communityPostFromApi(res.post);
      setState((prev) => ({ ...prev, community: prev.community.map((c) => (c.id === id ? post : c)) }));
      return;
    }
    setState((prev) => ({
      ...prev,
      community: prev.community.map((c) => (c.id === id ? { ...c, closed: closed ? true : undefined } : c)),
    }));
  }, []);

  /** 댓글 목록 — live 모드면 서버에서 불러와 저장하고 글의 댓글 수를 맞춘다 */
  const loadCommunityComments = useCallback(async (postId: string) => {
    const token = tokenRef.current;
    if (modeRef.current !== 'live' || !token) return;
    try {
      const res = await api.apiGetCommunityComments(postId, token);
      const list = (res.comments ?? []).map((c) => communityCommentFromApi(c, postId));
      setState((prev) => ({
        ...prev,
        communityComments: { ...prev.communityComments, [postId]: list },
        community: prev.community.map((p) =>
          p.id === postId ? { ...p, comments: typeof res.count === 'number' ? res.count : list.length } : p,
        ),
      }));
    } catch {
      /* 실패하면 지금 목록을 유지한다 */
    }
  }, []);

  const addCommunityComment = useCallback(async (postId: string, body: string) => {
    const text = body.trim();
    if (!text) return;
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiCreateCommunityComment(token, postId, text);
      const comment = communityCommentFromApi(res.comment, postId);
      setState((prev) => {
        const list = appendComment(prev.communityComments[postId] ?? [], comment);
        return {
          ...prev,
          communityComments: { ...prev.communityComments, [postId]: list },
          community: prev.community.map((p) =>
            p.id === postId ? { ...p, comments: typeof res.count === 'number' ? res.count : list.length } : p,
          ),
        };
      });
      return;
    }
    // 로컬·데모 모드 — 앱 상태에 남기고 기기에 저장한다
    const me = stateRef.current.me;
    const comment: CommunityComment = {
      id: uid('cc'),
      postId,
      author: me.name,
      initial: me.initial || me.name.charAt(0) || '나',
      body: text,
      createdAt: Date.now(),
      mine: true,
    };
    setState((prev) => {
      const list = appendComment(prev.communityComments[postId] ?? [], comment);
      return {
        ...prev,
        communityComments: { ...prev.communityComments, [postId]: list },
        community: prev.community.map((p) => (p.id === postId ? { ...p, comments: list.length } : p)),
      };
    });
  }, []);

  const removeCommunityComment = useCallback(async (postId: string, commentId: string) => {
    const token = tokenRef.current;
    let serverCount: number | null = null;
    if (modeRef.current === 'live' && token) {
      const res = await api.apiDeleteCommunityComment(token, postId, commentId);
      serverCount = typeof res.count === 'number' ? res.count : null;
    }
    setState((prev) => {
      const list = removeComment(prev.communityComments[postId] ?? [], commentId);
      return {
        ...prev,
        communityComments: { ...prev.communityComments, [postId]: list },
        community: prev.community.map((p) =>
          p.id === postId ? { ...p, comments: serverCount ?? list.length } : p,
        ),
      };
    });
  }, []);

  /** 구직글 상세 — state 에 있으면 그것, 없으면 live 에서 GET /api/seekers/:id */
  const fetchSeekerPost = useCallback(async (id: string): Promise<SeekerPost | null> => {
    const cached = stateRef.current.seekerPosts.find((p) => p.id === id);
    if (cached) return cached;
    const token = tokenRef.current;
    if (modeRef.current !== 'live') return null;
    try {
      const res = await api.apiGetSeeker(id, token);
      const post = res.seekerPost;
      setState((prev) =>
        prev.seekerPosts.some((p) => p.id === post.id) ? prev : { ...prev, seekerPosts: [post, ...prev.seekerPosts] },
      );
      return post;
    } catch {
      return null;
    }
  }, []);

  /* ── 키워드 알림 기준 ─────────────────────────────────────── */

  const seenAlertsRef = useRef<Set<string> | null>(null);

  // 기준을 저장할 때마다 localStorage 에 남긴다
  useEffect(() => {
    saveLocal(LS_KEYS.alerts, state.alerts);
  }, [state.alerts]);

  // 새로 올라온 구인글·커뮤니티 글 중 알림 기준에 맞는 게 있으면 알림을 띄운다
  useEffect(() => {
    const ids = [
      ...state.jobs.map((j) => `job:${j.id}`),
      ...state.community.map((c) => `community:${c.id}`),
    ];
    if (seenAlertsRef.current === null) {
      const stored = loadLocal<string[]>(LS_KEYS.seenAlerts, []);
      const set = new Set<string>(stored);
      // 처음 켤 때는 이미 있던 글로 알림이 울리지 않게 전부 '본 것'으로 표시한다
      if (!stored.length) ids.forEach((id) => set.add(id));
      seenAlertsRef.current = set;
    }
    const seen = seenAlertsRef.current;
    const fresh = ids.filter((id) => !seen.has(id));
    if (!fresh.length) return;
    fresh.forEach((id) => seen.add(id));
    saveLocal(LS_KEYS.seenAlerts, [...seen]);

    // live 모드에서는 서버가 새 글 등록 때 알림 기준과 맞춰 알림함·푸시를 보낸다 — 여기서 또 만들지 않는다
    if (modeRef.current === 'live') return;
    const rules = state.alerts.filter((a) => a.enabled);
    if (!rules.length) return;

    const center = getDong(state);
    const hits: AppNotice[] = [];
    const now = Date.now();

    for (const rule of rules) {
      const kw = rule.keyword.trim().toLowerCase();
      if (rule.scope === 'jobs') {
        for (const job of state.jobs) {
          if (!fresh.includes(`job:${job.id}`)) continue;
          if (rule.process !== '전체' && job.process !== rule.process) continue;
          if (kw) {
            const hay = [job.title, job.memo, job.process, job.contractor, job.dong].join(' ').toLowerCase();
            if (!hay.includes(kw)) continue;
          }
          if (rule.radiusKm > 0) {
            const d = haversineKm(center.lat, center.lng, job.lat, job.lng);
            if (d > rule.radiusKm) continue;
          }
          if (rule.withinDays > 0 && job.startInDays > rule.withinDays) continue;
          hits.push({
            id: `notice_alert_${now}_${job.id}_${rule.id}`,
            kind: 'job',
            title: `알림 기준에 맞는 구인글이 올라왔어요`,
            body: `${job.title} · ${job.dong}`,
            createdAt: now,
            read: false,
          });
        }
      } else {
        for (const post of state.community) {
          if (!fresh.includes(`community:${post.id}`)) continue;
          if (rule.process !== '전체' && post.process !== rule.process) continue;
          if (kw) {
            const hay = [post.title, post.body, post.author, post.process ?? '', post.marketCategory ?? ''].join(' ').toLowerCase();
            if (!hay.includes(kw)) continue;
          }
          hits.push({
            id: `notice_alert_${now}_${post.id}_${rule.id}`,
            kind: 'community',
            title: `알림 기준에 맞는 글이 올라왔어요`,
            body: post.title,
            createdAt: now,
            read: false,
          });
        }
      }
    }

    if (hits.length) {
      setState((prev) => ({ ...prev, notices: [...hits, ...prev.notices] }));
      notify('알림 기준에 맞는 새 글이 올라왔어요');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.jobs, state.community, state.alerts, state.dongId]);

  const addAlert = useCallback(
    (input: Omit<AlertRule, 'id' | 'createdAt' | 'enabled'>): AlertRule => {
      const rule: AlertRule = {
        ...input,
        keyword: input.keyword.trim(),
        id: uid('alert'),
        enabled: true,
        createdAt: Date.now(),
      };
      // 지금 있는 글은 이미 본 것으로 표시 — 앞으로 올라오는 글만 알림
      const cur = seenAlertsRef.current ?? new Set<string>();
      stateRef.current.jobs.forEach((j) => cur.add(`job:${j.id}`));
      stateRef.current.community.forEach((c) => cur.add(`community:${c.id}`));
      seenAlertsRef.current = cur;
      saveLocal(LS_KEYS.seenAlerts, [...cur]);
      setState((prev) => ({ ...prev, alerts: [rule, ...prev.alerts] }));
      notify('알림 기준을 저장했어요');
      // live 모드에서는 서버에도 저장 — 새 글이 올라오면 서버가 맞춰 보고 알림을 보낸다
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        api
          .apiCreateAlert(token, {
            scope: rule.scope,
            keyword: rule.keyword,
            process: rule.process,
            radiusKm: rule.radiusKm,
            withinDays: rule.withinDays,
            enabled: rule.enabled,
          })
          .then((res) => {
            setState((prev) => ({ ...prev, alerts: prev.alerts.map((a) => (a.id === rule.id ? res.alert : a)) }));
          })
          .catch(() => {
            setState((prev) => ({ ...prev, alerts: prev.alerts.filter((a) => a.id !== rule.id) }));
            notify('알림 기준을 저장하지 못했어요');
          });
      }
      return rule;
    },
    [notify],
  );

  const removeAlert = useCallback((id: string) => {
    setState((prev) => ({ ...prev, alerts: prev.alerts.filter((a) => a.id !== id) }));
    const token = tokenRef.current;
    if (modeRef.current === 'live' && token) {
      api.apiDeleteAlert(token, id).catch(() => refresh());
    }
  }, [refresh]);

  const toggleAlert = useCallback(
    (id: string) => {
      const target = stateRef.current.alerts.find((a) => a.id === id);
      const nextEnabled = target ? !target.enabled : true;
      setState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
      }));
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        api.apiPatchAlert(token, id, nextEnabled).catch(() => {
          setState((prev) => ({
            ...prev,
            alerts: prev.alerts.map((a) => (a.id === id ? { ...a, enabled: !a.enabled } : a)),
          }));
          notify('알림 기준을 바꾸지 못했어요');
        });
      }
    },
    [notify],
  );

  const addRegular = useCallback(
    (input: { name: string; role: WorkerRole; process: Process; note?: string; temp?: number }) => {
      const name = input.name.trim();
      if (!name) return;
      const now = Date.now();
      const item: RegularWorker = {
        id: uid('reg'),
        name,
        role: input.role,
        process: input.process,
        temp: input.temp ?? 36.5,
        note: (input.note ?? '').trim(),
        lastWorkedAt: now,
      };
      setRegulars((prev) => [item, ...prev.filter((r) => !(r.name === item.name && r.process === item.process))]);
      notify(`${name}님을 단골로 추가했어요`);
    },
    [notify],
  );

  const removeRegular = useCallback((id: string) => {
    setRegulars((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const addLedgerEntry = useCallback(
    (input: { site: string; amount: number; date: string; status: LedgerStatus }) => {
      const site = input.site.trim();
      if (!site) return;
      const entry: LedgerEntry = {
        id: uid('led'),
        site,
        amount: Math.max(0, Math.round(input.amount)),
        date: input.date || todayDateString(),
        status: input.status,
        createdAt: Date.now(),
      };
      setLedger((prev) => [entry, ...prev]);
      notify(input.status === '입금완료' ? '입금 내역을 추가했어요' : '미수금 내역을 추가했어요');
    },
    [notify],
  );

  const toggleLedgerStatus = useCallback((id: string) => {
    setLedger((prev) =>
      prev.map((e) => (e.id === id ? { ...e, status: e.status === '입금완료' ? '미수금' : '입금완료' } : e)),
    );
  }, []);

  const removeLedgerEntry = useCallback((id: string) => {
    setLedger((prev) => prev.filter((e) => e.id !== id));
  }, []);

  const blockUser = useCallback(
    async (input: { name: string; reason: string; userId?: string }) => {
      const name = input.name.trim();
      if (!name) return;
      const reason = (input.reason ?? '').trim() || '직접 차단';
      const targetId = (input.userId ?? '').trim();
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        if (!targetId) {
          // 이름만으로는 서버 회원을 특정할 수 없다 — 글·공고·채팅방의 ⋮ 메뉴에서 차단해야 한다
          notify('차단은 글 · 공고 · 채팅방의 ⋮ 메뉴에서 그 사람을 눌러 할 수 있어요');
          return;
        }
        try {
          await api.apiBlockUser(token, targetId);
        } catch (err) {
          // 이미 차단한 회원이면(409) 그대로 목록만 맞춘다
          if (!(err instanceof api.ApiClientError && err.status === 409)) {
            notify(err instanceof Error && err.message ? err.message : '차단하지 못했어요. 잠시 후 다시 시도해 주세요.');
            return;
          }
        }
        const item: BlockedUser = { id: targetId, userId: targetId, name, reason, blockedAt: Date.now() };
        setBlocked((prev) => [item, ...prev.filter((b) => b.id !== targetId)]);
        notify(`${name}님을 차단했어요 · 서로의 글 · 공고 · 채팅이 더 이상 보이지 않아요`);
        refresh().catch(() => {});
        return;
      }
      const item: BlockedUser = { id: uid('blk'), name, reason, blockedAt: Date.now() };
      setBlocked((prev) => [item, ...prev.filter((b) => b.name !== name)]);
      notify(`${name}님을 차단 목록에 넣었어요`);
    },
    [notify, refresh],
  );

  const unblockUser = useCallback(
    async (id: string) => {
      const target = blockedRef.current.find((b) => b.id === id) ?? blockedRef.current.find((b) => b.userId === id);
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const targetId = target?.userId ?? target?.id ?? id;
        try {
          await api.apiUnblockUser(token, targetId);
        } catch (err) {
          notify(err instanceof Error && err.message ? err.message : '차단을 해제하지 못했어요. 잠시 후 다시 시도해 주세요.');
          return;
        }
        setBlocked((prev) => prev.filter((b) => b.id !== id && b.userId !== targetId));
        notify(`${target?.name ?? '상대'}님 차단을 풀었어요`);
        refresh().catch(() => {});
        return;
      }
      setBlocked((prev) => prev.filter((b) => b.id !== id));
    },
    [notify, refresh],
  );

  const submitReport = useCallback(
    async (input: { reason: string; detail: string; targetType?: string; targetId?: string }): Promise<{ demo: boolean }> => {
      const token = tokenRef.current;
      if (modeRef.current === 'live' && token) {
        const res = await api.apiCreateReport(token, {
          reason: input.reason,
          detail: input.detail,
          targetType: input.targetType,
          targetId: input.targetId,
        });
        setMyReports((prev) => [res.report, ...prev]);
        return { demo: false };
      }
      // 체험 모드 — 서버와 같은 규칙(중복 · 하루 5건)을 앱에서도 먼저 확인한다
      const block = localReportBlockReason(myReports, input.targetType, input.targetId, Date.now());
      if (block) throw new Error(block);
      const item: MyReportItem = {
        id: uid('rep'),
        reason: input.reason,
        detail: input.detail,
        status: '접수',
        targetType: input.targetType ?? 'etc',
        targetId: input.targetId,
        createdAt: Date.now(),
      };
      setMyReports((prev) => [item, ...prev]);
      return { demo: true };
    },
    [myReports],
  );

  const loadMyReports = useCallback(async () => {
    const token = tokenRef.current;
    if (modeRef.current !== 'live' || !token) return;
    try {
      const res = await api.apiMyReports(token);
      setMyReports(res.reports ?? []);
    } catch {
      /* 내 신고 내역은 실패해도 조용히 넘긴다 */
    }
  }, []);

  const openRegularChat = useCallback(async (regularId: string): Promise<string | null> => {
    const regular = regularsRef.current.find((r) => r.id === regularId);
    if (!regular) return null;
    const existing = stateRef.current.rooms.find((r) => r.peerName === regular.name);
    if (existing) return existing.id;
    if (modeRef.current === 'live' && tokenRef.current) return null;
    const now = Date.now();
    const roomId = uid('room');
    const room: ChatRoom = {
      id: roomId,
      jobId: '',
      peerName: regular.name,
      peerInitial: regular.name.charAt(0) || '단',
      peerTemp: regular.temp,
      peerRole: 'applicant',
      jobTitle: `${regular.process} · ${regular.role} 단골 작업자`,
      payLabel: '지급 방식 · 협의',
      status: '채팅중',
      unread: 0,
      updatedAt: now,
      messages: [
        {
          id: uid('msg'),
          from: 'system',
          kind: 'system',
          text: `${regular.name}님은 단골 작업자예요. 다시 부를 작업을 이야기해 보세요.`,
          time: clockLabel(new Date(now)),
          createdAt: now,
        },
      ],
    };
    setState((prev) => ({ ...prev, rooms: [room, ...prev.rooms] }));
    return roomId;
  }, []);

  const resetDemo = useCallback(() => {
    if (modeRef.current === 'live') return;
    activeRoomRef.current = null;
    clearProfileLocal();
    setState(createInitialState());
    setRegulars(defaultRegulars());
    setLedger(defaultLedger());
    setBlocked(defaultBlocked());
    setMyReports([]);
    notify('체험 데이터를 처음 상태로 되돌렸어요');
  }, [notify]);

  const value = useMemo<AppContextValue>(
    () => ({
      state,
      mode,
      booting,
      themeSkin,
      themePref,
      setThemePref,
      realtime,
      toast,
      regulars,
      ledger,
      blocked,
      myReports,
      addRegular,
      removeRegular,
      addLedgerEntry,
      toggleLedgerStatus,
      removeLedgerEntry,
      blockUser,
      unblockUser,
      submitReport,
      loadMyReports,
      openRegularChat,
      notify,
      login,
      register,
      requestOtp,
      verifyOtp,
      recoverAccount,
      logout,
      deleteAccount,
      refresh,
      refreshRoom,
      setDong,
      setRadius,
      setDateFilter,
      setProcess,
      setRole,
      setUrgentOnly,
      setDongFilter,
      setSortMode,
      setQuery,
      toggleFavorite,
      toggleSeekerFavorite,
      contactSeeker,
      applyToJob,
      addJob,
      updateJob,
      deleteJob,
      addSeekerPost,
      removeSeekerPost,
      chatWithApplicant,
      passApplicant,
      confirmJob,
      cancelJob,
      completeJob,
      submitReview,
      sendMessage,
      retryMessage,
      discardMessage,
      chatVideoEnabled,
      setActiveRoom,
      markRoomRead,
      updateProfile,
      markAllNoticesRead,
      markNoticeRead,
      toggleCommunityLike,
      toggleCommunityFavorite,
      refreshCommunity,
      loadCommunityPost,
      addCommunityPost,
      deleteCommunityPost,
      updateCommunityPost,
      setCommunityClosed,
      loadCommunityComments,
      addCommunityComment,
      removeCommunityComment,
      fetchSeekerPost,
      addAlert,
      removeAlert,
      toggleAlert,
      resetDemo,
      startSocialLogin,
      socialPending,
      clearSocialPending,
    }),
    [
      state,
      mode,
      booting,
      themeSkin,
      themePref,
      setThemePref,
      realtime,
      toast,
      regulars,
      ledger,
      blocked,
      myReports,
      addRegular,
      removeRegular,
      addLedgerEntry,
      toggleLedgerStatus,
      removeLedgerEntry,
      blockUser,
      unblockUser,
      submitReport,
      loadMyReports,
      openRegularChat,
      notify,
      login,
      register,
      requestOtp,
      verifyOtp,
      recoverAccount,
      logout,
      deleteAccount,
      refresh,
      refreshRoom,
      setDong,
      setRadius,
      setDateFilter,
      setProcess,
      setRole,
      setUrgentOnly,
      setDongFilter,
      setSortMode,
      setQuery,
      toggleFavorite,
      toggleSeekerFavorite,
      contactSeeker,
      applyToJob,
      addJob,
      updateJob,
      deleteJob,
      addSeekerPost,
      removeSeekerPost,
      chatWithApplicant,
      passApplicant,
      confirmJob,
      cancelJob,
      completeJob,
      submitReview,
      sendMessage,
      retryMessage,
      discardMessage,
      chatVideoEnabled,
      setActiveRoom,
      markRoomRead,
      updateProfile,
      markAllNoticesRead,
      markNoticeRead,
      toggleCommunityLike,
      toggleCommunityFavorite,
      refreshCommunity,
      loadCommunityPost,
      addCommunityPost,
      deleteCommunityPost,
      updateCommunityPost,
      setCommunityClosed,
      loadCommunityComments,
      addCommunityComment,
      removeCommunityComment,
      fetchSeekerPost,
      addAlert,
      removeAlert,
      toggleAlert,
      resetDemo,
      deleteAccount,
      recoverAccount,
      startSocialLogin,
      socialPending,
      clearSocialPending,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        {children}
        <ToastHost />
      </View>
    </AppContext.Provider>
  );
}

/** 상대 자동 답장 추가 */
function appendAutoReply(
  prev: AppState,
  roomId: string,
  poolKey: keyof typeof AUTO_REPLIES | undefined,
  activeRoom: string | null,
  replyText?: string,
): AppState {
  const room = prev.rooms.find((r) => r.id === roomId);
  if (!room) return prev;
  const key: keyof typeof AUTO_REPLIES =
    poolKey ?? (room.status === '작업확정' ? 'confirmed' : room.status === '작업완료' ? 'completed' : 'open');
  const pool = AUTO_REPLIES[key];
  const text = replyText ?? pool[room.messages.length % pool.length];
  const now = Date.now();
  const msg: ChatMessage = {
    id: uid('msg'),
    from: 'them',
    kind: 'text',
    text,
    time: clockLabel(new Date(now)),
    createdAt: now,
  };
  const nextStatus: RoomStatus = room.status === '지원완료' ? '채팅중' : room.status;
  const isActive = activeRoom === roomId;
  return {
    ...prev,
    rooms: prev.rooms.map((r) =>
      r.id === roomId
        ? {
            ...r,
            status: nextStatus,
            messages: [...r.messages, msg],
            updatedAt: now,
            unread: isActive ? 0 : r.unread + 1,
          }
        : r,
    ),
    applicants: room.applicantId
      ? prev.applicants.map((a) =>
          a.id === room.applicantId && a.status === '지원완료'
            ? { ...a, status: '채팅중' as ApplicantStatus }
            : a,
        )
      : prev.applicants,
    myApplications: room.myApplicationId
      ? prev.myApplications.map((a) =>
          a.id === room.myApplicationId && a.status === '지원완료'
            ? { ...a, status: '채팅중' as MyApplicationStatus }
            : a,
        )
      : prev.myApplications,
  };
}

/* ───────────────────────── Toast ───────────────────────── */

function ToastHost() {
  const { toast } = useApp();
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (toast) {
      anim.setValue(0);
      Animated.timing(anim, { toValue: 1, duration: 180, useNativeDriver: Platform.OS !== 'web' }).start();
    }
  }, [toast, anim]);

  if (!toast) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.toastWrap,
        {
          top: insets.top + 10,
          opacity: anim,
          transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }],
        },
      ]}>
      <View style={styles.toast}>
        <View style={styles.toastDot} />
        <Text style={styles.toastText} numberOfLines={2}>
          {toast.text}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  toastWrap: {
    position: 'absolute',
    left: sp.lg,
    right: sp.lg,
    alignItems: 'center',
    zIndex: 1000,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: sp.sm,
    maxWidth: '100%',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardAccent,
    ...shadow,
  },
  toastDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.lime,
  },
  toastText: {
    ...type.chip,
    color: colors.ink,
    flexShrink: 1,
    fontWeight: '700',
  },
}));
