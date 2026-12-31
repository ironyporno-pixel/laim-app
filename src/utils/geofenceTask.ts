/**
 * 32번 「현장 출퇴근 지오펜스」 — 백그라운드 태스크 · 권한 · 등록 어댑터
 *
 *  · expo-task-manager 로 백그라운드 지오펜스 태스크(laim-geofence-v1)를 정의하고,
 *    expo-location startGeofencingAsync 로 켜 둔 현장(최대 15곳)의 반경을 등록한다.
 *  · 태스크가 진입(1)/이탈(2) 이벤트를 받으면 순수 도메인(geofence.ts)으로 쿨다운·기록을 반영하고
 *    expo-notifications 로컬 알림을 띄운다:
 *      진입  "📍 {현장명} 도착했어요 — 출근 체크할까요?"
 *      이탈  "🏁 {현장명}에서 나왔어요 — 오늘 일보 남길까요?"
 *  · 기록은 AsyncStorage `laim:geofence:v1` 에만 저장한다(완전 로컬 · 서버 동기화 없음).
 *  · ★ expo-task-manager(expo-location 의 선택 peer)는 네이티브 빌드 31부터 들어간다.
 *    빌드 30 이하 · 웹 · 시뮬레이터에서도 앱이 죽지 않도록 expo-task-manager 는 require 를 try/catch 로 감싼
 *    지연 로더로만 불러온다(정적 import 금지 — import 만 해도 네이티브 모듈이 없으면 throw 한다).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { TaskManagerTaskBody } from 'expo-task-manager';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import {
  EMPTY_GEOFENCE_STATE,
  GEOFENCE_STORE_KEY,
  applyGeofenceTrigger,
  geofenceNotification,
  isValidLatLng,
  parseGeofenceState,
  selectGeofencesToRegister,
  serializeGeofenceState,
  toGeofenceRegions,
  type CheckinRecord,
  type GeoPoint,
  type GeofenceState,
  type GeofenceTriggerKind,
  type GeofenceTriggerReason,
} from '@/domain/geofence';

export const GEOFENCE_TASK_NAME = 'laim-geofence-v1';
/** expo-location LocationGeofencingEventType — Enter = 1, Exit = 2 */
const GEOFENCE_EVENT_ENTER = 1;
const GEOFENCE_EVENT_EXIT = 2;

type TaskManagerModule = typeof import('expo-task-manager');
type LocationModule = typeof import('expo-location');

type GeofenceTaskData = {
  eventType?: number;
  region?: { identifier?: string; latitude?: number; longitude?: number; radius?: number };
};

/* ───────────────────────── 네이티브 모듈 지연 로더 ───────────────────────── */

let taskManagerCache: TaskManagerModule | null | undefined;
let locationCache: LocationModule | null | undefined;

function loadTaskManager(): TaskManagerModule | null {
  if (Platform.OS === 'web') return null;
  if (taskManagerCache !== undefined) return taskManagerCache;
  try {
    taskManagerCache = require('expo-task-manager') as TaskManagerModule;
  } catch {
    taskManagerCache = null;
  }
  return taskManagerCache ?? null;
}

function loadLocation(): LocationModule | null {
  if (Platform.OS === 'web') return null;
  if (locationCache !== undefined) return locationCache;
  try {
    locationCache = require('expo-location') as LocationModule;
  } catch {
    locationCache = null;
  }
  return locationCache ?? null;
}

/* ───────────────────────── 지원 여부 ───────────────────────── */

export type GeofenceSupport = {
  /** 이 기기·빌드에서 백그라운드 지오펜스를 켤 수 있는지 */
  supported: boolean;
  /** 시뮬레이터 여부 (지원은 하지만 실제 발동은 안 됨) */
  simulator: boolean;
  /** 지원하지 않을 때 안내 문구 */
  reason: string | null;
};

