/**
 * 자재 물량 계산 — 품목·규격·계산 대상 순수 로직
 *
 *  · 기본 품목(도배지·타일·강마루·페인트·석고보드 + 실리콘·몰탈·퍼티)과 기본 규격
 *  · 품목마다 계산 대상(바닥 / 벽 / 벽+천장 / 전체 / 수량 직접)과 규격(면적 또는 가로×세로×한 단위 장수)
 *  · 규격을 바꾸면 결과가 바로 다시 계산되도록 computeMaterial 이 한 품목의 수량을 낸다
 *  · 저장은 AsyncStorage `laim:calc-materials:v1` — 이 파일은 해석·직렬화만 한다(calcMaterialsStorage.ts 가 붙인다)
 *  · React Native 에 의존하지 않으므로 node 테스트(tests/calcMaterials.test.mjs)로 검증한다.
 */

/** AsyncStorage 키 — 저장 형식: {"version":1,"items":[...]} */
export const CALC_MATERIALS_STORAGE_KEY = 'laim:calc-materials:v1';

export type MaterialTarget = 'floor' | 'wall' | 'wallCeil' | 'all' | 'direct';
export type MaterialUnit = '롤' | '박스' | '장' | '통' | '본' | '포' | '개';

/** 단위 칩 목록 (편집 화면에서 고른다) */
export const MATERIAL_UNITS: readonly MaterialUnit[] = ['롤', '박스', '장', '통', '본', '포', '개'];

/** 계산 대상 칩 목록 — 라벨은 결과 행의 규격 꼬리에도 쓰인다 */
export const MATERIAL_TARGETS: readonly { id: MaterialTarget; label: string }[] = [
  { id: 'floor', label: '바닥' },
  { id: 'wall', label: '벽' },
  { id: 'wallCeil', label: '벽+천장' },
  { id: 'all', label: '전체' },
  { id: 'direct', label: '수량 직접' },
];

/**
 * 규격
 *  · area — 1단위(롤·박스·장·통…)가 덮는 면적(㎡)
 *  · size — 한 장 가로×세로(mm)와 한 단위에 든 장수 → 1단위 면적을 자동 계산
 */
export type MaterialSpec =
  | { kind: 'area'; coverageSqm: number }
  | { kind: 'size'; widthMm: number; heightMm: number; perUnit: number };

export type CalcMaterial = {
  id: string;
  name: string;
  unit: MaterialUnit;
  target: MaterialTarget;
  spec: MaterialSpec;
  /** target === 'direct' 일 때 결과에 쓰는 수량 */
  directQty: number;
  /** false 면 결과에서 빠진다 — 기본 품목은 "끄기"로 빼고 다시 켤 수 있다 */
  enabled: boolean;
  /** 앱이 기본으로 넣어 둔 품목 */
  builtin: boolean;
};

export type CalcAreas = { floorSqm: number; wallSqm: number };

/**
 * 기본 품목 — 현장 단골 8가지.
 * 규격은 상식적인 기준값이고, 브랜드마다 다르므로 화면에 "발주 전 확인" 문구를 함께 보여 준다.
 */
