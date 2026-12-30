/**
 * 채광 · 방위 · 높이 — 순수 계산 모듈 (React Native · 외부 API 없음 · 오프라인)
 *
 *  · 방위: 각도 정리(0~360 경계) · 최단 각도 차 · 저주파 스무딩 · 8/16 방위 이름 · 자기센서 x·y → 방위
 *  · 태양 위치: NOAA(스펜서 간략식)로 적위·균시차 → 태양 방위각(진북 기준 시계 방향)·고도각
 *  · 일출·남중·일몰·남중 고도·낮 길이 (지평선 굴절 보정 90.833°)
 *  · 창 방향 기준 햇빛 판정(직접 · 비스듬 · 그늘 · 해 없음) + 오늘 햇빛 드는 시간대 · 태양 궤적 점
 *  · 계절 비교(지금 · 하지 · 춘·추분 · 동지) 기준 날짜
 *  · 기압계 상대 높이 Δh = 44330 × (1 − (P/P0)^(1/5.255)), 3.0m ≈ 1층 참고치
 *
 * 이 파일은 node 테스트(tests/sunPosition.test.mjs)로 수치를 검증한다.
 */

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/* ───────────────────────── 각도 · 방위 ───────────────────────── */

/** 어떤 각도든 0 이상 360 미만으로 정리한다 (숫자가 아니면 0) */
export function normalizeDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

/** from → to 로 가는 가장 짧은 부호 있는 각도 차이 (−180 ~ +180]. 350→10 은 +20, 10→350 은 −20 */
export function angleDeltaDeg(from: number, to: number): number {
  const d = normalizeDeg(to - from);
  return d > 180 ? d - 360 : d;
}

/** 두 각도의 차이 크기 (0 ~ 180) */
export function angularDifferenceDeg(a: number, b: number): number {
  return Math.abs(angleDeltaDeg(a, b));
}

/**
 * 나침반 바늘 저주파 스무딩 — 0°/360° 경계를 넘어도 짧은 쪽으로 이어 간다.
 *  prev 가 없으면 next 를 그대로 쓴다. alpha 가 작을수록 더 둔하게 따라간다.
 */
export function smoothAngleDeg(prev: number | null | undefined, next: number, alpha = 0.18): number {
  const target = normalizeDeg(next);
  if (prev === null || prev === undefined || !Number.isFinite(prev)) return target;
  const a = clamp(alpha, 0.01, 1);
  return normalizeDeg(prev + angleDeltaDeg(prev, target) * a);
}

/** 8방위 이름 — 0° 북 · 90° 동 · 180° 남 · 270° 서 (시계 방향) */
export const COMPASS_8 = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'] as const;
/** 16방위 이름 */
export const COMPASS_16 = [
  '북',
  '북북동',
  '북동',
  '동북동',
  '동',
  '동남동',
  '남동',
  '남남동',
  '남',
  '남남서',
  '남서',
  '서남서',
  '서',
  '서북서',
  '북서',
  '북북서',
] as const;

/** 각도 → 방위 칸 번호 (가장 가까운 방향으로 반올림) */
export function compassIndex(deg: number, points: 8 | 16 = 8): number {
  const step = 360 / points;
  return Math.round(normalizeDeg(deg) / step) % points;
}

export function compassPoint8(deg: number): string {
  return COMPASS_8[compassIndex(deg, 8)];
}

export function compassPoint16(deg: number): string {
  return COMPASS_16[compassIndex(deg, 16)];
}

/** 창 방향 이름 — '남향' · '남동향' · '동향' … (8방위 + 향) */
export function facingLabel(deg: number): string {
  return `${compassPoint8(deg)}향`;
}

/**
 * 자기센서 x·y(μT) → 방위(도). 폰을 평평하게 들었을 때 기준(기울기 보정 없음).
 *  폰 윗면이 북쪽을 보면 y 가 양수, 화면 오른쪽이 동쪽 → x = −Bh·sinθ, y = Bh·cosθ
 */
export function magneticHeadingFromXY(x: number, y: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return 0;
  return normalizeDeg(Math.atan2(-x, y) * RAD);
}

/* ───────────────────────── 태양 위치 (NOAA 간략식) ───────────────────────── */

export type LatLon = { lat: number; lon: number };

/** 위치를 못 받았을 때 쓰는 서울 기본값 */
export const SEOUL_COORDS: LatLon = { lat: 37.5665, lon: 126.978 };
export const SEOUL_TZ_HOURS = 9;

