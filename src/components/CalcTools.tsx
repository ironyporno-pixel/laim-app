import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';

import { CalcMaterialsSheet } from '@/components/CalcMaterialsSheet';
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
import {
  PAY_DEFAULT_STATE,
  PAY_GONGSU_OPTIONS,
  addPayEntry,
  entryLabor,
  formatGongsu,
  formatPayDate,
  formatPayDateWithRelative,
  makePayEntryId,
  payDateRelative,
  removePayEntry,
  shiftPayDate,
  sortPayEntries,
  summarizePay,
  todayPayDateKey,
  type PayEntry,
  type TaxMode,
} from '@/domain/payCalc';
import { loadPayState, savePayState } from '@/domain/payStorage';
import {
  cloneDefaultMaterials,
  computeMaterialRows,
  materialNote,
  type CalcMaterial,
} from '@/domain/calcMaterials';
import { loadCalcMaterials, saveCalcMaterials } from '@/domain/calcMaterialsStorage';
import { PYEONG, type CalcSeed } from '@/domain/roomplan';
import { colors, radius, sp, themedStyles, type } from '@/theme/tokens';

type UnitMode = 'area' | 'vol' | 'both';
type InputUnit = 'mm' | 'cm' | 'm';
type LossRate = 5 | 10 | 15;

/**
 * 계산·기록 도구 본문 — 일당·정산 / 평·헤베·루베 / 계단·경사 / 타일 분할 / 물량 계산
 * 각 도구는 /tool/[id] 전체 화면의 ToolFrame 안에서 열린다. (웹에서도 그대로 동작)
 */

export { TILE_SIZES };