export function getGeofenceSupport(): GeofenceSupport {
  if (Platform.OS === 'web') {
    return {
      supported: false,
      simulator: false,
      reason:
        '웹 미리보기에서는 백그라운드 출퇴근 알림을 켤 수 없어요. 아이폰 앱(빌드 31 이상)에서 동작해요. 아래 모의 테스트로 화면과 기록 흐름은 확인할 수 있어요.',
    };
  }
  const tm = loadTaskManager();
  const loc = loadLocation();
  if (!tm || !loc || typeof loc.startGeofencingAsync !== 'function') {
    return {
      supported: false,
      simulator: false,
      reason:
        '이 앱 빌드에는 백그라운드 위치(지오펜스) 기능이 아직 없어요. 다음 업데이트(빌드 31)에서 켤 수 있어요. 아래 모의 테스트로 기록 흐름은 확인할 수 있어요.',
    };
  }
  const simulator = Device.isDevice === false;
  return {
    supported: true,
    simulator,
    reason: simulator ? '시뮬레이터에서는 실제 지오펜스 알림이 발동하지 않아요. 아이폰 실기기에서 동작해요.' : null,
  };
}

/* ───────────────────────── 저장소 ───────────────────────── */

export async function loadGeofenceState(): Promise<GeofenceState> {
  try {
    const raw = await AsyncStorage.getItem(GEOFENCE_STORE_KEY);
    return parseGeofenceState(raw);
  } catch {
    return { ...EMPTY_GEOFENCE_STATE, sites: [], lastTriggers: {}, records: [] };
  }
}

export async function saveGeofenceState(state: GeofenceState): Promise<boolean> {
  try {
    await AsyncStorage.setItem(GEOFENCE_STORE_KEY, serializeGeofenceState(state));
    return true;
  } catch {
    return false;
  }
}

/* ───────────────────────── 알림 ───────────────────────── */

let notificationHandlerSet = false;

/** 앱이 앞에 떠 있을 때도 배너가 보이게 하는 포그라운드 핸들러 (push.ts 와 같은 설정) */
function ensureGeofenceNotificationHandler(): void {
  if (notificationHandlerSet || Platform.OS === 'web') return;
  notificationHandlerSet = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // 알림 모듈을 쓸 수 없는 환경
  }
}

/** 지오펜스 로컬 알림을 지금 바로 띄운다. 웹·권한 없음이면 false (문구는 호출한 쪽이 미리보기로 보여 준다) */
export async function presentGeofenceNotification(
  kind: GeofenceTriggerKind,
  siteTitle: string,
  meta?: { siteId?: string },
): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    ensureGeofenceNotificationHandler();
    let perm = await Notifications.getPermissionsAsync();
    let granted = !!perm.granted || perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!granted) {
      perm = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: true, allowSound: true },
      });
      granted = !!perm.granted || perm.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    }
    if (!granted) return false;
    const text = geofenceNotification(kind, siteTitle);
    await Notifications.scheduleNotificationAsync({
      content: {
        title: text.title,
        body: text.body,
        sound: 'default',
        data: { type: 'geofence', tool: 'geofence', kind, siteId: meta?.siteId ?? '' },
      },
      trigger: null,
    });
    return true;
  } catch {
    return false;
  }
}

/* ───────────────────────── 백그라운드 태스크 ───────────────────────── */

let taskDefined = false;

async function geofenceTaskExecutor(body: TaskManagerTaskBody<GeofenceTaskData>): Promise<void> {
  if (!body || body.error) return;
  const eventType = body.data?.eventType;
  const siteId = body.data?.region?.identifier;
  if (!siteId || typeof siteId !== 'string') return;
  const kind: GeofenceTriggerKind | null =
    eventType === GEOFENCE_EVENT_ENTER ? 'enter' : eventType === GEOFENCE_EVENT_EXIT ? 'exit' : null;
  if (!kind) return;
  await runGeofenceEvent(siteId, kind, Date.now());
}

/**
 * 백그라운드 지오펜스 태스크를 정의한다.
 *  · TaskManager.defineTask 는 반드시 JS 번들 전역(모듈 로드 시점)에서 불러야 한다 — 앱이 백그라운드에서 깨어날 때
 *    컴포넌트는 마운트되지 않기 때문. 그래서 앱 진입점(_layout.tsx) 최상단에서 한 번 호출한다.
 *  · 웹 · 구형 빌드(네이티브 모듈 없음)에서는 아무 일 없이 false.
 */
