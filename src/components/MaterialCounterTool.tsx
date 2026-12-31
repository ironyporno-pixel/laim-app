import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import {
  Alert,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';

import { ActionBtn, EmptyBox, NoticeBox, SectionHead, ToolCard, ToolField, WarnBox } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  COUNTER_NAME_MAX,
  COUNTER_NOTE_MAX,
  COUNTER_STORE_KEY,
  addCounterItem,
  addCounterMark,
  addManualMark,
  clearItemMarks,
  counterItemCounts,
  counterSummary,
  counterTotal,
  createCounterRecord,
  defaultCounterTitle,
  formatCounterTime,
  manualCounts,
  parseCounterRecords,
  placedMarkNumbers,
  removeCounterItem,
  removeCounterRecord,
  removeLastMark,
  renameCounterItem,
  serializeCounterRecords,
  upsertCounterRecord,
  type CounterMark,
  type CounterRecord,
} from '@/domain/materialCounter';
import { loadStoreRaw, saveStoreRaw } from '@/domain/toolStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { pickToolPhoto } from '@/utils/toolPhoto';

/**
 * 47번 「사진 속 자재 개수 카운터」 — 사람이 직접 눌러 세는 카운터 (AI 비전 자동 인식 없음)
 *
 *  · 품목 추가 → 사진 위를 누르면 그 품목의 점이 찍히고 개수가 오른다. +/- 로 손으로 더하거나 되돌린다.
 *  · 품목마다 색이 달라 사진 위 점도 품목별로 구분되고, 찍힌 순서 번호(1,2,3…)가 붙는다.
 *  · 저장 목록(이 기기 · 자동 저장) · 품목 이름 수정 · 사진 다시 찍기 · 요약 복사/공유.
 */

