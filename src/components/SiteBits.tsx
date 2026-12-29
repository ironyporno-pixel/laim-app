/**
 * 현장 노트 (1단계) 공용 UI 조각 — 현장 목록(/site) · 현장 상세(/site/[id]) 가 같이 쓴다 (2026-12-29)
 *
 *  · 기존 SPATIAL 유리(GLASS) 테마 그대로 — 다크 에메랄드 반투명 판 + 1px 라임 림 + 큰 글씨
 *  · 새 외부 라이브러리 없이 PressableScale · LinearGradient · Ionicons/MaterialCommunityIcons 만 쓴다
 */
import React from 'react';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import {
  SITE_FILTERS,
  SITE_STATUS_LABELS,
  SITE_STATUSES,
  formatSiteDateTime,
  normalizeSiteStatus,
  siteSplatSubtitle,
  siteSplatTitle,
  type SiteFilter,
  type SiteFormValues,
  type SiteSplat,
  type SiteStatus,
} from '@/domain/sites';
import { GLASS } from '@/theme/spatial';

type MciName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type IonName = React.ComponentProps<typeof Ionicons>['name'];

/** 유리 카드 — 상단 1px 라임 림 + 다크 에메랄드 반투명 판 (누르면 PressableScale) */
export function GlassCard({
  children,
  style,
  onPress,
  accessibilityLabel,
  rim = true,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
  rim?: boolean;
}) {
  const inner = (
    <>
      {rim ? (
        <LinearGradient
          colors={GLASS.rim}
          locations={[0, 0.5, 1]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.rim}
          pointerEvents="none"
        />
      ) : null}
      {children}
    </>
  );
  if (onPress) {
    return (
      <PressableScale
        onPress={onPress}
        haptic="light"
        pressedScale={0.985}
        style={[styles.card, style]}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}>
        {inner}
      </PressableScale>
    );
  }
  return <View style={[styles.card, style]}>{inner}</View>;
}

/** 동그란 뒤로가기 버튼 (유리) */
export function GlassBackButton({ onPress, label = '뒤로' }: { onPress: () => void; label?: string }) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="light"
      hitSlop={8}
      pressedScale={0.92}
      style={styles.backBtn}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Ionicons name="chevron-back" size={22} color={GLASS.text} />
    </PressableScale>
  );
}

/** 상태 뱃지 — 진행 중(라임) · 견적(노랑) · 마감(회색) */
export function SiteStatusBadge({ status }: { status: unknown }) {
  const s = normalizeSiteStatus(status);
  const tone =
    s === 'active' ? styles.badgeActive : s === 'quote' ? styles.badgeQuote : styles.badgeClosed;
  const textTone =
    s === 'active' ? styles.badgeTextActive : s === 'quote' ? styles.badgeTextQuote : styles.badgeTextClosed;
  return (
    <View style={[styles.badge, tone]}>
      <Text style={[styles.badgeText, textTone]} numberOfLines={1}>
        {SITE_STATUS_LABELS[s]}
      </Text>
    </View>
  );
}

