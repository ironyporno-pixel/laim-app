import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
import {
  SHOP_SCRAPBOOK_LIMITS,
  SHOP_SCRAP_DEFAULT_ID,
  removeScrapItem,
  scrapCartNotice,
  scrapCount,
  scrapItemKey,
  scrapItemsForCart,
  type ShopScrapItem,
  type ShopScrapbook,
} from '@/domain/shopScrapbook';
import type { ShopCartLine } from '@/domain/shopCart';
import { shopOptionText, shopUnitPrice, type ShopCatalog } from '@/domain/shopCatalog';
import { wonText } from '@/domain/shopOrders';
import { addShopCartItem } from '@/store/ShopCartStore';
import {
  addShopScrapItem,
  createShopScrapbook,
  deleteShopScrapbook,
  loadShopScrapbooks,
  removeShopScrapItem,
  renameShopScrapbook,
} from '@/utils/shop';
import { colors, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

export interface ShopScrapSheetProps {
  visible: boolean;
  onClose: () => void;
  /** iOS 시트 Modal 이 완전히 내려간 뒤 한 번 (BottomSheet onDismiss 그대로) */
  onDismiss?: () => void;
  /** sku → 상품 (카탈로그) — 품절·이름·옵션 표시와 장바구니 담기에 쓴다 */
  bySku: ShopCatalog['bySku'];
  /**
   * 이 자재를 어느 폴더에 담을지 고르는 모드 (null 이면 내 스크랩 목록).
   * 상품 상세에서 고른 수량·옵션이 그대로 들어온다.
   */
  pickItem?: ShopCartLine | null;
  /** 폴더 목록이 바뀔 때마다 알려 준다 (헤더 개수 배지 등) */
  onScrapbooksChange?: (list: ShopScrapbook[]) => void;
  notify: (text: string) => void;
}

/**
 * 자재 편집샵 — 현장별 스크랩북 시트 (2027-01-02 · 3차)
 *
 *  · 현장마다 폴더(기본 '기본 찜' + 사용자가 만든 '잠실 17평' · '충인동 현장' …)를 두고 자재를 모은다.
 *    기기 저장(laim:shop:scrapbooks:v1) — 다른 기기와 동기화되지 않는다.
 *  · pick 모드(pickItem 있음): 폴더를 고르거나 새 폴더를 만들어 담는다 — 고른 수량·옵션까지 함께 저장.
 *  · 목록 모드: 폴더 칩 · 폴더 이름 바꾸기/지우기(기본 폴더는 못 지움) · 새 폴더 ·
 *    자재 체크 → 「장바구니에 담기」. 품절 상품은 자동으로 빼고 안내한다.
 *  · 화면 전환은 모두 이 시트 안에서 한다 — Modal 을 새로 띄우지 않는다.
 */
export function ShopScrapSheet({
  visible,
  onClose,
  onDismiss,
  bySku,
  pickItem,
  onScrapbooksChange,
  notify,
}: ShopScrapSheetProps) {
  useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const [books, setBooks] = useState<ShopScrapbook[]>([]);
  const [activeId, setActiveId] = useState<string>(SHOP_SCRAP_DEFAULT_ID);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  /** 새 폴더 만들기 — pick 모드에선 '만들어서 바로 담기', 목록 모드에선 빈 폴더 추가 */
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newError, setNewError] = useState('');
  /** 폴더 이름 바꾸기 */
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [renameError, setRenameError] = useState('');
  const [busy, setBusy] = useState(false);
  const wasOpen = useRef(false);
  const picking = !!pickItem;

  const applyList = (list: ShopScrapbook[]) => {
    setBooks(list);
    onScrapbooksChange?.(list);
  };

  useEffect(() => {
    if (visible && !wasOpen.current) {
      wasOpen.current = true;
      setChecked({});
      setNewOpen(false);
      setNewName('');
      setNewError('');
      setRenameOpen(false);
      setRenameText('');
      setRenameError('');
      setBusy(false);
      setActiveId(SHOP_SCRAP_DEFAULT_ID);
      loadShopScrapbooks()
        .then((list) => {
          setBooks(list);
          onScrapbooksChange?.(list);
        })
        .catch(() => {});
    }
    wasOpen.current = visible;
  }, [visible, onScrapbooksChange]);

  const active = books.find((f) => f.id === activeId) ?? books[0] ?? null;
  const allCount = useMemo(() => scrapCount(books), [books]);
  const activeItems = active?.items ?? [];
  const checkedItems = useMemo(
    () => activeItems.filter((it) => checked[scrapItemKey(it)]),
    [activeItems, checked],
  );
  const allChecked = activeItems.length > 0 && checkedItems.length === activeItems.length;

  const toggleChecked = (it: ShopScrapItem) => {
    const key = scrapItemKey(it);
    setChecked((c) => {
      const next = { ...c };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  };
  const toggleAll = () => {
    if (allChecked) {
      setChecked({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const it of activeItems) next[scrapItemKey(it)] = true;
    setChecked(next);
  };

  /** 폴더 하나에 담기 (pick 모드) — 이미 있으면 새로 넣지 않고 안내 */
  const pickFolder = async (folder: ShopScrapbook) => {
    if (!pickItem || busy) return;
    setBusy(true);
    try {
      const res = await addShopScrapItem(folder.id, pickItem);
      if (res.error) {
        notify(res.error);
        return;
      }
      applyList(res.list);
      notify(res.added ? `스크랩에 담았어요 · ${folder.name}` : `이미 스크랩에 있어요 · ${folder.name}`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  /** 새 폴더 만들기 — pick 모드면 만든 폴더에 바로 담는다 */
  const submitNewFolder = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const created = await createShopScrapbook(newName);
      if (!created.folder) {
        setNewError(created.error || '폴더를 만들지 못했어요.');
        return;
      }
      applyList(created.list);
      setNewOpen(false);
      setNewName('');
      setNewError('');
      if (pickItem) {
        const res = await addShopScrapItem(created.folder.id, pickItem);
        applyList(res.list);
        notify(res.added ? `스크랩에 담았어요 · ${created.folder.name}` : `이미 스크랩에 있어요 · ${created.folder.name}`);
        onClose();
        return;
      }
      setActiveId(created.folder.id);
      setChecked({});
      notify(`폴더를 만들었어요 · ${created.folder.name}`);
    } finally {
      setBusy(false);
    }
  };

  const submitRename = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const res = await renameShopScrapbook(active.id, renameText);
      if (res.error) {
        setRenameError(res.error);
        return;
      }
      applyList(res.list);
      setRenameOpen(false);
      setRenameError('');
      notify('폴더 이름을 바꿨어요');
    } finally {
      setBusy(false);
    }
  };

  const removeFolder = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const res = await deleteShopScrapbook(active.id);
      if (res.error) {
        notify(res.error);
        return;
      }
      applyList(res.list);
      setActiveId(SHOP_SCRAP_DEFAULT_ID);
      setChecked({});
      notify('폴더를 지웠어요');
    } finally {
      setBusy(false);
    }
  };

  const removeItem = async (it: ShopScrapItem) => {
    if (!active) return;
    const key = scrapItemKey(it);
    const list = removeScrapItem(books, active.id, key);
    const saved = await removeShopScrapItem(active.id, key);
    applyList(saved.length ? saved : list);
    setChecked((c) => {
      if (!c[key]) return c;
      const next = { ...c };
      delete next[key];
      return next;
    });
    notify('스크랩에서 뺐어요');
  };

  /** 체크한 자재를 장바구니에 담기 — 품절 상품은 자동 제외하고 안내 */
  const addCheckedToCart = () => {
    if (!checkedItems.length) return;
    const res = scrapItemsForCart(checkedItems, bySku);
    for (const line of res.added) addShopCartItem(line.sku, line.qty, line.options);
    const msg = scrapCartNotice(res);
    notify(msg || '담을 수 있는 자재가 없어요');
    setChecked({});
    if (res.added.length > 0) onClose();
  };

  const title = picking ? '스크랩에 담기' : '스크랩';
  const pickProduct = pickItem ? bySku[pickItem.sku] ?? null : null;
  const subtitle = picking
    ? pickProduct
      ? `${pickProduct.name}${pickItem?.options ? ` · ${shopOptionText(pickProduct, pickItem.options)}` : ''}`.slice(0, 80)
      : pickItem?.sku || ''
    : `현장별로 모아 둔 자재 · ${allCount}개`;

  const footer = picking ? (
    <GhostButton label="닫기" onPress={onClose} />
  ) : activeItems.length > 0 ? (
    <PrimaryButton
      label={
        checkedItems.length > 0
          ? `선택한 ${checkedItems.length}종 장바구니에 담기`
          : '자재를 골라 장바구니에 담아 보세요'
      }
      disabled={checkedItems.length === 0}
      onPress={addCheckedToCart}
    />
  ) : null;

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={onDismiss}
      title={title}
      subtitle={subtitle}
      showClose
      footer={footer}>
      {picking ? (
        /* ── pick 모드 — 어느 폴더에 담을까요? ── */
        <View style={styles.wrap} testID="shop-scrap-pick">
          <Text style={styles.sectionLabel}>폴더 선택</Text>
          {books.map((f) => {
            const already = !!pickItem && f.items.some((it) => scrapItemKey(it) === scrapItemKey(pickItem));
            return (
              <PressableScale
                key={f.id}
                onPress={() => void pickFolder(f)}
                disabled={busy}
                haptic="selection"
                pressedScale={0.985}
                style={styles.folderRow}
                accessibilityRole="button"
                accessibilityLabel={`스크랩 폴더 ${f.name}에 담기, ${f.items.length}개${already ? ', 이미 담김' : ''}`}>
                <View style={styles.folderIcon}>
                  <Ionicons name="folder-outline" size={18} color={colors.limeInk} />
                </View>
                <View style={styles.folderBody}>
                  <Text style={styles.folderName} numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text style={styles.folderMeta}>
                    {f.items.length}개{already ? ' · 이미 담김' : ''}
                  </Text>
                </View>
                <Text style={styles.folderPick}>{already ? '확인' : '담기'}</Text>
              </PressableScale>
            );
          })}

          {newOpen ? (
            <View style={styles.newBox}>
              <Text style={styles.fieldLabel}>새 폴더 이름</Text>
              <TextInput
                value={newName}
                onChangeText={(v) => {
                  setNewName(v);
                  if (newError) setNewError('');
                }}
                placeholder="예) 잠실 17평 · 충인동 현장"
                placeholderTextColor={colors.ink4}
                style={[styles.input, !!newError && styles.inputErr]}
                maxLength={SHOP_SCRAPBOOK_LIMITS.nameMax}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="새 폴더 이름"
                testID="shop-scrap-new-name"
                onSubmitEditing={() => void submitNewFolder()}
              />
              {newError ? <Text style={styles.fieldError}>{newError}</Text> : null}
              <View style={styles.newBtns}>
                <GhostButton label="취소" small onPress={() => { setNewOpen(false); setNewName(''); setNewError(''); }} style={styles.newBtn} />
                <PrimaryButton label="만들어서 담기" disabled={busy} onPress={() => void submitNewFolder()} style={styles.newBtn} />
              </View>
            </View>
          ) : (
            <PressableScale
              onPress={() => {
                setNewOpen(true);
                setNewName('');
                setNewError('');
              }}
              haptic="light"
              pressedScale={0.98}
              style={styles.newToggle}
              accessibilityRole="button"
              accessibilityLabel="새 폴더 만들어 담기"
              testID="shop-scrap-new-toggle">
              <Ionicons name="add" size={17} color={colors.limeInk} />
              <Text style={styles.newToggleText}>새 폴더 만들어 담기</Text>
            </PressableScale>
          )}
          <Text style={styles.note}>고른 옵션까지 함께 저장돼요. 스크랩은 이 기기에만 저장됩니다.</Text>
        </View>
      ) : books.length === 0 ? (
        <Text style={styles.note}>스크랩을 불러오는 중…</Text>
      ) : (
        /* ── 목록 모드 — 폴더별 자재 · 체크해서 장바구니에 담기 ── */
        <View style={styles.wrap} testID="shop-scrap-list">
          <View style={styles.folderChips}>
            {books.map((f) => {
              const on = f.id === active?.id;
              return (
                <PressableScale
                  key={f.id}
                  onPress={() => {
                    setActiveId(f.id);
                    setChecked({});
                    setRenameOpen(false);
                  }}
                  haptic="selection"
                  pressedScale={0.96}
                  style={[styles.folderChip, on && styles.folderChipOn]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`스크랩 폴더 ${f.name}, ${f.items.length}개${on ? ' 선택됨' : ''}`}>
                  <Text style={[styles.folderChipText, on && styles.folderChipTextOn]} numberOfLines={1}>
                    {f.name} {f.items.length}
                  </Text>
                </PressableScale>
              );
            })}
            <PressableScale
              onPress={() => {
                setNewOpen(true);
                setNewName('');
                setNewError('');
              }}
              haptic="light"
              pressedScale={0.96}
              style={styles.folderChipAdd}
              accessibilityRole="button"
              accessibilityLabel="새 폴더 만들기"
              testID="shop-scrap-folder-add">
              <Ionicons name="add" size={15} color={colors.limeInk} />
              <Text style={styles.folderChipAddText}>새 폴더</Text>
            </PressableScale>
          </View>

          {newOpen && !picking ? (
            <View style={styles.newBox}>
              <Text style={styles.fieldLabel}>새 폴더 이름</Text>
              <TextInput
                value={newName}
                onChangeText={(v) => {
                  setNewName(v);
                  if (newError) setNewError('');
                }}
                placeholder="예) 잠실 17평 · 충인동 현장"
                placeholderTextColor={colors.ink4}
                style={[styles.input, !!newError && styles.inputErr]}
                maxLength={SHOP_SCRAPBOOK_LIMITS.nameMax}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="새 폴더 이름"
                testID="shop-scrap-new-name"
                onSubmitEditing={() => void submitNewFolder()}
              />
              {newError ? <Text style={styles.fieldError}>{newError}</Text> : null}
              <View style={styles.newBtns}>
                <GhostButton label="취소" small onPress={() => { setNewOpen(false); setNewName(''); setNewError(''); }} style={styles.newBtn} />
                <PrimaryButton label="폴더 만들기" disabled={busy} onPress={() => void submitNewFolder()} style={styles.newBtn} />
              </View>
            </View>
          ) : null}

          {active ? (
            <View style={styles.folderHead}>
              <Text style={styles.folderHeadName} numberOfLines={1}>
                {active.name} · {activeItems.length}개
              </Text>
              <View style={styles.folderActions}>
                <PressableScale
                  onPress={() => {
                    setRenameOpen((v) => !v);
                    setRenameText(active.name);
                    setRenameError('');
                  }}
                  haptic="light"
                  hitSlop={6}
                  style={styles.folderAction}
                  accessibilityRole="button"
                  accessibilityLabel="폴더 이름 바꾸기">
                  <Text style={styles.folderActionText}>이름 바꾸기</Text>
                </PressableScale>
                {active.id !== SHOP_SCRAP_DEFAULT_ID ? (
                  <PressableScale
                    onPress={() => void removeFolder()}
                    haptic="light"
                    hitSlop={6}
                    style={styles.folderAction}
                    accessibilityRole="button"
                    accessibilityLabel="폴더 지우기">
                    <Text style={styles.folderActionDanger}>폴더 지우기</Text>
                  </PressableScale>
                ) : null}
              </View>
            </View>
          ) : null}

          {renameOpen && active ? (
            <View style={styles.newBox}>
              <Text style={styles.fieldLabel}>폴더 이름</Text>
              <TextInput
                value={renameText}
                onChangeText={(v) => {
                  setRenameText(v);
                  if (renameError) setRenameError('');
                }}
                style={[styles.input, !!renameError && styles.inputErr]}
                maxLength={SHOP_SCRAPBOOK_LIMITS.nameMax}
                autoCapitalize="words"
                autoCorrect={false}
                accessibilityLabel="폴더 이름"
                testID="shop-scrap-rename-input"
                onSubmitEditing={() => void submitRename()}
              />
              {renameError ? <Text style={styles.fieldError}>{renameError}</Text> : null}
              <View style={styles.newBtns}>
                <GhostButton label="취소" small onPress={() => setRenameOpen(false)} style={styles.newBtn} />
                <PrimaryButton label="이름 저장" disabled={busy} onPress={() => void submitRename()} style={styles.newBtn} />
              </View>
            </View>
          ) : null}

          {activeItems.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="bookmark-outline" size={24} color={colors.limeInk} />
              </View>
              <Text style={styles.emptyTitle}>이 폴더가 비어 있어요</Text>
              <Text style={styles.emptySub}>
                자재 편집샵에서 마음에 드는 자재의 북마크를 눌러{'\n'}이 현장 폴더에 담아 보세요.
              </Text>
            </View>
          ) : (
            <>
              <PressableScale
                onPress={toggleAll}
                haptic="selection"
                pressedScale={0.985}
                style={styles.checkAllRow}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allChecked }}
                aria-checked={allChecked}
                accessibilityLabel="전체 선택"
                testID="shop-scrap-check-all">
                <View style={[styles.check, allChecked && styles.checkOn]}>
                  {allChecked ? <Ionicons name="checkmark" size={13} color={colors.onLime} /> : null}
                </View>
                <Text style={styles.checkAllText}>전체 선택</Text>
                <Text style={styles.checkAllCount}>
                  {checkedItems.length} / {activeItems.length}
                </Text>
              </PressableScale>

              {activeItems.map((it) => {
                const p = bySku[it.sku] ?? null;
                const key = scrapItemKey(it);
                const on = !!checked[key];
                const opt = p ? shopOptionText(p, it.options) : '';
                const unit = p ? shopUnitPrice(p, it.options) : 0;
                return (
                  <View key={key} style={styles.item} testID={`shop-scrap-item-${it.sku}`}>
                    <PressableScale
                      onPress={() => toggleChecked(it)}
                      haptic="selection"
                      pressedScale={0.985}
                      style={styles.itemTap}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      accessibilityLabel={`${p?.name || it.sku}${opt ? `, ${opt}` : ''}, 선택${on ? '됨' : ''}`}>
                      <View style={[styles.check, on && styles.checkOn]}>
                        {on ? <Ionicons name="checkmark" size={13} color={colors.onLime} /> : null}
                      </View>
                      <ShopPhoto path={p?.image ?? ''} style={styles.thumb} recyclingKey={`shop-scrap-${key}`} />
                      <View style={styles.itemBody}>
                        <Text style={styles.itemBrand} numberOfLines={1}>
                          {p?.brand || '자재 편집샵'}
                        </Text>
                        <Text style={styles.itemName} numberOfLines={2}>
                          {p?.name || it.sku}
                        </Text>
                        {opt ? (
                          <Text style={styles.itemOpts} numberOfLines={2}>
                            {opt}
                          </Text>
                        ) : null}
                        <Text style={[styles.itemUnit, p?.isSoldOut && styles.itemSoldOut]} numberOfLines={1}>
                          {!p
                            ? '지금 취급하지 않는 품목이에요'
                            : p.isSoldOut
                              ? '품절 · 장바구니 담기에서 빠져요'
                              : `수량 ${it.qty} · ${wonText(unit * it.qty)}`}
                        </Text>
                      </View>
                    </PressableScale>
                    <PressableScale
                      onPress={() => void removeItem(it)}
                      haptic="light"
                      pressedScale={0.9}
                      style={styles.removeBtn}
                      accessibilityRole="button"
                      accessibilityLabel={`${p?.name || it.sku} 스크랩에서 빼기`}>
                      <Ionicons name="trash-outline" size={16} color={colors.danger} />
                    </PressableScale>
                  </View>
                );
              })}
              <Text style={styles.note}>
                체크한 자재를 장바구니에 한 번에 담아요. 품절 상품은 자동으로 빠져요.{'\n'}
                스크랩은 이 기기에만 저장됩니다.
              </Text>
            </>
          )}
        </View>
      )}
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    wrap: { gap: 10 },
    sectionLabel: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    note: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3, textAlign: 'center', marginTop: 4 },

    folderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 12,
      paddingVertical: 11,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    folderIcon: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
    },
    folderBody: { flex: 1, minWidth: 0 },
    folderName: { ...type.chip, fontSize: 15, fontWeight: '800', color: colors.ink },
    folderMeta: { ...type.small, fontSize: 12, color: colors.ink3 },
    folderPick: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },

    newToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 46,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      borderStyle: 'dashed',
      backgroundColor: colors.inset,
    },
    newToggleText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk },

    newBox: {
      gap: 6,
      padding: 12,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    fieldLabel: { ...type.chip, fontSize: 13.5, fontWeight: '700', color: colors.ink },
    input: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 15,
      color: colors.ink,
    },
    inputErr: { borderColor: colors.danger },
    fieldError: { ...type.small, fontSize: 12.5, color: colors.danger, fontWeight: '600' },
    newBtns: { flexDirection: 'row', gap: 8, marginTop: 2 },
    newBtn: { flex: 1 },

    folderChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    folderChip: {
      minHeight: 38,
      justifyContent: 'center',
      paddingHorizontal: 13,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    folderChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    folderChipText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: colors.ink2 },
    folderChipTextOn: { color: colors.onLime, fontWeight: '800' },
    folderChipAdd: {
      minHeight: 38,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: 11,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      backgroundColor: colors.surface,
    },
    folderChipAddText: { fontSize: 13.5, lineHeight: 18, fontWeight: '800', color: colors.limeInk },

    folderHead: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    folderHeadName: { flex: 1, minWidth: 0, ...type.chip, fontSize: 14.5, fontWeight: '800', color: colors.ink },
    folderActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    folderAction: { paddingVertical: 4 },
    folderActionText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink3 },
    folderActionDanger: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.danger },

    check: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: colors.line2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    checkOn: { backgroundColor: colors.lime, borderColor: colors.lime },

    checkAllRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingVertical: 6,
      paddingHorizontal: 2,
    },
    checkAllText: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.ink },
    checkAllCount: { flex: 1, textAlign: 'right', ...type.small, fontSize: 12.5, color: colors.ink3 },

    empty: { alignItems: 'center', paddingVertical: 18, paddingHorizontal: 6 },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      marginBottom: 10,
    },
    emptyTitle: { ...type.cardTitle, fontSize: 17, fontWeight: '800', textAlign: 'center' },
    emptySub: { ...type.body, marginTop: 5, color: colors.ink3, textAlign: 'center' },

    item: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    itemTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
    thumb: { width: 54, height: 54, borderRadius: radius.md, backgroundColor: colors.surface2 },
    itemBody: { flex: 1, minWidth: 0, gap: 1 },
    itemBrand: { ...type.badge, fontSize: 11, fontWeight: '800', letterSpacing: 0.3, color: colors.limeInk },
    itemName: { ...type.chip, fontSize: 14, lineHeight: 18, color: colors.ink, fontWeight: '700' },
    itemOpts: { ...type.small, fontSize: 12, lineHeight: 16, color: colors.ink2, fontWeight: '700' },
    itemUnit: { ...type.small, fontSize: 12, color: colors.ink3 },
    itemSoldOut: { color: colors.danger, fontWeight: '700' },
    removeBtn: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
  });
