import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Camera, CameraView } from 'expo-camera';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import {
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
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
import { VoiceNoteButton } from '@/components/VoiceNoteButton';
import { tapHaptic } from '@/components/toolKit';
import {
  PIPE_KINDS,
  PIPE_MAP_STORE_KEY,
  appendPoint,
  cleanLines,
  createPipeMap,
  defaultPipeMapTitle,
  formatPipeMapTime,
  makeLine,
  normalizePoint,
  parsePipeMaps,
  pipeKindInfo,
  pipeMapSummary,
  removeLine,
  removePipeMapRecord,
  replaceLine,
  serializePipeMaps,
  setLineMemo,
  undoPoint,
  upsertPipeMap,
  type NormPoint,
  type PipeKindId,
  type PipeLine,
  type PipeMapRecord,
} from '@/domain/pipeMap';
import { loadStoreRaw, saveStoreRaw } from '@/domain/toolStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { pickToolPhoto } from '@/utils/toolPhoto';

/**
 * 8번 「배관·전선 지도」 — 가벽을 덮기 전 벽 사진 위에 배관(물)·전선(전기) 경로를 핀·선으로 긋고
 * 음성/글 메모를 남긴 뒤, 나중에 같은 자리에서 카메라로 겹쳐 보는(고스트) 도구.
 *
 *  · 사진을 찍거나 고르면 사진 위를 눌러 점을 찍어 선을 긋는다(종류: 급수·배수·전선·통신·가스).
 *  · 선마다 메모(글 또는 말로 적기 — 기존 받아쓰기 API)를 붙인다.
 *  · 기록은 자동 저장(AsyncStorage). 「복사」·「공유」로 요약을 보낸다.
 *  · 「겹쳐 보기(고스트)」 — 뒤 카메라 화면 위에 그 사진과 선을 원하는 진하기로 겹쳐 본다.
 */

const LINE_THICK = 4;

function Segment({
  a,
  b,
  w,
  h,
  color,
  dashed,
}: {
  a: NormPoint;
  b: NormPoint;
  w: number;
  h: number;
  color: string;
  dashed?: boolean;
}) {
  const x1 = a.x * w;
  const y1 = a.y * h;
  const dx = (b.x - a.x) * w;
  const dy = (b.y - a.y) * h;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return null;
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  return (
    <View
      pointerEvents="none"
      style={[
        styles.seg,
        {
          left: x1,
          top: y1 - LINE_THICK / 2,
          width: len,
          backgroundColor: dashed ? 'transparent' : color,
          borderColor: dashed ? color : undefined,
          borderTopWidth: dashed ? 2 : 0,
          transform: [{ rotate: `${deg}deg` }],
          transformOrigin: '0% 50%',
        } as never,
      ]}
    />
  );
}

function Dot({ p, w, h, color, n }: { p: NormPoint; w: number; h: number; color: string; n?: number }) {
  return (
    <View
      pointerEvents="none"
      style={[styles.dot, { left: p.x * w - 8, top: p.y * h - 8, backgroundColor: color }]}
    >
      {n !== undefined ? <Text style={styles.dotText}>{n}</Text> : null}
    </View>
  );
}

/** 사진 + 선 오버레이 — 그리기(편집)와 고스트 보기에서 함께 쓴다 */
function MapStage({
  map,
  draft,
  editable,
  onTap,
  opacity,
}: {
  map: PipeMapRecord;
  draft?: PipeLine | null;
  editable?: boolean;
  onTap?: (p: NormPoint) => void;
  opacity?: number;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const stageRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const aspect = map.photoWidth / Math.max(1, map.photoHeight);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize({ w: width, h: height });
  };

  const handlePress = (e: GestureResponderEvent) => {
    if (!editable || !onTap) return;
    const ne = e.nativeEvent as unknown as { locationX?: number; locationY?: number; pageX?: number; pageY?: number };
    const w = size.w;
    const h = size.h;
    if (!w || !h) return;
    if (typeof ne.locationX === 'number' && typeof ne.locationY === 'number') {
      onTap(normalizePoint({ x: ne.locationX / w, y: ne.locationY / h }));
      return;
    }
    const px = ne.pageX;
    const py = ne.pageY;
    if (typeof px === 'number' && typeof py === 'number') {
      stageRef.current?.measureInWindow((x, y, mw, mh) => {
        if (mw && mh) onTap(normalizePoint({ x: (px - x) / mw, y: (py - y) / mh }));
      });
    }
  };

  const lines = useMemo(() => cleanLines(map.lines), [map.lines]);

  return (
    <View ref={stageRef} onLayout={onLayout} style={[styles.stage, { aspectRatio: aspect, opacity: opacity ?? 1 }]}>
      <Pressable onPress={handlePress} style={StyleSheet.absoluteFill} accessibilityLabel="벽 사진 — 눌러서 경로 긋기">
      <Image source={{ uri: map.photoUri }} style={StyleSheet.absoluteFill} contentFit="fill" />
      {size.w > 0
        ? lines.map((line) => {
            const color = pipeKindInfo(line.kind).color;
            return (
              <View key={line.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
                {line.points.slice(1).map((p, i) => (
                  <Segment key={i} a={line.points[i]} b={p} w={size.w} h={size.h} color={color} />
                ))}
                {line.points.map((p, i) => (
                  <Dot key={`d${i}`} p={p} w={size.w} h={size.h} color={color} />
                ))}
              </View>
            );
          })
        : null}
      {size.w > 0 && draft && draft.points.length > 0 ? (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {draft.points.slice(1).map((p, i) => (
            <Segment
              key={`ds${i}`}
              a={draft.points[i]}
              b={p}
              w={size.w}
              h={size.h}
              color={pipeKindInfo(draft.kind).color}
              dashed
            />
          ))}
          {draft.points.map((p, i) => (
            <Dot key={`dd${i}`} p={p} w={size.w} h={size.h} color={pipeKindInfo(draft.kind).color} n={i + 1} />
          ))}
        </View>
      ) : null}
      {editable ? (
        <View pointerEvents="none" style={styles.stageHint}>
          <Text style={styles.stageHintText}>사진을 눌러 점 찍기</Text>
        </View>
      ) : null}
      </Pressable>
    </View>
  );
}

export function PipeMapTool() {
  useThemeVersion();
  const [maps, setMaps] = useState<PipeMapRecord[]>([]);
  const [active, setActive] = useState<PipeMapRecord | null>(null);
  const [draft, setDraft] = useState<PipeLine | null>(null);
  const [nextKind, setNextKind] = useState<PipeKindId>('water');
  const [editLineId, setEditLineId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ghost, setGhost] = useState(false);
  const [ghostCam, setGhostCam] = useState(false);
  const [ghostOpacity, setGhostOpacity] = useState(0.45);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef<PipeMapRecord | null>(null);
  activeRef.current = active;

  useEffect(() => {
    (async () => {
      const raw = await loadStoreRaw(PIPE_MAP_STORE_KEY);
      setMaps(parsePipeMaps(raw));
    })();
  }, []);

  /** 활성 지도를 목록에 자동 저장 */
  const persist = useCallback(async (map: PipeMapRecord) => {
    const clean: PipeMapRecord = { ...map, lines: cleanLines(map.lines) };
    setMaps((prev) => {
      const next = upsertPipeMap(prev, clean);
      void saveStoreRaw(PIPE_MAP_STORE_KEY, serializePipeMaps(next));
      return next;
    });
  }, []);

  const schedulePersist = useCallback(
    (map: PipeMapRecord) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void persist(map), 500);
    },
    [persist],
  );

  useEffect(() => {
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (activeRef.current) void persist(activeRef.current);
    };
  }, [persist]);

  const updateActive = useCallback(
    (updater: (m: PipeMapRecord) => PipeMapRecord) => {
      setActive((cur) => {
        if (!cur) return cur;
        const next = updater(cur);
        schedulePersist(next);
        return next;
      });
    },
    [schedulePersist],
  );

  const finishDraft = useCallback(
    (kindForNext?: PipeKindId) => {
      if (draft && draft.points.length > 0) {
        const finished = draft;
        updateActive((m) => replaceLine(m, finished));
        setEditLineId(finished.id);
      }
      setDraft(null);
      if (kindForNext) setNextKind(kindForNext);
    },
    [draft, updateActive],
  );

  const chooseKind = (kind: PipeKindId) => {
    tapHaptic();
    if (draft && draft.points.length > 0) {
      finishDraft(kind);
    } else {
      setNextKind(kind);
      if (draft) setDraft({ ...draft, kind });
    }
  };

  const onStageTap = (p: NormPoint) => {
    tapHaptic();
    if (!draft) {
      setDraft(appendPoint(makeLine(nextKind), p));
    } else {
      setDraft(appendPoint(draft, p));
    }
  };

  const newMap = async (source: 'camera' | 'library') => {
    tapHaptic();
    setNotice(null);
    const photo = await pickToolPhoto(source);
    if (!photo) {
      setNotice('사진을 가져오지 못했어요. 카메라·보관함 권한을 확인해 주세요.');
      return;
    }
    const now = Date.now();
    const map = createPipeMap({ now, photoUri: photo.uri, photoWidth: photo.width, photoHeight: photo.height });
    setActive(map);
    setDraft(null);
    setEditLineId(null);
    setNextKind('water');
    await persist(map);
  };

  const openSaved = (map: PipeMapRecord) => {
    tapHaptic();
    setNotice(null);
    setActive(map);
    setDraft(null);
    setEditLineId(null);
    setGhost(false);
  };

  const backToList = () => {
    tapHaptic();
    if (active) void persist({ ...active, lines: cleanLines(active.lines) });
    setActive(null);
    setDraft(null);
    setEditLineId(null);
  };

  const copySummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Clipboard.setStringAsync(pipeMapSummary({ ...active, lines: cleanLines(active.lines) }));
      setNotice('요약을 클립보드에 복사했어요.');
    } catch {
      setNotice('복사하지 못했어요.');
    }
  };

  const shareSummary = async () => {
    if (!active) return;
    tapHaptic();
    try {
      await Share.share({ message: pipeMapSummary({ ...active, lines: cleanLines(active.lines) }), title: active.title });
    } catch {
      /* 공유 시트 닫음 */
    }
  };

  const confirmDelete = (map: PipeMapRecord) => {
    tapHaptic();
    const doDelete = () => {
      setMaps((prev) => {
        const next = removePipeMapRecord(prev, map.id);
        void saveStoreRaw(PIPE_MAP_STORE_KEY, serializePipeMaps(next));
        return next;
      });
      if (active?.id === map.id) {
        setActive(null);
        setDraft(null);
      }
    };
    if (Platform.OS === 'web') {
      doDelete();
      return;
    }
    Alert.alert('지도 삭제', `"${map.title}"을(를) 이 기기에서 삭제할까요?`, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: doDelete },
    ]);
  };

  /** 겹쳐 보기 — 아이폰은 뒤 카메라 권한을 확인한 뒤 연다(거부되면 사진만 보여 준다) */
  const openGhost = async () => {
    tapHaptic();
    if (draft && draft.points.length > 0) finishDraft();
    if (Platform.OS === 'web') {
      setGhostCam(false);
      setGhost(true);
      return;
    }
    try {
      let perm = await Camera.getCameraPermissionsAsync();
      if (!perm.granted) perm = await Camera.requestCameraPermissionsAsync();
      setGhostCam(!!perm.granted);
      if (!perm.granted) setNotice('카메라 권한이 없어 사진만 겹쳐 볼게요. 아이폰 설정 > 라임 에서 카메라를 허용해 주세요.');
    } catch {
      setGhostCam(false);
    }
    setGhost(true);
  };

  const editLine = active?.lines.find((l) => l.id === editLineId) ?? null;

  /* ───── 활성 지도 편집 화면 ───── */
  if (active) {
    const cleanCount = cleanLines(active.lines).length;
    return (
      <>
        <View style={styles.topRow}>
          <ActionBtn label="목록으로" icon="chevron-back" kind="ghost" onPress={backToList} style={styles.flexBtn} />
          <ActionBtn label="겹쳐 보기" icon="eye-outline" onPress={() => void openGhost()} style={styles.flexBtn} />
        </View>

        {notice ? <NoticeBox text={notice} icon="checkmark-circle-outline" /> : null}

        <ToolCard>
          <TextInput
            value={active.title}
            onChangeText={(t) => updateActive((m) => ({ ...m, title: t.slice(0, 40) }))}
            style={styles.titleInput}
            placeholder={defaultPipeMapTitle(active.createdAt)}
            placeholderTextColor={colors.ink4}
            accessibilityLabel="지도 제목"
          />
          <Text style={styles.meta}>
            {formatPipeMapTime(active.createdAt)} · 경로 {cleanCount}개 · 자동 저장됨
          </Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.kindRow}>
            {PIPE_KINDS.map((k) => {
              const on = nextKind === k.id;
              return (
                <PressableScale
                  key={k.id}
                  onPress={() => chooseKind(k.id)}
                  style={[styles.kindChip, on && styles.kindChipOn]}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${k.label} 경로 그리기`}
                  accessibilityState={{ selected: on }}
                >
                  <View style={[styles.kindDot, { backgroundColor: k.color }]} />
                  <Text style={[styles.kindChipText, on && styles.kindChipTextOn]}>{k.label}</Text>
                </PressableScale>
              );
            })}
          </ScrollView>

          <MapStage map={active} draft={draft} editable onTap={onStageTap} />

          <View style={styles.row}>
            <ActionBtn
              label="되돌리기"
              icon="arrow-undo-outline"
              kind="ghost"
              disabled={!draft || draft.points.length === 0}
              onPress={() => setDraft((d) => (d ? undoPoint(d) : d))}
              style={styles.flexBtn}
            />
            <ActionBtn
              label={draft && draft.points.length > 0 ? `선 마침 (${draft.points.length}점)` : '점을 눌러 시작'}
              icon="checkmark-done-outline"
              disabled={!draft || draft.points.length === 0}
              onPress={() => finishDraft()}
              style={styles.flexBtn}
            />
          </View>
          <Text style={styles.hint}>
            종류를 고르고 사진 위를 눌러 점을 이어 가세요. 다른 종류를 누르면 지금 선은 마무리되고 새 선이 시작돼요.
          </Text>
        </ToolCard>

        <ToolCard>
          <SectionHead title="그은 경로" right={`${cleanCount}개`} />
          {cleanCount === 0 ? (
            <EmptyBox icon="git-commit-outline" text="아직 그은 경로가 없어요. 사진 위를 눌러 첫 점을 찍어 보세요." />
          ) : (
            cleanLines(active.lines).map((line, i) => {
              const k = pipeKindInfo(line.kind);
              const on = editLineId === line.id;
              return (
                <View key={line.id} style={[styles.lineRow, on && styles.lineRowOn]}>
                  <Pressable
                    onPress={() => {
                      tapHaptic();
                      setEditLineId(on ? null : line.id);
                    }}
                    style={styles.lineMain}
                    accessibilityRole="button"
                    accessibilityLabel={`${i + 1}번 ${k.label} 경로 메모 편집`}
                  >
                    <View style={[styles.kindDot, { backgroundColor: k.color }]} />
                    <View style={styles.lineTextWrap}>
                      <Text style={styles.lineTitle}>
                        {i + 1}. {k.label} · 점 {line.points.length}개
                      </Text>
                      <Text style={styles.lineMemo} numberOfLines={1}>
                        {line.memo.trim() ? line.memo : '메모 없음 — 눌러서 적기'}
                      </Text>
                    </View>
                    <Ionicons name={on ? 'chevron-up' : 'create-outline'} size={18} color={colors.ink3} />
                  </Pressable>
                  {on ? (
                    <View style={styles.lineEdit}>
                      <TextInput
                        value={line.memo}
                        onChangeText={(t) => updateActive((m) => replaceLine(m, setLineMemo(line, t)))}
                        placeholder="예: 싱크대 급수 — 벽 왼쪽 30cm"
                        placeholderTextColor={colors.ink4}
                        style={styles.memoInput}
                        multiline
                        maxLength={200}
                      />
                      <VoiceNoteButton
                        label="말로 메모 적기"
                        onText={(text) => updateActive((m) => replaceLine(m, setLineMemo(line, text.slice(0, 200))))}
                      />
                      <ActionBtn
                        label="이 경로 지우기"
                        icon="trash-outline"
                        kind="ghost"
                        onPress={() => {
                          updateActive((m) => removeLine(m, line.id));
                          setEditLineId(null);
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </ToolCard>

        <ToolCard>
          <ToolField
            label="벽 메모 (선택)"
            value={active.note}
            onChange={(t) => updateActive((m) => ({ ...m, note: t.slice(0, 200) }))}
            placeholder="예: 거실 왼쪽 벽 — 덮기 전 촬영, 수전 위치 왼쪽 30cm"
            multiline
            maxLength={200}
          />
          <WarnBox text="사진 위에 직접 그린 참고 지도예요. 타공·철거 전에는 배관·전선 탐지기로 한 번 더 확인하세요." />
          <View style={styles.row}>
            <ActionBtn label="복사" icon="copy-outline" onPress={() => void copySummary()} style={styles.flexBtn} />
            <ActionBtn label="공유" icon="share-outline" onPress={() => void shareSummary()} style={styles.flexBtn} />
          </View>
        </ToolCard>

        {/* 겹쳐 보기(고스트) — 카메라 위에 저장한 사진·선을 진하기 조절해 겹쳐 본다 */}
        <Modal visible={ghost} animationType="fade" onRequestClose={() => setGhost(false)}>
          <View style={styles.ghostRoot}>
            {ghostCam ? (
              <CameraView style={StyleSheet.absoluteFill} facing="back" />
            ) : (
              <View style={styles.ghostWebBg}>
                <Text style={styles.ghostWebText}>
                  {Platform.OS === 'web' ? '웹에서는 카메라 대신 사진만 겹쳐 볼 수 있어요' : '카메라를 쓸 수 없어 사진만 보여요'}
                </Text>
              </View>
            )}
            <View style={styles.ghostStageWrap} pointerEvents="box-none">
              <MapStage map={active} opacity={ghostOpacity} />
            </View>
            <View style={styles.ghostBar}>
              <Text style={styles.ghostTitle} numberOfLines={1}>
                {active.title} · 진하기 {Math.round(ghostOpacity * 100)}%
              </Text>
              <Text style={styles.ghostHint}>같은 자리에서 카메라로 벽을 비추며 사진·선을 겹쳐 보세요.</Text>
              <View style={styles.ghostBtns}>
                <PressableScale
                  onPress={() => setGhostOpacity((v) => Math.max(0, Math.round((v - 0.1) * 10) / 10))}
                  style={styles.ghostBtn}
                  haptic="light"
                  accessibilityLabel="사진 흐리게"
                >
                  <Ionicons name="remove" size={22} color="#FFFFFF" />
                </PressableScale>
                <PressableScale
                  onPress={() => setGhostOpacity((v) => Math.min(0.95, Math.round((v + 0.1) * 10) / 10))}
                  style={styles.ghostBtn}
                  haptic="light"
                  accessibilityLabel="사진 진하게"
                >
                  <Ionicons name="add" size={22} color="#FFFFFF" />
                </PressableScale>
                <PressableScale
                  onPress={() => setGhost(false)}
                  style={[styles.ghostBtn, styles.ghostClose]}
                  haptic="medium"
                  accessibilityLabel="겹쳐 보기 닫기"
                >
                  <Ionicons name="close" size={22} color="#FFFFFF" />
                </PressableScale>
              </View>
            </View>
          </View>
        </Modal>
      </>
    );
  }

  /* ───── 목록 + 새 지도 ───── */
  return (
    <>
      {notice ? <NoticeBox text={notice} /> : null}
      <ToolCard>
        <View style={styles.heroIcon}>
          <Ionicons name="git-network-outline" size={26} color={colors.limeInk} />
        </View>
        <Text style={styles.heroTitle}>가벽 덮기 전, 배관·전선 자리를 사진에 그려 두세요</Text>
        <Text style={styles.heroBody}>
          벽 사진을 찍고 물·전기 경로를 눌러서 그은 뒤 메모를 남겨요. 나중에 같은 자리에서 카메라로 겹쳐 보면 어디를
          피해야 하는지 바로 보여요.
        </Text>
        <View style={styles.row}>
          <ActionBtn label="카메라로 찍기" icon="camera-outline" kind="primary" onPress={() => void newMap('camera')} style={styles.flexBtn} />
          <ActionBtn label="보관함에서" icon="images-outline" onPress={() => void newMap('library')} style={styles.flexBtn} />
        </View>
      </ToolCard>

      <View style={styles.listHead}>
        <Text style={styles.listTitle}>저장한 지도</Text>
        <Text style={styles.listCount}>{maps.length}개</Text>
      </View>
      {maps.length === 0 ? (
        <EmptyBox icon="map-outline" text="아직 저장한 배관·전선 지도가 없어요. 첫 벽 사진을 찍어 보세요." />
      ) : (
        maps.map((map) => (
          <View key={map.id} style={styles.savedRow}>
            <Pressable onPress={() => openSaved(map)} style={styles.savedMain} accessibilityRole="button" accessibilityLabel={`${map.title} 열기`}>
              <Image source={{ uri: map.photoUri }} style={styles.savedThumb} contentFit="cover" />
              <View style={styles.lineTextWrap}>
                <Text style={styles.savedTitle} numberOfLines={1}>
                  {map.title}
                </Text>
                <Text style={styles.savedMeta} numberOfLines={1}>
                  {formatPipeMapTime(map.createdAt)} · 경로 {cleanLines(map.lines).length}개
                </Text>
              </View>
            </Pressable>
            <Pressable onPress={() => confirmDelete(map)} hitSlop={10} style={styles.savedDel} accessibilityLabel={`${map.title} 삭제`}>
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

    kindRow: { gap: 8, paddingVertical: 2 },
    kindChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 42,
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    kindChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    kindChipText: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    kindChipTextOn: { color: colors.onLime },
    kindDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: colors.bg },

    stage: {
      width: '100%',
      borderRadius: radius.lg,
      overflow: 'hidden',
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    seg: {
      position: 'absolute',
      height: LINE_THICK,
      borderRadius: LINE_THICK / 2,
      shadowColor: '#000000',
      shadowOpacity: 0.75,
      shadowRadius: 3,
      shadowOffset: { width: 0, height: 0 },
      elevation: 3,
    },
    dot: {
      position: 'absolute',
      width: 16,
      height: 16,
      borderRadius: 8,
      borderWidth: 2,
      borderColor: '#FFFFFF',
      alignItems: 'center',
      justifyContent: 'center',
    },
    dotText: { fontSize: 9, lineHeight: 11, fontWeight: '900', color: '#FFFFFF' },
    stageHint: {
      position: 'absolute',
      left: 10,
      bottom: 10,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(0,0,0,0.62)',
    },
    stageHintText: { fontSize: 12, fontWeight: '800', color: '#FFFFFF' },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.ink3 },

    lineRow: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    lineRowOn: { borderColor: colors.limeLine },
    lineMain: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, minHeight: 58 },
    lineTextWrap: { flex: 1, minWidth: 0 },
    lineTitle: { fontSize: 15, lineHeight: 21, fontWeight: '800', color: colors.ink },
    lineMemo: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3, marginTop: 1 },
    lineEdit: { gap: 8, paddingHorizontal: 12, paddingBottom: 12, paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
    memoInput: {
      minHeight: 62,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 11,
      paddingVertical: 8,
      color: colors.ink,
      fontSize: 15.5,
      fontWeight: '600',
      textAlignVertical: 'top',
    },

    ghostRoot: { flex: 1, backgroundColor: '#000000' },
    ghostWebBg: { position: 'absolute', left: 0, right: 0, top: 48, alignItems: 'center', paddingHorizontal: 24 },
    ghostWebText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF', textAlign: 'center' },
    ghostStageWrap: {
      position: 'absolute',
      left: 12,
      right: 12,
      top: 108,
      bottom: 170,
      alignItems: 'center',
      justifyContent: 'center',
    },
    ghostBar: {
      position: 'absolute',
      left: 16,
      right: 16,
      bottom: 34,
      padding: 16,
      borderRadius: radius.xl,
      backgroundColor: 'rgba(0,0,0,0.72)',
      gap: 6,
    },
    ghostTitle: { fontSize: 16, fontWeight: '800', color: '#FFFFFF' },
    ghostHint: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: '#E6E6E6' },
    ghostBtns: { flexDirection: 'row', gap: 10, marginTop: 6 },
    ghostBtn: {
      flex: 1,
      minHeight: 50,
      borderRadius: radius.md,
      backgroundColor: 'rgba(255,255,255,0.16)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    ghostClose: { backgroundColor: 'rgba(255,255,255,0.30)' },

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
    savedMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, minHeight: 72 },
    savedThumb: { width: 52, height: 52, borderRadius: 10, backgroundColor: colors.inset },
    savedTitle: { fontSize: 15.5, fontWeight: '800', color: colors.ink },
    savedMeta: { fontSize: 12.5, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    savedDel: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  }),
);
