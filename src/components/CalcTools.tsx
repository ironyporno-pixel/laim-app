import React, { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import {
  Chip,
  Field,
  ResultRow,
  SumCell,
  TILE_SIZES,
  parseNum,
  tapHaptic,
  toolStyles as styles,
  won,
} from '@/components/toolKit';
import { PYEONG, type CalcSeed } from '@/domain/roomplan';
import { colors } from '@/theme/tokens';

type TaxMode = 'none' | '33' | 'vat';
type UnitMode = 'area' | 'vol' | 'both';
type InputUnit = 'mm' | 'cm' | 'm';
type LossRate = 5 | 10 | 15;

/**
 * 계산·기록 도구 본문 — 일당·정산 / 평·헤베·루베 / 계단·경사 / 타일 분할 / 물량 계산
 * 각 도구는 /tool/[id] 전체 화면의 ToolFrame 안에서 열린다. (웹에서도 그대로 동작)
 */

export { TILE_SIZES };

export function PayTool() {
  const [rate, setRate] = useState('320000');
  const [people, setPeople] = useState('1');
  const [gongsu, setGongsu] = useState(1);
  const [days, setDays] = useState('1');
  const [meal, setMeal] = useState('0');
  const [taxMode, setTaxMode] = useState<TaxMode>('none');

  const res = useMemo(() => {
    const r = parseNum(rate, 0);
    const p = Math.max(1, parseNum(people, 1));
    const d = Math.max(0.5, parseNum(days, 1));
    const m = parseNum(meal, 0);
    const labor = r * gongsu * p * d;
    const sub = labor + m;
    if (taxMode === '33') {
      const tax = Math.round(labor * 0.033);
      return { label: '실수령액 (3.3% 공제)', total: sub - tax, labor, m, taxText: `-${won(tax)}`, taxNote: '소득세 3% + 지방세 0.3%' };
    }
    if (taxMode === 'vat') {
      const tax = Math.round(sub * 0.1);
      return { label: '청구 금액 (VAT 포함)', total: sub + tax, labor, m, taxText: `+${won(tax)}`, taxNote: '부가가치세 10%' };
    }
    return { label: '최종 지급 금액', total: sub, labor, m, taxText: '0원', taxNote: '세금 조정 없음' };
  }, [rate, people, gongsu, days, meal, taxMode]);

  return (
    <View style={styles.card}>
      <View style={styles.row2}>
        <Field label="일당 (원)" value={rate} onChange={setRate} />
        <Field label="인원 (명)" value={people} onChange={setPeople} />
      </View>

      <Text style={styles.fieldLabel}>공수</Text>
      <View style={styles.chipRow}>
        {[0.5, 1, 1.5, 2].map((g) => (
          <Chip key={g} label={`${g}품`} active={gongsu === g} onPress={() => setGongsu(g)} />
        ))}
      </View>

      <View style={styles.row2}>
        <Field label="식대 / 경비 (원)" value={meal} onChange={setMeal} />
        <Field label="작업일수 (일)" value={days} onChange={setDays} />
      </View>

      <Text style={styles.fieldLabel}>정산 방식</Text>
      <View style={styles.chipRow}>
        <Chip label="세전 그대로" active={taxMode === 'none'} onPress={() => setTaxMode('none')} />
        <Chip label="3.3% 공제" active={taxMode === '33'} onPress={() => setTaxMode('33')} />
        <Chip label="VAT +10%" active={taxMode === 'vat'} onPress={() => setTaxMode('vat')} />
      </View>

      <View style={styles.bigBox}>
        <Text style={styles.bigLabel}>{res.label}</Text>
        <Text style={styles.bigVal}>{won(res.total)}</Text>
        <Text style={styles.bigNote}>{res.taxNote}</Text>
      </View>

      <ResultRow name={`노무비 (${gongsu}품)`} note="인원 × 공수 × 일수 반영" val={won(res.labor)} />
      <ResultRow name="식대 / 경비" note="현장 별도 비용" val={won(res.m)} />
      <ResultRow name="세금 조정" note={res.taxNote} val={res.taxText} last />
    </View>
  );
}

/* 3. 평 · 헤베(㎡) · 루베(㎥) 통합 계산기 */
export function UnitTool() {
  const [mode, setMode] = useState<UnitMode>('both');
  const [unit, setUnit] = useState<InputUnit>('m');
  const [w, setW] = useState('4.5');
  const [d, setD] = useState('3.6');
  const [h, setH] = useState('2.3');
  const [qPy, setQPy] = useState('17');
  const [qM2, setQM2] = useState('56.2');

  const toM = (v: number, u: InputUnit) => (u === 'mm' ? v / 1000 : u === 'cm' ? v / 100 : v);

  const changeUnit = (next: InputUnit) => {
    if (next === unit) return;
    const mult = next === 'mm' ? 1000 : next === 'cm' ? 100 : 1;
    setW(String(Math.round(toM(parseNum(w), unit) * mult * 100) / 100));
    setD(String(Math.round(toM(parseNum(d), unit) * mult * 100) / 100));
    setH(String(Math.round(toM(parseNum(h), unit) * mult * 100) / 100));
    setUnit(next);
  };

  const out = useMemo(() => {
    const wm = toM(parseNum(w), unit);
    const dm = toM(parseNum(d), unit);
    const hm = toM(parseNum(h), unit);
    const area = wm * dm;
    const vol = area * hm;
    return { py: area / PYEONG, area, vol };
  }, [w, d, h, unit]);

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.fieldLabel}>계산 종류</Text>
        <View style={styles.chipRow}>
          <Chip label="평·헤베" active={mode === 'area'} onPress={() => setMode('area')} />
          <Chip label="루베" active={mode === 'vol'} onPress={() => setMode('vol')} />
          <Chip label="둘 다 보기" active={mode === 'both'} onPress={() => setMode('both')} />
        </View>

        <Text style={styles.fieldLabel}>입력 단위</Text>
        <View style={styles.chipRow}>
          {(['mm', 'cm', 'm'] as InputUnit[]).map((u) => (
            <Chip key={u} label={u} active={unit === u} onPress={() => changeUnit(u)} />
          ))}
        </View>

        <View style={styles.row3}>
          <Field label={`가로 (${unit})`} value={w} onChange={setW} />
          <Field label={`세로 (${unit})`} value={d} onChange={setD} />
          <Field label={`높이 (${unit})`} value={h} onChange={setH} />
        </View>

        {(mode === 'area' || mode === 'both') && (
          <View style={styles.sumBox}>
            <SumCell val={`${out.py.toFixed(2)}평`} label="평형" />
            <View style={styles.sumDiv} />
            <SumCell val={`${out.area.toFixed(2)}㎡`} label="헤베 (㎡)" />
          </View>
        )}

        {(mode === 'vol' || mode === 'both') && (
          <View style={styles.bigBox}>
            <Text style={styles.bigLabel}>루베 (체적 ㎥)</Text>
            <Text style={styles.bigVal}>{out.vol.toFixed(2)}㎥</Text>
            <Text style={styles.bigNote}>
              {out.vol > 0 ? `1톤 트럭 약 ${Math.max(1, Math.ceil(out.vol / 2.5))}~${Math.max(1, Math.ceil(out.vol / 2.0))}대분` : '치수를 입력해 주세요'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>빠른 평 ↔ 헤베 변환</Text>
        <View style={styles.row2}>
          <Field
            label="평 입력"
            value={qPy}
            onChange={(v) => {
              setQPy(v);
              setQM2((parseNum(v) * PYEONG).toFixed(2));
            }}
          />
          <Field
            label="헤베 (㎡) 입력"
            value={qM2}
            onChange={(v) => {
              setQM2(v);
              setQPy((parseNum(v) / PYEONG).toFixed(2));
            }}
          />
        </View>
      </View>
    </>
  );
}

/* 4. 계단 · 단차 · 경사 계산기 */
export function StairTool() {
  const [stH, setStH] = useState('2800');
  const [stL, setStL] = useState('3900');
  const [target, setTarget] = useState('180');

  const out = useMemo(() => {
    const H = Math.max(100, parseNum(stH, 2800));
    const L = Math.max(300, parseNum(stL, 3900));
    const t = Math.max(100, Math.min(240, parseNum(target, 180)));
    const steps = Math.max(2, Math.round(H / t));
    const rise = H / steps;
    const run = L / Math.max(1, steps - 1);
    const deg = (Math.atan2(H, L) * 180) / Math.PI;
    const pct = (H / L) * 100;
    const comfort = 2 * rise + run;
    return { steps, rise, run, deg, pct, comfort, ok: comfort >= 590 && comfort <= 660 && rise <= 200 };
  }, [stH, stL, target]);

  return (
    <View style={styles.card}>
      <View style={[styles.headRow, { justifyContent: 'flex-end' }]}>
        <Text style={[styles.countText, { color: out.ok ? colors.limeInk : colors.danger }]}>
          {out.ok ? '쾌적 범위' : '조정 권장'}
        </Text>
      </View>
      <View style={styles.row3}>
        <Field label="층고 (mm)" value={stH} onChange={setStH} />
        <Field label="수평길이" value={stL} onChange={setStL} />
        <Field label="목표단고" value={target} onChange={setTarget} />
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.steps}단`} label="권장 단수" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.rise)}mm`} label="단높이(R)" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.run)}mm`} label="디딤판(T)" />
      </View>

      <ResultRow name="경사각 / 경사도" note="수평 대비 기울기" val={`${out.deg.toFixed(1)}° / ${out.pct.toFixed(1)}%`} />
      <ResultRow name="보폭 지수 (2R + T)" note="권장 600 ~ 650mm" val={`${Math.round(out.comfort)}mm`} last />
    </View>
  );
}

/* 5. 타일 · 마루 분할 & 스타팅 치수 계산기 */
export function TileTool() {
  const [tlW, setTlW] = useState('3200');
  const [tlD, setTlD] = useState('2400');
  const [grout, setGrout] = useState('2');
  const [sizeIdx, setSizeIdx] = useState(0);

  const out = useMemo(() => {
    const W = Math.max(300, parseNum(tlW, 3200));
    const D = Math.max(300, parseNum(tlD, 2400));
    const g = Math.max(0, parseNum(grout, 2));
    const { tw, th } = TILE_SIZES[sizeIdx];
    const px = tw + g;
    const py = th + g;
    const fullX = Math.floor((W / 2 - g / 2) / px);
    let remX = W / 2 - g / 2 - fullX * px;
    if (remX < 1) remX = tw;
    const fullY = Math.floor((D / 2 - g / 2) / py);
    let remY = D / 2 - g / 2 - fullY * py;
    if (remY < 1) remY = th;
    const qty = Math.ceil(W / px) * Math.ceil(D / py);
    return { qty, lossQty: Math.ceil(qty * 1.1), remX, remY, warn: remX < 100 || remY < 100 };
  }, [tlW, tlD, grout, sizeIdx]);

  return (
    <View style={styles.card}>
      <View style={styles.row3}>
        <Field label="공간가로" value={tlW} onChange={setTlW} />
        <Field label="공간세로" value={tlD} onChange={setTlD} />
        <Field label="줄눈(mm)" value={grout} onChange={setGrout} />
      </View>

      <Text style={styles.fieldLabel}>타일 규격</Text>
      <View style={styles.chipRow}>
        {TILE_SIZES.map((s, idx) => (
          <Chip key={s.label} label={s.label} active={sizeIdx === idx} onPress={() => setSizeIdx(idx)} />
        ))}
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.qty}장`} label={`+10%: ${out.lossQty}장`} />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.remX)}mm`} label="가로 첫장" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.remY)}mm`} label="세로 첫장" />
      </View>

      <Text style={[styles.hintText, out.warn && { color: colors.danger }]}>
        {out.warn
          ? '주의: 끝 조각이 100mm 미만입니다. 중앙선을 타일 가운데로 반 장 이동해 재단하면 더 깔끔해요.'
          : '중앙 대칭 기준 양쪽 끝 조각이 100mm 이상으로 안정적인 배치입니다.'}
      </Text>
    </View>
  );
}

