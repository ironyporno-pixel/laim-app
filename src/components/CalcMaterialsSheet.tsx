import React, { useEffect, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { PressableScale } from '@/components/PressableScale';
import { Chip, parseNum, tapHaptic, toolStyles } from '@/components/toolKit';
import {
  MATERIAL_TARGETS,
  MATERIAL_UNITS,
  cloneDefaultMaterials,
  computeMaterial,
  coverageSqmOf,
  createCustomMaterialId,
  deleteMaterial,
  formatSqm,
  materialNote,
  toggleMaterial,
  upsertMaterial,
  type CalcAreas,
  type CalcMaterial,
  type MaterialSpec,
  type MaterialTarget,
  type MaterialUnit,
} from '@/domain/calcMaterials';
import { colors, radius, sp, type, themedStyles, useThemeVersion } from '@/theme/tokens';

/**
 * 물량 계산 — 자재 목록 편집 시트
 *
 *  · 목록: 기본 품목 8가지 + 직접 추가한 품목. 스위치로 결과에 넣고 빼며, 줄을 누르면 규격을 고친다.
 *  · 편집: 이름 · 단위 · 계산 대상(바닥/벽/벽+천장/전체/수량 직접) · 규격(1단위 면적 또는 가로×세로·한 단위 장수)
 *  · 규격을 고치는 동안 "이 현장 기준 몇 박스"가 바로 보이고, 저장하면 물량 계산 화면이 곧바로 다시 계산한다.
 *  · 바뀐 품목·규격은 부모(CalcTool)가 AsyncStorage 에 저장하고, 「기본값으로 되돌리기」로 기본 8품목으로 돌아간다.
 */

type Draft = {
  /** null 이면 새 품목 */
  id: string | null;
  builtin: boolean;
  enabled: boolean;
  name: string;
  unit: MaterialUnit;
  target: MaterialTarget;
  specKind: 'area' | 'size';
  coverage: string;
  widthMm: string;
  heightMm: string;
  perUnit: string;
  directQty: string;
};

function draftFromMaterial(m: CalcMaterial): Draft {
  return {
    id: m.id,
    builtin: m.builtin,
    enabled: m.enabled,
    name: m.name,
    unit: m.unit,
    target: m.target,
    specKind: m.spec.kind === 'size' ? 'size' : 'area',
    coverage: m.spec.kind === 'area' ? String(m.spec.coverageSqm) : '',
    widthMm: m.spec.kind === 'size' ? String(m.spec.widthMm) : '',
    heightMm: m.spec.kind === 'size' ? String(m.spec.heightMm) : '',
    perUnit: m.spec.kind === 'size' ? String(m.spec.perUnit) : '1',
    directQty: m.directQty > 0 ? String(m.directQty) : '',
  };
}

const NEW_DRAFT: Draft = {
  id: null,
  builtin: false,
  enabled: true,
  name: '',
  unit: '박스',
  target: 'floor',
  specKind: 'area',
  coverage: '',
  widthMm: '',
  heightMm: '',
  perUnit: '1',
  directQty: '',
};

/** 저장하기 전 검사 — 문제가 있으면 안내 문구, 없으면 null */
function draftError(d: Draft): string | null {
  if (!d.name.trim()) return '품목 이름을 입력해 주세요.';
  if (d.target === 'direct') {
    return parseNum(d.directQty) > 0 ? null : `쓸 수량(${d.unit})을 0보다 크게 입력해 주세요.`;
  }
  if (d.specKind === 'area') {
    return parseNum(d.coverage) > 0 ? null : `1${d.unit} 면적(㎡)을 0보다 크게 입력해 주세요.`;
  }
  if (!(parseNum(d.widthMm) > 0) || !(parseNum(d.heightMm) > 0)) return '가로·세로 규격(mm)을 입력해 주세요.';
  if (parseNum(d.perUnit) < 1) return `1${d.unit}에 든 장수를 1 이상으로 입력해 주세요.`;
  return null;
}

function draftToMaterial(d: Draft, id: string): CalcMaterial {
  const spec: MaterialSpec =
    d.specKind === 'area'
      ? { kind: 'area', coverageSqm: parseNum(d.coverage) }
      : {
          kind: 'size',
          widthMm: parseNum(d.widthMm),
          heightMm: parseNum(d.heightMm),
          perUnit: Math.max(1, Math.round(parseNum(d.perUnit, 1))),
        };
  return {
    id,
    name: d.name.trim().slice(0, 40),
    unit: d.unit,
    target: d.target,
    spec,
    directQty: parseNum(d.directQty),
    enabled: d.enabled,
    builtin: d.builtin,
  };
}

/** 숫자 입력칸 — toolKit Field 와 같은 모양에 placeholder 만 더했다 */
function NumField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={colors.ink4}
        style={toolStyles.input}
        accessibilityLabel={label}
      />
    </View>
  );
}

