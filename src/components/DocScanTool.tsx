import React, { useCallback, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
  ScrollView,
} from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  docScanCopyText,
  docScanLineCount,
  docScanMeta,
  formatDocScanDate,
  splitNumberSegments,
  type DocScanRecord,
} from '@/domain/docScanStore';
import {
  deleteDocScanFromStore,
  docScanFileExists,
  loadStoredDocScans,
  saveDocScanFromResult,
} from '@/domain/docScanStorage';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { isDocumentScannerAvailable, scanDocumentPages } from '@/utils/documentScanner';
import { isDocumentOcrAvailable, recognizeDocumentPages } from '../../modules/laim-walk';

/**
 * 문서 스캔 · OCR 도구 본문 — /tool/docscan 전체 화면(ToolFrame) 안에서 연다.
 *
 *  1. 「문서 스캔 시작」 → expo-camera 의 시스템 문서 스캐너(VisionKit VNDocumentCameraViewController)
 *     가 테두리를 자동으로 잡아 펴고 여러 쪽을 찍는다 (expo-camera scanDocumentAsync · requestPdf).
 *  2. Vision OCR(modules/laim-walk recognizeDocumentPages · 빌드 23+)로 한국어 우선 + 영어 글자를 읽는다.
 *  3. 뽑은 글을 보여 주고 — 숫자·금액을 라임색으로 강조, 「금액 · 숫자」 카드에 큰 금액부터 모아 보여 준다.
 *  4. 「복사」·「글 공유」·「PDF 공유」, 그리고 최근 스캔 목록(이 기기 로컬 · AsyncStorage)에서 다시 열기·삭제.
 *
 *  · 빌드 23 이전 바이너리: 스캔 이미지·PDF 는 그대로 저장/공유되고 OCR 만 건너뛴다(안내 문구 표시).
 *  · 웹: /tool/[id] 가 SensorFallback 으로 먼저 막는다.
 *  · 번역은 하지 않는다 — 읽은 글 그대로, 숫자만 강조.
 */

type Phase = 'idle' | 'scan' | 'ocr' | 'save';

function HighlightedText({ text, selectable = true }: { text: string; selectable?: boolean }) {
  const lines = text.split(/\r?\n/);
  return (
    <Text selectable={selectable} style={s.ocrText}>
      {lines.map((line, li) => (
        <Text key={`l-${li}`}>
          {splitNumberSegments(line).map((seg, si) =>
            seg.kind === 'number' ? (
              <Text key={`s-${si}`} style={s.numText}>
                {seg.text}
              </Text>
            ) : (
              seg.text
            ),
          )}
          {li < lines.length - 1 ? '\n' : ''}
        </Text>
      ))}
    </Text>
  );
}

