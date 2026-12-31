import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionBtn, EmptyBox, NoticeBox, SectionHead, ToolCard, ToolField, WarnBox } from '@/components/FieldToolBits';
import { PressableScale } from '@/components/PressableScale';
import { tapHaptic } from '@/components/toolKit';
import {
  ApiClientError,
  apiCreateSiteLedgerEntry,
  apiListSites,
  getStoredToken,
} from '@/api/client';
import {
  EXPENSE_KINDS,
  RECEIPT_MEMO_MAX,
  RECEIPT_TITLE_MAX,
  draftToForm,
  emptyReceiptDraft,
  formToLedgerPayload,
  formatWon,
  parseReceiptText,
  validateReceiptForm,
  type ReceiptDraft,
  type ReceiptForm,
} from '@/domain/receiptExpense';
import type { LedgerKind } from '@/domain/siteMoney';
import type { SiteSummary } from '@/domain/sites';
import { colors, radius, sp, themedStyles, useThemeVersion } from '@/theme/tokens';
import { isDocumentScannerAvailable, scanDocumentPages } from '@/utils/documentScanner';
import { pickToolPhoto } from '@/utils/toolPhoto';
import { isDocumentOcrAvailable, recognizeDocumentPages } from '../../modules/laim-walk';

/**
 * 14번 「영수증 → 현장 지출」 — 영수증을 찍으면(문서 스캔 OCR) 날짜·상호·품목·금액 초안을 뽑고,
 * 고른 현장의 돈 원장 지출(자재비·기타 지출·인건비)에 저장한다.
 *
 *  1) 「영수증 찍기」 — 아이폰 문서 스캐너(VisionKit)로 펴서 찍고 Vision OCR(빌드 23+)로 글을 읽는다.
 *     · 웹·구형 빌드·OCR 실패 → 사진만 붙이거나 「글 붙여넣기」·직접 입력으로 채운다(폴백).
 *  2) parseReceiptText 로 초안(날짜·상호·품목·합계)을 뽑아 아래 폼에 채운다 — 저장 전에 마음대로 고친다.
 *  3) 현장 고르기 — 내가 관리자(owner)인 현장만 (돈 원장은 관리자 전용).
 *  4) 「현장 지출에 저장」 → POST /api/sites/:id/ledger (종류·내역·금액·날짜·메모).
 */

type Phase = 'idle' | 'scan' | 'ocr';