export const DEFAULT_CALC_MATERIALS: readonly CalcMaterial[] = [
  {
    id: 'default-wallpaper',
    name: '실크 도배지',
    unit: '롤',
    target: 'wallCeil',
    spec: { kind: 'area', coverageSqm: 15 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    id: 'default-tile',
    name: '타일',
    unit: '박스',
    target: 'floor',
    spec: { kind: 'size', widthMm: 600, heightMm: 600, perUnit: 4 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    id: 'default-flooring',
    name: '강마루',
    unit: '박스',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 3.2 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    id: 'default-paint',
    name: '수성 페인트 (2회)',
    unit: '통',
    target: 'wall',
    spec: { kind: 'area', coverageSqm: 18 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    id: 'default-gypsum',
    name: '석고보드 9.5T',
    unit: '장',
    target: 'wall',
    spec: { kind: 'size', widthMm: 900, heightMm: 1800, perUnit: 1 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    // 300ml 1본 ≈ 줄눈 5×5mm 12m → 600×600 타일(㎡당 3.3m) 기준 약 3.5㎡
    id: 'default-silicone',
    name: '실리콘 (줄눈)',
    unit: '본',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 3.5 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    // 레미탈 25kg 1포 = 두께 18mm 기준 0.78~0.84㎡ → 0.8㎡
    id: 'default-mortar',
    name: '몰탈 (미장)',
    unit: '포',
    target: 'floor',
    spec: { kind: 'area', coverageSqm: 0.8 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
  {
    // 수성 퍼티 20kg 1통 ≈ 두께 1mm 1회 16㎡ (1.2kg/㎡ 기준)
    id: 'default-putty',
    name: '퍼티 (1회)',
    unit: '통',
    target: 'wall',
    spec: { kind: 'area', coverageSqm: 16 },
    directQty: 0,
    enabled: true,
    builtin: true,
  },
];

/** 기본 품목의 복사본 — 화면 상태로 넣을 때 기본값 원본이 변하지 않게 */
export function cloneDefaultMaterials(): CalcMaterial[] {
  return DEFAULT_CALC_MATERIALS.map((m) => ({ ...m, spec: { ...m.spec } }));
}

/** 1단위(롤·박스·장·통…)가 덮는 면적(㎡). 잘못된 규격이면 0 */
export function coverageSqmOf(spec: MaterialSpec): number {
  if (spec.kind === 'area') {
    return Number.isFinite(spec.coverageSqm) && spec.coverageSqm > 0 ? spec.coverageSqm : 0;
  }
  const { widthMm, heightMm, perUnit } = spec;
  if (!(widthMm > 0) || !(heightMm > 0) || !(perUnit >= 1)) return 0;
  return (widthMm / 1000) * (heightMm / 1000) * perUnit;
}

/** 계산 대상 → 면적(㎡). 천장은 바닥과 같은 면적으로 본다 */
export function targetAreaSqm(target: MaterialTarget, areas: CalcAreas): number {
  switch (target) {
    case 'floor':
      return areas.floorSqm;
    case 'wall':
      return areas.wallSqm;
    case 'wallCeil':
      return areas.wallSqm + areas.floorSqm;
    case 'all':
      return areas.wallSqm + areas.floorSqm * 2;
    case 'direct':
      return 0;
  }
}

export type MaterialQuantity = { qty: number; areaSqm: number; coverageSqm: number };

/** 소수 계산 꼬리(1e-15 수준)를 정수로 봐 주는 허용치 */
const FLOAT_EPS = 1e-9;

/** 품목 하나의 수량 — 면적 기준이면 면적×로스율÷1단위 면적을 올림, 수량 직접이면 입력값 그대로 */
export function computeMaterial(material: CalcMaterial, areas: CalcAreas, lossRate: number): MaterialQuantity {
  if (material.target === 'direct') {
    const n = Number.isFinite(material.directQty) && material.directQty > 0 ? Math.ceil(material.directQty) : 0;
    return { qty: n, areaSqm: 0, coverageSqm: 0 };
  }
  const areaSqm = targetAreaSqm(material.target, areas);
  const coverageSqm = coverageSqmOf(material.spec);
  if (!(coverageSqm > 0)) return { qty: 0, areaSqm, coverageSqm };
  const factor = 1 + Math.max(0, lossRate) / 100;
  // 1.2 ÷ 1.2 = 1.0000000000000002 처럼 소수 계산 꼬리 때문에 한 단위가 더 붙지 않게 아주 작은 값을 뺀다
  const exact = (areaSqm * factor) / coverageSqm;
  return { qty: Math.max(0, Math.ceil(exact - FLOAT_EPS)), areaSqm, coverageSqm };
}

export type MaterialRow = MaterialQuantity & { material: CalcMaterial };

/** 결과에 보일 품목(켜 둔 것만)을 순서대로 계산한다 */
export function computeMaterialRows(materials: CalcMaterial[], areas: CalcAreas, lossRate: number): MaterialRow[] {
  return materials
    .filter((m) => m.enabled)
    .map((material) => ({ material, ...computeMaterial(material, areas, lossRate) }));
}

/** 15 → "15", 3.2 → "3.2", 1.44 → "1.44" (소수 둘째 자리까지) */
export function formatSqm(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** 규격 요약 — 결과 행 아래·편집 목록의 작은 글씨 */
export function describeSpec(material: CalcMaterial): string {
  if (material.target === 'direct') return '수량 직접 입력';
  const spec = material.spec;
  const cov = formatSqm(coverageSqmOf(spec));
  if (spec.kind === 'area') return `1${material.unit} ≈ ${cov}㎡`;
  const size = `${Math.round(spec.widthMm)}×${Math.round(spec.heightMm)}`;
  if (spec.perUnit > 1) return `${size} · 1${material.unit} ${spec.perUnit}장 · ${cov}㎡`;
  return `${size} · ${cov}㎡`;
}

export function describeTarget(target: MaterialTarget): string {
  return MATERIAL_TARGETS.find((t) => t.id === target)?.label ?? '';
}

/** 결과 행 아래 꼬리 문구 — "1롤 ≈ 15㎡ · 벽+천장" / "600×600 · 1박스 4장 · 1.44㎡ · 바닥" */
export function materialNote(material: CalcMaterial): string {
  if (material.target === 'direct') return '수량 직접 입력';
  return `${describeSpec(material)} · ${describeTarget(material.target)}`;
}

/* ───── 저장 문자열 해석·직렬화 ───── */

const MAX_MATERIAL_NAME = 40;
const MAX_MATERIALS = 50;

function toPositive(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** 저장된 항목 하나를 검증해 CalcMaterial 로. 깨진 항목은 null */
export function sanitizeMaterial(raw: unknown): CalcMaterial | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim().slice(0, 64) : '';
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, MAX_MATERIAL_NAME) : '';
  if (!id || !name) return null;

  const unit: MaterialUnit = (MATERIAL_UNITS as readonly string[]).includes(r.unit as string)
    ? (r.unit as MaterialUnit)
    : '개';
  const target: MaterialTarget = MATERIAL_TARGETS.some((t) => t.id === r.target) ? (r.target as MaterialTarget) : 'floor';

  let spec: MaterialSpec | null = null;
  const s = r.spec && typeof r.spec === 'object' ? (r.spec as Record<string, unknown>) : null;
  if (s) {
    if (s.kind === 'area') {
      const cov = toPositive(s.coverageSqm);
      if (cov !== null) spec = { kind: 'area', coverageSqm: cov };
    } else if (s.kind === 'size') {
      const w = toPositive(s.widthMm);
      const h = toPositive(s.heightMm);
      const perRaw = s.perUnit === undefined ? 1 : Number(s.perUnit);
      const per = Number.isFinite(perRaw) && perRaw >= 1 ? Math.round(perRaw) : 1;
      if (w !== null && h !== null) spec = { kind: 'size', widthMm: w, heightMm: h, perUnit: per };
    }
  }
  if (!spec) return null;

  const dq = r.directQty === undefined ? 0 : Number(r.directQty);
  const directQty = Number.isFinite(dq) && dq > 0 ? dq : 0;

  return {
    id,
    name,
    unit,
    target,
    spec,
    directQty,
    enabled: typeof r.enabled === 'boolean' ? r.enabled : true,
    builtin: typeof r.builtin === 'boolean' ? r.builtin : false,
  };
}

export function serializeMaterials(list: CalcMaterial[]): string {
  return JSON.stringify({ version: 1, items: list });
}

/**
 * 저장 문자열 → 품목 목록.
 *  · 없음(raw null) · 깨진 JSON · 목록이 아닌 값 → 기본 품목
 *  · 저장된 목록이 비어 있으면 빈 목록 그대로(사용자가 다 뺀 것) — 단, 항목이 있었는데 전부 깨졌으면 기본 품목
 */
export function parseMaterials(raw: string | null): CalcMaterial[] {
  if (raw == null || raw === '') return cloneDefaultMaterials();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return cloneDefaultMaterials();
  }
  const arr: unknown[] | null = Array.isArray(data)
    ? data
    : data && typeof data === 'object' && Array.isArray((data as { items?: unknown }).items)
      ? ((data as { items: unknown[] }).items)
      : null;
  if (!arr) return cloneDefaultMaterials();

  const out: CalcMaterial[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const m = sanitizeMaterial(item);
    if (!m || seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
    if (out.length >= MAX_MATERIALS) break;
  }
  if (out.length === 0 && arr.length > 0) return cloneDefaultMaterials();
  return out;
}

/* ───── 목록 편집(추가·삭제·규격 변경·켜기/끄기) ───── */

export function setMaterialEnabled(list: CalcMaterial[], id: string, enabled: boolean): CalcMaterial[] {
  return list.map((m) => (m.id === id ? { ...m, enabled } : m));
}

export function toggleMaterial(list: CalcMaterial[], id: string): CalcMaterial[] {
  return list.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m));
}

/**
 * 품목 삭제 — 사용자 품목은 목록에서 빼고, 기본 품목은 끄기(enabled=false)로 남겨 다시 켤 수 있게 한다.
 */
export function deleteMaterial(list: CalcMaterial[], id: string): CalcMaterial[] {
  const target = list.find((m) => m.id === id);
  if (!target) return list;
  if (target.builtin) return setMaterialEnabled(list, id, false);
  return list.filter((m) => m.id !== id);
}

/** 같은 id 면 교체, 없으면 뒤에 추가 */
export function upsertMaterial(list: CalcMaterial[], next: CalcMaterial): CalcMaterial[] {
  let found = false;
  const out = list.map((m) => {
    if (m.id !== next.id) return m;
    found = true;
    return next;
  });
  return found ? out : [...out, next];
}

/** 새 사용자 품목 id — custom-1, custom-2 … 겹치지 않는 다음 번호 */
export function createCustomMaterialId(list: CalcMaterial[]): string {
  let n = 1;
  for (const m of list) {
    const match = /^custom-(\d+)$/.exec(m.id);
    if (match) n = Math.max(n, Number(match[1]) + 1);
  }
  return `custom-${n}`;
}