export type LocalDateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 1월 1일 = 1 */
  dayOfYear: number;
  /** 자정부터 지난 분 (소수 포함) */
  minutesOfDay: number;
};

/** UTC 시각(date)을 지정한 시간대(tzOffsetHours, 한국 9)의 달력 값으로 읽는다 */
export function localParts(date: Date, tzOffsetHours: number): LocalDateParts {
  const local = new Date(date.getTime() + tzOffsetHours * 3600000);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth() + 1;
  const day = local.getUTCDate();
  const hour = local.getUTCHours();
  const minute = local.getUTCMinutes();
  const second = local.getUTCSeconds();
  const dayOfYear = Math.floor((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000) + 1;
  return { year, month, day, hour, minute, second, dayOfYear, minutesOfDay: hour * 60 + minute + second / 60 };
}

/** 스펜서 간략식 — 분위 연각 γ 로 균시차(분)와 적위(rad)를 구한다 */
function solarTerms(dayOfYear: number, hoursLocal: number): { eqTimeMin: number; declRad: number } {
  const g = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (hoursLocal - 12) / 24);
  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(g) -
      0.032077 * Math.sin(g) -
      0.014615 * Math.cos(2 * g) -
      0.040849 * Math.sin(2 * g));
  const declRad =
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g);
  return { eqTimeMin, declRad };
}

export type SolarPosition = {
  /** 태양 방위각 — 진북 0°, 시계 방향 0~360 (동 90°, 남 180°, 서 270°) */
  azimuthDeg: number;
  /** 태양 고도각 — 지평선 0°, 천정 90° (음수면 지평선 아래) */
  elevationDeg: number;
  /** 태양 적위(도) */
  declinationDeg: number;
  /** 시간각(도) — 오전 음수, 남중 0, 오후 양수 */
  hourAngleDeg: number;
  /** 지평선 위 여부 */
  isDay: boolean;
};

/**
 * 지정한 시각·위치의 태양 방위각과 고도각.
 *  latDeg 북위 +, lonDeg 동경 + (서울 126.978), tzOffsetHours 한국 9.
 */
export function solarPosition(
  date: Date,
  latDeg: number,
  lonDeg: number,
  tzOffsetHours: number = SEOUL_TZ_HOURS,
): SolarPosition {
  const p = localParts(date, tzOffsetHours);
  const hours = p.hour + p.minute / 60 + p.second / 3600;
  const { eqTimeMin, declRad } = solarTerms(p.dayOfYear, hours);
  // 진태양시(분) = 표준시(분) + 균시차 + 경도 보정(동경 +)
  const trueSolarMin = hours * 60 + eqTimeMin + 4 * lonDeg - 60 * tzOffsetHours;
  // 시간각 — 오전 음수, 남중 0, 오후 양수 (−180 ~ +180)
  const hourAngleDeg = angleDeltaDeg(0, trueSolarMin / 4 - 180);
  const lat = latDeg * DEG;
  const ha = hourAngleDeg * DEG;
  const sinEl = Math.sin(lat) * Math.sin(declRad) + Math.cos(lat) * Math.cos(declRad) * Math.cos(ha);
  const elevationDeg = Math.asin(clamp(sinEl, -1, 1)) * RAD;
  // 방위각 = atan2(sin H, cos H·sin φ − tan δ·cos φ) + 180°
  const azRad = Math.atan2(
    Math.sin(ha),
    Math.cos(ha) * Math.sin(lat) - Math.tan(declRad) * Math.cos(lat),
  );
  const azimuthDeg = normalizeDeg(azRad * RAD + 180);
  return {
    azimuthDeg,
    elevationDeg,
    declinationDeg: declRad * RAD,
    hourAngleDeg,
    isDay: elevationDeg >= 0,
  };
}

/** 지평선 굴절 보정을 넣은 일출·일몰 태양 천정거리(90° + 0.833°) */
const SUNRISE_ZENITH_DEG = 90.833;

export type SunDayTimes = {
  /** 일출 — 자정부터 지난 분 (로컬). 백야·극야면 null */
  sunriseMin: number | null;
  /** 남중(태양 정오) — 자정부터 지난 분 */
  solarNoonMin: number;
  /** 일몰 — 자정부터 지난 분. 백야·극야면 null */
  sunsetMin: number | null;
  /** 낮 길이(분) */
  dayLengthMin: number;
  /** 남중 고도(도) = 90 − |위도 − 적위| */
  noonElevationDeg: number;
  /** 해가 하루 종일 지지 않음(백야) */
  polarDay: boolean;
  /** 해가 하루 종일 뜨지 않음(극야) */
  polarNight: boolean;
};

