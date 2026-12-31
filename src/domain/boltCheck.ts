/**
 * 22번 「볼트·피스·경첩 규격 체커」 — 사진 속 기준 물체(신용카드·동전)와 길이를 비교해
 * 볼트·피스·경첩 규격 후보를 대략 추정하는 순수 도메인
 *
 *  · 사진 위 두 점 거리(정규화 좌표 0~1)를 화면 픽셀 거리로 바꿔, 기준 물체의 실제 mm 와 비율로 목표 길이(mm)를 구한다.
 *      targetMm = refMm × (목표 픽셀 거리 ÷ 기준 픽셀 거리)
 *  · 기준 물체: 신용카드 긴 변 85.6mm · 짧은 변 53.98mm · 500원 26.5mm · 100원 23.5mm · 50원 22.0mm · AA 건전지 50.5mm.
 *  · 결과는 '대략 추정'이다 — 표준 규격의 가장 가까운 값(볼트 M4×30 · 피스 3.5×30 · 경첩 3인치 등)을 후보로 제시한다.
 *  · 정밀 체결 전 실측 권장 안내를 항상 함께 내보낸다(BOLT_CAUTION).
 *  · React Native 를 쓰지 않아 node 테스트(tests/boltCheck.test.mjs)로 검증한다.
 */

export const BOLT_CAUTION =
  '사진 속 화소 거리 비율로 계산한 대략 추정치예요. 정밀 체결 전에는 버니어캘리퍼스 · 줄자로 반드시 실측하세요.';

export type BoltPoint = { x: number; y: number };

export type ReferenceId = 'cardLong' | 'cardShort' | 'coin500' | 'coin100' | 'coin50' | 'batteryAA';

export type ReferenceObject = { id: ReferenceId; label: string; short: string; mm: number; hint: string };

export const REFERENCE_OBJECTS: readonly ReferenceObject[] = [
  { id: 'cardLong', label: '신용카드 긴 변', short: '카드 긴 변', mm: 85.6, hint: '카드를 가로로 눕혔을 때 긴 변' },
  { id: 'cardShort', label: '신용카드 짧은 변', short: '카드 짧은 변', mm: 53.98, hint: '카드의 짧은 변' },
  { id: 'coin500', label: '500원 동전', short: '500원', mm: 26.5, hint: '동전 지름' },
  { id: 'coin100', label: '100원 동전', short: '100원', mm: 23.5, hint: '동전 지름' },
  { id: 'coin50', label: '50원 동전', short: '50원', mm: 22.0, hint: '동전 지름' },
  { id: 'batteryAA', label: 'AA 건전지 길이', short: 'AA 건전지', mm: 50.5, hint: '건전지의 긴 길이' },
];

export function referenceInfo(id: unknown): ReferenceObject {
  return REFERENCE_OBJECTS.find((r) => r.id === id) ?? REFERENCE_OBJECTS[0];
}

export type HardwareKind = 'bolt' | 'screw' | 'hinge';

export const HARDWARE_KINDS: readonly { id: HardwareKind; label: string; example: string }[] = [
  { id: 'bolt', label: '볼트', example: 'M4×30' },
  { id: 'screw', label: '피스', example: '3.5×30' },
  { id: 'hinge', label: '경첩', example: '3인치 76mm' },
];

export function hardwareKindLabel(id: HardwareKind): string {
  return HARDWARE_KINDS.find((k) => k.id === id)?.label ?? '볼트';
}

/* ───── 사진 위 거리 ───── */

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
}

export function normalizeBoltPoint(p: BoltPoint): BoltPoint {
  return { x: clamp01(p.x), y: clamp01(p.y) };
}

/** 정규화 두 점 → 화면 픽셀 거리 (사진 비율을 지킨 화면 W×H 기준) */
export function linePx(a: BoltPoint, b: BoltPoint, width: number, height: number): number {
  if (!(width > 0) || !(height > 0)) return 0;
  return Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
}

/** 기준 물체 픽셀 길이와 실제 mm → 목표 픽셀 길이의 실측 mm (반올림 0.1mm) */
export function estimateMm(refPx: number, refMm: number, targetPx: number): number | null {
  if (!(refPx > 0) || !(targetPx > 0) || !(refMm > 0)) return null;
  const mm = (refMm * targetPx) / refPx;
  if (!Number.isFinite(mm) || mm <= 0 || mm > 5000) return null;
  return Math.round(mm * 10) / 10;
}