function ActionButton({
  icon,
  label,
  onPress,
  disabled,
  active,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  return (
    <PressableScale
      onPress={disabled ? undefined : onPress}
      style={[s.actionBtn, active && s.actionBtnOn, disabled && s.actionBtnOff]}
      haptic={disabled ? 'none' : 'light'}
      pressedScale={0.96}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
    >
      <Ionicons name={icon} size={18} color={disabled ? colors.ink4 : active ? colors.onLime : colors.limeInk} />
      <Text style={[s.actionText, active && s.actionTextOn, disabled && s.actionTextOff]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

export function DocScanTool() {
  useThemeVersion();
  const [phase, setPhase] = useState<Phase>('idle');
  const [result, setResult] = useState<DocScanRecord | null>(null);
  const [recent, setRecent] = useState<DocScanRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [viewerUri, setViewerUri] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const list = await loadStoredDocScans();
    setRecent(list);
    return list;
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadStoredDocScans()
        .then((list) => {
          if (alive) setRecent(list);
        })
        .catch(() => {});
      return () => {
        alive = false;
      };
    }, []),
  );

  const startScan = async () => {
    if (phase !== 'idle') return;
    tapHaptic();
    const prev = result;
    setNotice(null);
    setCopied(false);
    setResult(null);
    setPhase('scan');
    try {
      const scanned = await scanDocumentPages();
      if (!scanned.ok) {
        setPhase('idle');
        setResult(prev);
        if (scanned.reason === 'cancelled') return;
        if (scanned.reason === 'denied') {
          setNotice('카메라 권한이 없어요. 아이폰 설정 > 라임 에서 카메라를 허용해 주세요.');
        } else if (scanned.reason === 'unsupported') {
          setNotice('이 기기·빌드에서는 문서 스캔 카메라를 열 수 없어요. 빌드 23 이상에서 사용할 수 있어요.');
        } else {
          setNotice('문서 스캔 카메라를 열지 못했어요. 다시 한 번 눌러 주세요.');
        }
        return;
      }

      let ocrPages: { uri: string; text: string; lineCount: number; width?: number; height?: number }[] = [];
      let ocrText = '';
      let usedOcr = false;

      if (isDocumentOcrAvailable()) {
        setPhase('ocr');
        const ocr = await recognizeDocumentPages(scanned.pages);
        if (ocr.ok && ocr.pages.length > 0) {
          usedOcr = true;
          ocrText = ocr.text;
          ocrPages = ocr.pages.map((p) => ({
            uri: p.uri,
            text: p.text,
            lineCount: p.lineCount,
            width: p.width > 0 ? p.width : undefined,
            height: p.height > 0 ? p.height : undefined,
          }));
        }
      }

      setPhase('save');
      const record = await saveDocScanFromResult({
        pageUris: scanned.pages,
        pdfUri: scanned.pdfUri,
        ocrPages,
        text: ocrText,
        ocr: usedOcr,
      });
      setResult(record);
      setPhase('idle');
      await reload();
    } catch {
      setPhase('idle');
      setResult(prev);
      setNotice('문서를 저장하지 못했어요. 다시 한 번 눌러 주세요.');
    }
  };

  const copyText = async () => {
    if (!result?.text) return;
    tapHaptic();
    try {
      await Clipboard.setStringAsync(docScanCopyText(result));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setNotice('글을 복사하지 못했어요.');
    }
  };

  const shareText = async () => {
    if (!result?.text) return;
    tapHaptic();
    try {
      await Share.share({ message: docScanCopyText(result), title: result.title });
    } catch {
      // 공유 시트를 닫은 경우
    }
  };

  const sharePdf = async () => {
    if (!result?.pdfUri) return;
    tapHaptic();
    if (!docScanFileExists(result.pdfUri)) {
      setNotice('PDF 파일이 없어요. 다시 스캔해 주세요.');
      return;
    }
    try {
      await Share.share({ url: result.pdfUri, title: result.title });
    } catch {
      // 공유 시트를 닫은 경우
    }
  };

  const openRecent = (item: DocScanRecord) => {
    tapHaptic();
    setNotice(null);
    setCopied(false);
    setResult(item);
  };

  const confirmDelete = (item: DocScanRecord) => {
    tapHaptic();
    Alert.alert('스캔 삭제', `"${item.title}"을(를) 이 기기에서 삭제할까요?`, [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: () => {
          deleteDocScanFromStore(item.id)
            .then((next) => {
              setRecent(next);
              setResult((cur) => (cur && cur.id === item.id ? null : cur));
            })
            .catch(() => setNotice('삭제하지 못했어요.'));
        },
      },
    ]);
  };

  const busy = phase !== 'idle';

  return (
    <>
      {notice ? (
        <View style={s.noticeBox}>
          <Ionicons name="alert-circle-outline" size={18} color={colors.limeInk} />
          <Text style={s.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {busy ? (
        <View style={s.progressCard}>
          <ActivityIndicator color={colors.lime} size="large" />
          <Text style={s.progressTitle}>
            {phase === 'scan'
              ? '카메라를 준비하고 있어요'
              : phase === 'ocr'
                ? '글자를 읽고 있어요 (OCR)'
                : '스캔을 저장하고 있어요'}
          </Text>
          <Text style={s.progressSub}>
            {phase === 'scan'
              ? '문서가 화면 안에 들어오면 테두리를 잡아 줘요. 다 찍었으면 오른쪽 위 「저장」을 누르세요.'
              : phase === 'ocr'
                ? '한국어 글자와 숫자를 읽는 중이에요. 잠시만 기다려 주세요.'
                : '페이지 이미지와 PDF를 정리하고 있어요.'}
          </Text>
        </View>
      ) : result ? (
        <>
          <View style={s.card}>
            <View style={s.headRow}>
              <View style={s.headText}>
                <Text style={s.resultTitle} numberOfLines={1}>
                  {result.title}
                </Text>
                <Text style={s.resultMeta} numberOfLines={1}>
                  {formatDocScanDate(result.createdAt)} · {docScanMeta(result)}
                </Text>
              </View>
              <PressableScale
                onPress={startScan}
                style={s.againBtn}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel="새로 스캔"
              >
                <Ionicons name="camera-outline" size={16} color={colors.onLime} />
                <Text style={s.againBtnText}>새로 스캔</Text>
              </PressableScale>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.pageRow}
            >
              {result.pages.map((p, i) => (
                <Pressable
                  key={`${p.uri}-${i}`}
                  onPress={() => {
                    tapHaptic();
                    setViewerUri(p.uri);
                  }}
                  style={s.pageThumbWrap}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`${i + 1}쪽 크게 보기`}
                >
                  <Image source={{ uri: p.uri }} style={s.pageThumb} contentFit="cover" />
                  <View style={s.pageBadge}>
                    <Text style={s.pageBadgeText}>{i + 1}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>

            {!result.ocr ? (
              <View style={s.ocrOffBox}>
                <Ionicons name="information-circle-outline" size={18} color={colors.limeInk} />
                <Text style={s.ocrOffText}>
                  {isDocumentOcrAvailable()
                    ? '글자를 읽지 못했어요. 더 밝고 평평하게 다시 찍어 보세요. 스캔 이미지와 PDF는 그대로 저장됐어요.'
                    : '글자 인식(OCR)은 빌드 23 이상에서 돼요. 지금은 스캔 이미지와 PDF만 저장·공유할 수 있어요.'}
                </Text>
              </View>
            ) : null}

            <View style={s.actionRow}>
              <ActionButton
                icon={copied ? 'checkmark-outline' : 'copy-outline'}
                label={copied ? '복사됨' : '복사'}
                onPress={copyText}
                disabled={!result.text}
                active={copied}
              />
              <ActionButton
                icon="share-outline"
                label="글 공유"
                onPress={shareText}
                disabled={!result.text}
              />
              <ActionButton
                icon="document-attach-outline"
                label="PDF 공유"
                onPress={sharePdf}
                disabled={!result.pdfUri}
              />
            </View>
          </View>

          {result.amounts.length > 0 ? (
            <View style={s.card}>
              <View style={s.headRow}>
                <Text style={s.cardTitle}>금액 · 숫자</Text>
                <Text style={s.countText}>{result.amounts.length}개</Text>
              </View>
              <View style={s.amountWrap}>
                {result.amounts.map((a, i) => (
                  <View key={`${a}-${i}`} style={s.amountChip}>
                    <Text style={s.amountChipText}>{a}</Text>
                  </View>
                ))}
              </View>
              <Text style={s.hintText}>
                OCR로 읽은 숫자예요. 금액처럼 보이는 것(원·₩·콤마)을 큰 금액부터 보여 줘요. 계약·정산 전 원본과 꼭
                대조하세요.
              </Text>
            </View>
          ) : null}

          {result.text ? (
            <View style={s.card}>
              <View style={s.headRow}>
                <Text style={s.cardTitle}>읽은 글</Text>
                <Text style={s.countText}>{docScanLineCount(result)}줄</Text>
              </View>
              {result.pages.map((p, pi) =>
                p.text ? (
                  <View key={`text-${pi}`} style={pi > 0 ? s.pageTextNext : s.pageTextFirst}>
                    {result.pages.length > 1 ? <Text style={s.pageTextLabel}>{pi + 1}쪽</Text> : null}
                    <HighlightedText text={p.text} />
                  </View>
                ) : null,
              )}
              <Text style={s.hintText}>길게 눌러 일부만 선택해 복사할 수도 있어요.</Text>
            </View>
          ) : null}
        </>
      ) : (
        <View style={s.hero}>
          <View style={s.heroIcon}>
            <Ionicons name="document-text-outline" size={26} color={colors.limeInk} />
          </View>
          <Text style={s.heroTitle}>문서를 찍으면 글자와 금액을 뽑아 드려요</Text>
          <Text style={s.heroBody}>
            계약서 · 견적서 · 영수증 · 명함 · 자재 계산서를 카메라로 찍으면 테두리를 자동으로 맞춰 펴고, 한국어
            글자와 숫자를 읽어요.
          </Text>
          <PressableScale
            onPress={startScan}
            style={s.scanBtn}
            haptic="medium"
            pressedScale={0.97}
            accessibilityRole="button"
            accessibilityLabel="문서 스캔 시작"
          >
            <Ionicons name="camera-outline" size={22} color={colors.onLime} />
            <Text style={s.scanBtnText}>문서 스캔 시작</Text>
          </PressableScale>
          <Text style={s.privacyNote}>
            찍은 문서는 이 기기에만 저장돼요 · 한국어 글자 + 숫자 강조(번역 없음)
            {!isDocumentScannerAvailable() ? ' · 이 빌드에서는 스캔 카메라를 열 수 없어요' : ''}
          </Text>
        </View>
      )}

      {!busy ? (
        <>
          <View style={s.recentHead}>
            <Text style={s.sectionTitle}>최근 스캔</Text>
            <Text style={s.sectionCount}>{recent.length}개</Text>
          </View>

          {recent.length === 0 ? (
            <View style={s.emptyBox}>
              <Ionicons name="documents-outline" size={26} color={colors.ink3} />
              <Text style={s.emptyText}>아직 스캔한 문서가 없어요. 첫 문서를 찍어 보세요.</Text>
            </View>
          ) : (
            recent.map((item) => {
              const selected = result?.id === item.id;
              return (
                <PressableScale
                  key={item.id}
                  onPress={() => openRecent(item)}
                  style={[s.recentRow, selected && s.recentRowOn]}
                  haptic="light"
                  pressedScale={0.98}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.title} 다시 보기`}
                >
                  <View style={s.recentIcon}>
                    <Ionicons name="document-text-outline" size={20} color={colors.limeInk} />
                  </View>
                  <View style={s.recentText}>
                    <Text style={s.recentTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={s.recentMeta} numberOfLines={1}>
                      {formatDocScanDate(item.createdAt)} · {docScanMeta(item)}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => confirmDelete(item)}
                    hitSlop={12}
                    style={s.recentDelete}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title} 삭제`}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.ink3} />
                  </Pressable>
                </PressableScale>
              );
            })
          )}
        </>
      ) : null}

      <Modal visible={!!viewerUri} transparent animationType="fade" onRequestClose={() => setViewerUri(null)}>
        <View style={s.viewerRoot}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setViewerUri(null)} accessibilityLabel="닫기" />
          <Image source={{ uri: viewerUri ?? '' }} style={s.viewerImage} contentFit="contain" />
          <PressableScale
            onPress={() => setViewerUri(null)}
            style={s.viewerClose}
            haptic="light"
            accessibilityRole="button"
            accessibilityLabel="닫기"
          >
            <Ionicons name="close" size={24} color={colors.ink} />
          </PressableScale>
        </View>
      </Modal>
    </>
  );
}