export function PayTool() {
  const [rate, setRate] = useState(PAY_DEFAULT_STATE.rate);
  const [people, setPeople] = useState(PAY_DEFAULT_STATE.people);
  const [meal, setMeal] = useState(PAY_DEFAULT_STATE.meal);
  const [taxMode, setTaxMode] = useState<TaxMode>(PAY_DEFAULT_STATE.taxMode);
  /** 날짜별 품 한 줄씩 — 같은 날짜에 여러 줄 가능 */
  const [entries, setEntries] = useState<PayEntry[]>([]);
  /** 품을 추가할 작업 날짜 — 열 때는 오늘, ‹ › 로 바꾸고 가운데를 누르면 오늘로 */
  const [workDate, setWorkDate] = useState(() => todayPayDateKey());
  /** 저장값을 다 읽은 뒤부터 저장한다 (기본값으로 덮어쓰지 않게) */
  const [hydrated, setHydrated] = useState(false);
  const seqRef = useRef(0);

  // 앱을 꺼도 날짜별 품·입력값이 남게: 열 때 한 번 읽는다
  useEffect(() => {
    let alive = true;
    loadPayState().then((saved) => {
      if (!alive) return;
      if (saved) {
        setRate(saved.rate);
        setPeople(saved.people);
        setMeal(saved.meal);
        setTaxMode(saved.taxMode);
        setEntries(saved.entries);
      }
      setHydrated(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // 바뀔 때마다 저장 (앱을 꺼도 이어서)
  useEffect(() => {
    if (!hydrated) return;
    void savePayState({ rate, people, meal, taxMode, entries });
  }, [hydrated, rate, people, meal, taxMode, entries]);

  const today = todayPayDateKey();
  const rateNum = parseNum(rate, 0);
  const peopleNum = Math.max(1, parseNum(people, 1));
  const mealNum = parseNum(meal, 0);

  const res = useMemo(
    () => summarizePay({ rate: rateNum, people: peopleNum, meal: mealNum, taxMode }, entries),
    [rateNum, peopleNum, mealNum, taxMode, entries],
  );
  const sortedEntries = useMemo(() => sortPayEntries(entries), [entries]);

  const addEntry = (gongsu: number) => {
    const id = makePayEntryId(Date.now(), seqRef.current++);
    setEntries((prev) => addPayEntry(prev, workDate, gongsu, id));
  };

  const removeEntry = (id: string) => {
    setEntries((prev) => removePayEntry(prev, id));
  };

  const resetAll = () => {
    setRate(PAY_DEFAULT_STATE.rate);
    setPeople(PAY_DEFAULT_STATE.people);
    setMeal(PAY_DEFAULT_STATE.meal);
    setTaxMode(PAY_DEFAULT_STATE.taxMode);
    setEntries([]);
    setWorkDate(todayPayDateKey());
    seqRef.current = 0;
  };

  const confirmReset = () => {
    tapHaptic();
    if (entries.length === 0) {
      resetAll();
      return;
    }
    const message = '날짜별 품 기록과 입력한 금액을 모두 지우고 처음 상태로 되돌릴까요?';
    if (Platform.OS === 'web') {
      // 웹 미리보기에서는 RN Alert 가 동작하지 않아 브라우저 확인창을 쓴다
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) resetAll();
      return;
    }
    Alert.alert('초기화', message, [
      { text: '취소', style: 'cancel' },
      { text: '초기화', style: 'destructive', onPress: resetAll },
    ]);
  };

  return (
    <View style={styles.card}>
      <View style={styles.row2}>
        <Field label="일당 (원)" value={rate} onChange={setRate} />
        <Field label="인원 (명)" value={people} onChange={setPeople} />
      </View>

      <View style={styles.row2}>
        <Field label="식대 / 경비 (원)" value={meal} onChange={setMeal} />
      </View>

      <Text style={styles.fieldLabel}>정산 방식</Text>
      <View style={styles.chipRow}>
        <Chip label="세전 그대로" active={taxMode === 'none'} onPress={() => setTaxMode('none')} />
        <Chip label="3.3% 공제" active={taxMode === '33'} onPress={() => setTaxMode('33')} />
        <Chip label="VAT +10%" active={taxMode === 'vat'} onPress={() => setTaxMode('vat')} />
      </View>

      {/* 날짜별 품 — 날짜를 고르고 품 칩을 누르면 한 줄이 추가된다 */}
      <View style={payStyles.sectionHead}>
        <Text style={styles.fieldLabel}>날짜별 품 (공수)</Text>
        <Text style={payStyles.sectionSum}>
          {res.entryCount > 0 ? `총 ${formatGongsu(res.totalGongsu)}품 · ${res.entryCount}줄` : '기록 없음'}
        </Text>
      </View>

      <View style={payStyles.dateBar}>
        <PressableScale
          onPress={() => setWorkDate((d) => shiftPayDate(d, -1))}
          style={payStyles.dateArrow}
          haptic="light"
          accessibilityLabel="이전 날짜"
        >
          <Ionicons name="chevron-back" size={18} color={colors.ink2} />
        </PressableScale>
        <PressableScale
          onPress={() => setWorkDate(today)}
          style={payStyles.dateCenter}
          haptic="light"
          accessibilityLabel="오늘 날짜로"
        >
          <Text style={payStyles.dateText}>{formatPayDate(workDate)}</Text>
          <Text style={payStyles.dateSub}>{payDateRelative(workDate, today) ?? '눌러서 오늘로'}</Text>
        </PressableScale>
        <PressableScale
          onPress={() => setWorkDate((d) => shiftPayDate(d, 1))}
          style={payStyles.dateArrow}
          haptic="light"
          accessibilityLabel="다음 날짜"
        >
          <Ionicons name="chevron-forward" size={18} color={colors.ink2} />
        </PressableScale>
      </View>
      <Text style={payStyles.hintInline}>품 칩을 누르면 이 날짜로 한 줄이 추가돼요. 같은 날짜에 여러 줄도 돼요.</Text>

      <View style={payStyles.addGrid}>
        {PAY_GONGSU_OPTIONS.map((g) => (
          <PressableScale
            key={g}
            onPress={() => addEntry(g)}
            style={payStyles.addChip}
            haptic="light"
            accessibilityLabel={`${formatGongsu(g)}품 추가`}
          >
            <Text style={payStyles.addChipText}>+{formatGongsu(g)}품</Text>
          </PressableScale>
        ))}
      </View>

      {sortedEntries.length === 0 ? (
        <Text style={payStyles.emptyText}>아직 기록한 품이 없어요. 위 품 칩을 누르면 날짜별로 한 줄씩 쌓여요.</Text>
      ) : (
        <View style={payStyles.entryList}>
          {sortedEntries.map((e, idx) => (
            <View
              key={e.id}
              style={[payStyles.entryRow, idx === sortedEntries.length - 1 && payStyles.entryRowLast]}
            >
              <View style={payStyles.entryMain}>
                <Text style={payStyles.entryDate} numberOfLines={1}>
                  {formatPayDateWithRelative(e.date, today)}
                </Text>
                <Text style={payStyles.entryGongsu}>{formatGongsu(e.gongsu)}품</Text>
              </View>
              <Text style={payStyles.entryVal}>{won(entryLabor(rateNum, peopleNum, e.gongsu))}</Text>
              <PressableScale
                onPress={() => removeEntry(e.id)}
                style={payStyles.entryDel}
                haptic="light"
                accessibilityLabel={`${formatPayDateWithRelative(e.date, today)} ${formatGongsu(e.gongsu)}품 삭제`}
              >
                <Ionicons name="close" size={16} color={colors.ink3} />
              </PressableScale>
            </View>
          ))}
        </View>
      )}

      <View style={styles.sumBox}>
        <SumCell
          val={`총 ${formatGongsu(res.totalGongsu)}품`}
          label={res.entryCount > 0 ? `${res.dayCount}일 · ${res.entryCount}줄` : '기록 없음'}
        />
        <View style={styles.sumDiv} />
        <SumCell val={won(res.labor)} label="총 노무비" />
      </View>

      <View style={styles.bigBox}>
        <Text style={styles.bigLabel}>{res.label}</Text>
        <Text style={styles.bigVal}>{won(res.total)}</Text>
        <Text style={styles.bigNote}>{res.taxNote}</Text>
      </View>

      <ResultRow
        name={`노무비 (총 ${formatGongsu(res.totalGongsu)}품)`}
        note={res.dayCount > 0 ? `일당 × 품 × 인원 · ${res.dayCount}일 합산` : '날짜별 품을 추가하면 자동으로 합산돼요'}
        val={won(res.labor)}
      />
      <ResultRow name="식대 / 경비" note="현장 별도 비용" val={won(res.meal)} />
      <ResultRow name="세금 조정" note={res.taxNote} val={res.taxText} last />

      <View style={payStyles.resetWrap}>
        <PressableScale onPress={confirmReset} style={payStyles.resetBtn} haptic="light" accessibilityLabel="초기화">
          <Ionicons name="refresh-outline" size={15} color={colors.ink3} />
          <Text style={payStyles.resetText}>초기화</Text>
        </PressableScale>
      </View>
    </View>
  );
}

/** 일당·정산 — 날짜별 품 목록 전용 스타일 (다른 도구는 toolStyles 그대로) */
const payStyles = themedStyles(() =>
  StyleSheet.create({
    sectionHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: sp.sm },
    sectionSum: { ...type.small, fontWeight: '800', color: colors.limeInk, marginBottom: 6 },
    dateBar: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 54,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    dateArrow: { width: 52, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
    dateCenter: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', paddingVertical: 5 },
    dateText: { fontSize: 17, fontWeight: '800', color: colors.ink },
    dateSub: { ...type.small, fontSize: 11.5, color: colors.ink3, marginTop: 1 },
    hintInline: { ...type.small, fontSize: 12, color: colors.ink3, marginTop: 8, lineHeight: 17 },
    addGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
    addChip: {
      flexGrow: 1,
      flexBasis: '30%',
      minWidth: 80,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addChipText: { fontSize: 15, fontWeight: '800', color: colors.limeInk },
    emptyText: { ...type.small, color: colors.ink3, marginTop: 10, lineHeight: 18 },
    entryList: {
      marginTop: 10,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    entryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 58,
      paddingLeft: 12,
      paddingRight: 6,
      paddingVertical: 7,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.line,
    },
    entryRowLast: { borderBottomWidth: 0 },
    entryMain: { flex: 1, minWidth: 0 },
    entryDate: { fontSize: 14, fontWeight: '700', color: colors.ink },
    entryGongsu: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk, marginTop: 2 },
    entryVal: { fontSize: 15, fontWeight: '800', color: colors.ink, textAlign: 'right' },
    entryDel: { width: 34, height: 34, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
    resetWrap: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: sp.md },
    resetBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    resetText: { ...type.small, fontWeight: '700', color: colors.ink3 },
  }),
);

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

/* 6. 자재 물량 계산기 — 직접 입력(가로×세로×천장고) 또는 3D 스캔 값(바닥·벽 면적) 그대로
      품목·규격은 「품목·규격 편집」 시트(CalcMaterialsSheet)에서 추가·삭제·변경하고 이 기기에 저장한다 */
export function CalcTool({ seed, onClearSeed }: { seed: CalcSeed | null; onClearSeed: () => void }) {
  const [w, setW] = useState('4.5');
  const [d, setD] = useState('3.6');
  const [h, setH] = useState('2.35');
  const [loss, setLoss] = useState<LossRate>(10);
  const [mode, setMode] = useState<'dims' | 'scan'>('dims');

  // 품목·규격 — 기본 8품목으로 시작하고, 저장된 목록이 있으면 그걸로 바꾼다
  const [materials, setMaterials] = useState<CalcMaterial[]>(() => cloneDefaultMaterials());
  const [sheetOpen, setSheetOpen] = useState(false);
  const materialsTouched = useRef(false);

  useEffect(() => {
    let alive = true;
    loadCalcMaterials().then((list) => {
      if (!alive || materialsTouched.current) return;
      setMaterials(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const updateMaterials = useCallback((next: CalcMaterial[]) => {
    materialsTouched.current = true;
    setMaterials(next);
    saveCalcMaterials(next).catch(() => {});
  }, []);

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
    const hm = useScan && seed ? seed.heightM : Math.max(1.8, parseNum(h, 2.35));
    const wm = Math.max(0.5, parseNum(w, 4.5));
    const dm = Math.max(0.5, parseNum(d, 3.6));
    // 스캔 면적 모드: 바닥·벽 면적을 스캔 값 그대로 (문·창문 면적을 빼지 않은 겉면적)
    const fm = useScan && seed ? seed.floorSqm : wm * dm;
    const wall = useScan && seed ? seed.wallSqm : 2 * (wm + dm) * hm;
    const areas = { floorSqm: fm, wallSqm: wall };
    return {
      py: fm / PYEONG,
      fm,
      wall,
      areas,
      // 켜 둔 품목만, 정한 규격·계산 대상·로스율로 바로 계산한다
      rows: computeMaterialRows(materials, areas, loss),
    };
  }, [w, d, h, loss, seed, useScan, materials]);

  return (
    <>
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

        <View style={calcStyles.listHead}>
          <Text style={styles.cardTitle}>자재 물량</Text>
          <PressableScale
            onPress={() => {
              tapHaptic();
              setSheetOpen(true);
            }}
            style={calcStyles.editBtn}
            haptic="light"
            accessibilityLabel="자재 품목·규격 편집">
            <Ionicons name="options-outline" size={15} color={colors.limeInk} />
            <Text style={calcStyles.editBtnText}>품목·규격 편집</Text>
          </PressableScale>
        </View>

        {out.rows.length > 0 ? (
          out.rows.map((row, i) => (
            <ResultRow
              key={row.material.id}
              name={row.material.name}
              note={materialNote(row.material)}
              val={`${row.qty}${row.material.unit}`}
              last={i === out.rows.length - 1}
            />
          ))
        ) : (
          <Text style={styles.hintText}>
            표시할 품목이 없어요. 「품목·규격 편집」에서 품목을 켜거나 새로 추가해 보세요.
          </Text>
        )}

        <Text style={styles.hintText}>
          자재 규격·1박스 면적은 브랜드마다 달라요. 발주 전 실제 제품 규격을 확인하세요.
        </Text>
      </View>

      <CalcMaterialsSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        materials={materials}
        onChange={updateMaterials}
        areas={out.areas}
        lossRate={loss}
      />
    </>
  );
}

const calcStyles = themedStyles(() =>
  StyleSheet.create({
    listHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: sp.sm,
      marginTop: sp.lg,
      marginBottom: 2,
    },
    editBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    editBtnText: { fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
  }),
);