/** 필터 · 선택 칩 (선택 시 라임 솔리드) */
export function GlassChip({
  label,
  active,
  onPress,
  compact = false,
}: {
  label: string;
  active?: boolean;
  onPress: () => void;
  compact?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      haptic="selection"
      pressedScale={0.95}
      style={[styles.chip, compact && styles.chipCompact, active && styles.chipActive]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      accessibilityLabel={label}>
      <Text style={[styles.chipText, compact && { fontSize: 13.5 }, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** 현장 목록 필터 칩 4개 — 전체 · 진행 중 · 견적 · 마감 */
export function SiteFilterChips({
  value,
  onChange,
}: {
  value: SiteFilter;
  onChange: (next: SiteFilter) => void;
}) {
  return (
    <View style={styles.filterRow}>
      {SITE_FILTERS.map((f) => (
        <GlassChip key={f.key} label={f.label} active={value === f.key} onPress={() => onChange(f.key)} />
      ))}
    </View>
  );
}

export function SiteSectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionDot} />
      <Text style={styles.sectionTitle}>{children}</Text>
      <View style={{ flex: 1 }} />
      {right}
    </View>
  );
}

/** 준비 중 자리 — 눌리지 않는 안내 줄 (도면 · 견적서 · 자재 · 일정 …) */
export function SitePlaceholderRow({
  icon,
  mci,
  title,
  hint,
}: {
  icon?: IonName;
  mci?: MciName;
  title: string;
  hint: string;
}) {
  return (
    <View style={styles.placeholderRow} accessibilityLabel={`${title}, 준비 중`}>
      <View style={styles.rowIconBox}>
        {mci ? (
          <MaterialCommunityIcons name={mci} size={20} color={GLASS.text4} />
        ) : (
          <Ionicons name={icon ?? 'time-outline'} size={20} color={GLASS.text4} />
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.rowTitleDim} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.rowSub} numberOfLines={2}>
          {hint}
        </Text>
      </View>
      <View style={styles.soonTag}>
        <Text style={styles.soonTagText}>준비 중</Text>
      </View>
    </View>
  );
}

/** 붙인 3D 스캔 한 줄 — 누르면 3D 뷰어, 뗄 수 있으면 오른쪽에 떼기 버튼 */
export function SiteSplatRow({
  splat,
  onOpen,
  onDetach,
}: {
  splat: SiteSplat;
  onOpen: () => void;
  onDetach?: () => void;
}) {
  const when = formatSiteDateTime(splat.attached_at);
  return (
    <View style={styles.splatRowWrap}>
      <PressableScale
        onPress={onOpen}
        haptic="light"
        pressedScale={0.985}
        style={styles.splatRow}
        accessibilityRole="button"
        accessibilityLabel={`${siteSplatTitle(splat)} 3D 스캔 보기`}>
        <View style={styles.splatIconBox}>
          <MaterialCommunityIcons name="cube-scan" size={22} color={GLASS.lime} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.splatTitle} numberOfLines={1}>
            {siteSplatTitle(splat)}
          </Text>
          <Text style={styles.splatSub} numberOfLines={1}>
            {siteSplatSubtitle(splat)}
            {when ? ` · ${when}` : ''}
          </Text>
        </View>
        <Text style={styles.splatGo}>보기 ›</Text>
      </PressableScale>
      {onDetach ? (
        <PressableScale
          onPress={onDetach}
          haptic="light"
          hitSlop={6}
          pressedScale={0.9}
          style={styles.detachBtn}
          accessibilityRole="button"
          accessibilityLabel={`${siteSplatTitle(splat)} 현장에서 떼기`}>
          <Ionicons name="unlink-outline" size={18} color={GLASS.text3} />
        </PressableScale>
      ) : null}
    </View>
  );
}

/** 현장 만들기 · 수정 폼 — 이름 · 주소 · 평수 · 상태 · 기간 */
export function SiteFormFields({
  values,
  onChange,
  error,
}: {
  values: SiteFormValues;
  onChange: (patch: Partial<SiteFormValues>) => void;
  error: string | null;
}) {
  return (
    <View style={{ gap: 14 }}>
      <Field label="현장 이름" required>
        <TextInput
          value={values.title}
          onChangeText={(t) => onChange({ title: t })}
          placeholder="예: 충인동 주택"
          placeholderTextColor="rgba(255,255,255,0.32)"
          style={styles.input}
          maxLength={60}
          returnKeyType="next"
          accessibilityLabel="현장 이름"
        />
      </Field>
      <Field label="주소">
        <TextInput
          value={values.address}
          onChangeText={(t) => onChange({ address: t })}
          placeholder="예: 경기 수원시 팔달구 충인동"
          placeholderTextColor="rgba(255,255,255,0.32)"
          style={styles.input}
          maxLength={120}
          accessibilityLabel="주소"
        />
      </Field>
      <Field label="평수">
        <TextInput
          value={values.areaPyeong}
          onChangeText={(t) => onChange({ areaPyeong: t.replace(/[^0-9.]/g, '') })}
          placeholder="예: 17"
          placeholderTextColor="rgba(255,255,255,0.32)"
          style={styles.input}
          keyboardType="decimal-pad"
          maxLength={6}
          accessibilityLabel="평수"
        />
      </Field>
      <Field label="상태">
        <View style={styles.statusRow}>
          {SITE_STATUSES.map((s: SiteStatus) => (
            <GlassChip
              key={s}
              label={SITE_STATUS_LABELS[s]}
              active={values.status === s}
              onPress={() => onChange({ status: s })}
              compact
            />
          ))}
        </View>
      </Field>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="시작일">
            <TextInput
              value={values.startDate}
              onChangeText={(t) => onChange({ startDate: t })}
              placeholder="2026-12-22"
              placeholderTextColor="rgba(255,255,255,0.32)"
              style={styles.input}
              maxLength={10}
              accessibilityLabel="시작일"
            />
          </Field>
        </View>
        <View style={{ flex: 1 }}>
          <Field label="종료일">
            <TextInput
              value={values.endDate}
              onChangeText={(t) => onChange({ endDate: t })}
              placeholder="2026-12-30"
              placeholderTextColor="rgba(255,255,255,0.32)"
              style={styles.input}
              maxLength={10}
              accessibilityLabel="종료일"
            />
          </Field>
        </View>
      </View>
      <Text style={styles.fieldHint}>날짜는 2026-12-30 또는 12.30 처럼 적어도 돼요. 비워 두면 기간 미정.</Text>
      {error ? (
        <Text style={styles.formError} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.fieldLabel}>
        {label}
        {required ? <Text style={{ color: GLASS.lime }}> *</Text> : null}
      </Text>
      {children}
    </View>
  );
}

/** 폼 칸 — 일정(2단계) · 자재·돈(3단계) 시트가 같이 쓴다 */
export function SiteField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return <Field label={label} required={required}>{children}</Field>;
}

/** 유리 입력칸 — 큰 글씨 · 48 높이 (SiteFormFields 와 같은 모양) */
export function SiteTextInput(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      placeholderTextColor="rgba(255,255,255,0.32)"
      {...props}
      style={[styles.input, props.style]}
    />
  );
}

