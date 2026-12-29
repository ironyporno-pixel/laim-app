/**
 * 현장 노트 3단계 공용 UI — 돈 요약 · 자재 발주 줄 · 원장 줄 · 입력칸 (2026-12-29)
 *
 *  · 현장 상세 「돈」 탭(관리자) · 「자료」 탭의 자재(작업자 입고확인) · 마이 「내 지갑」(/wallet) 이 같이 쓴다
 *  · 자재 줄은 관리자에게만 단가·금액·거래처를 보여 준다 (작업자 응답에는 그 필드가 아예 없다)
 *  · 자재 도착일이 그 공정 시작일보다 늦으면 작은 경고를 붙인다 (materialArrivalWarning)
 */
import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/PressableScale';
import { ProcessChipGrid } from '@/components/ScheduleBits';
import { GlassChip, SiteField, SiteFormError, SiteFormHint, SiteTextInput } from '@/components/SiteBits';
import {
  EMPTY_LEDGER_FORM,
  EMPTY_MATERIAL_FORM,
  LEDGER_FORM_KINDS,
  MATERIAL_STATUSES,
  formatWon,
  formatWonShort,
  inviteExpiryLabel,
  ledgerKindLabel,
  materialAmount,
  materialStatusLabel,
  nextMaterialStatus,
  normalizeLedgerKind,
  normalizeMaterialStatus,
  type ArrivalWarning,
  type LedgerFormValues,
  type LedgerKind,
  type MaterialFormValues,
  type SiteInvite,
  type SiteLedgerEntry,
  type SiteMaterialView,
  type SiteMoneySummary,
} from '@/domain/siteMoney';
import { GLASS } from '@/theme/spatial';

/* ───────────────────────── 돈 요약 4칸 ───────────────────────── */

export function MoneySummaryGrid({ summary }: { summary: SiteMoneySummary | null | undefined }) {
  const s = summary;
  const boxes = [
    { key: 'quote', label: '견적 금액', value: s ? s.quote_amount : 0, tone: 'text' as const, hint: '받을 돈' },
    { key: 'expense', label: '지출', value: s ? s.expense_total : 0, tone: 'lime' as const, hint: s ? `자재 ${formatWonShort(s.material_total)} · 인건비 ${formatWonShort(s.labor_total)} · 기타 ${formatWonShort(s.other_total)}` : '' },
    { key: 'remaining', label: '남은 예산', value: s ? s.remaining_budget : 0, tone: 'text' as const, hint: '견적 − 지출' },
    { key: 'profit', label: '예상 이익', value: s ? s.expected_profit : 0, tone: 'lime' as const, hint: '견적 − 지출' },
  ];
  return (
    <View style={styles.grid}>
      {boxes.map((b) => (
        <View key={b.key} style={styles.box}>
          <Text style={styles.boxLabel}>{b.label}</Text>
          <Text style={[styles.boxValue, b.tone === 'lime' && { color: GLASS.lime }]} numberOfLines={1}>
            {formatWonShort(b.value)}
          </Text>
          <Text style={styles.boxSub} numberOfLines={2}>
            {b.hint}
          </Text>
        </View>
      ))}
    </View>
  );
}

/* ───────────────────────── 자재 발주 줄 ───────────────────────── */