export function ensureGeofenceTaskDefined(): boolean {
  if (Platform.OS === 'web') return false;
  if (taskDefined) return true;
  const tm = loadTaskManager();
  if (!tm) return false;
  try {
    if (!tm.isTaskDefined(GEOFENCE_TASK_NAME)) {
      tm.defineTask<GeofenceTaskData>(GEOFENCE_TASK_NAME, geofenceTaskExecutor);
    }
    taskDefined = true;
    return true;
  } catch {
    return false;
  }
}

/* ───────────────────────── 진입 · 이탈 처리 (태스크·모의 테스트 공용) ───────────────────────── */

export type GeofenceEventOutcome = {
  fired: boolean;
  reason: GeofenceTriggerReason;
  state: GeofenceState;
  record: CheckinRecord | null;
  /** 띄운(또는 띄울) 알림 문구 — 웹에서는 화면 미리보기용 */
  notification: { title: string; body: string } | null;
  /** 실제 로컬 알림이 예약됐는지 (웹·알림 권한 없음이면 false) */
  notified: boolean;
};

/**
 * 진입/이탈 이벤트 한 건을 반영한다 — 쿨다운·기록 저장 → 로컬 알림.
 *  opts.force = true 면 모의 테스트용으로 전체 OFF·현장 OFF·쿨다운을 건너뛴다.
 */
export async function runGeofenceEvent(
  siteId: string,
  kind: GeofenceTriggerKind,
  now: number = Date.now(),
  opts: { force?: boolean; notify?: boolean } = {},
): Promise<GeofenceEventOutcome> {
  const state = await loadGeofenceState();
  const res = applyGeofenceTrigger(state, siteId, kind, now, { force: opts.force });
  if (!res.fired || !res.record) {
    return { fired: false, reason: res.reason, state, record: null, notification: null, notified: false };
  }
  await saveGeofenceState(res.state);
  const notification = geofenceNotification(kind, res.record.siteTitle);
  const notified = opts.notify === false ? false : await presentGeofenceNotification(kind, res.record.siteTitle, { siteId });
  return { fired: true, reason: 'ok', state: res.state, record: res.record, notification, notified };
}

/* ───────────────────────── 권한 ───────────────────────── */

export type GeofencePermissionLevel = 'unavailable' | 'none' | 'when_in_use' | 'always';

export async function getGeofencePermissionLevel(): Promise<GeofencePermissionLevel> {
  if (Platform.OS === 'web') return 'unavailable';
  const loc = loadLocation();
  if (!loc) return 'unavailable';
  try {
    const fg = await loc.getForegroundPermissionsAsync();
    if (!fg.granted) return 'none';
    const bg = await loc.getBackgroundPermissionsAsync();
    return bg.granted ? 'always' : 'when_in_use';
  } catch {
    return 'unavailable';
  }
}

/** 1단계 — 앱을 쓰는 동안 위치 권한 */
export async function requestGeofenceForegroundPermission(): Promise<GeofencePermissionLevel> {
  if (Platform.OS === 'web') return 'unavailable';
  const loc = loadLocation();
  if (!loc) return 'unavailable';
  try {
    const fg = await loc.requestForegroundPermissionsAsync();
    if (!fg.granted) return 'none';
    const bg = await loc.getBackgroundPermissionsAsync();
    return bg.granted ? 'always' : 'when_in_use';
  } catch {
    return 'unavailable';
  }
}

/** 2단계 — 백그라운드(항상 허용) 위치 권한. 앱 사용 중 권한을 먼저 허용해야 뜬다 */
export async function requestGeofenceBackgroundPermission(): Promise<GeofencePermissionLevel> {
  if (Platform.OS === 'web') return 'unavailable';
  const loc = loadLocation();
  if (!loc) return 'unavailable';
  try {
    const fg = await loc.getForegroundPermissionsAsync();
    if (!fg.granted) return 'none';
    const bg = await loc.requestBackgroundPermissionsAsync();
    return bg.granted ? 'always' : 'when_in_use';
  } catch {
    return 'unavailable';
  }
}

