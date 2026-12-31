import React, { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/Avatar';
import { BottomSheet } from '@/components/BottomSheet';
import { LevelBadge } from '@/components/Badges';
import { CircleIconButton, FilterChip, PrimaryButton } from '@/components/Buttons';
import { PressableScale } from '@/components/PressableScale';
import { ProcessGrid } from '@/components/ProcessGrid';
import { processIcon, roleIcon } from '@/components/ProcessIcon';
import { SwipeBack } from '@/components/SwipeBack';
import { DONG_LIST, PROCESS_FILTERS } from '@/data/seed';
import { ROLE_META } from '@/domain/format';
import { MEMBER_ROLES, WORKER_ROLES, isKnownRole, isWorkerRole, roleMeta } from '@/domain/roles';
import { levelOf } from '@/domain/levels';
import type { AnyRole, Process } from '@/domain/types';
import { useApp } from '@/store/AppStore';
import { pickImages } from '@/utils/photoPicker';
import { colors, radius, type, themedStyles } from '@/theme/tokens';

/** 주력 공정(현장 시공) — 설계·디자인은 아래 '업체 · 설계 · 디자인' 영역에서 따로 고른다 */
const SITE_PROCESS_FILTERS = PROCESS_FILTERS.filter((p) => p !== '설계' && p !== '디자인');
/** 업체 유형 — 회원 유형(accountType)으로 저장 (하나만 선택) */
const PARTNER_TYPES = ['인테리어 업체', '건축업체'] as const;
const PARTNER_ICONS = { '인테리어 업체': 'business-outline', 건축업체: 'construct-outline' } as const;
/** 기획·설계 분야 — 기존 processes 배열에 그대로 저장 (여러 개 선택) */
const PLAN_PROCESSES: Process[] = ['디자인', '설계'];

/** 회원 유형과 저장된 역할에서 화면에 보여 줄 역할을 고른다 — 작업자면 현장 역할 5종, 아니면 회원 유형 */
function roleFor(accountType: string, current?: string): AnyRole {
  if (accountType === '작업자') return isWorkerRole(current) ? current : '기공';
  if (isKnownRole(current) && !isWorkerRole(current)) return current;
  if (isKnownRole(accountType)) return accountType;
  return '기타';
}

/** 간편 지원 프로필 편집 — 한 번 저장해 두고 계속 원탭 지원 */
export default function ProfileEditScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state, updateProfile, notify } = useApp();
  const me = state.me;
  // 가입 직후 이 화면으로 들어오면(from=signup) 저장·닫기 뒤 홈으로 보낸다 (뒤로 갈 화면이 없다)
  const params = useLocalSearchParams<{ from?: string }>();
  const fromSignup = params.from === 'signup';
  const leaveProfile = () => {
    if (fromSignup) router.replace('/home' as never);
    else router.back();
  };

  const [name, setName] = useState(me.name);
  const [dong, setDong] = useState(me.dong);
  const [processes, setProcesses] = useState<Process[]>(me.processes);
  const [accountType, setAccountType] = useState<string>(me.accountType || '작업자');
  // 역할은 앱이 아는 전체 목록(작업자 5종 + 회원 유형 6종) 안에서 — 작업자면 현장 역할, 아니면 회원 유형이 역할이 된다
  const [role, setRole] = useState<AnyRole>(roleFor(accountType, me.role));
  const roleChoices: AnyRole[] = accountType === '작업자' ? WORKER_ROLES : MEMBER_ROLES;
  const meta = roleMeta(role);

  const chooseAccountType = (next: string) => {
    setAccountType(next);
    setRole((cur) => roleFor(next, cur));
  };
  const [careerYears, setCareerYears] = useState(me.careerYears);
  const [bio, setBio] = useState(me.bio);
  const [equipment, setEquipment] = useState(me.equipment);
  const [photoUri, setPhotoUri] = useState<string | null>(me.photoUri ?? null);
  const [careerOpen, setCareerOpen] = useState(false);

  const myLevel = levelOf({ ...me, tagsCount: me.tagsReceived.length });

  const toggleProcess = (p: Process) => {
    setProcesses((prev) => {
      if (prev.includes(p)) return prev.filter((x) => x !== p);
      if (prev.length >= 5) {
        notify('최대 5개까지 선택 가능합니다.');
        return prev;
      }
      return [...prev, p];
    });
  };

  const valid = name.trim().length >= 1 && processes.length >= 1;

  const save = () => {
    if (!valid) return;
    updateProfile({
      name: name.trim(),
      initial: name.trim().charAt(0) || me.initial,
      dong,
      processes,
      role,
      accountType,
      careerYears,
      bio: bio.trim(),
      equipment: equipment.trim(),
      photoUri,
    });
    notify(fromSignup ? '가입 완료! 프로필을 저장했어요' : '간편 지원 프로필을 저장했어요');
    leaveProfile();
  };

  return (
    <SwipeBack>
    <View style={styles.root}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
          <CircleIconButton icon="close" onPress={leaveProfile} accessibilityLabel="프로필 편집 닫기" size={40} />
          <Text style={styles.headerTitle}>간편 지원 프로필</Text>
          <View style={{ width: 40 }} />
        </View>

        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 28 }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled">
          <Text style={styles.lead}>
            {fromSignup
              ? '가입을 환영해요! 내 동네·주력 공정·경력을 정하면 맞는 일과 구인을 먼저 보여 드려요.'
              : '한 번 저장해 두면 공고에 지원할 때 이 프로필로 원탭 지원돼요. 지원할 때는 한마디와 가능 날짜만 확인해요.'}
          </Text>

          <View style={styles.summary}>
            <View style={{ flex: 1 }}>
              <Text style={styles.summaryLabel}>현재 신뢰도</Text>
              <Text style={styles.summaryTemp}>{me.temp.toFixed(1)}</Text>
            </View>
            <View style={styles.summaryRight}>
              <LevelBadge level={myLevel} />
              <Text style={styles.summarySub}>
                완료 {me.completedJobs}건 · 재호출 {me.rehires}회
              </Text>
            </View>
          </View>

          <FieldLabel label="프로필 사진" hint="선택 · 채팅과 지원자 목록에 보여요" />
          <View style={styles.photoRow}>
            <Avatar initial={name.trim().charAt(0) || me.initial} size={68} highlight uri={photoUri} />
            <PressableScale
              onPress={async () => {
                // 프로필 사진 — 아바타로만 보이므로 400px 썸네일(avatar 프리셋)로 올린다
                const urls = await pickImages(1, 'avatar');
                if (urls[0]) setPhotoUri(urls[0]);
              }}
              style={styles.photoBtn}
              accessibilityRole="button"
              accessibilityLabel="프로필 사진 고르기">
              <Text style={styles.photoBtnText}>{photoUri ? '사진 바꾸기' : '사진 올리기'}</Text>
            </PressableScale>
            {photoUri ? (
              <PressableScale
                onPress={() => setPhotoUri(null)}
                style={styles.photoRemoveBtn}
                accessibilityRole="button"
                accessibilityLabel="프로필 사진 지우기">
                <Text style={styles.photoRemoveText}>지우기</Text>
              </PressableScale>
            ) : null}
          </View>

          <FieldLabel label="닉네임" required />
          <TextInput
            value={name}
            onChangeText={setName}
            style={styles.input}
            placeholder="활동 이름"
            placeholderTextColor={colors.ink4}
            maxLength={20}
          />

          <FieldLabel label="내 위치" required />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dongRow}>
            {DONG_LIST.map((d) => (
              <FilterChip key={d.id} label={d.name} compact active={dong === d.name} onPress={() => setDong(d.name)} />
            ))}
          </ScrollView>

          <FieldLabel label="주력 공정" required />
          <ProcessGrid
            selected={processes}
            items={SITE_PROCESS_FILTERS}
            onToggle={(p) => {
              if (p !== '전체') toggleProcess(p);
            }}
            height={68}
          />

          <FieldLabel label="업체 · 설계 · 디자인" hint="업체는 하나만, 설계·디자인은 여러 개" />
          <View style={styles.chipWrap}>
            {PARTNER_TYPES.map((t) => (
              <FilterChip
                key={t}
                label={t}
                icon={PARTNER_ICONS[t]}
                active={accountType === t}
                onPress={() => chooseAccountType(accountType === t ? '작업자' : t)}
              />
            ))}
            {PLAN_PROCESSES.map((p) => (
              <FilterChip
                key={p}
                label={p}
                icon={processIcon(p)}
                active={processes.includes(p)}
                onPress={() => toggleProcess(p)}
              />
            ))}
          </View>

          <FieldLabel label="내 역할" required hint={meta.hint} />
          <View style={styles.chipWrap}>
            {roleChoices.map((r) => (
              <FilterChip
                key={r}
                label={ROLE_META[r].label}
                icon={roleIcon(r)}
                active={role === r}
                onPress={() => setRole(r)}
              />
            ))}
          </View>
          <Text style={styles.roleHint}>선택한 역할 · {meta.full}</Text>

          <FieldLabel label="경력" required />
          <View style={styles.stepperRow}>
            <PressableScale
              onPress={() => setCareerYears((y) => Math.max(0, y - 1))}
              style={styles.stepBtn}
              accessibilityRole="button"
              accessibilityLabel="경력 1년 줄이기">
              <Ionicons name="remove" size={18} color={colors.ink} />
            </PressableScale>
            <PressableScale
              onPress={() => setCareerOpen(true)}
              style={styles.stepValueBox}
              accessibilityRole="button"
              accessibilityLabel={`경력 ${careerYears}년, 눌러서 선택`}>
              <Text style={styles.stepValue}>{careerYears}</Text>
              <Text style={styles.stepUnit}>년</Text>
              <Ionicons name="chevron-down" size={13} color={colors.ink3} style={{ marginLeft: 3 }} />
            </PressableScale>
            <PressableScale
              onPress={() => setCareerYears((y) => Math.min(50, y + 1))}
              style={styles.stepBtn}
              accessibilityRole="button"
              accessibilityLabel="경력 1년 늘리기">
              <Ionicons name="add" size={18} color={colors.ink} />
            </PressableScale>
          </View>

          <FieldLabel label="자기소개" />
          <TextInput
            value={bio}
            onChangeText={setBio}
            style={[styles.input, styles.multiline]}
            placeholder="예) 목공·도배 12년차. 현장 소통 빠르고 마감 깔끔하게 합니다."
            placeholderTextColor={colors.ink4}
            multiline
            maxLength={150}
          />

          <FieldLabel label="보유 장비 · 차량" />
          <TextInput
            value={equipment}
            onChangeText={setEquipment}
            style={styles.input}
            placeholder="예) 1톤 차량 · 레이저 레벨기 · 전동공구 보유"
            placeholderTextColor={colors.ink4}
            maxLength={80}
          />

          <BottomSheet
            visible={careerOpen}
            onClose={() => setCareerOpen(false)}
            title="경력"
            subtitle="몇 년 차이신가요?"
            scrollable>
            <View style={styles.yearGrid}>
              {Array.from({ length: 41 }, (_, y) => y).map((y) => (
                <PressableScale
                  key={y}
                  onPress={() => {
                    setCareerYears(y);
                    setCareerOpen(false);
                  }}
                  style={[styles.yearCell, y === careerYears && styles.yearCellActive]}>
                  <Text style={[styles.yearText, y === careerYears && styles.yearTextActive]}>{y}</Text>
                </PressableScale>
              ))}
            </View>
          </BottomSheet>

          <View style={styles.saveBox}>
            <PrimaryButton label="프로필 저장" onPress={save} disabled={!valid} />
            {!valid ? (
              <Text style={styles.validHint}>닉네임과 주력 공정 1개 이상은 꼭 필요해요</Text>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
    </SwipeBack>
  );
}

