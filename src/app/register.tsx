import React, { useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppImage } from '@/components/AppImage';
import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { LocationSheet } from '@/components/LocationSheet';
import { ProcessGrid } from '@/components/ProcessGrid';
import { roleIcon } from '@/components/ProcessIcon';
import { LoginSheet } from '@/components/LoginSheet';
import { SwipeBack } from '@/components/SwipeBack';
import { DONG_LIST, PAY_TYPES, ROLES } from '@/data/seed';
import { ROLE_META, dateLabelFromToday, formatNumber, formatPay, splitRoles } from '@/domain/format';
import { readRegisterPrefill } from '@/domain/homeCommand';
import type { PayType, Process, WorkerRole } from '@/domain/types';
import { getDong, getJob, useApp } from '@/store/AppStore';
import { pickImages } from '@/utils/photoPicker';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

const START_OPTIONS = [
  { label: '오늘', days: 0 },
  { label: '내일', days: 1 },
  { label: '2일 후', days: 2 },
  { label: '3일 후', days: 3 },
  { label: '1주일 후', days: 7 },
];

/** '12/28' · '12-28' · '1228' · '2026-12-28' → 오늘로부터 며칠 뒤 (지났거나 못 읽으면 null) */
function parseStartInput(text: string): number | null {
  const digits = text.replace(/[^0-9]/g, '');
  let month = 0;
  let day = 0;
  if (digits.length === 3) {
    month = Number(digits.slice(0, 1));
    day = Number(digits.slice(1));
  } else if (digits.length === 4) {
    month = Number(digits.slice(0, 2));
    day = Number(digits.slice(2));
  } else if (digits.length === 6 || digits.length === 8) {
    month = Number(digits.slice(digits.length - 4, digits.length - 2));
    day = Number(digits.slice(digits.length - 2));
  } else {
    return null;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const today = new Date();
  const target = new Date(today.getFullYear(), month - 1, day);
  if (target.getMonth() !== month - 1) return null;
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (target.getTime() < base.getTime()) target.setFullYear(target.getFullYear() + 1);
  return Math.round((target.getTime() - base.getTime()) / 86400000);
}

const QUICK_AMOUNTS: Record<PayType, number[]> = {
  일당: [150000, 180000, 250000, 300000, 320000, 350000],
  도급: [1500000, 2000000, 2600000, 3800000],
  팀: [380000, 550000, 700000, 850000],
  협의: [],
};

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, addJob, updateJob, notify, mode } = useApp();
  const [loginOpen, setLoginOpen] = useState(false);
  const myDong = getDong(state);

  // 홈 커맨드(공고 쓰기 · "내일 목수 공고 올려줘") → 초안 파라미터로 화면을 미리 채운다
  const params = useLocalSearchParams<{
    /** 수정할 내 공고 id — 있으면 '공고 수정' 모드 (2026-12-30 내 공고 관리) */
    edit?: string;
    process?: string;
    role?: string;
    title?: string;
    pay?: string;
    date?: string;
    dong?: string;
    urgent?: string;
    t?: string;
  }>();
  const prefill = useMemo(() => readRegisterPrefill(params, Date.now()), [params.t]);
  const prefilled = Object.keys(prefill).length > 0;
  // 수정 모드 — 내 공고를 불러와 폼을 채운다
  const editing = useMemo(() => (params.edit ? getJob(state, params.edit) : undefined), [params.edit, state]);
  const editDays = editing?.startInDays ?? 1;
  const editCustomDate = useMemo(() => {
    if (!editing || editDays <= 7) return '';
    const d = new Date(Date.now() + editDays * 86400000);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }, [editing, editDays]);

  const [proc, setProc] = useState<Process | null>(() => prefill.process ?? editing?.process ?? null);
  const [roles, setRoles] = useState<WorkerRole[]>(() =>
    prefill.roles ?? (editing ? (splitRoles(editing.role) as WorkerRole[]) : ['기공']),
  );
  // 역할은 여러 개 고를 수 있다 — 마지막 하나는 해제하지 않는다
  const toggleRole = (r: WorkerRole) => {
    setRoles((prev) =>
      prev.includes(r) ? (prev.length > 1 ? prev.filter((x) => x !== r) : prev) : [...prev, r],
    );
  };
  const [title, setTitle] = useState(() => prefill.title ?? editing?.title ?? '');
  const [payType, setPayType] = useState<PayType>(() => editing?.payType ?? '일당');
  const [amountDigits, setAmountDigits] = useState(() =>
    prefill.payAmount ? String(prefill.payAmount) : editing && editing.payAmount > 0 ? String(editing.payAmount) : '',
  );
  const [dongName, setDongName] = useState(() => {
    if (prefill.dongName && DONG_LIST.some((d) => d.name === prefill.dongName)) return prefill.dongName;
    if (editing?.dong && DONG_LIST.some((d) => d.name === editing.dong)) return editing.dong;
    return myDong.name;
  });
  const [locOpen, setLocOpen] = useState(false);
  const [startDays, setStartDays] = useState(() => prefill.startDays ?? (editDays >= 0 && editDays <= 7 ? editDays : 1));
  const [startCustom, setStartCustom] = useState(() => prefill.startCustom ?? !!editCustomDate);
  const [startText, setStartText] = useState(() => prefill.startText ?? editCustomDate);
  const [urgent, setUrgent] = useState(() => prefill.urgent ?? editing?.urgent ?? false);
  const [memo, setMemo] = useState(() => editing?.memo ?? '');
  const [photos, setPhotos] = useState<string[]>(() => editing?.photos ?? []);
  const [submitting, setSubmitting] = useState(false);

  const amount = useMemo(() => Number(amountDigits || '0'), [amountDigits]);
  const customDays = useMemo(() => parseStartInput(startText), [startText]);
  const valid = proc !== null && title.trim().length >= 2 && (payType === '협의' || amount >= 10000) && (!startCustom || customDays !== null);
  const dongFull = useMemo(() => DONG_LIST.find((d) => d.name === dongName)?.fullName ?? dongName, [dongName]);

  const submit = async () => {
    if (!valid || !proc || submitting) return;
    if (mode !== 'live') {
      setLoginOpen(true);
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        process: proc,
        role: roles.join(','),
        title: title.trim(),
        payType,
        payAmount: payType === '협의' ? 0 : amount,
        dongName,
        startInDays: startCustom && customDays !== null ? customDays : startDays,
        urgent,
        memo: memo.trim(),
        photos,
      };
      if (editing) {
        await updateJob(editing.id, payload);
        if (Platform.OS !== 'web') {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        notify('공고를 수정했어요');
        router.back();
        return;
      }
      await addJob({
        ...payload,
        site: '',
      });
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      notify(
        mode === 'live'
          ? '작업을 등록했어요 · 라임 서버에 올라갔어요'
          : '작업을 등록했어요 · 홈 피드 최상단에 올라갔어요',
      );
      router.dismissTo('/home');
    } catch (err) {
      notify(err instanceof Error ? err.message : editing ? '공고를 수정하지 못했어요. 잠시 후 다시 시도해 주세요.' : '공고를 등록하지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SwipeBack>
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <CircleIconButton icon="close" onPress={() => router.back()} accessibilityLabel="등록 닫기" size={40} />
        <Text style={styles.headerTitle}>{editing ? '공고 수정' : '구인 등록'}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets>
        <Text style={styles.lead}>{editing ? '바꿀 내용만 고치고 저장하면 바로 반영돼요.' : '공정 · 역할 · 제목 · 금액만 넣으면 1분이면 끝나요.'}</Text>
        {prefilled ? (
          <View style={styles.prefillNote}>
            <Ionicons name="sparkles" size={14} color={colors.limeInk} />
            <Text style={styles.prefillNoteText}>홈 커맨드에서 채운 공고 초안이에요. 확인하고 등록해 주세요.</Text>
          </View>
        ) : null}

        {/* 공정 — 글쓰기 화면에선 한 줄 가로 스크롤 칩으로 (화면을 길게 차지하지 않게) */}
        <FieldLabel label="공정" required hint="좌우로 넘겨 골라 주세요" />
        <ProcessGrid
          layout="row"
          selected={proc ? [proc] : []}
          onToggle={(p) => {
            if (p !== '전체') setProc(p);
          }}
        />

        {/* 역할 — 5종, 여러 개 선택 가능 */}
        <FieldLabel label="모집 역할" required hint="여러 개 고를 수 있어요" />
        <View style={styles.chipWrap}>
          {ROLES.map((r) => (
            <FilterChip
              key={r}
              label={ROLE_META[r].label}
              icon={roleIcon(r)}
              active={roles.includes(r)}
              onPress={() => toggleRole(r)}
            />
          ))}
        </View>
        <Text style={styles.roleHint}>
          선택한 역할 · {roles.map((r) => ROLE_META[r].full).join(' / ')}
        </Text>

        {/* 제목 */}
        <FieldLabel label="제목" required hint="현장 일을 한 줄로 설명해 주세요" />
        <TextInput
          value={title}
          onChangeText={setTitle}
          style={styles.input}
          placeholder="예) 아파트 거실 간접등 박스 시공 2일"
          placeholderTextColor={colors.ink4}
          maxLength={50}
        />

        {/* 현장 사진 */}
        <FieldLabel label="현장 사진" hint="선택 · 최대 10장 · 첫 장이 홈 썸네일" />
        <View style={styles.photoRow}>
          {photos.map((uri, i) => (
            <View key={`${i}-${uri.slice(-12)}`} style={styles.photoWrap}>
              <AppImage source={uri} tier="thumb" style={styles.photoThumb} transition={100} />
              {i === 0 ? (
                <View style={styles.photoMainTag}>
                  <Text style={styles.photoMainTagText}>대표</Text>
                </View>
              ) : null}
              <PressableScale
                onPress={() => setPhotos((prev) => prev.filter((_, idx) => idx !== i))}
                style={styles.photoRemove}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="사진 삭제">
                <Ionicons name="close" size={14} color={colors.ink} />
              </PressableScale>
            </View>
          ))}
          {photos.length < 10 ? (
            <PressableScale
              onPress={async () => {
                const urls = await pickImages(10 - photos.length);
                if (urls.length) setPhotos((prev) => [...prev, ...urls].slice(0, 10));
              }}
              style={styles.photoAdd}
              accessibilityRole="button"
              accessibilityLabel="현장 사진 추가">
              <Ionicons name="camera-outline" size={22} color={colors.ink3} />
              <Text style={styles.photoAddText}>{photos.length}/10</Text>
            </PressableScale>
          ) : null}
        </View>

        {/* 금액 */}
        <FieldLabel label="금액" required hint="일당 / 도급 / 팀 / 협의 중 고르고 금액을 입력해요" />
        <View style={styles.segment}>
          {PAY_TYPES.map((t) => (
            <PressableScale
              key={t}
              onPress={() => setPayType(t)}
              style={[styles.segmentBtn, payType === t && styles.segmentBtnOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: payType === t }}>
              <Text style={[styles.segmentText, payType === t && styles.segmentTextOn]}>{t}</Text>
            </PressableScale>
          ))}
        </View>
        {payType === '협의' ? (
          <Text style={styles.payPreview}>급여 협의 · 지원 후 서로 만나서 정해요</Text>
        ) : (
          <>
        <View style={styles.amountRow}>
          <TextInput
            value={amountDigits ? formatNumber(amount) : ''}
            onChangeText={(v) => setAmountDigits(v.replace(/[^0-9]/g, '').slice(0, 9))}
            style={[styles.input, { flex: 1 }]}
            placeholder="직접 입력"
            placeholderTextColor={colors.ink4}
            keyboardType="number-pad"
            maxLength={11}
          />
          <Text style={styles.won}>원</Text>
        </View>
        <View style={styles.chipWrap}>
          {QUICK_AMOUNTS[payType].map((v) => (
            <FilterChip
              key={v}
              label={`${formatNumber(v)}원`}
              compact
              active={amount === v}
              onPress={() => setAmountDigits(String(v))}
            />
          ))}
        </View>
        {amount >= 10000 ? (
          <Text style={styles.payPreview}>미리 보기 · {formatPay(payType, amount)}</Text>
        ) : null}
          </>
        )}

        {/* 위치 */}
        <FieldLabel label="위치" required hint="누르면 현재 위치로 찾거나 다른 위치를 골라요" />
        <PressableScale
          onPress={() => setLocOpen(true)}
          style={styles.locField}
          accessibilityRole="button"
          accessibilityLabel={`위치 ${dongName}, 변경`}>
          <Ionicons name="location-outline" size={20} color={colors.limeInk} />
          <View style={{ flex: 1 }}>
            <Text style={styles.locName}>{dongName}</Text>
            <Text style={styles.locFull}>{dongFull}</Text>
          </View>
          <Ionicons name="chevron-down" size={18} color={colors.ink3} />
        </PressableScale>

        {/* 시작일 */}
        <FieldLabel label="시작일" required hint={`선택한 날짜부터 시작하는 공고로 올라가요`} />
        <View style={styles.chipWrap}>
          {START_OPTIONS.map((o) => (
            <FilterChip
              key={o.label}
              label={o.label}
              compact
              active={!startCustom && startDays === o.days}
              onPress={() => {
                setStartCustom(false);
                setStartDays(o.days);
              }}
            />
          ))}
          <FilterChip
            label="직접 입력"
            compact
            active={startCustom}
            onPress={() => setStartCustom(true)}
          />
        </View>
        {startCustom ? (
          <>
            <TextInput
              value={startText}
              onChangeText={(v) => setStartText(v.slice(0, 10))}
              style={[styles.input, { marginTop: 8 }]}
              placeholder="날짜 입력 (예: 12/28)"
              placeholderTextColor={colors.ink4}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
            <Text style={[styles.dateHint, customDays === null && startText.length > 0 && { color: colors.danger }]}>
              {customDays === null
                ? '오늘 이후 날짜를 12/28 형식으로 입력해 주세요'
                : `선택한 시작일 · ${dateLabelFromToday(customDays)}`}
            </Text>
          </>
        ) : (
          <Text style={styles.dateHint}>선택한 시작일 · {dateLabelFromToday(startDays)}</Text>
        )}

        {/* 급구 */}
        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchLabel}>급구로 올리기</Text>
            <Text style={styles.switchSub}>지금 바로 사람이 필요한 현장이면 급구 배지가 붙고 상단에 먼저 보여요.</Text>
          </View>
          <Switch
            value={urgent}
            onValueChange={(on) => setUrgent(on)}
            trackColor={{ false: colors.surface3, true: colors.lime }}
            thumbColor={urgent ? colors.onLime : colors.ink2}
            ios_backgroundColor={colors.surface3}
          />
        </View>
        {urgent ? (
          <Text style={styles.urgentOn}>
            급구 배지가 붙어요 · 상단에 먼저 보여집니다
          </Text>
        ) : null}

        {/* 메모 */}
        <FieldLabel label="구인 내용" hint="선택 · 자재 지급, 공구, 인원 같은 조건을 적어 주세요" />
        <TextInput
          value={memo}
          onChangeText={setMemo}
          style={[styles.input, styles.memoInput]}
          placeholder="예) 석고보드 시공 및 간접등 박스 마감입니다. 개인 기본 공구 지참 부탁드립니다."
          placeholderTextColor={colors.ink4}
          multiline
          maxLength={300}
        />

        <View style={styles.submitBox}>
          <PrimaryButton label={submitting ? (editing ? '저장 중…' : '등록 중…') : editing ? '수정 저장' : '구인 등록하기'} onPress={submit} disabled={!valid || submitting} />
          {!valid ? (
            <View style={styles.validHintRow}>
              <Ionicons name="information-circle-outline" size={15} color={colors.ink3} />
              <Text style={styles.validHint}>공정 · 제목(2자 이상) · 금액(일당은 1만원 이상, 협의도 선택 가능)을 넣으면 등록할 수 있어요</Text>
            </View>
          ) : null}
        </View>
      </ScrollView>
      <LocationSheet
        visible={locOpen}
        onClose={() => {
          setLocOpen(false);
          setDongName(getDong(state).name);
        }}
      />
      <LoginSheet
        visible={loginOpen}
        onClose={() => setLoginOpen(false)}
        onDone={(isNew) => {
          setLoginOpen(false);
          router.replace(isNew ? '/profile?from=signup' : '/home');
        }}
      />
    </View>
    </SwipeBack>
  );
}

