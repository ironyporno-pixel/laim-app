/**
 * 3D 스캔 기기 판단 — 이 휴대폰이 「3D 실측 스캔(방 스캔 · LiDAR)」을 할 수 있는지 판단한다.
 *
 *  · LiDAR 가 있는 기기는 아이폰 프로뿐이다 (ARKit supportsSceneReconstruction(.mesh)).
 *  · 판단은 네이티브 LaimWalk 모듈의 getCameraCapabilities().lidarMeshSupported 값을 그대로 받는다
 *    — JS·OTA 만으로 판단할 수 있고, Swift 추가는 없다.
 *  · 이 파일은 플랫폼 문자열과 LiDAR 값만 받는 순수 함수다 (React·네이티브에 기대지 않는다).
 *  · LiDAR 가 없거나 · 아이폰이 아니거나 · 판단에 실패하면 모두 「로드뷰 안내」 화면으로 안전하게 보낸다.
 */

export type ScanDeviceInput = {
  /** Platform.OS — 'ios' | 'android' | 'web' … */
  platform?: string | null;
  /** 이 앱 바이너리에 LaimWalk 네이티브 모듈이 들어 있는지 (없으면 판단할 수 없다) */
  nativeAvailable?: boolean | null;
  /** getWalkCameraCapabilities().lidarMeshSupported — true/false, 읽지 못했으면 null·undefined */
  lidarMeshSupported?: boolean | null;
};

export type ScanDeviceMode = 'scan3d' | 'roadview';

export type ScanDeviceReason =
  /** LiDAR 있음(아이폰 프로) → 3D 실측 스캔 화면 */
  | 'lidar'
  /** 아이폰이지만 LiDAR 없음 → 로드뷰 안내 화면 */
  | 'no_lidar'
  /** 아이폰이 아님(안드로이드·웹) → LiDAR 없음과 같은 값(false) · 로드뷰 안내 화면 */
  | 'not_ios'
  /** 판단 실패(네이티브 값 없음·읽기 실패) → 안전 폴백 · 로드뷰 안내 화면 */
  | 'unknown';

export type ScanDevice = {
  /** 'scan3d' = LiDAR 3D 실측 스캔 화면 · 'roadview' = 걷기 스캔 360° 로드뷰 안내 화면 */
  mode: ScanDeviceMode;
  reason: ScanDeviceReason;
  /** 이 휴대폰에 LiDAR 가 있는지 — true · false · 알 수 없으면 null */
  lidar: boolean | null;
};

/** 기기 판단 — LiDAR 있음만 3D 스캔 화면, 나머지(없음·판단 실패·비아이폰)는 모두 로드뷰 안내 화면 */
export function detectScanDevice(input: ScanDeviceInput | null | undefined): ScanDevice {
  const platform = typeof input?.platform === 'string' ? input.platform : '';
  if (platform !== 'ios') {
    // 안드로이드·웹 → LiDAR 없음과 같은 값(false)
    return { mode: 'roadview', reason: 'not_ios', lidar: false };
  }
  if (input?.nativeAvailable === false) {
    // 앱 바이너리에 LaimWalk 모듈이 없으면 값을 물어볼 수 없다 → 안전하게 로드뷰 안내
    return { mode: 'roadview', reason: 'unknown', lidar: null };
  }
  const lidar = input?.lidarMeshSupported;
  if (lidar === true) return { mode: 'scan3d', reason: 'lidar', lidar: true };
  if (lidar === false) return { mode: 'roadview', reason: 'no_lidar', lidar: false };
  // null · undefined · 그 밖의 값 = 판단 실패 → 안전 폴백: 로드뷰 안내
  return { mode: 'roadview', reason: 'unknown', lidar: null };
}

/** 이 기기에서 3D 실측 스캔 화면을 보여 줄지 (mode === 'scan3d' 와 같다) */
export function supportsLidarScan(input: ScanDeviceInput | null | undefined): boolean {
  return detectScanDevice(input).mode === 'scan3d';
}

/**
 * 미지원(로드뷰 안내) 화면 문구.
 *  · 대표님 취향: 짧고 쉬운 한국어 · 큰 글씨 · 개발 용어 금지
 *  · 「LiDAR」는 어느 휴대폰에서 3D 스캔이 되는지 알려 주는 한 줄에만 쓴다.
 */
export const SCAN_ROADVIEW_COPY = {
  eyebrow: '3D 스캔',
  title: '이 휴대폰은 3D 실측 스캔은 안 돼요',
  lead: '대신 걸으며 찍는 360° 로드뷰로 현장을 담아 보세요.',
  cta: '걷기 스캔으로 로드뷰 만들기',
  ctaRecent: '최근 걷기 스캔으로 로드뷰 만들기',
  ctaTours: '360° 로드뷰 투어 열기',
  walkAgain: '걷기 스캔 다시 하기',
  lidarNote: 'LiDAR 있는 아이폰 프로에서 3D 스캔이 돼요.',
  stepsTitle: '이렇게 만들어요',
  steps: [
    '현장을 걸으며 걷기 스캔을 해요.',
    '360° 로드뷰와 이동 화살표가 저절로 만들어져요.',
    '링크 하나로 보내면 받는 사람은 앱 없이 열어요.',
  ],
  tourLink: '360° 로드뷰 투어 열기',
  recentPrefix: '최근 걷기 스캔',
} as const;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * 미지원 화면의 「최근 걷기 스캔」 알약 문구 — 오늘이면 「최근 걷기 스캔 · 오늘 15:04 · 48장」,
 * 다른 날이면 「최근 걷기 스캔 · 12/29 15:04 · 48장」. 잘못된 시각이면 null.
 */
export function formatRecentWalkTag(savedAt: number, frames: number, now: number = Date.now()): string | null {
  if (!Number.isFinite(savedAt) || savedAt <= 0) return null;
  const d = new Date(savedAt);
  const n = new Date(now);
  if (Number.isNaN(d.getTime())) return null;
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const sameDay =
    d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  const when = sameDay ? `오늘 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
  const count = Number.isFinite(frames) && frames > 0 ? ` · ${Math.round(frames)}장` : '';
  return `${SCAN_ROADVIEW_COPY.recentPrefix} · ${when}${count}`;
}