export function CalcMaterialsSheet({
  visible,
  onClose,
  materials,
  onChange,
  areas,
  lossRate,
}: {
  visible: boolean;
  onClose: () => void;
  materials: CalcMaterial[];
  onChange: (next: CalcMaterial[]) => void;
  areas: CalcAreas;
  lossRate: number;
}) {
  useThemeVersion();
  const [editing, setEditing] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 두 번 눌러 확인하는 동작 — 'reset': 기본값 되돌리기, 'delete': 사용자 품목 삭제 */
  const [armed, setArmed] = useState<'reset' | 'delete' | null>(null);

  // 열 때는 항상 목록부터 보여 준다
  useEffect(() => {
    if (visible) {
      setEditing(null);
      setError(null);
      setArmed(null);
    }
  }, [visible]);

  const patch = (p: Partial<Draft>) => {
    setError(null);
    setEditing((d) => (d ? { ...d, ...p } : d));
  };

  const startAdd = () => {
    tapHaptic();
    setError(null);
    setArmed(null);
    setEditing({ ...NEW_DRAFT });
  };

  const startEdit = (m: CalcMaterial) => {
    setError(null);
    setArmed(null);
    setEditing(draftFromMaterial(m));
  };

  const cancelEdit = () => {
    setError(null);
    setArmed(null);
    setEditing(null);
  };

  const saveEdit = () => {
    if (!editing) return;
    const msg = draftError(editing);
    if (msg) {
      setError(msg);
      return;
    }
    const id = editing.id ?? createCustomMaterialId(materials);
    tapHaptic();
    onChange(upsertMaterial(materials, draftToMaterial(editing, id)));
    setError(null);
    setArmed(null);
    setEditing(null);
  };

  const doDelete = () => {
    if (!editing?.id) return;
    tapHaptic();
    onChange(deleteMaterial(materials, editing.id));
    setError(null);
    setArmed(null);
    setEditing(null);
  };

  const doReset = () => {
    tapHaptic();
    onChange(cloneDefaultMaterials());
    setArmed(null);
  };

  /** 고치는 동안 바로 보이는 "이 현장 기준" 결과 */
  const preview = useMemo(() => {
    if (!editing || draftError(editing)) return null;
    const m = draftToMaterial(editing, editing.id ?? 'preview');
    const q = computeMaterial(m, areas, lossRate);
    if (m.target === 'direct') return `수량 ${q.qty}${m.unit}`;
    return `1${m.unit} = ${formatSqm(coverageSqmOf(m.spec))}㎡ · 이 현장 기준 ${q.qty}${m.unit}`;
  }, [editing, areas, lossRate]);

  const title = editing ? (editing.id ? '품목 편집' : '품목 추가') : '자재 목록';
  const subtitle = editing ? '저장하면 바로 다시 계산돼요' : '품목·규격은 이 기기에 저장돼요';

  const footer = editing ? (
    armed === 'delete' ? (
      <View style={styles.footerBox}>
        <Text style={styles.confirmText}>‘{editing.name.trim() || '새 품목'}’ 품목을 목록에서 지울까요?</Text>
        <View style={styles.footerRow}>
          <PressableScale onPress={() => setArmed(null)} style={styles.ghostBtn} haptic="light">
            <Text style={styles.ghostText}>취소</Text>
          </PressableScale>
          <PressableScale onPress={doDelete} style={styles.dangerBtn} haptic="medium">
            <Text style={styles.dangerText}>지우기</Text>
          </PressableScale>
        </View>
      </View>
    ) : (
      <View style={styles.footerRow}>
        {editing.id && !editing.builtin ? (
          <PressableScale onPress={() => setArmed('delete')} style={styles.dangerBtn} haptic="light">
            <Text style={styles.dangerText}>삭제</Text>
          </PressableScale>
        ) : null}
        <PressableScale onPress={saveEdit} style={styles.primaryBtn} haptic="medium">
          <Text style={styles.primaryText}>저장</Text>
        </PressableScale>
      </View>
    )
  ) : armed === 'reset' ? (
    <View style={styles.footerBox}>
      <Text style={styles.confirmText}>
        기본 품목 8가지와 기본 규격으로 되돌릴까요? 직접 추가한 품목은 지워져요.
      </Text>
      <View style={styles.footerRow}>
        <PressableScale onPress={() => setArmed(null)} style={styles.ghostBtn} haptic="light">
          <Text style={styles.ghostText}>취소</Text>
        </PressableScale>
        <PressableScale onPress={doReset} style={styles.primaryBtn} haptic="medium">
          <Text style={styles.primaryText}>되돌리기</Text>
        </PressableScale>
      </View>
    </View>
  ) : (
    <View style={styles.footerBox}>
      <PressableScale onPress={startAdd} style={styles.primaryBtn} haptic="medium">
        <Ionicons name="add" size={20} color={colors.onLime} />
        <Text style={styles.primaryText}>품목 추가</Text>
      </PressableScale>
      <PressableScale
        onPress={() => {
          tapHaptic();
          setArmed('reset');
        }}
        style={styles.ghostBtn}
        haptic="light">
        <Text style={styles.ghostText}>기본값으로 되돌리기</Text>
      </PressableScale>
    </View>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} title={title} subtitle={subtitle} footer={footer} scrollable>
      {editing ? (
        <>
          <PressableScale onPress={cancelEdit} style={styles.backBtn} haptic="light" accessibilityLabel="목록으로">
            <Ionicons name="chevron-back" size={16} color={colors.ink2} />
            <Text style={styles.backText}>목록으로</Text>
          </PressableScale>

          <Text style={styles.fieldLabel}>이름</Text>
          <TextInput
            value={editing.name}
            onChangeText={(v) => patch({ name: v })}
            placeholder="예) 타일 본드"
            placeholderTextColor={colors.ink4}
            style={toolStyles.input}
            maxLength={24}
            accessibilityLabel="품목 이름"
          />

          <Text style={styles.fieldLabel}>단위</Text>
          <View style={styles.chipRow}>
            {MATERIAL_UNITS.map((u) => (
              <Chip key={u} label={u} compact active={editing.unit === u} onPress={() => patch({ unit: u })} />
            ))}
          </View>

          <Text style={styles.fieldLabel}>계산 대상</Text>
          <View style={styles.chipRow}>
            {MATERIAL_TARGETS.map((t) => (
              <Chip
                key={t.id}
                label={t.label}
                compact
                active={editing.target === t.id}
                onPress={() => patch({ target: t.id })}
              />
            ))}
          </View>

          {editing.target === 'direct' ? (
            <>
              <NumField
                label={`수량 (${editing.unit})`}
                value={editing.directQty}
                onChange={(v) => patch({ directQty: v })}
                placeholder="예) 3"
              />
              <Text style={styles.hint}>수량 직접은 로스율을 더하지 않고 입력한 값 그대로 보여 줘요.</Text>
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>규격 기준</Text>
              <View style={styles.chipRow}>
                <Chip
                  label="면적 기준"
                  active={editing.specKind === 'area'}
                  onPress={() => patch({ specKind: 'area' })}
                />
                <Chip
                  label="가로×세로 규격"
                  active={editing.specKind === 'size'}
                  onPress={() => patch({ specKind: 'size' })}
                />
              </View>

              {editing.specKind === 'area' ? (
                <NumField
                  label={`1${editing.unit} 면적 (㎡)`}
                  value={editing.coverage}
                  onChange={(v) => patch({ coverage: v })}
                  placeholder="예) 15"
                />
              ) : (
                <>
                  <View style={styles.row2}>
                    <NumField
                      label="가로 (mm)"
                      value={editing.widthMm}
                      onChange={(v) => patch({ widthMm: v })}
                      placeholder="600"
                    />
                    <NumField
                      label="세로 (mm)"
                      value={editing.heightMm}
                      onChange={(v) => patch({ heightMm: v })}
                      placeholder="600"
                    />
                  </View>
                  <NumField
                    label={`1${editing.unit}에 몇 장`}
                    value={editing.perUnit}
                    onChange={(v) => patch({ perUnit: v })}
                    placeholder="4"
                  />
                </>
              )}
            </>
          )}

          {preview ? (
            <View style={styles.previewBox}>
              <Text style={styles.previewText}>{preview}</Text>
            </View>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </>
      ) : (
        <>
          {materials.length === 0 ? (
            <Text style={styles.emptyText}>품목이 없어요. 아래 「품목 추가」로 새 품목을 만들어 보세요.</Text>
          ) : null}
          {materials.map((m) => {
            const q = computeMaterial(m, areas, lossRate);
            return (
              <View key={m.id} style={[styles.item, !m.enabled && styles.itemOff]}>
                <PressableScale
                  onPress={() => startEdit(m)}
                  style={styles.itemMain}
                  haptic="light"
                  accessibilityLabel={`${m.name} 편집`}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {m.name}
                    </Text>
                    <Text style={styles.itemNote} numberOfLines={1}>
                      {materialNote(m)}
                    </Text>
                  </View>
                  {m.enabled ? (
                    <Text style={styles.itemQty}>
                      {q.qty}
                      {m.unit}
                    </Text>
                  ) : null}
                </PressableScale>
                <Switch
                  value={m.enabled}
                  onValueChange={() => {
                    tapHaptic();
                    onChange(toggleMaterial(materials, m.id));
                  }}
                  trackColor={{ false: colors.surface3, true: colors.lime }}
                  thumbColor={m.enabled ? colors.onLime : colors.ink2}
                  ios_backgroundColor={colors.surface3}
                  accessibilityLabel={`${m.name} 결과에 포함`}
                />
              </View>
            );
          })}
        </>
      )}
    </BottomSheet>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    fieldLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginTop: 2, marginBottom: -4 },
    chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    row2: { flexDirection: 'row', gap: sp.sm },
    backBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2, minHeight: 34 },
    backText: { ...type.chip, color: colors.ink2, fontSize: 14 },
    hint: { ...type.small, color: colors.ink3, lineHeight: 18 },
    previewBox: {
      paddingVertical: 10,
      paddingHorizontal: sp.md,
      borderRadius: radius.md,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    previewText: { ...type.chip, color: colors.limeInk, fontSize: 14 },
    errorText: { ...type.small, color: colors.danger, fontWeight: '700', lineHeight: 18 },
    emptyText: { ...type.small, color: colors.ink3, lineHeight: 18 },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingLeft: sp.md,
      paddingRight: 10,
      paddingVertical: 6,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    itemOff: { opacity: 0.55 },
    itemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingVertical: 4 },
    itemName: { ...type.bodyBold, fontSize: 15.5 },
    itemNote: { ...type.small, marginTop: 2 },
    itemQty: { fontSize: 15, fontWeight: '800', color: colors.limeInk },
    footerBox: { gap: sp.sm },
    footerRow: { flexDirection: 'row', gap: sp.sm },
    confirmText: { ...type.small, color: colors.ink2, lineHeight: 18, fontWeight: '600' },
    primaryBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 50,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    primaryText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    ghostBtn: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    ghostText: { fontSize: 15, fontWeight: '700', color: colors.ink2 },
    dangerBtn: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 50,
      minWidth: 72,
      paddingHorizontal: 16,
      borderRadius: radius.md,
      backgroundColor: colors.dangerDim,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    dangerText: { fontSize: 15, fontWeight: '800', color: colors.danger },
  }),
);
