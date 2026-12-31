import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { Alert, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionBtn, EmptyBox, NoticeBox, SectionHead, ToolCard, ToolField } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { VoiceNoteButton } from '@/components/VoiceNoteButton';
import { tapHaptic } from '@/components/toolKit';
import {
  DEFECT_DEFAULT_PROCESS,
  DEFECT_PROCESSES,
  DEFECT_STORE_KEY,
  addDefect,
  createDefectInspection,
  defectCounts,
  defectSummary,
  formatDefectTime,
  groupByProcess,
  parseDefectInspections,
  removeDefect,
  removeDefectInspection,
  serializeDefectInspections,
  toggleDefectFixed,
  upsertDefectInspection,
  type DefectInspection,
  type DefectItem,
} from '@/domain/defectCheck';
import { loadStoreRaw, saveStoreRaw } from '@/domain/toolStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { pickToolPhoto, type ToolPhoto } from '@/utils/toolPhoto';

/**
 * 9번 「하자 검수 한 손 모드」 — 사진 + 한마디(음성/글)로 하자를 찍고, 공정별로 정리된 하자표를 만든다.
 *
 *  · 한 손으로: [사진 찍기/보관함] → 공정 칩 → [한마디 말하기] 또는 글 → 큰 [하자 추가] 버튼.
 *  · 항목마다 번호·위치·내용·사진·조치 완료 체크. 공정별로 자동 묶어 보여 준다.
 *  · 요약(총·완료·남음)과 [복사]·[공유] 하자표 텍스트. 기록은 이 기기에 자동 저장.
 */