export function formatMm(mm: number | null | undefined, digits = 1): string {
  if (typeof mm !== 'number' || !Number.isFinite(mm)) return '—';
  const fixed = mm.toFixed(digits);
  return fixed.replace(/\.0+$/, '');
}

/* ───── 표준 규격 후보 ───── */

/** 볼트 표준 지름(M 규격) — 공칭 굵기 mm */
export const METRIC_DIAMETERS: readonly { size: string; mm: number }[] = [
  { size: 'M3', mm: 3 },
  { size: 'M4', mm: 4 },
  { size: 'M5', mm: 5 },
  { size: 'M6', mm: 6 },
  { size: 'M8', mm: 8 },
  { size: 'M10', mm: 10 },
  { size: 'M12', mm: 12 },
  { size: 'M16', mm: 16 },
];

/** 피스(나사) 표준 굵기 mm */
export const SCREW_DIAMETERS: readonly number[] = [2.5, 3, 3.5, 4, 4.5, 5, 6];

/** 볼트·피스 표준 길이 mm */
export const STANDARD_LENGTHS: readonly number[] = [
  6, 8, 10, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 90, 100, 110, 120, 130, 150,
];

/** 경첩 표준 길이(한국 문경첩 기준 대략) */
export const HINGE_SIZES: readonly { inch: string; mm: number }[] = [
  { inch: '2인치', mm: 50 },
  { inch: '2.5인치', mm: 65 },
  { inch: '3인치', mm: 76 },
  { inch: '4인치', mm: 100 },
];

function nearest<T>(list: readonly T[], value: number, toNum: (t: T) => number): { item: T; diff: number } | null {
  if (!Number.isFinite(value) || value <= 0 || list.length === 0) return null;
  let bestItem = list[0];
  let bestDiff = Math.abs(toNum(list[0]) - value);
  for (const it of list) {
    const d = Math.abs(toNum(it) - value);
    if (d < bestDiff) {
      bestDiff = d;
      bestItem = it;
    }
  }
  return { item: bestItem, diff: Math.round((value - toNum(bestItem)) * 100) / 100 };
}

/** 가장 가까운 표준 길이 (없으면 null) */
export function nearestStandardLength(mm: number | null | undefined): number | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null;
  return nearest(STANDARD_LENGTHS, mm, (n) => n)?.item ?? null;
}

export function nearestMetricDiameter(mm: number | null | undefined): { size: string; mm: number } | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null;
  return nearest(METRIC_DIAMETERS, mm, (d) => d.mm)?.item ?? null;
}

export function nearestScrewDiameter(mm: number | null | undefined): number | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null;
  return nearest(SCREW_DIAMETERS, mm, (n) => n)?.item ?? null;
}

export function nearestHingeSize(mm: number | null | undefined): { inch: string; mm: number } | null {
  if (typeof mm !== 'number' || !Number.isFinite(mm) || mm <= 0) return null;
  return nearest(HINGE_SIZES, mm, (h) => h.mm)?.item ?? null;
}

export type HardwareSuggestion = {
  kind: HardwareKind;
  /** 대표 규격 표기 — 예: "M4×30" · "3.5×30" · "3인치 경첩(76mm)" */
  sizeLabel: string;
  /** 자세한 설명 한 줄 */
  detail: string;
  /** 실측 길이(mm) */
  lengthMm: number | null;
  lengthStdMm: number | null;
  /** 실측 굵이(mm) */
  diameterMm: number | null;
  diameterStd: number | null;
  /** 표준값과의 차이(mm) — 실측 − 표준 */
  lengthDiffMm: number | null;
  diameterDiffMm: number | null;
};

/**
 * 실측 길이·굵이(mm) → 규격 후보.
 *  · 볼트: 굵이가 있으면 가장 가까운 M 규격 × 표준 길이 (예 "M4×30"), 없으면 길이만.
 *  · 피스: 가장 가까운 표준 굵기 × 표준 길이 (예 "3.5×30").
 *  · 경첩: 길이로 가장 가까운 인치 규격 (2 / 2.5 / 3 / 4인치).
 * 길이가 없으면 null.
 */