/* 6. 자재 물량 계산기 — 직접 입력(가로×세로×천장고) 또는 3D 스캔 값(바닥·벽 면적) 그대로 */
export function CalcTool({ seed, onClearSeed }: { seed: CalcSeed | null; onClearSeed: () => void }) {
  const [w, setW] = useState('4.5');
  const [d, setD] = useState('3.6');
  const [h, setH] = useState('2.35');
  const [loss, setLoss] = useState<LossRate>(10);
  const [mode, setMode] = useState<'dims' | 'scan'>('dims');

  // 스캔에서 넘어오면 입력칸을 등가 직사각형으로 채워 두고 '스캔 면적' 모드로 연다
  useEffect(() => {
    if (!seed) return;
    setW(String(seed.rectW));
    setD(String(seed.rectD));
    setH(String(seed.heightM > 0 ? seed.heightM : 2.35));
    setMode('scan');
  }, [seed]);

  const useScan = !!(seed && mode === 'scan');

  const out = useMemo(() => {
    const f = 1 + loss / 100;
    const hm = useScan && seed ? seed.heightM : Math.max(1.8, parseNum(h, 2.35));
    const wm = Math.max(0.5, parseNum(w, 4.5));
    const dm = Math.max(0.5, parseNum(d, 3.6));
    // 스캔 면적 모드: 바닥·벽 면적을 스캔 값 그대로 (문·창문 면적을 빼지 않은 겉면적)
    const fm = useScan && seed ? seed.floorSqm : wm * dm;
    const wall = useScan && seed ? seed.wallSqm : 2 * (wm + dm) * hm;
    return {
      py: fm / PYEONG,
      fm,
      wall,
      wallpaper: Math.ceil(((wall + fm) * f) / 15),
      tile: Math.ceil((fm * f) / 1.44),
      floor: Math.ceil((fm * f) / 3.2),
      paint: Math.ceil((wall * f) / 18),
      gypsum: Math.ceil((wall * f) / 1.62),
    };
  }, [w, d, h, loss, seed, useScan]);

  return (
    <View style={styles.card}>
      {seed ? (
        <>
          <View style={styles.seedBox}>
            <Ionicons name="scan-outline" size={16} color={colors.limeInk} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.seedTitle}>3D 스캔 치수로 채웠어요</Text>
              <Text style={styles.seedText}>
                {seed.floorEstimated ? '추정 ' : ''}바닥 {seed.floorSqm.toFixed(1)}㎡ ({(seed.floorSqm / PYEONG).toFixed(1)}
                평) · 벽면 {seed.wallSqm.toFixed(1)}㎡ · 평균 천장고 {seed.heightM.toFixed(2)}m
              </Text>
            </View>
            <PressableScale
              onPress={() => {
                tapHaptic();
                setMode('dims');
                onClearSeed();
              }}
              style={styles.seedClear}
              haptic="light"
            >
              <Text style={styles.seedClearText}>지우기</Text>
            </PressableScale>
          </View>

          <Text style={styles.fieldLabel}>입력 방식</Text>
          <View style={styles.chipRow}>
            <Chip label="스캔 면적 그대로" active={mode === 'scan'} onPress={() => setMode('scan')} />
            <Chip label="가로×세로 직접" active={mode === 'dims'} onPress={() => setMode('dims')} />
          </View>
        </>
      ) : null}

      {useScan && seed ? (
        <View style={styles.seedGrid}>
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.floorSqm.toFixed(1)}㎡</Text>
            <Text style={styles.seedCellLabel}>바닥 · {(seed.floorSqm / PYEONG).toFixed(1)}평</Text>
          </View>
          <View style={styles.sumDiv} />
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.wallSqm.toFixed(1)}㎡</Text>
            <Text style={styles.seedCellLabel}>벽면 전체 · 벽 {seed.wallCount}면</Text>
          </View>
          <View style={styles.sumDiv} />
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.heightM > 0 ? `${seed.heightM.toFixed(2)}m` : '-'}</Text>
            <Text style={styles.seedCellLabel}>평균 천장고 · 둘레 {seed.perimeterM.toFixed(1)}m</Text>
          </View>
        </View>
      ) : (
        <View style={styles.row3}>
          <Field label="가로 (m)" value={w} onChange={setW} />
          <Field label="세로 (m)" value={d} onChange={setD} />
          <Field label="천장고 (m)" value={h} onChange={setH} />
        </View>
      )}

      <Text style={styles.fieldLabel}>로스율</Text>
      <View style={styles.chipRow}>
        {([5, 10, 15] as LossRate[]).map((r) => (
          <Chip key={r} label={`+${r}%`} active={loss === r} onPress={() => setLoss(r)} />
        ))}
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.py.toFixed(1)}평`} label={`바닥 ${out.fm.toFixed(1)}㎡`} />
        <View style={styles.sumDiv} />
        <SumCell val={`${out.wall.toFixed(1)}㎡`} label={useScan ? '벽면 전체 (스캔)' : '벽면 전체'} />
      </View>

      {useScan && seed ? (
        <Text style={styles.hintText}>
          벽면은 문·창문 면적을 빼지 않은 스캔 겉면적이에요
          {seed.openingAreaSqm > 0 ? ` (문·창문·개구부 ${seed.openingAreaSqm.toFixed(1)}㎡)` : ''}.
          {seed.floorEstimated ? ' 바닥 면적은 벽 위치로 추정한 값이에요.' : ''}
        </Text>
      ) : null}

      <ResultRow name="실크 도배지 (벽+천장)" note="1롤 ≈ 15㎡" val={`${out.wallpaper}롤`} />
      <ResultRow name="600×600 타일 (바닥)" note="1박스 4장 · 1.44㎡" val={`${out.tile}박스`} />
      <ResultRow name="강마루 (바닥)" note="1박스 ≈ 3.2㎡" val={`${out.floor}박스`} />
      <ResultRow name="수성 페인트 (2회)" note="4L 1통 ≈ 18㎡" val={`${out.paint}통`} />
      <ResultRow name="석고보드 9.5T" note="900×1800 · 1.62㎡" val={`${out.gypsum}장`} last />
    </View>
  );
}