function FieldLabel({ label, required, hint }: { label: string; required?: boolean; hint?: string }) {
  return (
    <View style={styles.fieldLabelRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {required ? <Text style={styles.required}>필수</Text> : null}
      {hint ? <Text style={styles.fieldHint} numberOfLines={1}>{hint}</Text> : null}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  urgentOn: { ...type.small, color: colors.limeInk, fontWeight: '700', marginTop: 6 },
  photoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  photoWrap: {
    width: 78,
    height: 78,
  },
  photoThumb: {
    width: 78,
    height: 78,
    borderRadius: radius.md,
    backgroundColor: colors.surface3,
  },
  photoMainTag: {
    position: 'absolute',
    left: 5,
    bottom: 5,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    backgroundColor: colors.lime,
  },
  photoMainTagText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: colors.onLime,
  },
  photoRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink2,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  photoAdd: {
    width: 78,
    height: 78,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    borderStyle: 'dashed',
  },
  photoAddText: {
    ...type.small,
    color: colors.ink4,
    fontWeight: '700',
  },
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
  },
  headerTitle: {
    ...type.cardTitle,
    fontSize: 18,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 4,
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  lead: {
    ...type.sub,
    marginBottom: 6,
  },
  prefillNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 4,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: colors.limeDim,
    borderWidth: 1,
    borderColor: colors.limeLine,
  },
  prefillNoteText: {
    ...type.small,
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.limeInk,
    flexShrink: 1,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 20,
    marginBottom: 8,
  },
  fieldLabel: {
    ...type.chip,
    color: colors.ink,
    fontSize: 15.5,
  },
  required: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: colors.onLime,
    backgroundColor: colors.lime,
    borderRadius: 5,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    overflow: 'hidden',
  },
  fieldHint: {
    ...type.small,
    flex: 1,
    color: colors.ink4,
    textAlign: 'right',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  locField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 58,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  locName: {
    ...type.bodyBold,
    fontSize: 16,
    color: colors.ink,
  },
  locFull: {
    ...type.small,
    color: colors.ink3,
    marginTop: 1,
  },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line2,
    paddingHorizontal: 14,
    paddingVertical: 12,
    ...type.body,
    color: colors.ink,
    fontSize: 16,
  },
  memoInput: {
    minHeight: 96,
    textAlignVertical: 'top',
    lineHeight: 23,
  },
  segment: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: 4,
    gap: 4,
    marginBottom: 10,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnOn: {
    backgroundColor: colors.lime,
  },
  segmentText: {
    ...type.chip,
    fontSize: 14.5,
    color: colors.ink2,
  },
  segmentTextOn: {
    color: colors.onLime,
    fontWeight: '700',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  won: {
    ...type.bodyBold,
    color: colors.ink2,
    fontSize: 16,
  },
  payPreview: {
    ...type.sub,
    color: colors.limeInk,
    fontWeight: '600',
    marginTop: 8,
  },
  dongRow: {
    gap: 8,
    paddingRight: 8,
  },
  roleHint: {
    ...type.small,
    color: colors.limeInk,
    fontWeight: '600',
    marginTop: 8,
  },
  dateHint: {
    ...type.small,
    color: colors.ink3,
    marginTop: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 22,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  switchLabel: {
    ...type.bodyBold,
    fontSize: 15.5,
  },
  switchSub: {
    ...type.small,
    marginTop: 3,
    lineHeight: 17,
  },
  submitBox: {
    marginTop: 26,
    gap: 8,
  },
  validHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
  },
  validHint: {
    ...type.small,
    color: colors.ink3,
    flexShrink: 1,
  },
}));