/** 지정한 날짜(로컬 달력)의 일출·남중·일몰·남중 고도 */
export function sunTimes(
  date: Date,
  latDeg: number,
  lonDeg: number,
  tzOffsetHours: number = SEOUL_TZ_HOURS,
): SunDayTimes {
  const p = localParts(date, tzOffsetHours);
  const { eqTimeMin, declRad } = solarTerms(p.dayOfYear, 12);
  // 남중(분) = 12:00 − 4·경도(동경 +) − 균시차 + 시간대
  const solarNoonMin = 720 - 4 * lonDeg - eqTimeMin + 60 * tzOffsetHours;
  const lat = latDeg * DEG;
  const noonElevationDeg = 90 - Math.abs(latDeg - declRad * RAD);
  const cosHa0 =
    Math.cos(SUNRISE_ZENITH_DEG * DEG) / (Math.cos(lat) * Math.cos(declRad)) -
    Math.tan(lat) * Math.tan(declRad);
  if (cosHa0 > 1) {
    return {
      sunriseMin: null,
      solarNoonMin,
      sunsetMin: null,
      dayLengthMin: 0,
      noonElevationDeg,
      polarDay: false,
      polarNight: true,
    };
  }
  if (cosHa0 < -1) {
    return {
      sunriseMin: null,
      solarNoonMin,
      sunsetMin: null,
      dayLengthMin: 1440,
      noonElevationDeg,
      polarDay: true,
      polarNight: false,
    };
  }
  const ha0Deg = Math.acos(cosHa0) * RAD;
  return {
    sunriseMin: solarNoonMin - 4 * ha0Deg,
    solarNoonMin,
    sunsetMin: solarNoonMin + 4 * ha0Deg,
    dayLengthMin: 8 * ha0Deg,
    noonElevationDeg,
    polarDay: false,
    polarNight: false,
  };
}

/* ───────────────────────── 계절 비교 ───────────────────────── */

export type SeasonId = 'now' | 'summer' | 'equinox' | 'winter';

export const SEASON_OPTIONS: readonly { id: SeasonId; label: string; dateLabel: string }[] = [
  { id: 'now', label: '지금', dateLabel: '오늘' },
  { id: 'summer', label: '하지', dateLabel: '6월 21일' },
  { id: 'equinox', label: '춘·추분', dateLabel: '3월 20일' },
  { id: 'winter', label: '동지', dateLabel: '12월 21일' },
];

function localNoonDate(year: number, month: number, day: number, tzOffsetHours: number): Date {
  return new Date(Date.UTC(year, month - 1, day, 12 - tzOffsetHours, 0, 0));
}

/** 계절 칩의 기준 날짜 — 그 해의 하지(6/21)·춘분(3/20)·동지(12/21) 또는 오늘, 로컬 정오 */
export function seasonReferenceDate(
  now: Date,
  season: SeasonId,
  tzOffsetHours: number = SEOUL_TZ_HOURS,
): Date {
  const p = localParts(now, tzOffsetHours);
  if (season === 'summer') return localNoonDate(p.year, 6, 21, tzOffsetHours);
  if (season === 'equinox') return localNoonDate(p.year, 3, 20, tzOffsetHours);
  if (season === 'winter') return localNoonDate(p.year, 12, 21, tzOffsetHours);
  return localNoonDate(p.year, p.month, p.day, tzOffsetHours);
}

/** 기준 날짜(로컬 연·월·일)에 지금 로컬 시각(시·분·초)을 얹은 Date — 계절 비교에서 '오늘 이 시각'의 태양 위치 */
export function sameClockOnDate(
  now: Date,
  refDate: Date,
  tzOffsetHours: number = SEOUL_TZ_HOURS,
): Date {
  const r = localParts(refDate, tzOffsetHours);
  const n = localParts(now, tzOffsetHours);
  return new Date(Date.UTC(r.year, r.month - 1, r.day, n.hour - tzOffsetHours, n.minute, n.second));
}

/* ───────────────────────── 햇빛 판정 (창 방향 기준) ───────────────────────── */

export type SunExposureId = 'night' | 'direct' | 'oblique' | 'shade';