export function suggestHardware(
  kind: HardwareKind,
  lengthMm: number | null | undefined,
  diameterMm?: number | null,
): HardwareSuggestion | null {
  if (typeof lengthMm !== 'number' || !Number.isFinite(lengthMm) || lengthMm <= 0) return null;
  const lenStd = nearestStandardLength(lengthMm);
  const lenDiff = lenStd !== null ? Math.round((lengthMm - lenStd) * 10) / 10 : null;

  if (kind === 'hinge') {
    const h = nearestHingeSize(lengthMm);
    if (!h) return null;
    return {
      kind,
      sizeLabel: `${h.inch} 경첩`,
      detail: `실측 ${formatMm(lengthMm)}mm → ${h.inch} 경첩 (표준 ${h.mm}mm) 후보`,
      lengthMm,
      lengthStdMm: h.mm,
      diameterMm: null,
      diameterStd: null,
      lengthDiffMm: Math.round((lengthMm - h.mm) * 10) / 10,
      diameterDiffMm: null,
    };
  }

  if (kind === 'screw') {
    const dStd = nearestScrewDiameter(diameterMm);
    const sizeLabel = dStd !== null ? `${formatMm(dStd)}×${lenStd ?? formatMm(lengthMm, 0)}` : `길이 ${lenStd ?? formatMm(lengthMm, 0)}mm`;
    const detail =
      dStd !== null
        ? `실측 굵이 ${formatMm(diameterMm ?? null)}mm · 길이 ${formatMm(lengthMm)}mm → 피스 ${sizeLabel} 후보`
        : `실측 길이 ${formatMm(lengthMm)}mm → 표준 길이 ${lenStd ?? formatMm(lengthMm, 0)}mm 후보 (굵이를 재면 굵기까지 알려 드려요)`;
    return {
      kind,
      sizeLabel,
      detail,
      lengthMm,
      lengthStdMm: lenStd,
      diameterMm: typeof diameterMm === 'number' ? diameterMm : null,
      diameterStd: dStd,
      lengthDiffMm: lenDiff,
      diameterDiffMm: dStd !== null && typeof diameterMm === 'number' ? Math.round((diameterMm - dStd) * 10) / 10 : null,
    };
  }

  // bolt
  const m = nearestMetricDiameter(diameterMm);
  const sizeLabel = m ? `${m.size}×${lenStd ?? formatMm(lengthMm, 0)}` : `길이 ${lenStd ?? formatMm(lengthMm, 0)}mm`;
  const detail = m
    ? `실측 굵이 ${formatMm(diameterMm ?? null)}mm · 길이 ${formatMm(lengthMm)}mm → 볼트 ${sizeLabel} 후보`
    : `실측 길이 ${formatMm(lengthMm)}mm → 표준 길이 ${lenStd ?? formatMm(lengthMm, 0)}mm 후보 (굵이를 재면 M 규격까지 알려 드려요)`;
  return {
    kind,
    sizeLabel,
    detail,
    lengthMm,
    lengthStdMm: lenStd,
    diameterMm: typeof diameterMm === 'number' ? diameterMm : null,
    diameterStd: m ? m.mm : null,
    lengthDiffMm: lenDiff,
    diameterDiffMm: m && typeof diameterMm === 'number' ? Math.round((diameterMm - m.mm) * 10) / 10 : null,
  };
}

export type BoltMeasurement = {
  refMm: number;
  /** 화면(사진 비율) 픽셀 크기 */
  width: number;
  height: number;
  ref: [BoltPoint, BoltPoint] | null;
  length: [BoltPoint, BoltPoint] | null;
  diameter: [BoltPoint, BoltPoint] | null;
};

export type BoltResult = {
  refPx: number;
  lengthMm: number | null;
  diameterMm: number | null;
  suggestion: HardwareSuggestion | null;
};

/** 기준·길이·굵이 세 선의 좌표 → 실측 mm 와 규격 후보 */
export function measureHardware(measure: BoltMeasurement, kind: HardwareKind): BoltResult {
  const refPx = measure.ref ? linePx(measure.ref[0], measure.ref[1], measure.width, measure.height) : 0;
  const lengthPx = measure.length ? linePx(measure.length[0], measure.length[1], measure.width, measure.height) : 0;
  const diameterPx = measure.diameter ? linePx(measure.diameter[0], measure.diameter[1], measure.width, measure.height) : 0;
  const lengthMm = refPx > 0 && lengthPx > 0 ? estimateMm(refPx, measure.refMm, lengthPx) : null;
  const diameterMm = refPx > 0 && diameterPx > 0 ? estimateMm(refPx, measure.refMm, diameterPx) : null;
  const suggestion = suggestHardware(kind, lengthMm, diameterMm);
  return { refPx: Math.round(refPx * 10) / 10, lengthMm, diameterMm, suggestion };
}