function FieldLabel({ label, required, hint }: { label: string; required?: boolean; hint?: string }) {
  return (
    <View style={styles.fieldLabelRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {required ? <Text style={styles.required}>필수</Text> : null}
      {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
    </View>
  );
}

const styles = themedStyles(() => StyleSheet.create({
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  photoBtn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
  },
  photoBtnText: {
    ...type.chip,
    color: colors.ink,
    fontSize: 14,
  },
  photoRemoveBtn: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  photoRemoveText: {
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
    lineHeight: 19,
    marginBottom: 12,
  },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
  },
  summaryLabel: {
    ...type.small,
    color: colors.ink3,
  },
  summaryTemp: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    color: colors.limeInk,
    letterSpacing: -0.6,
    marginTop: 2,
  },
  summaryRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  summarySub: {
    ...type.small,
    color: colors.ink3,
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
    color: colors.ink4,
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
  multiline: {
    minHeight: 90,
    textAlignVertical: 'top',
    lineHeight: 23,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValueBox: {
    minHeight: 38,
    paddingHorizontal: 18,
    paddingVertical: 6,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: 2,
  },
  stepValue: {
    ...type.header,
    fontSize: 15,
    color: colors.ink,
  },
  stepUnit: {
    ...type.chip,
    color: colors.ink3,
    fontSize: 12,
  },
  yearGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingBottom: 12,
  },
  yearCell: {
    width: 46,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.surface2,
    borderWidth: 1,
    borderColor: colors.cardBorder2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yearCellActive: {
    backgroundColor: colors.lime,
    borderColor: 'transparent',
  },
  yearText: {
    ...type.body,
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  yearTextActive: {
    color: colors.onLime,
  },

  saveBox: {
    marginTop: 26,
    gap: 8,
  },
  validHint: {
    ...type.small,
    color: colors.ink3,
    textAlign: 'center',
  },
}));