/** 태양 방위와 창 방향 차이가 이 각도 이내면 '직접 드는 햇빛' (창 정면 ±50°) */
export const DIRECT_HALF_ANGLE_DEG = 50;
/** 이 각도 이내면 '비스듬히 드는 햇빛' (±85°) */
export const OBLIQUE_HALF_ANGLE_DEG = 85;
/** 태양 고도가 이보다 낮으면 해가 없는 것으로 본다 */
export const MIN_SUN_ELEVATION_DEG = 3;

export const SUN_EXPOSURE: Record<SunExposureId, { label: string; hint: string }> = {
  night: { label: '해 없음', hint: '해가 진 뒤라 창가에 드는 햇빛이 없어요.' },
  direct: { label: '직접 드는 햇빛', hint: '해가 창 앞쪽에 있어 햇빛이 곧게 들어와요.' },
  oblique: { label: '비스듬히 드는 햇빛', hint: '해가 창 옆쪽에 있어 비스듬히 들어와요.' },
  shade: { label: '그늘', hint: '해가 창 반대쪽에 있어 지금은 그늘이에요.' },
};

/**
 * 지금 이 창(폰이 향한 방향)에 햇빛이 드는지 판정한다.
 *  · 차양·건너편 건물·창틀은 고려하지 않은 태양 방향만의 근사다.
 */
export function sunExposure(
  sunAzimuthDeg: number,
  sunElevationDeg: number,
  windowFacingDeg: number,
): SunExposureId {
  if (!(sunElevationDeg >= MIN_SUN_ELEVATION_DEG)) return 'night';
  const diff = angularDifferenceDeg(windowFacingDeg, sunAzimuthDeg);
  if (diff <= DIRECT_HALF_ANGLE_DEG) return 'direct';
  if (diff <= OBLIQUE_HALF_ANGLE_DEG) return 'oblique';
  return 'shade';
}

/** 하루 중 햇빛이 창에 드는 한 구간 (자정부터 지난 분) */
export type SunInterval = {
  startMin: number;
  endMin: number;
  /** 이 구간에서 해가 가장 높이 뜬 시각 */
  peakMin: number;
  peakElevationDeg: number;
  /** 직접 드는 시간이 포함됐는지 */
  hasDirect: boolean;
  directStartMin: number | null;
  directEndMin: number | null;
};

function localMidnightUtcMs(date: Date, tzOffsetHours: number): number {
  const p = localParts(date, tzOffsetHours);
  return Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0) - tzOffsetHours * 3600000;
}

/**
 * 지정한 날짜에 이 창 방향으로 햇빛이 드는 시간대(직접 + 비스듬)를 모두 찾는다.
 *  · stepMin 간격으로 하루를 훑어 이어진 구간을 합친다.
 */