export function SiteFormHint({ children }: { children: React.ReactNode }) {
  return <Text style={styles.fieldHint}>{children}</Text>;
}

export function SiteFormError({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Text style={styles.formError} accessibilityRole="alert">
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: GLASS.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    padding: 16,
    overflow: 'hidden',
  },
  rim: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1.5,
  },
  backBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  badge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeActive: {
    backgroundColor: GLASS.limeDim,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  badgeQuote: {
    backgroundColor: 'rgba(255,209,102,0.14)',
    borderColor: 'rgba(255,209,102,0.30)',
  },
  badgeClosed: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderColor: 'transparent',
  },
  badgeText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  badgeTextActive: { color: GLASS.lime },
  badgeTextQuote: { color: '#FFD166' },
  badgeTextClosed: { color: GLASS.text3 },

  chip: {
    minHeight: 40,
    paddingHorizontal: 15,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  chipCompact: {
    minHeight: 36,
    paddingHorizontal: 12,
  },
  chipActive: {
    backgroundColor: GLASS.lime,
    borderColor: GLASS.lime,
  },
  chipText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: GLASS.text2,
  },
  chipTextActive: { color: GLASS.onLime, fontWeight: '800' },

  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },

  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 10,
    marginTop: 4,
  },
  sectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: GLASS.lime,
  },
  sectionTitle: {
    fontSize: 16.5,
    lineHeight: 23,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },

  placeholderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: 'rgba(10,18,13,0.44)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
    marginBottom: 8,
  },
  rowIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.07)',
  },
  rowTitleDim: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text3,
  },
  rowSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text4,
    marginTop: 2,
  },
  soonTag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  soonTagText: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '800',
    color: GLASS.text4,
  },

  splatRowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  splatRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  splatIconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.limeDim,
    borderWidth: 1,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  splatTitle: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  splatSub: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text3,
    marginTop: 2,
  },
  splatGo: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '800',
    color: GLASS.lime,
  },
  detachBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },

  fieldLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '800',
    letterSpacing: -0.1,
    color: GLASS.text3,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    backgroundColor: GLASS.inset,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  statusRow: {
    flexDirection: 'row',
    gap: 8,
  },
  fieldHint: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text4,
  },
  formError: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
    color: GLASS.danger,
  },
});