export function DefectCheckTool() {
  useThemeVersion();
  const [inspections, setInspections] = useState<DefectInspection[]>([]);
  const [active, setActive] = useState<DefectInspection | null>(null);
  const [process, setProcess] = useState<string>(DEFECT_DEFAULT_PROCESS);
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<ToolPhoto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<DefectInspection | null>(null);
  activeRef.current = active;

  useEffect(() => {
    (async () => {
      const raw = await loadStoreRaw(DEFECT_STORE_KEY);
      setInspections(parseDefectInspections(raw));
    })();
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (activeRef.current) {
        const cur = activeRef.current;
        setInspections((prev) => {
          const next = upsertDefectInspection(prev, cur);
          void saveStoreRaw(DEFECT_STORE_KEY, serializeDefectInspections(next));
          return next;
        });
      }
    };
  }, []);

  const persistNow = useCallback((next: DefectInspection) => {
    setInspections((prev) => {
      const list = upsertDefectInspection(prev, next);
      void saveStoreRaw(DEFECT_STORE_KEY, serializeDefectInspections(list));
      return list;
    });
  }, []);

  const schedulePersist = useCallback(
    (next: DefectInspection) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => persistNow(next), 500);
    },
    [persistNow],
  );

  const updateActive = useCallback(
    (updater: (cur: DefectInspection) => DefectInspection) => {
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
    const next = createDefectInspection();
    setActive(next);
    setProcess(DEFECT_DEFAULT_PROCESS);
    setLocation('');
    setDescription('');
    setPhoto(null);
    setNotice(null);
    persistNow(next);
  };

  const openSaved = (insp: DefectInspection) => {
    tapHaptic();
    setActive(insp);
    setNotice(null);
    setPhoto(null);
    setDescription('');
    setLocation('');
  };

  const backToList = () => {
    tapHaptic();
    if (active) persistNow(active);
    setActive(null);
    setNotice(null);
  };

  const pickPhoto = async (source: 'camera' | 'library') => {
    tapHaptic();
    const p = await pickToolPhoto(source);
    if (!p) {
      setNotice('사진을 가져오지 못했어요. 카메라·보관함 권한을 확인해 주세요.');
      return;
    }
    setPhoto(p);
    setNotice(null);
  };

  const submitDefect = () => {
    if (!active) return;
    const desc = description.trim();
    if (!desc) {
      setNotice('하자 내용을 한마디 말하거나 글로 적어 주세요.');
      return;
    }
    tapHaptic();
    const next = addDefect(active, {
      process,
      location,
      description: desc,
      photoUri: photo?.uri ?? null,
    });
    setActive(next);
    persistNow(next);
    const added = next.items[next.items.length - 1];
    setNotice(`${added.no}번 하자로 추가했어요. (${added.process})`);
    setDescription('');
    setLocation('');
    setPhoto(null);
  };

  const copySummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Clipboard.setStringAsync(defectSummary(active));
      setNotice('하자표를 클립보드에 복사했어요.');
    } catch {
      setNotice('복사하지 못했어요.');
    }
  };

  const shareSummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Share.share({ message: defectSummary(active), title: active.title });
    } catch {
      /* 공유 시트 닫음 */
    }
  };

  const confirmDeleteInspection = (insp: DefectInspection) => {
    tapHaptic();
    const doDelete = () => {
      setInspections((prev) => {
        const next = removeDefectInspection(prev, insp.id);
        void saveStoreRaw(DEFECT_STORE_KEY, serializeDefectInspections(next));
        return next;
      });
      if (active?.id === insp.id) setActive(null);
    };
    if (Platform.OS === 'web') {
      doDelete();
      return;
    }
    Alert.alert('검수 삭제', `"${insp.title}"을(를) 이 기기에서 삭제할까요?`, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: doDelete },
    ]);
  };

  const groups = useMemo(() => groupByProcess(active?.items ?? []), [active]);
  const counts = defectCounts(active?.items ?? []);

  if (active) {
    return (
      <>
        <View style={styles.topRow}>
          <ActionBtn label="목록으로" icon="chevron-back" kind="ghost" onPress={backToList} style={styles.flexBtn} />
          <ActionBtn label="새 검수" icon="add-circle-outline" onPress={startNew} style={styles.flexBtn} />
        </View>

        {notice ? <NoticeBox text={notice} icon="checkmark-circle-outline" /> : null}

        <ToolCard>
          <TextInput
            value={active.title}
            onChangeText={(t) => updateActive((cur) => ({ ...cur, title: t.slice(0, 40) }))}
            style={styles.titleInput}
            placeholder="검수 제목"
            placeholderTextColor={colors.ink4}
            accessibilityLabel="검수 제목"
          />
          <TextInput
            value={active.siteName}
            onChangeText={(t) => updateActive((cur) => ({ ...cur, siteName: t.slice(0, 60) }))}
            style={styles.siteInput}
            placeholder="현장 이름 (선택) — 예: 잠실 17평"
            placeholderTextColor={colors.ink4}
            accessibilityLabel="현장 이름"
          />
          <View style={styles.countRow}>
            <View style={styles.countCell}>
              <Text style={styles.countVal}>{counts.total}</Text>
              <Text style={styles.countLabel}>전체</Text>
            </View>
            <View style={styles.countDiv} />
            <View style={styles.countCell}>
              <Text style={styles.countVal}>{counts.open}</Text>
              <Text style={styles.countLabel}>남음</Text>
            </View>
            <View style={styles.countDiv} />
            <View style={styles.countCell}>
              <Text style={styles.countVal}>{counts.fixed}</Text>
              <Text style={styles.countLabel}>조치 완료</Text>
            </View>
          </View>
          <Text style={styles.meta}>{formatDefectTime(active.createdAt)} · 자동 저장됨</Text>
        </ToolCard>

        {/* 한 손 모드 — 찍고 말하고 추가 */}
        <ToolCard style={styles.addCard}>
          <SectionHead title="하자 찍기" right="사진 + 한마디" />

          <View style={styles.photoRow}>
            {photo ? (
              <Image source={{ uri: photo.uri }} style={styles.photoThumb} contentFit="cover" />
            ) : (
              <View style={styles.photoEmpty}>
                <Ionicons name="camera-outline" size={24} color={colors.ink3} />
                <Text style={styles.photoEmptyText}>사진 없음</Text>
              </View>
            )}
            <View style={styles.photoBtns}>
              <ActionBtn label="사진 찍기" icon="camera-outline" kind="primary" onPress={() => void pickPhoto('camera')} />
              <View style={styles.row}>
                <ActionBtn label="보관함" icon="images-outline" onPress={() => void pickPhoto('library')} style={styles.flexBtn} />
                {photo ? (
                  <ActionBtn label="빼기" icon="close-outline" kind="ghost" onPress={() => setPhoto(null)} style={styles.flexBtn} />
                ) : null}
              </View>
            </View>
          </View>

          <Text style={styles.stepLabel}>공정</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.processRow}>
            {DEFECT_PROCESSES.map((p) => {
              const on = process === p;
              return (
                <PressableScale
                  key={p}
                  onPress={() => {
                    tapHaptic();
                    setProcess(p);
                  }}
                  style={[styles.procChip, on && styles.procChipOn]}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${p} 공정`}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.procChipText, on && styles.procChipTextOn]}>{p}</Text>
                </PressableScale>
              );
            })}
          </ScrollView>

          <ToolField
            label="하자 내용 — 한마디 말하거나 글로 적기"
            value={description}
            onChange={setDescription}
            placeholder="예: 거실 왼쪽 벽 걸레받이 들뜸"
            multiline
            maxLength={200}
          />
          <VoiceNoteButton
            label="한마디 말하기 (받아쓰기)"
            onText={(text) => setDescription((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text).slice(0, 200))}
          />
          <ToolField label="위치 (선택)" value={location} onChange={setLocation} placeholder="예: 거실 왼쪽 벽 아래" maxLength={60} />

          <ActionBtn label="하자 추가" icon="add-circle-outline" kind="primary" onPress={submitDefect} />
        </ToolCard>

        <ToolCard>
          <SectionHead title="하자표" right={`${counts.total}건 · 남음 ${counts.open}`} />
          {counts.total === 0 ? (
            <EmptyBox icon="clipboard-outline" text="아직 찍은 하자가 없어요. 위에서 사진 한 장과 한마디로 첫 하자를 남겨 보세요." />
          ) : (
            groups.map((g) => (
              <View key={g.process} style={styles.group}>
                <View style={styles.groupHead}>
                  <View style={styles.groupDot} />
                  <Text style={styles.groupTitle}>{g.process}</Text>
                  <Text style={styles.groupCount}>{g.items.length}건</Text>
                </View>
                {g.items.map((it) => (
                  <DefectRow
                    key={it.id}
                    item={it}
                    onToggle={() => {
                      tapHaptic();
                      updateActive((cur) => toggleDefectFixed(cur, it.id));
                    }}
                    onDelete={() => updateActive((cur) => removeDefect(cur, it.id))}
                  />
                ))}
              </View>
            ))
          )}
        </ToolCard>

        <ToolCard>
          <View style={styles.row}>
            <ActionBtn label="하자표 복사" icon="copy-outline" onPress={() => void copySummary()} style={styles.flexBtn} />
            <ActionBtn label="공유" icon="share-outline" onPress={() => void shareSummary()} style={styles.flexBtn} />
          </View>
          <Text style={styles.hint}>공정별로 묶인 하자표 텍스트를 그대로 복사해 카톡·문자로 보낼 수 있어요.</Text>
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
          <Ionicons name="clipboard-outline" size={26} color={colors.limeInk} />
        </View>
        <Text style={styles.heroTitle}>한 손으로 찍고 말하면 하자표가 정리돼요</Text>
        <Text style={styles.heroBody}>
          사진 한 장과 한마디로 하자를 찍으면 공정별로 자동 정리된 하자표(번호·위치·내용·조치 체크)가 만들어져요.
        </Text>
        <ActionBtn label="새 검수 시작" icon="add-circle-outline" kind="primary" onPress={startNew} />
      </ToolCard>

      <View style={styles.listHead}>
        <Text style={styles.listTitle}>저장한 하자표</Text>
        <Text style={styles.listCount}>{inspections.length}개</Text>
      </View>
      {inspections.length === 0 ? (
        <EmptyBox icon="clipboard-outline" text="아직 저장한 하자표가 없어요. 첫 검수를 시작해 보세요." />
      ) : (
        inspections.map((insp) => {
          const c = defectCounts(insp.items);
          return (
            <View key={insp.id} style={styles.savedRow}>
              <Pressable onPress={() => openSaved(insp)} style={styles.savedMain} accessibilityRole="button" accessibilityLabel={`${insp.title} 열기`}>
                <View style={styles.savedIcon}>
                  <Ionicons name="clipboard-outline" size={20} color={colors.limeInk} />
                </View>
                <View style={styles.savedText}>
                  <Text style={styles.savedTitle} numberOfLines={1}>
                    {insp.title}
                  </Text>
                  <Text style={styles.savedMeta} numberOfLines={1}>
                    {insp.siteName ? `${insp.siteName} · ` : ''}총 {c.total}건 · 남음 {c.open} · 완료 {c.fixed}
                  </Text>
                </View>
              </Pressable>
              <Pressable onPress={() => confirmDeleteInspection(insp)} hitSlop={10} style={styles.savedDel} accessibilityLabel={`${insp.title} 삭제`}>
                <Ionicons name="trash-outline" size={18} color={colors.ink3} />
              </Pressable>
            </View>
          );
        })
      )}
    </>
  );
}

function DefectRow({ item, onToggle, onDelete }: { item: DefectItem; onToggle: () => void; onDelete: () => void }) {
  useThemeVersion();
  return (
    <View style={styles.defectRow}>
      <View style={styles.noBadge}>
        <Text style={styles.noText}>{item.no}</Text>
      </View>
      <View style={styles.defectBody}>
        {item.location.trim() ? <Text style={styles.defectLoc}>{item.location}</Text> : null}
        <Text style={styles.defectDesc}>{item.description}</Text>
        <View style={styles.defectBottom}>
          {item.photoUri ? <Image source={{ uri: item.photoUri }} style={styles.defectPhoto} contentFit="cover" /> : null}
          <PressableScale
            onPress={onToggle}
            style={[styles.fixBtn, item.fixed && styles.fixBtnOn]}
            haptic="light"
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.fixed }}
            accessibilityLabel={`${item.no}번 하자 조치 완료`}
          >
            <Ionicons
              name={item.fixed ? 'checkmark-circle' : 'ellipse-outline'}
              size={18}
              color={item.fixed ? colors.limeInk : colors.ink2}
            />
            <Text style={[styles.fixText, item.fixed && styles.fixTextOn]}>{item.fixed ? '조치 완료' : '남음'}</Text>
          </PressableScale>
        </View>
      </View>
      <Pressable onPress={onDelete} hitSlop={8} style={styles.defectDel} accessibilityLabel={`${item.no}번 하자 삭제`}>
        <Ionicons name="trash-outline" size={17} color={colors.ink3} />
      </Pressable>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    topRow: { flexDirection: 'row', gap: sp.sm },
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },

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
    siteInput: {
      minHeight: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 15.5,
      fontWeight: '700',
    },
    countRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    countCell: { flex: 1, alignItems: 'center' },
    countVal: { fontSize: 22, lineHeight: 28, fontWeight: '900', color: colors.limeInk },
    countLabel: { fontSize: 12.5, fontWeight: '700', color: colors.ink3, marginTop: 1 },
    countDiv: { width: 1, height: 26, backgroundColor: colors.line },
    meta: { fontSize: 13, fontWeight: '600', color: colors.ink3 },

    addCard: { borderColor: colors.limeLine },
    photoRow: { flexDirection: 'row', gap: sp.md, alignItems: 'center' },
    photoThumb: { width: 92, height: 92, borderRadius: radius.md, backgroundColor: colors.inset },
    photoEmpty: {
      width: 92,
      height: 92,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    photoEmptyText: { fontSize: 11.5, fontWeight: '700', color: colors.ink3 },
    photoBtns: { flex: 1, gap: sp.sm },

    stepLabel: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
    processRow: { gap: 8, paddingVertical: 2 },
    procChip: {
      minHeight: 42,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    procChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    procChipText: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    procChipTextOn: { color: colors.onLime },

    group: { gap: 8 },
    groupHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
    groupDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.lime },
    groupTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: colors.ink },
    groupCount: { fontSize: 13, fontWeight: '700', color: colors.ink3 },

    defectRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 11,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    noBadge: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    noText: { fontSize: 14.5, fontWeight: '900', color: colors.onLime },
    defectBody: { flex: 1, minWidth: 0, gap: 4 },
    defectLoc: { fontSize: 13, fontWeight: '800', color: colors.limeInk },
    defectDesc: { fontSize: 15.5, lineHeight: 22, fontWeight: '700', color: colors.ink },
    defectBottom: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
    defectPhoto: { width: 46, height: 46, borderRadius: 8, backgroundColor: colors.surface },
    fixBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 36,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    fixBtnOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    fixText: { fontSize: 13, fontWeight: '800', color: colors.ink2 },
    fixTextOn: { color: colors.limeInk },
    defectDel: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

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
    savedIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    savedText: { flex: 1, minWidth: 0 },
    savedTitle: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
    savedMeta: { fontSize: 12.5, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    savedDel: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  }),
);