export function sunIntervalsForDay(
  date: Date,
  latDeg: number,
  lonDeg: number,
  tzOffsetHours: number,
  windowFacingDeg: number,
  stepMin = 5,
): SunInterval[] {
  const step = Math.max(1, Math.round(stepMin));
  const base = localMidnightUtcMs(date, tzOffsetHours);
  const out: SunInterval[] = [];
  let cur: SunInterval | null = null;
  for (let m = 0; m < 1440; m += step) {
    const pos = solarPosition(new Date(base + m * 60000), latDeg, lonDeg, tzOffsetHours);
    const exp = sunExposure(pos.azimuthDeg, pos.elevationDeg, windowFacingDeg);
    const lit = exp === 'direct' || exp === 'oblique';
    if (lit) {
      if (!cur) {
        cur = {
          startMin: m,
          endMin: m + step,
          peakMin: m,
          peakElevationDeg: pos.elevationDeg,
          hasDirect: false,
          directStartMin: null,
          directEndMin: null,
        };
      } else {
        cur.endMin = m + step;
      }
      if (pos.elevationDeg > cur.peakElevationDeg) {
        cur.peakElevationDeg = pos.elevationDeg;
        cur.peakMin = m;
      }
      if (exp === 'direct') {
        cur.hasDirect = true;
        if (cur.directStartMin === null) cur.directStartMin = m;
        cur.directEndMin = m + step;
      }
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** 태양 궤적 위의 한 점 (일출~일몰을 같은 간격으로 나눈 것) */
export type SunPathPoint = {
  minuteOfDay: number;
  azimuthDeg: number;
  elevationDeg: number;
  exposure: SunExposureId;
};

/** 일출부터 일몰까지 태양 궤적 점 samples 개 (기본 49) */
export function sunPathForDay(
  date: Date,
  latDeg: number,
  lonDeg: number,
  tzOffsetHours: number,
  windowFacingDeg: number,
  samples = 49,
): SunPathPoint[] {
  const times = sunTimes(date, latDeg, lonDeg, tzOffsetHours);
  if (times.sunriseMin === null || times.sunsetMin === null) return [];
  const base = localMidnightUtcMs(date, tzOffsetHours);
  const n = Math.max(2, Math.round(samples));
  const pts: SunPathPoint[] = [];
  for (let i = 0; i < n; i += 1) {
    const m = times.sunriseMin + (times.sunsetMin - times.sunriseMin) * (i / (n - 1));
    const pos = solarPosition(new Date(base + m * 60000), latDeg, lonDeg, tzOffsetHours);
    pts.push({
      minuteOfDay: m,
      azimuthDeg: pos.azimuthDeg,
      elevationDeg: pos.elevationDeg,
      exposure: sunExposure(pos.azimuthDeg, pos.elevationDeg, windowFacingDeg),
    });
  }
  return pts;
}

/* ───────────────────────── 표시용 서식 ───────────────────────── */

/** 분 → 'HH:MM' (하루 안으로 자름, 숫자가 아니면 '—') */
export function formatHM(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min)) return '—';
  const total = Math.max(0, Math.min(1439, Math.round(min)));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 분 → '14시간 46분' */
export function formatDayLength(min: number): string {
  if (!Number.isFinite(min) || min <= 0) return '0분';
  const total = Math.round(min);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h <= 0) return `${m}분`;
  return `${h}시간 ${m}분`;
}

/** 햇빛 구간 → '08:40~11:05' */
export function formatSunInterval(iv: Pick<SunInterval, 'startMin' | 'endMin'>): string {
  return `${formatHM(iv.startMin)}~${formatHM(iv.endMin)}`;
}

/* ───────────────────────── 높이 (기압계 · GPS) ───────────────────────── */

/** 1층 높이 참고치(m) */
export const FLOOR_HEIGHT_M = 3.0;

/**
 * 기준 기압 P0(hPa) 대비 현재 기압 P(hPa)의 상대 높이(m).
 *  Δh = 44330 × (1 − (P / P0)^(1/5.255)) — 기압이 낮아지면(위로 가면) +
 */
export function relativeAltitudeMeters(pressureHpa: number, basePressureHpa: number): number {
  if (!Number.isFinite(pressureHpa) || !Number.isFinite(basePressureHpa)) return 0;
  if (pressureHpa <= 0 || basePressureHpa <= 0) return 0;
  const ratio = pressureHpa / basePressureHpa;
  return 44330 * (1 - Math.pow(ratio, 1 / 5.255));
}

/** 기압·기울기 같은 잡음 있는 값을 저주파 스무딩 (prev 가 없으면 next) */
export function smoothValue(prev: number | null | undefined, next: number, alpha = 0.3): number {
  if (!Number.isFinite(next)) return prev ?? 0;
  if (prev === null || prev === undefined || !Number.isFinite(prev)) return next;
  const a = clamp(alpha, 0.01, 1);
  return prev + (next - prev) * a;
}

/** 미터 → '+3.1m' · '−1.2m' · '0.0m' */
export function formatSignedMeters(m: number, digits = 1): string {
  if (!Number.isFinite(m)) return '0.0m';
  const factor = 10 ** digits;
  const r = Math.round(m * factor) / factor;
  const abs = Math.abs(r).toFixed(digits);
  if (r === 0) return `${(0).toFixed(digits)}m`;
  return `${r > 0 ? '+' : '-'}${abs}m`;
}

/** 미터 → 약 몇 층 차이인지 (3.0m ≈ 1층 참고) */
export function floorsFromMeters(m: number): number {
  return m / FLOOR_HEIGHT_M;
}

export function floorEstimateLabel(m: number): string {
  if (!Number.isFinite(m)) return '';
  const f = m / FLOOR_HEIGHT_M;
  if (Math.abs(f) < 0.25) return '같은 층 높이';
  return `약 ${f > 0 ? '+' : '-'}${Math.abs(f).toFixed(1)}층`;
}

/** 미터 → '42.3m' (음수는 '-') */
export function formatMeters(m: number, digits = 1): string {
  if (!Number.isFinite(m)) return '—';
  return `${m.toFixed(digits)}m`;
}

/** 기압(hPa) → '1012.8 hPa' */
export function formatHpa(hpa: number): string {
  if (!Number.isFinite(hpa)) return '—';
  return `${hpa.toFixed(1)} hPa`;
}