/** 현재 위치 한 점 — 웹은 브라우저 위치 API, 네이티브는 expo-location. 실패하면 null */
export async function getCurrentPoint(timeoutMs: number = 10000): Promise<GeoPoint | null> {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
    return new Promise<GeoPoint | null>((resolve) => {
      const timer = setTimeout(() => resolve(null), timeoutMs);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          clearTimeout(timer);
          const { latitude, longitude } = pos.coords;
          resolve(isValidLatLng(latitude, longitude) ? { latitude, longitude } : null);
        },
        () => {
          clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 0 },
      );
    });
  }
  const loc = loadLocation();
  if (!loc) return null;
  try {
    const perm = await loc.getForegroundPermissionsAsync();
    if (!perm.granted) {
      const asked = await loc.requestForegroundPermissionsAsync();
      if (!asked.granted) return null;
    }
    const pos = await Promise.race([
      loc.getCurrentPositionAsync({ accuracy: loc.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (!pos) return null;
    const { latitude, longitude } = pos.coords;
    return isValidLatLng(latitude, longitude) ? { latitude, longitude } : null;
  } catch {
    return null;
  }
}

/* ───────────────────────── 등록 (startGeofencingAsync) ───────────────────────── */

export type GeofenceSyncResult = {
  ok: boolean;
  /** 지금 등록돼 감시 중인 현장 id (최대 15곳) */
  active: string[];
  /** 실패 이유: 'unsupported' | 'permission' | 'task_unavailable' | 오류 메시지 */
  reason: string | null;
};

/**
 * 현재 상태를 기기에 등록한다.
 *  · 전체 OFF 이거나 켜진 현장이 없으면 감시를 멈춘다.
 *  · '항상 허용' 위치 권한이 없으면 등록하지 않고 permission 을 돌려준다(권한 안내용).
 *  · 켜진 현장이 15곳을 넘으면 selectGeofencesToRegister 로 최대 15곳만 등록한다.
 */
export async function syncGeofenceRegistration(state: GeofenceState, origin?: GeoPoint | null): Promise<GeofenceSyncResult> {
  if (Platform.OS === 'web') return { ok: false, active: [], reason: 'unsupported' };
  const loc = loadLocation();
  if (!loc || !ensureGeofenceTaskDefined()) return { ok: false, active: [], reason: 'unsupported' };

  const stop = async () => {
    try {
      const started = await loc.hasStartedGeofencingAsync(GEOFENCE_TASK_NAME);
      if (started) await loc.stopGeofencingAsync(GEOFENCE_TASK_NAME);
    } catch {
      // 멈추지 못해도 다음 시작이 지역 목록을 덮어쓴다
    }
  };

  if (!state.enabled) {
    await stop();
    return { ok: true, active: [], reason: null };
  }
  const selected = selectGeofencesToRegister(state.sites, { origin });
  const regions = toGeofenceRegions(selected);
  if (regions.length === 0) {
    await stop();
    return { ok: true, active: [], reason: null };
  }

  const level = await getGeofencePermissionLevel();
  if (level !== 'always') {
    await stop();
    return { ok: false, active: [], reason: 'permission' };
  }

  try {
    await loc.startGeofencingAsync(GEOFENCE_TASK_NAME, regions);
    return { ok: true, active: regions.map((r) => r.identifier), reason: null };
  } catch (err) {
    return { ok: false, active: [], reason: err instanceof Error ? err.message : 'registration_failed' };
  }
}

/** 앱을 다시 켰을 때, 켜 둔 상태면 조용히 다시 등록한다 (권한 요청은 하지 않는다) */
export async function restoreGeofenceRegistration(): Promise<GeofenceSyncResult | null> {
  if (Platform.OS === 'web') return null;
  const support = getGeofenceSupport();
  if (!support.supported) return null;
  const state = await loadGeofenceState();
  if (!state.enabled) return null;
  const level = await getGeofencePermissionLevel();
  if (level !== 'always') return null;
  return syncGeofenceRegistration(state);
}