const s = themedStyles(() =>
  StyleSheet.create({
    noticeBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      paddingVertical: sp.md,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    noticeText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.limeInk },

    hero: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.limeLine,
      padding: sp.lg,
      alignItems: 'center',
      gap: sp.sm,
    },
    heroIcon: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: { fontSize: 18, lineHeight: 25, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    heroBody: { fontSize: 14.5, lineHeight: 21, fontWeight: '500', color: colors.ink2, textAlign: 'center' },
    scanBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      alignSelf: 'stretch',
      minHeight: 54,
      marginTop: sp.sm,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    scanBtnText: { fontSize: 17, fontWeight: '800', color: colors.onLime },
    privacyNote: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: colors.ink3, textAlign: 'center' },

    progressCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.xl,
      alignItems: 'center',
      gap: sp.md,
    },
    progressTitle: { fontSize: 17.5, lineHeight: 24, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    progressSub: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.ink2, textAlign: 'center' },

    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: sp.lg,
      gap: sp.md,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    headText: { flex: 1, minWidth: 0 },
    cardTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
    countText: { fontSize: 13, fontWeight: '700', color: colors.limeInk },
    resultTitle: { fontSize: 18.5, lineHeight: 25, fontWeight: '800', color: colors.ink },
    resultMeta: { fontSize: 13, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    againBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      minHeight: 38,
      paddingHorizontal: 12,
      borderRadius: radius.pill,
      backgroundColor: colors.lime,
    },
    againBtnText: { fontSize: 13.5, fontWeight: '800', color: colors.onLime },

    pageRow: { gap: sp.sm, paddingRight: sp.sm },
    pageThumbWrap: { width: 92, height: 124, borderRadius: radius.md, overflow: 'hidden', backgroundColor: colors.inset },
    pageThumb: { width: '100%', height: '100%' },
    pageBadge: {
      position: 'absolute',
      left: 6,
      top: 6,
      minWidth: 22,
      height: 22,
      paddingHorizontal: 5,
      borderRadius: 11,
      backgroundColor: colors.lime,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pageBadgeText: { fontSize: 12, fontWeight: '800', color: colors.onLime },

    ocrOffBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 8,
      padding: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    ocrOffText: { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.ink2 },

    actionRow: { flexDirection: 'row', gap: sp.sm },
    actionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 46,
      paddingHorizontal: 6,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    actionBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    actionBtnOff: { borderColor: colors.cardBorder, backgroundColor: colors.inset },
    actionText: { fontSize: 14, fontWeight: '800', color: colors.limeInk },
    actionTextOn: { color: colors.onLime },
    actionTextOff: { color: colors.ink4 },

    amountWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    amountChip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    amountChipText: { fontSize: 15.5, fontWeight: '800', color: colors.limeInk },
    hintText: { fontSize: 12.5, lineHeight: 18, fontWeight: '500', color: colors.ink3 },

    pageTextFirst: { gap: 4 },
    pageTextNext: {
      gap: 4,
      paddingTop: sp.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    pageTextLabel: { fontSize: 12, fontWeight: '800', color: colors.limeInk },
    ocrText: { fontSize: 15.5, lineHeight: 23, fontWeight: '500', color: colors.ink },
    numText: { fontWeight: '800', color: colors.limeInk },

    recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: sp.sm },
    sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
    sectionCount: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
    emptyBox: {
      alignItems: 'center',
      gap: sp.sm,
      paddingVertical: sp.xl,
      paddingHorizontal: sp.lg,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      backgroundColor: colors.boxBg,
    },
    emptyText: { fontSize: 14, lineHeight: 20, fontWeight: '500', color: colors.ink3, textAlign: 'center' },
    recentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingVertical: 11,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    recentRowOn: { borderColor: colors.limeLine, backgroundColor: colors.limeDim },
    recentIcon: {
      width: 38,
      height: 38,
      borderRadius: 19,
      backgroundColor: colors.limeDim,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recentText: { flex: 1, minWidth: 0 },
    recentTitle: { fontSize: 15, fontWeight: '800', color: colors.ink },
    recentMeta: { fontSize: 12.5, fontWeight: '500', color: colors.ink3, marginTop: 2 },
    recentDelete: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },

    viewerRoot: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center' },
    viewerImage: { width: '100%', height: '86%' },
    viewerClose: {
      position: 'absolute',
      top: 56,
      right: 20,
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: colors.surface2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }),
);