export function MaterialRow({
  material,
  showPrice,
  canEdit,
  canToggle,
  busy,
  warning,
  onToggleStatus,
  onEdit,
  onDelete,
}: {
  material: SiteMaterialView;
  /** 관리자만 단가·금액·거래처·메모를 본다 */
  showPrice: boolean;
  /** 관리자만 편집·삭제 */
  canEdit: boolean;
  /** 관리자·작업자 입고확인 토글 */
  canToggle: boolean;
  busy?: boolean;
  warning?: ArrivalWarning | null;
  onToggleStatus?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const status = normalizeMaterialStatus(material.status);
  const received = status === 'received';
  return (
    <View style={styles.matCard}>
      <View style={styles.matTop}>
        <View style={[styles.statusPill, received ? styles.statusDone : styles.statusOrdered]}>
          <Text style={[styles.statusText, received ? styles.statusTextDone : styles.statusTextOrdered]}>
            {materialStatusLabel(status)}
          </Text>
        </View>
        <Text style={styles.matName} numberOfLines={2}>
          {material.name}
        </Text>
        {showPrice ? (
          <Text style={styles.matAmount} numberOfLines={1}>
            {formatWon(Number(material.amount) || 0)}
          </Text>
        ) : null}
      </View>

      <View style={styles.matMetaRow}>
        {showPrice ? (
          <Text style={styles.matMeta} numberOfLines={1}>
            {`${Number(material.qty) || 0} × ${formatWon(Number(material.unit_price) || 0)}`}
          </Text>
        ) : null}
        {material.process_code ? (
          <View style={styles.matTag}>
            <Text style={styles.matTagText}>{material.process_code}</Text>
          </View>
        ) : null}
        {material.arrival_date ? (
          <Text style={styles.matMeta} numberOfLines={1}>
            도착 {material.arrival_date}
          </Text>
        ) : (
          <Text style={styles.matMetaDim} numberOfLines={1}>
            도착일 미정
          </Text>
        )}
      </View>

      {showPrice && material.vendor ? (
        <Text style={styles.matMetaDim} numberOfLines={1}>
          거래처 · {material.vendor}
        </Text>
      ) : null}
      {showPrice && material.memo ? (
        <Text style={styles.matMemo} numberOfLines={3}>
          {material.memo}
        </Text>
      ) : null}

      {warning?.late && warning.message ? (
        <View style={styles.warnRow}>
          <Ionicons name="alert-circle-outline" size={15} color={GLASS.danger} />
          <Text style={styles.warnText} numberOfLines={2}>
            {warning.message}
          </Text>
        </View>
      ) : null}

      <View style={styles.matActions}>
        {canToggle ? (
          <PressableScale
            onPress={onToggleStatus}
            disabled={busy}
            haptic="light"
            pressedScale={0.97}
            style={[styles.smallBtn, received && styles.smallBtnOn]}
            accessibilityRole="button"
            accessibilityLabel={`${material.name} ${received ? '발주중으로 되돌리기' : '입고완료로 바꾸기'}`}>
            <Ionicons
              name={received ? 'refresh-outline' : 'checkmark-circle-outline'}
              size={15}
              color={received ? GLASS.onLime : GLASS.lime}
            />
            <Text style={[styles.smallBtnText, received && styles.smallBtnTextOn]}>
              {received ? '발주중으로' : '입고완료'}
            </Text>
          </PressableScale>
        ) : null}
        <View style={{ flex: 1 }} />
        {canEdit ? (
          <>
            <PressableScale
              onPress={onEdit}
              disabled={busy}
              haptic="light"
              hitSlop={4}
              pressedScale={0.9}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={`${material.name} 자재 편집`}>
              <Ionicons name="create-outline" size={18} color={GLASS.lime} />
            </PressableScale>
            <PressableScale
              onPress={onDelete}
              disabled={busy}
              haptic="light"
              hitSlop={4}
              pressedScale={0.9}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={`${material.name} 자재 삭제`}>
              <Ionicons name="trash-outline" size={18} color={GLASS.danger} />
            </PressableScale>
          </>
        ) : null}
      </View>
    </View>
  );
}

/* ───────────────────────── 자재 입력칸 ───────────────────────── */

export function MaterialFormFields({
  values,
  onChange,
  error,
  owner,
}: {
  values: MaterialFormValues;
  onChange: (patch: Partial<MaterialFormValues>) => void;
  error: string | null;
  owner: boolean;
}) {
  const preview = materialAmount(Number(String(values.unitPrice).replace(/[^0-9]/g, '') || 0), Number(String(values.qty).replace(/[^0-9.]/g, '') || 0));
  return (
    <View style={{ gap: 14 }}>
      <SiteField label="자재 이름" required>
        <SiteTextInput
          value={values.name}
          onChangeText={(t) => onChange({ name: t })}
          placeholder="예: 타일 300×300 · 스테인리스 수전"
          maxLength={80}
          accessibilityLabel="자재 이름"
        />
      </SiteField>

      {owner ? (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1.3 }}>
              <SiteField label="단가 (원)">
                <SiteTextInput
                  value={values.unitPrice}
                  onChangeText={(t) => onChange({ unitPrice: t.replace(/[^0-9]/g, '') })}
                  placeholder="25000"
                  keyboardType="number-pad"
                  maxLength={12}
                  accessibilityLabel="자재 단가"
                />
              </SiteField>
            </View>
            <View style={{ flex: 0.8 }}>
              <SiteField label="수량">
                <SiteTextInput
                  value={values.qty}
                  onChangeText={(t) => onChange({ qty: t.replace(/[^0-9.]/g, '') })}
                  placeholder="20"
                  keyboardType="decimal-pad"
                  maxLength={8}
                  accessibilityLabel="자재 수량"
                />
              </SiteField>
            </View>
          </View>
          <SiteFormHint>{`금액 = 단가 × 수량 → ${formatWon(preview)}`}</SiteFormHint>
        </>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <SiteField label="도착일 (선택)">
            <SiteTextInput
              value={values.arrivalDate}
              onChangeText={(t) => onChange({ arrivalDate: t })}
              placeholder="2027-01-06"
              maxLength={10}
              accessibilityLabel="자재 도착일"
            />
          </SiteField>
        </View>
      </View>

      <SiteField label="공정 21종 (선택 — 도착일 경고 기준)">
        <ProcessChipGrid value={values.processCode} onChange={(code) => onChange({ processCode: code })} />
      </SiteField>

      <SiteField label="상태">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {MATERIAL_STATUSES.map((s) => (
            <GlassChip
              key={s}
              label={materialStatusLabel(s)}
              active={values.status === s}
              onPress={() => onChange({ status: s })}
              compact
            />
          ))}
        </View>
      </SiteField>

      {owner ? (
        <>
          <SiteField label="거래처 (선택)">
            <SiteTextInput
              value={values.vendor}
              onChangeText={(t) => onChange({ vendor: t })}
              placeholder="예: 대한타일"
              maxLength={60}
              accessibilityLabel="자재 거래처"
            />
          </SiteField>
          <SiteField label="메모 (선택)">
            <SiteTextInput
              value={values.memo}
              onChangeText={(t) => onChange({ memo: t })}
              placeholder="예: 욕실 2곳 · 1월 6일 오전 도착"
              maxLength={300}
              multiline
              style={styles.memoInput}
              accessibilityLabel="자재 메모"
            />
          </SiteField>
        </>
      ) : null}

      <SiteFormError text={error} />
    </View>
  );
}

/* ───────────────────────── 돈 원장 줄 ───────────────────────── */

export type LedgerRowEntry = Pick<
  SiteLedgerEntry,
  'id' | 'kind' | 'title' | 'amount' | 'work_date' | 'paid' | 'memo'
> & { user_name?: string };

export function LedgerRow({
  entry,
  siteName,
  canTogglePaid = true,
  canEdit = true,
  busy,
  onTogglePaid,
  onEdit,
  onDelete,
}: {
  entry: LedgerRowEntry;
  /** 내 지갑에서만 — 현장 이름 배지 */
  siteName?: string;
  canTogglePaid?: boolean;
  canEdit?: boolean;
  busy?: boolean;
  onTogglePaid?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const kind = normalizeLedgerKind(entry.kind);
  const income = kind === 'client_payment' || kind === 'income_quote';
  const kindTone =
    kind === 'client_payment' || kind === 'income_quote'
      ? styles.kindIncome
      : kind === 'labor_pay'
        ? styles.kindLabor
        : styles.kindExpense;
  return (
    <View style={styles.ledCard}>
      <View style={styles.ledTop}>
        <View style={[styles.kindTag, kindTone]}>
          <Text style={styles.kindTagText}>{ledgerKindLabel(kind)}</Text>
        </View>
        <Text style={styles.ledTitle} numberOfLines={2}>
          {entry.title}
        </Text>
        <Text style={[styles.ledAmount, income && { color: GLASS.lime }]} numberOfLines={1}>
          {income ? '+' : '−'}
          {formatWon(entry.amount)}
        </Text>
      </View>

      <View style={styles.ledMetaRow}>
        <Text style={styles.ledMeta} numberOfLines={1}>
          {entry.work_date ? entry.work_date : '날짜 없음'}
          {entry.user_name ? ` · ${entry.user_name}` : ''}
        </Text>
        {siteName ? (
          <View style={styles.matTag}>
            <Text style={styles.matTagText} numberOfLines={1}>
              {siteName}
            </Text>
          </View>
        ) : null}
      </View>
      {entry.memo ? (
        <Text style={styles.ledMemo} numberOfLines={3}>
          {entry.memo}
        </Text>
      ) : null}

      <View style={styles.matActions}>
        {canTogglePaid ? (
          <PressableScale
            onPress={onTogglePaid}
            disabled={busy}
            haptic="light"
            pressedScale={0.97}
            style={[styles.smallBtn, entry.paid && styles.smallBtnOn]}
            accessibilityRole="button"
            accessibilityLabel={`${entry.title} ${entry.paid ? '입금 대기로 되돌리기' : '입금 완료로 표시'}`}>
            <Ionicons name={entry.paid ? 'checkmark-circle' : 'time-outline'} size={15} color={entry.paid ? GLASS.onLime : GLASS.lime} />
            <Text style={[styles.smallBtnText, entry.paid && styles.smallBtnTextOn]}>
              {entry.paid ? '입금 완료' : '입금 대기'}
            </Text>
          </PressableScale>
        ) : null}
        <View style={{ flex: 1 }} />
        {canEdit ? (
          <>
            <PressableScale
              onPress={onEdit}
              disabled={busy}
              haptic="light"
              hitSlop={4}
              pressedScale={0.9}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={`${entry.title} 돈 내역 편집`}>
              <Ionicons name="create-outline" size={18} color={GLASS.lime} />
            </PressableScale>
            <PressableScale
              onPress={onDelete}
              disabled={busy}
              haptic="light"
              hitSlop={4}
              pressedScale={0.9}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel={`${entry.title} 돈 내역 삭제`}>
              <Ionicons name="trash-outline" size={18} color={GLASS.danger} />
            </PressableScale>
          </>
        ) : null}
      </View>
    </View>
  );
}

/* ───────────────────────── 돈 원장 입력칸 ───────────────────────── */

export function LedgerFormFields({
  values,
  onChange,
  error,
  todayHint,
  members,
}: {
  values: LedgerFormValues;
  onChange: (patch: Partial<LedgerFormValues>) => void;
  error: string | null;
  todayHint?: string;
  /** 현장 사람 목록 — 일당(labor_pay)을 받을 사람을 고르면 그 사람 내 지갑에 쌓인다 */
  members?: { user_id: string; user_name: string; role: string }[];
}) {
  const pickable = (members ?? []).filter((m) => m.role !== 'owner');
  return (
    <View style={{ gap: 14 }}>
      <SiteField label="종류" required>
        <View style={styles.wrapRow}>
          {LEDGER_FORM_KINDS.map((k: LedgerKind) => (
            <GlassChip
              key={k}
              label={ledgerKindLabel(k)}
              active={normalizeLedgerKind(values.kind) === k}
              onPress={() => onChange({ kind: k, paid: k === 'client_payment' })}
              compact
            />
          ))}
        </View>
      </SiteField>

      <SiteField label="내용" required>
        <SiteTextInput
          value={values.title}
          onChangeText={(t) => onChange({ title: t })}
          placeholder="예: 목공 일당 · 계약금 입금 · 운반비"
          maxLength={60}
          accessibilityLabel="돈 내역 내용"
        />
      </SiteField>

      {pickable.length > 0 && normalizeLedgerKind(values.kind) === 'labor_pay' ? (
        <SiteField label="일당 받을 사람 (선택)">
          <View style={styles.wrapRow}>
            <GlassChip
              label="없음"
              active={!values.userId}
              onPress={() => onChange({ userId: null })}
              compact
            />
            {pickable.map((m) => (
              <GlassChip
                key={m.user_id}
                label={`${m.user_name || '이름 없음'} · ${m.role === 'client' ? '발주자' : '작업자'}`}
                active={values.userId === m.user_id}
                onPress={() => onChange({ userId: m.user_id })}
                compact
              />
            ))}
          </View>
        </SiteField>
      ) : null}

      <SiteField label="금액 (원)" required>
        <SiteTextInput
          value={values.amount}
          onChangeText={(t) => onChange({ amount: t.replace(/[^0-9]/g, '') })}
          placeholder="300000"
          keyboardType="number-pad"
          maxLength={12}
          accessibilityLabel="돈 내역 금액"
        />
      </SiteField>

      <SiteField label="날짜 (선택)">
        <SiteTextInput
          value={values.workDate}
          onChangeText={(t) => onChange({ workDate: t })}
          placeholder={todayHint ?? '2026-12-29'}
          maxLength={10}
          accessibilityLabel="돈 내역 날짜"
        />
      </SiteField>

      <SiteField label="입금 상태">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <GlassChip label="입금 대기" active={!values.paid} onPress={() => onChange({ paid: false })} compact />
          <GlassChip label="입금 완료" active={values.paid} onPress={() => onChange({ paid: true })} compact />
        </View>
      </SiteField>

      <SiteField label="메모 (선택)">
        <SiteTextInput
          value={values.memo}
          onChangeText={(t) => onChange({ memo: t })}
          placeholder="예: 이목수 12/29~12/30 · 계좌이체"
          maxLength={300}
          multiline
          style={styles.memoInput}
          accessibilityLabel="돈 내역 메모"
        />
      </SiteField>

      <SiteFormError text={error} />
    </View>
  );
}

/* ───────────────────────── 초대 코드 한 줄 ───────────────────────── */

export function InviteRow({
  invite,
  busy,
  onCopy,
  onShare,
  onRevoke,
}: {
  invite: SiteInvite;
  busy?: boolean;
  onCopy: () => void;
  onShare?: () => void;
  onRevoke: () => void;
}) {
  return (
    <View style={styles.invCard}>
      <View style={styles.invTop}>
        <View style={styles.invRoleTag}>
          <Text style={styles.invRoleText}>{invite.role === 'client' ? '발주자' : '작업자'}</Text>
        </View>
        <Text style={styles.invCode} selectable>
          {invite.code}
        </Text>
        <View style={{ flex: 1 }} />
        <Text style={styles.invExpiry}>{inviteExpiryLabel(invite.expires_at)}</Text>
      </View>
      <Text style={styles.invMeta} numberOfLines={1}>
        {invite.max_uses === null
          ? `${invite.used_count}명 사용 · 인원 제한 없음`
          : `${invite.used_count}/${invite.max_uses}명 사용 · ${invite.remaining_uses ?? 0}명 남음`}
      </Text>
      <View style={styles.matActions}>
        <PressableScale onPress={onCopy} disabled={busy} haptic="light" pressedScale={0.97} style={styles.smallBtn} accessibilityRole="button" accessibilityLabel={`${invite.code} 코드 복사`}>
          <Ionicons name="copy-outline" size={15} color={GLASS.lime} />
          <Text style={styles.smallBtnText}>코드 복사</Text>
        </PressableScale>
        {onShare ? (
          <PressableScale onPress={onShare} disabled={busy} haptic="light" pressedScale={0.97} style={styles.smallBtn} accessibilityRole="button" accessibilityLabel={`${invite.code} 코드 공유`}>
            <Ionicons name="share-outline" size={15} color={GLASS.lime} />
            <Text style={styles.smallBtnText}>공유</Text>
          </PressableScale>
        ) : null}
        <View style={{ flex: 1 }} />
        <PressableScale onPress={onRevoke} disabled={busy} haptic="light" pressedScale={0.97} style={styles.smallBtnDanger} accessibilityRole="button" accessibilityLabel={`${invite.code} 초대 코드 폐기`}>
          <Ionicons name="close-circle-outline" size={15} color={GLASS.danger} />
          <Text style={styles.smallBtnDangerText}>폐기</Text>
        </PressableScale>
      </View>
    </View>
  );
}

export const MATERIAL_FORM_FALLBACK = EMPTY_MATERIAL_FORM;
export const LEDGER_FORM_FALLBACK = EMPTY_LEDGER_FORM;

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  box: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  boxLabel: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '700',
    color: GLASS.text3,
  },
  boxValue: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
    letterSpacing: -0.4,
    color: GLASS.text,
    marginTop: 4,
  },
  boxSub: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '600',
    color: GLASS.text4,
    marginTop: 3,
  },

  matCard: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    marginBottom: 8,
    gap: 5,
  },
  matTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  statusPill: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  statusOrdered: {
    backgroundColor: 'rgba(255,209,102,0.15)',
    borderColor: 'rgba(255,209,102,0.32)',
  },
  statusDone: {
    backgroundColor: GLASS.limeDim,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  statusText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '800',
  },
  statusTextOrdered: { color: '#FFD166' },
  statusTextDone: { color: GLASS.lime },
  matName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  matAmount: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '900',
    color: GLASS.lime,
  },
  matMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  matMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: GLASS.text3,
  },
  matMetaDim: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text4,
  },
  matTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  matTagText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '800',
    color: GLASS.text2,
  },
  matMemo: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text2,
  },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: GLASS.dangerDim,
    borderWidth: 1,
    borderColor: 'rgba(255,138,122,0.30)',
  },
  warnText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: GLASS.danger,
  },
  matActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },
  smallBtnOn: {
    backgroundColor: GLASS.lime,
    borderColor: GLASS.lime,
  },
  smallBtnText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: GLASS.lime,
  },
  smallBtnTextOn: {
    color: GLASS.onLime,
  },
  smallBtnDanger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: GLASS.dangerDim,
    borderWidth: 1,
    borderColor: 'rgba(255,138,122,0.30)',
  },
  smallBtnDangerText: {
    fontSize: 13,
    lineHeight: 17,
    fontWeight: '800',
    color: GLASS.danger,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: GLASS.inset,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
  },

  ledCard: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.card,
    borderWidth: 1,
    borderColor: GLASS.borderSoft,
    marginBottom: 8,
    gap: 5,
  },
  ledTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  kindTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
  },
  kindIncome: {
    backgroundColor: GLASS.limeDim,
    borderColor: 'rgba(200,255,62,0.30)',
  },
  kindLabor: {
    backgroundColor: 'rgba(125,190,255,0.14)',
    borderColor: 'rgba(125,190,255,0.30)',
  },
  kindExpense: {
    backgroundColor: GLASS.dangerDim,
    borderColor: 'rgba(255,138,122,0.30)',
  },
  kindTagText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '800',
    color: GLASS.text2,
  },
  ledTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '800',
    letterSpacing: -0.2,
    color: GLASS.text,
  },
  ledAmount: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '900',
    color: GLASS.text,
  },
  ledMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ledMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: GLASS.text3,
  },
  ledMemo: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: GLASS.text2,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  memoInput: {
    minHeight: 76,
    paddingTop: 12,
    paddingBottom: 12,
    textAlignVertical: 'top',
  },

  invCard: {
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: GLASS.cardStrong,
    borderWidth: 1,
    borderColor: GLASS.border,
    marginBottom: 8,
    gap: 5,
  },
  invTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  invRoleTag: {
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
    backgroundColor: GLASS.limeDim,
  },
  invRoleText: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '800',
    color: GLASS.lime,
  },
  invCode: {
    fontSize: 21,
    lineHeight: 27,
    fontWeight: '900',
    letterSpacing: 2,
    color: GLASS.text,
  },
  invExpiry: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '800',
    color: GLASS.text3,
  },
  invMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
    color: GLASS.text3,
  },
});