export function MaterialCounterTool() {
  useThemeVersion();
  const [records, setRecords] = useState<CounterRecord[]>([]);
  const [active, setActive] = useState<CounterRecord | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);
  const [newItemName, setNewItemName] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<CounterRecord | null>(null);
  activeRef.current = active;
  const stageRef = useRef<React.ComponentRef<typeof View> | null>(null);

  useEffect(() => {
    (async () => {
      const raw = await loadStoreRaw(COUNTER_STORE_KEY);
      setRecords(parseCounterRecords(raw));
    })();
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (activeRef.current) {
        const cur = activeRef.current;
        setRecords((prev) => {
          const next = upsertCounterRecord(prev, cur);
          void saveStoreRaw(COUNTER_STORE_KEY, serializeCounterRecords(next));
          return next;
        });
      }
    };
  }, []);

  const persistNow = useCallback((next: CounterRecord) => {
    setRecords((prev) => {
      const list = upsertCounterRecord(prev, next);
      void saveStoreRaw(COUNTER_STORE_KEY, serializeCounterRecords(list));
      return list;
    });
  }, []);

  const schedulePersist = useCallback(
    (next: CounterRecord) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => persistNow(next), 500);
    },
    [persistNow],
  );

  const updateActive = useCallback(
    (updater: (cur: CounterRecord) => CounterRecord) => {
      setActive((cur) => {
        if (!cur) return cur;
        const next = updater(cur);
        schedulePersist(next);
        return next;
      });
    },
    [schedulePersist],
  );

  const startNew = () => {
    tapHaptic();
    const rec = createCounterRecord();
    setActive(rec);
    setActiveItemId(null);
    setNewItemName('');
    setNotice(null);
    persistNow(rec);
  };

  const openSaved = (rec: CounterRecord) => {
    tapHaptic();
    setActive(rec);
    setActiveItemId(rec.items[0]?.id ?? null);
    setNewItemName('');
    setNotice(null);
  };

  const backToList = () => {
    tapHaptic();
    if (active) persistNow(active);
    setActive(null);
    setNotice(null);
  };

  const choosePhoto = async (source: 'camera' | 'library') => {
    tapHaptic();
    const photo = await pickToolPhoto(source);
    if (!photo) {
      setNotice('사진을 가져오지 못했어요. 카메라·보관함 권한을 확인해 주세요.');
      return;
    }
    updateActive((cur) => ({ ...cur, photoUri: photo.uri, photoWidth: photo.width, photoHeight: photo.height }));
    setNotice(null);
  };

  const addItem = () => {
    if (!active) return;
    tapHaptic();
    const next = addCounterItem(active, newItemName);
    setActive(next);
    persistNow(next);
    setActiveItemId(next.items[next.items.length - 1]?.id ?? null);
    setNewItemName('');
  };

  const onStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStage({ w: width, h: height });
  };

  const tapStage = (p: { x: number; y: number }) => {
    if (!activeItemId) {
      setNotice('품목을 먼저 고르거나 추가해 주세요.');
      return;
    }
    tapHaptic();
    setNotice(null);
    updateActive((cur) => addCounterMark(cur, activeItemId, p));
  };

  const onStagePress = (e: GestureResponderEvent) => {
    if (!stage.w || !stage.h) return;
    const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; pageX?: number; pageY?: number };
    if (typeof ne.locationX === 'number' && typeof ne.locationY === 'number') {
      tapStage({ x: ne.locationX / stage.w, y: ne.locationY / stage.h });
      return;
    }
    if (typeof ne.pageX === 'number' && typeof ne.pageY === 'number') {
      stageRef.current?.measureInWindow((x, y, mw, mh) => {
        if (mw && mh) tapStage({ x: (ne.pageX! - x) / mw, y: (ne.pageY! - y) / mh });
      });
    }
  };

  const copySummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Clipboard.setStringAsync(counterSummary(active));
      setNotice('요약을 클립보드에 복사했어요.');
    } catch {
      setNotice('복사하지 못했어요.');
    }
  };

  const shareSummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Share.share({ message: counterSummary(active), title: active.title });
    } catch {
      /* 공유 시트 닫음 */
    }
  };

  const confirmDeleteRecord = (rec: CounterRecord) => {
    tapHaptic();
    const doDelete = () => {
      setRecords((prev) => {
        const next = removeCounterRecord(prev, rec.id);
        void saveStoreRaw(COUNTER_STORE_KEY, serializeCounterRecords(next));
        return next;
      });
      if (active?.id === rec.id) setActive(null);
    };
    if (Platform.OS === 'web') {
      doDelete();
      return;
    }
    Alert.alert('세기 기록 삭제', `"${rec.title}"을(를) 이 기기에서 삭제할까요?`, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: doDelete },
    ]);
  };

  const counts = useMemo(() => (active ? counterItemCounts(active) : {}), [active]);
  const manual = useMemo(() => (active ? manualCounts(active) : {}), [active]);
  const numbers = useMemo(() => (active ? placedMarkNumbers(active) : {}), [active]);
  const activeItem = active?.items.find((it) => it.id === activeItemId) ?? null;

  if (active) {
    const total = counterTotal(active);
    const photoMarks = active.marks.filter((m): m is CounterMark & { x: number; y: number } => m.x !== null && m.y !== null);
    const aspect = active.photoWidth / Math.max(1, active.photoHeight);
    return (
      <>
        <View style={styles.topRow}>
          <ActionBtn label="목록으로" icon="chevron-back" kind="ghost" onPress={backToList} style={styles.flexBtn} />
          <ActionBtn label="새로 세기" icon="add-circle-outline" onPress={startNew} style={styles.flexBtn} />
        </View>

        {notice ? <NoticeBox text={notice} icon="checkmark-circle-outline" /> : null}

        <ToolCard>
          <TextInput
            value={active.title}
            onChangeText={(t) => updateActive((cur) => ({ ...cur, title: t.slice(0, 40) }))}
            style={styles.titleInput}
            placeholder={defaultCounterTitle(active.createdAt)}
            placeholderTextColor={colors.ink4}
            accessibilityLabel="세기 제목"
          />
          <Text style={styles.meta}>
            {formatCounterTime(active.createdAt)} · 총 {total}개 · 품목 {active.items.length}가지 · 자동 저장됨
          </Text>
        </ToolCard>

        <ToolCard>
          <SectionHead title="사진에 눌러서 세기" right={activeItem ? `${activeItem.name} 세는 중` : '품목을 골라 주세요'} />
          {active.photoUri ? (
            <>
              <View ref={stageRef} onLayout={onStageLayout} style={[styles.stage, { aspectRatio: aspect }]}>
                <Pressable onPress={onStagePress} style={StyleSheet.absoluteFill} accessibilityLabel="자재 사진 — 눌러서 개수 세기">
                <Image source={{ uri: active.photoUri }} style={StyleSheet.absoluteFill} contentFit="fill" />
                {stage.w > 0
                  ? photoMarks.map((m) => {
                      const item = active.items.find((it) => it.id === m.itemId);
                      const color = item?.color ?? colors.lime;
                      const isActive = m.itemId === activeItemId;
                      return (
                        <View
                          key={m.id}
                          pointerEvents="none"
                          style={[
                            styles.markDot,
                            {
                              left: m.x * stage.w - 14,
                              top: m.y * stage.h - 14,
                              borderColor: color,
                              opacity: isActive ? 1 : 0.6,
                            },
                          ]}
                        >
                          <Text style={styles.markText}>{numbers[m.id] ?? ''}</Text>
                        </View>
                      );
                    })
                  : null}
                <View pointerEvents="none" style={styles.stageTag}>
                  <Text style={styles.stageTagText}>
                    {activeItem ? `사진을 누르면 "${activeItem.name}" 점이 찍혀요` : '아래에서 품목을 먼저 고르세요'}
                  </Text>
                </View>
                </Pressable>
              </View>
              <View style={styles.row}>
                <ActionBtn label="카메라로 다시" icon="camera-outline" onPress={() => void choosePhoto('camera')} style={styles.flexBtn} />
                <ActionBtn label="사진 바꾸기" icon="images-outline" onPress={() => void choosePhoto('library')} style={styles.flexBtn} />
              </View>
            </>
          ) : (
            <>
              <EmptyBox icon="image-outline" text="사진을 붙이면 그 위를 눌러가며 셀 수 있어요. 사진 없이 개수만 세도 돼요." />
              <View style={styles.row}>
                <ActionBtn label="카메라로 찍기" icon="camera-outline" kind="primary" onPress={() => void choosePhoto('camera')} style={styles.flexBtn} />
                <ActionBtn label="사진 고르기" icon="images-outline" onPress={() => void choosePhoto('library')} style={styles.flexBtn} />
              </View>
            </>
          )}
        </ToolCard>

        <ToolCard>
          <SectionHead title="품목별 개수" right={`총 ${total}개`} />
          {active.items.length === 0 ? (
            <EmptyBox icon="pricetags-outline" text="품목을 먼저 추가하세요. 예: 600x600 타일, 줄눈 시멘트" />
          ) : (
            active.items.map((it) => {
              const on = it.id === activeItemId;
              const c = counts[it.id] ?? 0;
              const manualN = manual[it.id] ?? 0;
              return (
                <View key={it.id} style={[styles.itemRow, on && styles.itemRowOn]}>
                  <Pressable
                    onPress={() => {
                      tapHaptic();
                      setActiveItemId(it.id);
                      setNotice(null);
                    }}
                    style={styles.itemSelect}
                    accessibilityRole="button"
                    accessibilityLabel={`${it.name} 품목 고르기`}
                    accessibilityState={{ selected: on }}
                  >
                    <View style={[styles.itemDot, { backgroundColor: it.color }]}>
                      {on ? <Ionicons name="checkmark" size={13} color={colors.limeInk} /> : null}
                    </View>
                    <TextInput
                      value={it.name}
                      onChangeText={(t) => updateActive((cur) => renameCounterItem(cur, it.id, t))}
                      onFocus={() => setActiveItemId(it.id)}
                      style={styles.itemNameInput}
                      maxLength={COUNTER_NAME_MAX}
                      accessibilityLabel={`${it.name} 품목 이름`}
                    />
                  </Pressable>
                  <View style={styles.itemCountBox}>
                    <Text style={styles.itemCount}>{c}</Text>
                    <Text style={styles.itemCountUnit}>개</Text>
                  </View>
                  <Pressable
                    onPress={() => updateActive((cur) => removeCounterItem(cur, it.id))}
                    hitSlop={8}
                    style={styles.itemDel}
                    accessibilityLabel={`${it.name} 품목 삭제`}
                  >
                    <Ionicons name="trash-outline" size={17} color={colors.ink3} />
                  </Pressable>
                  {manualN > 0 ? <Text style={styles.manualNote}>손으로 +{manualN}</Text> : null}
                </View>
              );
            })
          )}

          <View style={styles.addRow}>
            <TextInput
              value={newItemName}
              onChangeText={setNewItemName}
              placeholder="새 품목 이름 (예: 타일 600x600)"
              placeholderTextColor={colors.ink4}
              style={styles.addInput}
              maxLength={COUNTER_NAME_MAX}
              onSubmitEditing={addItem}
              accessibilityLabel="새 품목 이름"
            />
            <ActionBtn label="추가" icon="add-outline" onPress={addItem} />
          </View>
        </ToolCard>

        {activeItem ? (
          <ToolCard style={styles.counterCard}>
            <SectionHead title={`${activeItem.name} · ${counts[activeItem.id] ?? 0}개`} right="+/−" />
            <View style={styles.counterRow}>
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  updateActive((cur) => removeLastMark(cur, activeItem.id));
                }}
                style={styles.stepBtn}
                haptic="medium"
                accessibilityRole="button"
                accessibilityLabel={`${activeItem.name} 하나 빼기`}
              >
                <Ionicons name="remove" size={30} color={colors.onLime} />
              </PressableScale>
              <View style={styles.countCenter}>
                <Text style={styles.countBig}>{counts[activeItem.id] ?? 0}</Text>
                <Text style={styles.countSmall}>개</Text>
              </View>
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  updateActive((cur) => addManualMark(cur, activeItem.id));
                }}
                style={styles.stepBtn}
                haptic="medium"
                accessibilityRole="button"
                accessibilityLabel={`${activeItem.name} 하나 더하기`}
              >
                <Ionicons name="add" size={30} color={colors.onLime} />
              </PressableScale>
            </View>
            <Text style={styles.hint}>
              + 는 사진에 점 없이 개수만 하나 더하고, − 는 마지막 점(또는 마지막으로 더한 개수)을 되돌려요.
            </Text>
            <ActionBtn
              label="이 품목 점 모두 지우기"
              icon="refresh-outline"
              kind="ghost"
              onPress={() => updateActive((cur) => clearItemMarks(cur, activeItem.id))}
            />
          </ToolCard>
        ) : null}

        <ToolCard>
          <ToolField
            label="메모 (선택)"
            value={active.note}
            onChange={(t) => updateActive((cur) => ({ ...cur, note: t.slice(0, COUNTER_NOTE_MAX) }))}
            placeholder="예: 욕실 바닥 / 남은 자재 포함"
            multiline
            maxLength={COUNTER_NOTE_MAX}
          />
          <View style={styles.row}>
            <ActionBtn label="요약 복사" icon="copy-outline" onPress={() => void copySummary()} style={styles.flexBtn} />
            <ActionBtn label="공유" icon="share-outline" onPress={() => void shareSummary()} style={styles.flexBtn} />
          </View>
          <WarnBox text="사람이 직접 누른 개수예요. AI 자동 인식이 아니니 발주 전에 한 번 더 확인하세요." />
        </ToolCard>
      </>
    );
  }

  /* ───── 목록 ───── */
  return (
    <>
      {notice ? <NoticeBox text={notice} /> : null}
      <ToolCard>
        <View style={styles.heroIcon}>
          <Ionicons name="apps-outline" size={26} color={colors.limeInk} />
        </View>
        <Text style={styles.heroTitle}>사진 위를 눌러 자재 개수를 세어 보세요</Text>
        <Text style={styles.heroBody}>
          품목을 추가하고 사진 위를 누르면 그 자리에 번호 점이 찍히며 개수가 올라가요. +/- 로 고치고, 품목별 개수를
          복사·공유할 수 있어요.
        </Text>
        <ActionBtn label="새로 세기 시작" icon="add-circle-outline" kind="primary" onPress={startNew} />
      </ToolCard>

      <View style={styles.listHead}>
        <Text style={styles.listTitle}>저장한 세기 기록</Text>
        <Text style={styles.listCount}>{records.length}개</Text>
      </View>
      {records.length === 0 ? (
        <EmptyBox icon="apps-outline" text="아직 저장한 세기 기록이 없어요. 첫 자재를 세어 보세요." />
      ) : (
        records.map((rec) => (
          <View key={rec.id} style={styles.savedRow}>
            <Pressable onPress={() => openSaved(rec)} style={styles.savedMain} accessibilityRole="button" accessibilityLabel={`${rec.title} 열기`}>
              {rec.photoUri ? (
                <Image source={{ uri: rec.photoUri }} style={styles.savedThumb} contentFit="cover" />
              ) : (
                <View style={styles.savedIcon}>
                  <Ionicons name="apps-outline" size={20} color={colors.limeInk} />
                </View>
              )}
              <View style={styles.savedText}>
                <Text style={styles.savedTitle} numberOfLines={1}>
                  {rec.title}
                </Text>
                <Text style={styles.savedMeta} numberOfLines={1}>
                  {formatCounterTime(rec.createdAt)} · 총 {counterTotal(rec)}개 · 품목 {rec.items.length}가지
                </Text>
              </View>
            </Pressable>
            <Pressable onPress={() => confirmDeleteRecord(rec)} hitSlop={10} style={styles.itemDel} accessibilityLabel={`${rec.title} 삭제`}>
              <Ionicons name="trash-outline" size={18} color={colors.ink3} />
            </Pressable>
          </View>
        ))
      )}
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topRow: { flexDirection: 'row', gap: sp.sm },
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

    titleInput: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 18,
      fontWeight: '800',
    },
    meta: { fontSize: 13, fontWeight: '600', color: colors.ink3 },

    stage: {
      width: '100%',
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    markDot: {
      position: 'absolute',
      width: 28,
      height: 28,
      borderRadius: 14,
      borderWidth: 3,
      backgroundColor: 'rgba(0,0,0,0.62)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    markText: { fontSize: 12, fontWeight: '900', color: '#FFFFFF' },
    stageTag: {
      position: 'absolute',
      left: 10,
      bottom: 10,
      right: 10,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.62)',
      alignItems: 'center',
    },
    stageTagText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },

    itemRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingLeft: 10,
      paddingRight: 6,
      paddingVertical: 6,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexWrap: 'wrap',
    },
    itemRowOn: { borderColor: colors.limeLine, backgroundColor: colors.limeDim },
    itemSelect: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 120 },
    itemDot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    itemNameInput: { flex: 1, minHeight: 40, color: colors.ink, fontSize: 15.5, fontWeight: '800', paddingVertical: 4 },
    itemCountBox: { flexDirection: 'row', alignItems: 'baseline', gap: 2, minWidth: 44, justifyContent: 'flex-end' },
    itemCount: { fontSize: 20, fontWeight: '900', color: colors.limeInk },
    itemCountUnit: { fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    itemDel: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
    manualNote: { width: '100%', fontSize: 11.5, fontWeight: '700', color: colors.ink3, paddingLeft: 32 },

    addRow: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    addInput: {
      flex: 1,
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 15.5,
      fontWeight: '700',
    },

    counterCard: { borderColor: colors.limeLine },
    counterRow: { flexDirection: 'row', alignItems: 'center', gap: sp.md },
    stepBtn: {
      width: 74,
      height: 74,
      borderRadius: 24,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countCenter: { flex: 1, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 4 },
    countBig: { fontSize: 46, lineHeight: 54, fontWeight: '900', color: colors.ink },
    countSmall: { fontSize: 17, fontWeight: '800', color: colors.ink3 },

    heroIcon: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'center',
    },
    heroTitle: { fontSize: 18, lineHeight: 25, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    heroBody: { fontSize: 14.5, lineHeight: 21, fontWeight: '500', color: colors.ink2, textAlign: 'center' },

    listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: sp.sm },
    listTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.ink },
    listCount: { fontSize: 13.5, fontWeight: '700', color: colors.ink3 },
    savedRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingRight: 8,
    },
    savedMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, minHeight: 66 },
    savedThumb: { width: 46, height: 46, borderRadius: 10, backgroundColor: colors.inset },
    savedIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.limeDim, alignItems: 'center', justifyContent: 'center' },
    savedText: { flex: 1, minWidth: 0 },
    savedTitle: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
    savedMeta: { fontSize: 12.5, fontWeight: '500', color: colors.ink3, marginTop: 2 },
  }),
);