export function ReceiptTool() {
  useThemeVersion();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<string | null>(null);
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [form, setForm] = useState<ReceiptForm>(() => draftToForm(emptyReceiptDraft()));
  const [sites, setSites] = useState<SiteSummary[]>([]);
  const [sitesState, setSitesState] = useState<'idle' | 'loading' | 'ok' | 'need_login' | 'error'>('idle');
  const [siteId, setSiteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<{ siteTitle: string; siteId: string; title: string; amount: number } | null>(null);

  const loadSites = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setSites([]);
      setSitesState('need_login');
      return;
    }
    setSitesState('loading');
    try {
      const res = await apiListSites(token);
      const list = Array.isArray(res.sites) ? res.sites : [];
      // 돈 원장은 현장 관리자(owner)만 — 관리자인 현장만 고른다
      const owners = list.filter((s) => s.role === 'owner');
      setSites(owners);
      setSitesState('ok');
      setSiteId((cur) => (cur && owners.some((s) => s.id === cur) ? cur : null));
    } catch (err) {
      if (err instanceof ApiClientError && (err.status === 401 || err.status === 403)) {
        setSitesState('need_login');
      } else {
        setSitesState('error');
      }
    }
  }, []);

  useEffect(() => {
    void loadSites();
  }, [loadSites]);

  const patchForm = (patch: Partial<ReceiptForm>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    if (saved) setSaved(null);
  };

  const applyDraft = (next: ReceiptDraft) => {
    setDraft(next);
    setForm(draftToForm(next));
    setSaved(null);
  };

  const startScan = async () => {
    if (phase !== 'idle') return;
    tapHaptic();
    setNotice(null);
    setSaved(null);
    if (Platform.OS !== 'web' && isDocumentScannerAvailable()) {
      setPhase('scan');
      try {
        const scanned = await scanDocumentPages();
        if (!scanned.ok) {
          setPhase('idle');
          if (scanned.reason === 'cancelled') return;
          setNotice(
            scanned.reason === 'denied'
              ? '카메라 권한이 없어요. 아이폰 설정 > 라임 에서 카메라를 허용해 주세요.'
              : '영수증 카메라를 열지 못했어요. 사진 고르기나 직접 입력을 써 주세요.',
          );
          return;
        }
        setPhotoUri(scanned.pages[0] ?? null);
        let text = '';
        if (isDocumentOcrAvailable()) {
          setPhase('ocr');
          const ocr = await recognizeDocumentPages(scanned.pages);
          if (ocr.ok) text = ocr.text;
        }
        setPhase('idle');
        setOcrText(text);
        if (text.trim()) {
          applyDraft(parseReceiptText(text));
          setNotice('영수증에서 초안을 뽑았어요. 저장 전에 아래에서 확인·수정하세요.');
        } else {
          applyDraft(emptyReceiptDraft());
          setNotice('글자를 읽지 못했어요. 아래에 직접 적거나 OCR 글을 붙여넣어 주세요.');
          setPasteOpen(true);
        }
      } catch {
        setPhase('idle');
        setNotice('영수증을 불러오지 못했어요. 다시 한 번 시도해 주세요.');
      }
      return;
    }

    // 웹·구형 빌드 — 사진만 붙이고 직접 입력(또는 OCR 글 붙여넣기)
    const photo = await pickToolPhoto('library');
    if (photo) {
      setPhotoUri(photo.uri);
      applyDraft(emptyReceiptDraft());
      setNotice('사진을 붙였어요. 글 읽기는 아이폰 앱에서 되고, 지금은 OCR 글을 붙여넣거나 아래에 직접 적어 주세요.');
      setPasteOpen(true);
    } else {
      setNotice('사진을 고르지 않았어요. 글 붙여넣기나 직접 입력을 써 주세요.');
    }
  };

  const parsePasted = () => {
    tapHaptic();
    const text = pasteText.trim();
    if (!text) {
      setNotice('붙여넣을 영수증 글(OCR 결과)을 먼저 넣어 주세요.');
      return;
    }
    setOcrText(text);
    applyDraft(parseReceiptText(text));
    setPasteOpen(false);
    setNotice('붙여넣은 글에서 초안을 뽑았어요. 저장 전에 확인·수정하세요.');
  };

  const resetAll = () => {
    tapHaptic();
    setPhotoUri(null);
    setOcrText('');
    setPasteText('');
    setDraft(null);
    setForm(draftToForm(emptyReceiptDraft()));
    setNotice(null);
    setSaved(null);
  };

  const save = async () => {
    if (busy) return;
    tapHaptic();
    const errors = validateReceiptForm(form, siteId);
    if (errors.length) {
      setNotice(errors[0]);
      return;
    }
    const token = getStoredToken();
    if (!token) {
      setNotice('로그인이 필요해요. 로그인하면 고른 현장의 지출에 바로 넣을 수 있어요.');
      return;
    }
    const payload = formToLedgerPayload(form);
    if (!payload || !siteId) {
      setNotice('저장할 내용을 다시 확인해 주세요.');
      return;
    }
    const site = sites.find((s) => s.id === siteId);
    setBusy(true);
    setNotice(null);
    try {
      await apiCreateSiteLedgerEntry(token, siteId, payload);
      setSaved({
        siteTitle: site?.title ?? '현장',
        siteId,
        title: payload.title,
        amount: payload.amount,
      });
      setNotice(`"${payload.title}" ${formatWon(payload.amount)}을(를) 「${site?.title ?? '현장'}」 지출에 넣었어요.`);
    } catch (err) {
      setNotice(err instanceof ApiClientError ? err.message : '현장 지출에 넣지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  };

  const itemSum = useMemo(() => (draft?.items ?? []).reduce((s, it) => s + it.amount, 0), [draft]);
  const busyScan = phase !== 'idle';

  return (
    <>
      {notice ? <NoticeBox text={notice} icon={saved ? 'checkmark-circle-outline' : 'information-circle-outline'} /> : null}

      {saved ? (
        <ToolCard style={styles.savedCard}>
          <SectionHead title="현장 지출에 저장됨" right={`${saved.siteTitle}`} />
          <Text style={styles.savedLine}>
            {saved.title} · {formatWon(saved.amount)}
          </Text>
          <ActionBtn
            label="현장 돈 원장 열어 보기"
            icon="open-outline"
            kind="primary"
            onPress={() => router.push(`/site/${saved.siteId}` as never)}
          />
        </ToolCard>
      ) : null}

      <ToolCard>
        <SectionHead title="1. 영수증 찍기" right="문서 스캔 OCR" />
        {busyScan ? (
          <View style={styles.progressBox}>
            <ActivityIndicator color={colors.limeInk} size="large" />
            <Text style={styles.progressTitle}>{phase === 'scan' ? '영수증 카메라를 준비하고 있어요' : '글자를 읽고 있어요 (OCR)'}</Text>
            <Text style={styles.progressSub}>
              {phase === 'scan' ? '영수증이 화면 안에 들어오면 테두리를 잡아 줘요. 다 찍었으면 오른쪽 위 「저장」을 누르세요.' : '날짜·상호·품목·금액을 찾는 중이에요.'}
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.photoRow}>
              {photoUri ? (
                <Image source={{ uri: photoUri }} style={styles.photoThumb} contentFit="cover" />
              ) : (
                <View style={styles.photoEmpty}>
                  <Ionicons name="receipt-outline" size={26} color={colors.ink3} />
                  <Text style={styles.photoEmptyText}>영수증 사진</Text>
                </View>
              )}
              <View style={styles.photoBtns}>
                <ActionBtn
                  label={Platform.OS === 'web' ? '영수증 사진 고르기' : '영수증 찍기'}
                  icon="camera-outline"
                  kind="primary"
                  onPress={() => void startScan()}
                />
                <View style={styles.row}>
                  <ActionBtn
                    label="글 붙여넣기"
                    icon="clipboard-outline"
                    kind="ghost"
                    onPress={() => {
                      tapHaptic();
                      setPasteOpen((v) => !v);
                    }}
                    style={styles.flexBtn}
                  />
                  <ActionBtn label="비우기" icon="refresh-outline" kind="ghost" onPress={resetAll} style={styles.flexBtn} />
                </View>
              </View>
            </View>
            {pasteOpen ? (
              <View style={styles.pasteBox}>
                <Text style={styles.pasteLabel}>영수증에서 읽은 글을 붙여넣으세요 (여러 줄 가능)</Text>
                <TextInput
                  value={pasteText}
                  onChangeText={setPasteText}
                  placeholder="예) 갓성한양철\n2026-12-30 14:32\n타일 600x600 30,000 2 60,000\n합계 84,000원"
                  placeholderTextColor={colors.ink4}
                  style={styles.pasteInput}
                  multiline
                />
                <ActionBtn label="초안 뽑기" icon="sparkles-outline" onPress={parsePasted} />
              </View>
            ) : null}
            {ocrText ? (
              <Text style={styles.ocrMeta} numberOfLines={2}>
                읽은 글 {ocrText.split(/\r?\n/).filter((l) => l.trim()).length}줄 · {ocrText.length}자
              </Text>
            ) : null}
            <Text style={styles.hint}>
              영수증 찍기·글자 읽기(OCR)는 아이폰 앱(빌드 23 이상)에서 돼요. 웹·구형 빌드는 글 붙여넣기나 아래 직접 입력으로 채워요.
            </Text>
          </>
        )}
      </ToolCard>

      {draft && (draft.items.length > 0 || draft.vendor || draft.total !== null) ? (
        <ToolCard>
          <SectionHead
            title="영수증에서 찾은 것"
            right={draft.total !== null ? formatWon(draft.total) : itemSum > 0 ? formatWon(itemSum) : undefined}
          />
          <Text style={styles.draftMeta}>
            {[draft.date, draft.time, draft.vendor].filter(Boolean).join(' · ') || '날짜·상호를 찾지 못했어요'}
          </Text>
          {draft.items.length > 0 ? (
            draft.items.map((it, i) => (
              <View key={`${it.name}-${i}`} style={styles.itemRow}>
                <Text style={styles.itemName} numberOfLines={1}>
                  {it.name}
                </Text>
                <Text style={styles.itemAmount}>{formatWon(it.amount)}</Text>
              </View>
            ))
          ) : (
            <Text style={styles.hint}>품목 줄을 찾지 못했어요. 아래 내역 이름·금액을 직접 적어 주세요.</Text>
          )}
          <Text style={styles.hint}>OCR로 읽은 초안이라 틀릴 수 있어요. 저장 전에 아래에서 고쳐 주세요.</Text>
        </ToolCard>
      ) : null}

      <ToolCard>
        <SectionHead title="2. 저장 전 확인 · 수정" right="직접 고쳐도 돼요" />
        <ToolField
          label="내역 이름 (상호·품목)"
          value={form.title}
          onChange={(t) => patchForm({ title: t.slice(0, RECEIPT_TITLE_MAX) })}
          placeholder="예: 갓성한양철 타일"
          maxLength={RECEIPT_TITLE_MAX}
        />
        <View style={styles.row}>
          <View style={styles.flexBtn}>
            <ToolField label="금액 (원)" value={form.amountText} onChange={(t) => patchForm({ amountText: t })} placeholder="84000" keyboardType="number-pad" />
          </View>
          <View style={styles.flexBtn}>
            <ToolField label="날짜 (YYYY-MM-DD)" value={form.date} onChange={(t) => patchForm({ date: t })} placeholder="2026-12-30" maxLength={10} />
          </View>
        </View>
        <Text style={styles.stepLabel}>지출 종류</Text>
        <View style={styles.kindRow}>
          {EXPENSE_KINDS.map((k) => {
            const on = form.kind === k.id;
            return (
              <PressableScale
                key={k.id}
                onPress={() => {
                  tapHaptic();
                  patchForm({ kind: k.id as LedgerKind });
                }}
                style={[styles.kindChip, on && styles.kindChipOn]}
                haptic="light"
                accessibilityRole="button"
                accessibilityLabel={`${k.label} 지출`}
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.kindChipText, on && styles.kindChipTextOn]}>{k.label}</Text>
              </PressableScale>
            );
          })}
        </View>
        <ToolField
          label="메모 (품목 · 상호)"
          value={form.memo}
          onChange={(t) => patchForm({ memo: t.slice(0, RECEIPT_MEMO_MAX) })}
          placeholder="예: 타일 600x600 60,000원 / 줄눈 시멘트 24,000원"
          multiline
          maxLength={RECEIPT_MEMO_MAX}
        />
        {draft?.time ? (
          <Text style={styles.hint}>
            영수증 시각 {draft.time} · 상호 {draft.vendor ?? '—'}
          </Text>
        ) : null}
      </ToolCard>

      <ToolCard>
        <SectionHead title="3. 넣을 현장 고르기" right={sitesState === 'ok' ? `${sites.length}곳` : undefined} />
        {sitesState === 'loading' ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={colors.limeInk} size="small" />
            <Text style={styles.hint}>현장 목록을 불러오는 중…</Text>
          </View>
        ) : sitesState === 'need_login' ? (
          <>
            <EmptyBox icon="log-in-outline" text="로그인하면 내가 관리자인 현장 목록이 여기에 나와요. 로그인 전에는 초안만 확인할 수 있어요." />
            <ActionBtn label="다시 불러오기" icon="refresh-outline" kind="ghost" onPress={() => void loadSites()} />
          </>
        ) : sitesState === 'error' ? (
          <>
            <EmptyBox icon="cloud-offline-outline" text="현장 목록을 불러오지 못했어요. 인터넷 연결을 확인해 주세요." />
            <ActionBtn label="다시 불러오기" icon="refresh-outline" kind="ghost" onPress={() => void loadSites()} />
          </>
        ) : sites.length === 0 ? (
          <EmptyBox icon="business-outline" text="내가 관리자인 현장이 없어요. 현장 노트에서 현장을 먼저 만들어 주세요." />
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.siteRow}>
            {sites.map((s) => {
              const on = siteId === s.id;
              return (
                <PressableScale
                  key={s.id}
                  onPress={() => {
                    tapHaptic();
                    setSiteId(on ? null : s.id);
                    if (saved) setSaved(null);
                  }}
                  style={[styles.siteChip, on && styles.siteChipOn]}
                  haptic="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${s.title} 현장 고르기`}
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[styles.siteChipText, on && styles.siteChipTextOn]} numberOfLines={1}>
                    {s.title}
                  </Text>
                  {s.address ? (
                    <Text style={[styles.siteChipSub, on && styles.siteChipTextOn]} numberOfLines={1}>
                      {s.address}
                    </Text>
                  ) : null}
                </PressableScale>
              );
            })}
          </ScrollView>
        )}

        <ActionBtn
          label={busy ? '현장 지출에 넣는 중…' : '현장 지출에 저장'}
          icon="save-outline"
          kind="primary"
          disabled={busy}
          onPress={() => void save()}
        />
        <WarnBox text="저장하면 고른 현장의 돈 원장에 지출로 바로 들어가요. 금액·날짜·종류를 한 번 더 확인하고 눌러 주세요." />
      </ToolCard>
    </>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    row: { flexDirection: 'row', gap: sp.sm },
    flexBtn: { flex: 1 },
    hint: { fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.ink3 },
    stepLabel: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: colors.ink3 },

    savedCard: { borderColor: colors.limeLine },
    savedLine: { fontSize: 17, fontWeight: '800', color: colors.ink },

    progressBox: {
      alignItems: 'center',
      gap: sp.sm,
      paddingVertical: sp.xl,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    progressTitle: { fontSize: 17, fontWeight: '800', color: colors.ink, textAlign: 'center' },
    progressSub: { fontSize: 13.5, lineHeight: 19, fontWeight: '500', color: colors.ink2, textAlign: 'center' },

    photoRow: { flexDirection: 'row', gap: sp.md, alignItems: 'center' },
    photoThumb: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.inset },
    photoEmpty: {
      width: 96,
      height: 96,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.cardBorder2,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    photoEmptyText: { fontSize: 12, fontWeight: '700', color: colors.ink3 },
    photoBtns: { flex: 1, gap: sp.sm },

    pasteBox: { gap: sp.sm, padding: sp.md, borderRadius: radius.lg, backgroundColor: colors.inset, borderWidth: 1, borderColor: colors.cardBorder },
    pasteLabel: { fontSize: 13, fontWeight: '700', color: colors.ink3 },
    pasteInput: {
      minHeight: 110,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 11,
      paddingVertical: 8,
      color: colors.ink,
      fontSize: 14.5,
      fontWeight: '600',
      textAlignVertical: 'top',
    },
    ocrMeta: { fontSize: 12.5, fontWeight: '600', color: colors.ink3 },

    draftMeta: { fontSize: 14, fontWeight: '700', color: colors.ink2 },
    itemRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.md, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    itemName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.ink },
    itemAmount: { fontSize: 15.5, fontWeight: '800', color: colors.limeInk },

    kindRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    kindChip: {
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    kindChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    kindChipText: { fontSize: 14.5, fontWeight: '800', color: colors.ink2 },
    kindChipTextOn: { color: colors.onLime },

    loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    siteRow: { gap: 8, paddingVertical: 2 },
    siteChip: {
      minHeight: 52,
      maxWidth: 220,
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      justifyContent: 'center',
    },
    siteChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    siteChipText: { fontSize: 15, fontWeight: '800', color: colors.ink },
    siteChipSub: { fontSize: 12, fontWeight: '600', color: colors.ink3, marginTop: 1 },
    siteChipTextOn: { color: colors.onLime },
  }),
);
