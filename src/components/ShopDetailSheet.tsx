import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  ApiClientError,
  apiCreateShopReview,
  apiGetMyShopRestock,
  apiGetShopQna,
  apiGetShopReviews,
  apiGetShopVendor,
  apiPostShopQna,
  apiShopRestock,
  apiShopVendorInquiry,
  getStoredToken,
  type ShopQnaQuestion,
  type ShopReviewItem,
  type ShopVendorResponse,
} from '@/api/client';
import { BottomSheet } from './BottomSheet';
import { GhostButton, PrimaryButton } from './Buttons';
import { PressableScale } from './PressableScale';
import { ShopPhoto } from './ShopPhoto';
import { SHOP_MAX_QTY } from '@/domain/shopCart';
import {
  shopBasePrice,
  shopDefaultOptions,
  shopOptionDelta,
  shopStockShortage,
  shopUnitPrice,
  shopUnitShort,
  type ShopProduct,
} from '@/domain/shopCatalog';
import {
  SHOP_QNA_APP_LIMITS,
  SHOP_QNA_FORM_EMPTY,
  SHOP_REVIEW_APP_LIMITS,
  SHOP_REVIEW_FORM_EMPTY,
  SHOP_REVIEW_VIDEO_NOTICE,
  shopQnaErrorText,
  shopQnaStatusText,
  shopRatingAverageText,
  shopReviewErrorText,
  shopReviewPhotos,
  shopReviewPhotosError,
  shopReviewStars,
  shopReviewSummaryLine,
  validateShopQnaForm,
  validateShopReviewForm,
  type ShopQnaForm,
  type ShopReviewForm,
} from '@/domain/shopCommunity';
import { SHOP_RESTOCK_LOGIN_REQUIRED, shopRestockMessage } from '@/domain/shopMy';
import { shopOrderDateText, wonText } from '@/domain/shopOrders';
import { pickImages } from '@/utils/photoPicker';
import { colors, radius, type, useThemeVersion, useThemedStyles } from '@/theme/tokens';

export interface ShopDetailSheetProps {
  /** null 이면 닫힌다 — 닫히는 모션 동안에는 마지막 상품을 그대로 보여 준다 */
  product: ShopProduct | null;
  onClose: () => void;
  /** 담기 — 상품 상세의 수량 스테퍼 값 + 고른 옵션 { 그룹id: 선택지id } 을 그대로 넘긴다 */
  onAdd: (sku: string, qty: number, options?: Record<string, string>) => void;
  /** 바로구매 — 스테퍼에 고른 수량·옵션 그대로, 이 상품 하나만 주문/견적 요청 폼을 연다 */
  onBuyNow: (sku: string, qty: number, options?: Record<string, string>) => void;
  /** 스크랩 — 고른 수량·옵션 그대로 스크랩 폴더에 담는다 (2027-01-02 · 3차). 상세를 닫고 onDismiss 뒤 폴더 고르기가 열린다 */
  onScrap?: (sku: string, qty: number, options?: Record<string, string>) => void;
  /** 지금 고른 옵션·이 상품이 이미 스크랩에 있는지 — 북마크 아이콘 채움 표시 */
  isScrapped?: (sku: string, options?: Record<string, string>) => boolean;
  /** 안내 문구 (질문·리뷰 등록 결과) */
  notify?: (text: string) => void;
  /** 리뷰를 쓸 수 있는 내 배송 완료 주문번호 (없으면 리뷰 쓰기 버튼 숨김 · 2027-01-02 · 6차) */
  eligibleOrderNo?: string | null;
  /** 이 상품을 열자마자 리뷰 쓰기 화면으로 (「내 주문」 완료 주문의 리뷰 쓰기에서 넘어올 때) */
  autoReview?: boolean;
  /**
   * iOS 상세 시트 Modal 이 완전히 내려간 뒤 한 번 불린다 (BottomSheet onDismiss 를 그대로 전달).
   * 바로구매처럼 상세를 닫고 바로 다음 시트(ShopCartSheet)를 여는 쪽이 이 시점에 연다 — 겹쳐 열면 iOS 가 무시한다.
   */
  onDismiss?: () => void;
  /** 공개 업체 페이지의 판매 상품을 누르면 그 상품 상세로 — 부모(shop.tsx)가 카탈로그에서 찾아 연다 */
  onOpenProduct?: (sku: string) => void;
  /** 판매자에게 문의(대량 주문 문의) → 문의 채팅방 id 가 나오면 부모가 /room/<id> 로 보낸다 */
  onGoRoom?: (roomId: string) => void;
}

type DetailView = 'detail' | 'ask' | 'review' | 'vendor';

/**
 * 자재 편집샵 상품 상세 바텀 시트 (2027-01-02 — 앱 안 네이티브 /shop)
 *
 *  · 큰 사진 · 브랜드/카테고리/SKU 칩 · 금액과 단위 · 입고 예상 · 옵션 선택(텍스트 칩) · 설명 · 상세 스펙 표
 *  · 금액은 '12,000원' (자릿수 콤마 + 원) · 상품 금액 옆 참고가 문구는 쓰지 않는다.
 *  · 아래 고정 footer: [스크랩 북마크] + 수량 스테퍼(− qty +) + 합계 → 「장바구니 담기」 + 「바로구매」
 *    (품절이면 담기·바로구매 자리에 「품절된 상품이에요」 비활성 버튼)
 *  · 2027-01-02 · 6차 리뷰: 상단 평균 별점 · 리뷰 수 요약 → 아래 공개 리뷰 카드(사진 · 별점 · 글).
 *    리뷰가 없으면 섹션을 숨긴다. 배송 완료 주문에 이 상품이 있으면 「리뷰 쓰기」 → 별점 · 사진 · 한 줄 후기.
 *  · 2027-01-02 · 5차 Q&A: 하단 질문 목록(답변 완료 표시 · 답변 글) + 「질문하기」(로그인 필요 · 비밀글 선택).
 *  · 화면 전환은 이 시트 안에서 한다(detail ↔ ask ↔ review) — Modal 을 새로 띄우지 않는다.
 */
export function ShopDetailSheet({
  product,
  onClose,
  onAdd,
  onBuyNow,
  onScrap,
  isScrapped,
  notify,
  eligibleOrderNo,
  autoReview,
  onDismiss,
  onOpenProduct,
  onGoRoom,
}: ShopDetailSheetProps) {
  useThemeVersion();
  const styles = useThemedStyles(makeStyles);
  const [shown, setShown] = useState<ShopProduct | null>(product);
  const [qty, setQty] = useState(1);
  /** 고른 옵션 { 그룹id: 선택지id } — 상품을 열면 기본 옵션(각 그룹 첫 선택지)으로 시작 */
  const [selected, setSelected] = useState<Record<string, string>>({});

  /* ── 시트 안 화면 전환: 상세 ↔ 질문 ↔ 리뷰 ── */
  const [view, setView] = useState<DetailView>('detail');

  /* ── 리뷰 (공개분만 · 평균 별점) ── */
  const [reviewSummary, setReviewSummary] = useState<{ average: number; count: number }>({ average: 0, count: 0 });
  const [reviewItems, setReviewItems] = useState<ShopReviewItem[]>([]);
  const [reviewForm, setReviewForm] = useState<ShopReviewForm>(SHOP_REVIEW_FORM_EMPTY);
  const [reviewErrors, setReviewErrors] = useState<{ rating?: string; body?: string }>({});
  const [reviewPhotoBusy, setReviewPhotoBusy] = useState(false);
  const [reviewErr, setReviewErr] = useState('');
  const [busy, setBusy] = useState(false);
  /** 리뷰 사진 크게 보기 — 상세 안에서 크게 펼친다(모달 겹침 없음) */
  const [zoomPhoto, setZoomPhoto] = useState<{ photos: string[]; index: number } | null>(null);
  /* ── 품절 재입고 알림 (2027-01-02 · 0049) ── */
  const [restockOn, setRestockOn] = useState(false);
  const [restockBusy, setRestockBusy] = useState(false);
  /* ── 공개 업체 페이지 & 판매자 문의 (2027-01-02 · 0047 · 12차) ── */
  const [vendorData, setVendorData] = useState<ShopVendorResponse | null>(null);
  const [vendorLoading, setVendorLoading] = useState(false);
  const [vendorErr, setVendorErr] = useState('');
  const [inquiryBusy, setInquiryBusy] = useState(false);

  /* ── Q&A ── */
  const [qnaItems, setQnaItems] = useState<ShopQnaQuestion[]>([]);
  const [qnaTotal, setQnaTotal] = useState(0);
  const [qnaAnswered, setQnaAnswered] = useState(0);
  const [qnaLoaded, setQnaLoaded] = useState(false);
  const [qnaForm, setQnaForm] = useState<ShopQnaForm>(SHOP_QNA_FORM_EMPTY);
  const [qnaErr, setQnaErr] = useState('');

  const loadReviews = useCallback((sku: string) => {
    apiGetShopReviews(sku)
      .then((res) => {
        const list = Array.isArray(res?.reviews) ? res.reviews : [];
        setReviewItems(list);
        setReviewSummary({
          average: Number(res?.summary?.average) || 0,
          count: Number(res?.summary?.count) || list.length,
        });
      })
      .catch(() => {
        setReviewItems([]);
        setReviewSummary({ average: 0, count: 0 });
      });
  }, []);

  const loadQna = useCallback((sku: string) => {
    apiGetShopQna(sku)
      .then((res) => {
        setQnaItems(Array.isArray(res?.questions) ? res.questions : []);
        setQnaTotal(Number(res?.total) || 0);
        setQnaAnswered(Number(res?.answeredCount) || 0);
        setQnaLoaded(true);
      })
      .catch(() => {
        setQnaLoaded(true);
      });
  }, []);

  useEffect(() => {
    if (product) {
      setShown(product);
      setQty(1);
      setSelected(shopDefaultOptions(product));
      setView('detail');
      setReviewForm(SHOP_REVIEW_FORM_EMPTY);
      setReviewErrors({});
      setReviewErr('');
      setQnaForm(SHOP_QNA_FORM_EMPTY);
      setQnaErr('');
      setQnaLoaded(false);
      setQnaItems([]);
      setQnaTotal(0);
      setQnaAnswered(0);
      setZoomPhoto(null);
      setRestockOn(false);
      setRestockBusy(false);
      setVendorData(null);
      setVendorErr('');
      setVendorLoading(false);
      setInquiryBusy(false);
      loadReviews(product.sku);
      loadQna(product.sku);
      // 품절 상품 — 로그인했으면 내 재입고 알림 신청 상태를 확인한다
      if (product.isSoldOut) {
        const token = getStoredToken();
        if (token) {
          apiGetMyShopRestock(token)
            .then((res) => {
              const on = (res?.items || []).some((it) => String(it.sku ?? '').toUpperCase() === product.sku);
              setRestockOn(on);
            })
            .catch(() => {});
        }
      }
    }
  }, [product, loadReviews, loadQna]);

  // 「내 주문」 완료 주문의 리뷰 쓰기로 들어오면 곧장 리뷰 쓰기 화면
  useEffect(() => {
    if (product && autoReview) setView('review');
  }, [product, autoReview]);

  const visible = !!product;
  const p = shown;
  const unit = p ? shopUnitShort(p.unit) || p.unit : '';
  const optionGroups = p?.options ?? [];
  const optionDelta = p ? shopOptionDelta(p, selected) : 0;
  const unitPrice = p ? shopUnitPrice(p, selected) : 0;
  const lineTotal = unitPrice * qty;
  const optsForSave = optionDelta > 0 || optionGroups.length > 0 ? selected : undefined;
  const scrapped = !!(p && isScrapped && isScrapped(p.sku, optsForSave));
  const canReview = !!eligibleOrderNo;
  const reviewSummaryText = shopReviewSummaryLine(reviewSummary);
  /** 공개 업체 페이지의 판매 중 상품 (서버 DTO 그대로 — 필요한 칸만 읽는다) */
  const vendorItems: Array<Record<string, unknown>> = Array.isArray(vendorData?.items)
    ? (vendorData?.items as Array<Record<string, unknown>>)
    : [];
  const vendorCats = (vendorData?.categories ?? []).map((c) => c.label).filter(Boolean).join(' · ');

  /* ── 질문 남기기 ── */
  const submitAsk = async () => {
    if (busy || !p) return;
    const token = getStoredToken();
    if (!token) {
      setQnaErr('로그인이 필요해요. 로그인 후 질문을 남겨 주세요.');
      return;
    }
    const checked = validateShopQnaForm(qnaForm);
    if (!checked.ok) {
      setQnaErr(checked.error);
      return;
    }
    setBusy(true);
    setQnaErr('');
    try {
      const res = await apiPostShopQna(token, p.sku, { body: checked.value.body, isSecret: checked.value.isSecret });
      notify?.(res?.message || '질문을 남겼어요. 확인 후 답변드릴게요.');
      setQnaForm(SHOP_QNA_FORM_EMPTY);
      setView('detail');
      loadQna(p.sku);
    } catch (e) {
      const err = e as ApiClientError;
      setQnaErr(shopQnaErrorText(err?.status, err?.code, err?.message));
    } finally {
      setBusy(false);
    }
  };

  /* ── 리뷰 등록 ── */
  /**
   * 사진 고르기 — 최대 4장까지 · 한 장 긴 변 1080px JPEG 0.72 리사이즈(review 프리셋) · 합계 900KB 이하 data URL.
   *  · 이미 고른 장수만큼 남은 자리(max - 현재)만 고를 수 있다.
   *  · 합계 한도를 넘으면 넘친 사진은 빼고 안내한다.
   */
  const pickReviewPhoto = async () => {
    if (reviewPhotoBusy) return;
    const left = SHOP_REVIEW_APP_LIMITS.photosMax - reviewForm.photos.length;
    if (left <= 0) {
      notify?.(`리뷰 사진은 최대 ${SHOP_REVIEW_APP_LIMITS.photosMax}장까지 올릴 수 있어요.`);
      return;
    }
    setReviewPhotoBusy(true);
    try {
      const urls = await pickImages(left, 'review');
      if (urls.length) {
        setReviewForm((f) => {
          const merged = [...f.photos, ...urls].filter(Boolean).slice(0, SHOP_REVIEW_APP_LIMITS.photosMax);
          // 합계 한도(900,000자) 안에 드는 것만 남긴다
          let total = 0;
          const kept: string[] = [];
          for (const u of merged) {
            if (shopReviewPhotosError([u])) continue;
            if (total + u.length > SHOP_REVIEW_APP_LIMITS.photosTotalMaxChars) continue;
            total += u.length;
            kept.push(u);
          }
          if (kept.length < merged.length) {
            notify?.(`사진 합계 용량이 커서 ${merged.length - kept.length}장은 뺐어요.`);
          }
          return { ...f, photos: kept, photoUrl: kept[0] ?? '' };
        });
      }
    } catch {
      /* 사진을 못 고르면 사진 없이 쓴다 */
    } finally {
      setReviewPhotoBusy(false);
    }
  };

  const removeReviewPhoto = (index: number) => {
    setReviewForm((f) => {
      const photos = f.photos.filter((_, i) => i !== index);
      return { ...f, photos, photoUrl: photos[0] ?? '' };
    });
  };

  const submitReview = async () => {
    if (busy || !p) return;
    const token = getStoredToken();
    if (!token) {
      setReviewErr('로그인이 필요해요. 로그인 후 리뷰를 써 주세요.');
      return;
    }
    if (!eligibleOrderNo) {
      setReviewErr('배송 완료된 주문에만 리뷰를 쓸 수 있어요.');
      return;
    }
    const checked = validateShopReviewForm(reviewForm);
    if (!checked.ok) {
      setReviewErrors(checked.errors);
      setReviewErr('');
      return;
    }
    setReviewErrors({});
    setReviewErr('');
    setBusy(true);
    try {
      const res = await apiCreateShopReview(token, {
        orderNo: eligibleOrderNo,
        sku: p.sku,
        rating: checked.value.rating,
        body: checked.value.body,
        // 0054 — 사진 최대 4장(photos 배열). 한 장이면 photoUrl 도 함께(옛 소비자 호환)
        ...(checked.value.photos.length ? { photos: checked.value.photos, photoUrl: checked.value.photos[0] } : {}),
      });
      notify?.(res?.message || '리뷰를 접수했어요. 운영진 확인 후 게시돼요.');
      setReviewForm(SHOP_REVIEW_FORM_EMPTY);
      setView('detail');
      loadReviews(p.sku);
    } catch (e) {
      const err = e as ApiClientError;
      setReviewErr(shopReviewErrorText(err?.status, err?.code, err?.message));
    } finally {
      setBusy(false);
    }
  };

  /* ── 품절 재입고 알림 신청 / 취소 ── */
  const toggleRestock = async () => {
    if (restockBusy || !p) return;
    const token = getStoredToken();
    if (!token) {
      notify?.(SHOP_RESTOCK_LOGIN_REQUIRED);
      return;
    }
    setRestockBusy(true);
    try {
      const next = !restockOn;
      const res = await apiShopRestock(token, p.sku, next);
      setRestockOn(!!res?.requested);
      notify?.(shopRestockMessage(next, res?.message));
    } catch (e) {
      const err = e as ApiClientError;
      if (err?.status === 401) notify?.(SHOP_RESTOCK_LOGIN_REQUIRED);
      else notify?.(err?.message || '재입고 알림을 바꾸지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setRestockBusy(false);
    }
  };

  /* ── 공개 업체 페이지 열기 ── */
  const openVendor = () => {
    if (!p?.vendorId) return;
    setView('vendor');
    setVendorErr('');
    if (vendorData && vendorData.vendor?.id === p.vendorId) return;
    setVendorData(null);
    setVendorLoading(true);
    apiGetShopVendor(p.vendorId)
      .then((res) => setVendorData(res))
      .catch((e) => {
        const err = e as ApiClientError;
        setVendorErr(err?.message || '업체 정보를 불러오지 못했어요.');
      })
      .finally(() => setVendorLoading(false));
  };

  /* ── 판매자에게 문의 (대량 주문 문의) → 문의 채팅방 ── */
  const startInquiry = async (reason: string) => {
    if (inquiryBusy || !p?.vendorId) return;
    const token = getStoredToken();
    if (!token) {
      notify?.('로그인 후 판매자에게 문의할 수 있어요.');
      return;
    }
    setInquiryBusy(true);
    try {
      const res = await apiShopVendorInquiry(token, p.vendorId, { sku: p.sku });
      if (res?.roomId) {
        notify?.(`${reason} · 판매자 문의 채팅을 열었어요`);
        onGoRoom?.(res.roomId);
      }
    } catch (e) {
      const err = e as ApiClientError;
      if (err?.status === 401) notify?.('로그인 후 판매자에게 문의할 수 있어요.');
      else notify?.(err?.message || '문의 채팅을 열지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setInquiryBusy(false);
    }
  };

  const footer =
    view === 'ask' ? (
      <PrimaryButton label={busy ? '남기는 중…' : '질문 남기기'} disabled={busy} onPress={() => void submitAsk()} />
    ) : view === 'review' ? (
      <PrimaryButton label={busy ? '등록하는 중…' : '리뷰 등록'} disabled={busy} onPress={() => void submitReview()} />
    ) : view === 'vendor' ? null : p ? (
      <View style={styles.foot}>
        <View style={styles.footTop}>
          <View style={styles.stepper}>
            <PressableScale
              onPress={() => setQty((q) => Math.max(1, q - 1))}
              disabled={qty <= 1}
              haptic="light"
              pressedScale={0.9}
              style={styles.stepBtn}
              accessibilityRole="button"
              accessibilityLabel="수량 줄이기">
              <Ionicons name="remove" size={18} color={qty <= 1 ? colors.ink4 : colors.ink} />
            </PressableScale>
            <Text style={styles.stepQty} accessibilityLabel={`수량 ${qty}`}>
              {qty}
            </Text>
            <PressableScale
              onPress={() => setQty((q) => Math.min(SHOP_MAX_QTY, q + 1))}
              disabled={qty >= SHOP_MAX_QTY}
              haptic="light"
              pressedScale={0.9}
              style={styles.stepBtn}
              accessibilityRole="button"
              accessibilityLabel="수량 늘리기">
              <Ionicons name="add" size={18} color={qty >= SHOP_MAX_QTY ? colors.ink4 : colors.ink} />
            </PressableScale>
          </View>
          <View style={styles.footSum}>
            <Text style={styles.footSumLabel}>수량 {qty} · 합계</Text>
            <Text style={styles.footSumValue}>{wonText(lineTotal)}</Text>
          </View>
        </View>
        <View style={styles.footBtns}>
          {onScrap ? (
            <PressableScale
              onPress={() => onScrap(p.sku, qty, optsForSave)}
              haptic="medium"
              pressedScale={0.94}
              style={styles.scrapBtn}
              accessibilityRole="button"
              accessibilityState={{ selected: scrapped }}
              accessibilityLabel={scrapped ? '스크랩됨, 다른 폴더에 담기' : '스크랩에 담기'}
              testID="shop-detail-scrap">
              <Ionicons name={scrapped ? 'bookmark' : 'bookmark-outline'} size={19} color={colors.limeInk} />
            </PressableScale>
          ) : null}
          {/* 품절이면 담기·바로구매 비활성 (2027-01-02 · 0043) — 프래그먼트 없이 조건별로 그린다(대비 검사기가 태그 짝을 그대로 따라간다) */}
          {p.isSoldOut ? (
            <PrimaryButton label="품절된 상품이에요" disabled onPress={() => {}} style={styles.buyBtn} />
          ) : null}
          {!p.isSoldOut ? (
            <GhostButton label="장바구니 담기" onPress={() => onAdd(p.sku, qty, optsForSave)} style={styles.cartBtn} />
          ) : null}
          {!p.isSoldOut ? (
            <PrimaryButton label="바로구매" onPress={() => onBuyNow(p.sku, qty, optsForSave)} style={styles.buyBtn} />
          ) : null}
        </View>
      </View>
    ) : null;

  return (
    <BottomSheet visible={visible} onClose={onClose} onDismiss={onDismiss} showClose footer={footer}>
      {p && view === 'ask' ? (
        <View style={styles.formWrap} testID="shop-qna-ask-view">
          <GhostButton label="상품으로 돌아가기" icon="chevron-back" small onPress={() => setView('detail')} style={styles.backBtn} />
          <Text style={styles.formTitle}>질문하기</Text>
          <Text style={styles.formSub}>{p.name}</Text>
          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>질문 내용</Text>
              <Text style={styles.fieldReq}>필수</Text>
            </View>
            <TextInput
              value={qnaForm.body}
              onChangeText={(v) => {
                setQnaForm((f) => ({ ...f, body: v }));
                if (qnaErr) setQnaErr('');
              }}
              placeholder="예) 무광 블랙 재고 있나요? 손잡이 4개 필요해요."
              placeholderTextColor={colors.ink4}
              style={[styles.input, styles.inputMulti]}
              maxLength={SHOP_QNA_APP_LIMITS.bodyMax}
              multiline
              autoCorrect={false}
              accessibilityLabel="질문 내용"
              testID="shop-qna-input"
            />
            <Text style={styles.fieldHint}>
              {qnaForm.body.length} / {SHOP_QNA_APP_LIMITS.bodyMax}
            </Text>
          </View>
          <PressableScale
            onPress={() => setQnaForm((f) => ({ ...f, isSecret: !f.isSecret }))}
            haptic="selection"
            pressedScale={0.985}
            style={styles.checkRow}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: qnaForm.isSecret }}
            accessibilityLabel="비밀글로 남기기"
            testID="shop-qna-secret">
            <View style={[styles.checkBox, qnaForm.isSecret && styles.checkBoxOn]}>
              {qnaForm.isSecret ? <Ionicons name="checkmark" size={13} color={colors.onLime} /> : null}
            </View>
            <Text style={styles.checkRowText}>비밀글로 남기기</Text>
            <Text style={styles.checkRowSub}>나와 운영진만 봐요</Text>
          </PressableScale>
          {qnaErr ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{qnaErr}</Text>
            </View>
          ) : null}
          <Text style={styles.formHint}>
            질문은 로그인한 회원만 남길 수 있어요. 확인 후 답변을 달아 드려요.{'\n'}
            다른 사람에게 보이는 글에는 이름이 가려져요.
          </Text>
        </View>
      ) : null}

      {p && view === 'review' ? (
        <View style={styles.formWrap} testID="shop-review-write-view">
          <GhostButton label="상품으로 돌아가기" icon="chevron-back" small onPress={() => setView('detail')} style={styles.backBtn} />
          <Text style={styles.formTitle}>리뷰 쓰기</Text>
          <Text style={styles.formSub}>{p.name}</Text>
          {canReview ? null : (
            <View style={styles.errBox}>
              <Text style={styles.errText}>배송 완료된 주문에만 리뷰를 쓸 수 있어요.</Text>
            </View>
          )}
          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>별점</Text>
              <Text style={styles.fieldReq}>필수</Text>
            </View>
            <View style={styles.starRow}>
              {[1, 2, 3, 4, 5].map((n) => {
                const on = reviewForm.rating >= n;
                return (
                  <PressableScale
                    key={n}
                    onPress={() => {
                      setReviewForm((f) => ({ ...f, rating: n }));
                      if (reviewErrors.rating) setReviewErrors((e) => ({ ...e, rating: undefined }));
                    }}
                    haptic="selection"
                    pressedScale={0.9}
                    style={styles.starBtn}
                    accessibilityRole="button"
                    accessibilityState={{ selected: reviewForm.rating === n }}
                    accessibilityLabel={`별점 ${n}점${reviewForm.rating === n ? ' 선택됨' : ''}`}
                    testID={`shop-review-star-${n}`}>
                    <Text style={[styles.starText, on && styles.starTextOn]}>{on ? '★' : '☆'}</Text>
                  </PressableScale>
                );
              })}
              <Text style={styles.starValue}>{reviewForm.rating > 0 ? `${reviewForm.rating}점` : '별점을 골라 주세요'}</Text>
            </View>
            {reviewErrors.rating ? <Text style={styles.fieldError}>{reviewErrors.rating}</Text> : null}
          </View>
          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>한 줄 후기</Text>
              <Text style={styles.fieldReq}>필수</Text>
            </View>
            <TextInput
              value={reviewForm.body}
              onChangeText={(v) => {
                setReviewForm((f) => ({ ...f, body: v }));
                if (reviewErrors.body) setReviewErrors((e) => ({ ...e, body: undefined }));
              }}
              placeholder="시공하고 써 보니 어땠나요? (예) 마감이 깔끔하고 질감이 좋아요."
              placeholderTextColor={colors.ink4}
              style={[styles.input, styles.inputMulti, !!reviewErrors.body && styles.inputErr]}
              maxLength={SHOP_REVIEW_APP_LIMITS.bodyMax}
              multiline
              autoCorrect={false}
              accessibilityLabel="한 줄 후기"
              testID="shop-review-body"
            />
            {reviewErrors.body ? <Text style={styles.fieldError}>{reviewErrors.body}</Text> : null}
            <Text style={styles.fieldHint}>
              {reviewForm.body.length} / {SHOP_REVIEW_APP_LIMITS.bodyMax}
            </Text>
          </View>
          <View style={styles.field}>
            <View style={styles.fieldHead}>
              <Text style={styles.fieldLabel}>시공 사진</Text>
              <Text style={styles.fieldOpt}>
                선택 · {reviewForm.photos.length}/{SHOP_REVIEW_APP_LIMITS.photosMax}장
              </Text>
            </View>
            {reviewForm.photos.length > 0 ? (
              <View style={styles.reviewPhotoGrid} testID="shop-review-photo-grid">
                {reviewForm.photos.map((ph, i) => (
                  <View key={`${i}-${ph.slice(-16)}`} style={styles.reviewPhotoCell}>
                    <ShopPhoto path={ph} style={styles.reviewPhotoThumb} recyclingKey={`shop-review-pick-${i}`} />
                    <PressableScale
                      onPress={() => removeReviewPhoto(i)}
                      disabled={busy}
                      hitSlop={6}
                      haptic="light"
                      pressedScale={0.9}
                      style={styles.reviewPhotoRemove}
                      accessibilityRole="button"
                      accessibilityLabel={`${i + 1}번째 리뷰 사진 빼기`}
                      testID={`shop-review-photo-remove-${i}`}>
                      <Ionicons name="close" size={14} color={colors.ink} />
                    </PressableScale>
                  </View>
                ))}
              </View>
            ) : null}
            {reviewForm.photos.length < SHOP_REVIEW_APP_LIMITS.photosMax ? (
              <PressableScale
                onPress={() => void pickReviewPhoto()}
                disabled={reviewPhotoBusy || busy}
                pressedScale={0.98}
                style={styles.photoAdd}
                accessibilityRole="button"
                accessibilityLabel="시공 사진 고르기"
                testID="shop-review-photo-add">
                <Ionicons name="camera-outline" size={20} color={colors.limeInk} />
                <Text style={styles.photoAddText}>
                  {reviewPhotoBusy
                    ? '사진 불러오는 중…'
                    : reviewForm.photos.length > 0
                      ? `사진 더 고르기 (${SHOP_REVIEW_APP_LIMITS.photosMax - reviewForm.photos.length}장 남음)`
                      : `시공 사진 고르기 (최대 ${SHOP_REVIEW_APP_LIMITS.photosMax}장)`}
                </Text>
              </PressableScale>
            ) : null}
            {/* 영상 — R2 저장소가 아직 꺼져 있어(출시 전 열림) 비활성 안내만 (2027-01-02 · 0054) */}
            <View style={styles.videoSoon} testID="shop-review-video-soon" accessibilityState={{ disabled: true }}>
              <Ionicons name="videocam-outline" size={18} color={colors.ink4} />
              <Text style={styles.videoSoonText}>리뷰 영상 추가</Text>
              <View style={styles.videoSoonBadge}>
                <Text style={styles.videoSoonBadgeText}>{SHOP_REVIEW_VIDEO_NOTICE}</Text>
              </View>
            </View>
            <Text style={styles.fieldHint}>
              사진은 고를 때 긴 변 1080px · JPEG 로 줄여 올라가요(최대 4장 · 합계 900KB). 얼굴 · 다른 사람 정보가 보이면 피해서 골라 주세요.
            </Text>
          </View>
          {reviewErr ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{reviewErr}</Text>
            </View>
          ) : null}
          <Text style={styles.formHint}>리뷰는 운영진 확인 후 게시돼요. 실제로 주문·배송 완료된 주문에만 쓸 수 있어요.</Text>
        </View>
      ) : null}

      {p && view === 'vendor' ? (
        <View style={styles.vendorWrap} testID="shop-vendor-view">
          <GhostButton
            label="상품으로 돌아가기"
            icon="chevron-back"
            small
            onPress={() => setView('detail')}
            style={styles.backBtn}
          />
          {vendorLoading && !vendorData ? (
            <View style={styles.vendorState}>
              <ActivityIndicator color={colors.limeInk} />
              <Text style={styles.vendorStateText}>업체 정보를 불러오는 중…</Text>
            </View>
          ) : vendorErr && !vendorData ? (
            <View style={styles.errBox}>
              <Text style={styles.errText}>{vendorErr}</Text>
            </View>
          ) : vendorData && vendorData.vendor ? (
            <>
              <View style={styles.vendorCard} testID="shop-vendor-card">
                <View style={styles.vendorTop}>
                  {vendorData.vendor.logo ? (
                    <ShopPhoto path={vendorData.vendor.logo} style={styles.vendorLogo} recyclingKey="shop-vendor-logo" />
                  ) : (
                    <View style={styles.vendorLogoFallback}>
                      <Ionicons name="storefront-outline" size={22} color={colors.limeInk} />
                    </View>
                  )}
                  <View style={styles.vendorHeadText}>
                    <View style={styles.vendorBadge}>
                      <Text style={styles.vendorBadgeText}>{vendorData.vendor.badge || '라임 입점 업체'}</Text>
                    </View>
                    <Text style={styles.vendorName} numberOfLines={2}>
                      {vendorData.vendor.name}
                    </Text>
                    {vendorData.vendor.region ? (
                      <Text style={styles.vendorRegion} numberOfLines={1}>
                        {vendorData.vendor.region}
                      </Text>
                    ) : null}
                  </View>
                </View>
                {vendorData.vendor.intro ? (
                  <Text style={styles.vendorIntro}>{vendorData.vendor.intro}</Text>
                ) : null}
                <Text style={styles.vendorMeta}>
                  판매 중 {Number(vendorData.productCount) || vendorItems.length}종
                  {vendorCats ? ` · ${vendorCats}` : ''}
                </Text>
              </View>

              {/* 대량 주문 문의 · 판매자에게 문의 → POST /api/shop/vendors/:id/inquiry → /room/shoproom_… */}
              <View style={styles.vendorBtns}>
                <GhostButton
                  label={inquiryBusy ? '여는 중…' : '대량 주문 문의'}
                  disabled={inquiryBusy}
                  onPress={() => void startInquiry('대량 주문 문의')}
                  style={styles.vendorBtn}
                />
                <PrimaryButton
                  label={inquiryBusy ? '여는 중…' : '판매자에게 문의'}
                  disabled={inquiryBusy}
                  onPress={() => void startInquiry('판매자 문의')}
                  style={styles.vendorBtn}
                />
              </View>

              <Text style={styles.vendorNotice}>
                {vendorData.notice || '모든 거래·문의는 라임 안에서 해요. 대량 주문도 판매자 문의 채팅으로 문의해 주세요.'}
              </Text>

              <Text style={styles.sectTitle}>판매 중인 상품</Text>
              {vendorItems.length === 0 ? (
                <Text style={styles.vendorStateText}>지금 판매 중인 상품이 없어요.</Text>
              ) : (
                vendorItems.map((it) => {
                  const sku = String(it.sku ?? '').toUpperCase();
                  const price = Number(it.sellingPriceKrw) > 0 ? Number(it.sellingPriceKrw) : Number(it.refPriceKrw) || 0;
                  return (
                    <PressableScale
                      key={sku}
                      onPress={() => {
                        if (sku) onOpenProduct?.(sku);
                        setView('detail');
                      }}
                      haptic="light"
                      pressedScale={0.985}
                      style={styles.vendorItem}
                      accessibilityRole="button"
                      accessibilityLabel={`${String(it.name ?? sku)} ${wonText(price)} 상세 보기`}
                      testID={`shop-vendor-item-${sku}`}>
                      <ShopPhoto
                        path={String(it.image ?? '')}
                        style={styles.vendorItemPhoto}
                        recyclingKey={`shop-vendor-${sku}`}
                      />
                      <View style={styles.vendorItemBody}>
                        <Text style={styles.vendorItemBrand} numberOfLines={1}>
                          {String(it.brand ?? '')}
                        </Text>
                        <Text style={styles.vendorItemName} numberOfLines={2}>
                          {String(it.name ?? sku)}
                        </Text>
                        <Text style={styles.vendorItemPrice} numberOfLines={1}>
                          {wonText(price)}
                          {it.isSoldOut ? ' · 품절' : ''}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={colors.ink4} />
                    </PressableScale>
                  );
                })
              )}
            </>
          ) : null}
        </View>
      ) : null}

      {p && view === 'detail' ? (
        <View style={styles.body}>
          {/* 리뷰 사진 크게 보기 — 상세 안에서 펼친다(모달 겹침 없음 · 2027-01-02) */}
          {zoomPhoto ? (
            <View style={styles.zoomBox} testID="shop-review-zoom">
              <ShopPhoto
                path={zoomPhoto.photos[zoomPhoto.index] || ''}
                style={styles.zoomPhoto}
                recyclingKey={`shop-review-zoom-${zoomPhoto.index}`}
                fit="contain"
              />
              <PressableScale
                onPress={() => setZoomPhoto(null)}
                hitSlop={8}
                haptic="light"
                pressedScale={0.92}
                style={styles.zoomClose}
                accessibilityRole="button"
                accessibilityLabel="사진 크게 보기 닫기"
                testID="shop-review-zoom-close">
                <Ionicons name="close" size={18} color={colors.ink} />
              </PressableScale>
              {zoomPhoto.photos.length > 1 ? (
                <View style={styles.zoomNav}>
                  <PressableScale
                    onPress={() =>
                      setZoomPhoto((z) => (z ? { ...z, index: (z.index - 1 + z.photos.length) % z.photos.length } : z))
                    }
                    hitSlop={8}
                    haptic="light"
                    style={styles.zoomNavBtn}
                    accessibilityRole="button"
                    accessibilityLabel="이전 사진">
                    <Ionicons name="chevron-back" size={18} color={colors.ink} />
                  </PressableScale>
                  <Text style={styles.zoomCount}>
                    {zoomPhoto.index + 1} / {zoomPhoto.photos.length}
                  </Text>
                  <PressableScale
                    onPress={() => setZoomPhoto((z) => (z ? { ...z, index: (z.index + 1) % z.photos.length } : z))}
                    hitSlop={8}
                    haptic="light"
                    style={styles.zoomNavBtn}
                    accessibilityRole="button"
                    accessibilityLabel="다음 사진">
                    <Ionicons name="chevron-forward" size={18} color={colors.ink} />
                  </PressableScale>
                </View>
              ) : null}
            </View>
          ) : null}
          <ShopPhoto path={p.image} style={styles.hero} recyclingKey={`shop-detail-${p.sku}`} />

          <View style={styles.brandRow}>
            <Text style={styles.brand} numberOfLines={1}>
              {p.brand}
            </Text>
            <View style={styles.chips}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{p.categoryLabel}</Text>
              </View>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{p.sku}</Text>
              </View>
              {p.isSoldOut ? (
                <View style={styles.chipSoldOut} testID="shop-detail-soldout">
                  <Text style={styles.chipSoldOutText}>품절</Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* 업체명 — 직판 PB(vendorId 없음)가 아니면 누를 수 있다 → 공개 업체 페이지 (2027-01-02 · 12차) */}
          {p.vendorId && p.vendorName ? (
            <PressableScale
              onPress={openVendor}
              haptic="light"
              pressedScale={0.98}
              style={styles.vendorLink}
              accessibilityRole="button"
              accessibilityLabel={`${p.vendorName} 판매 업체 소개 보기`}
              testID="shop-vendor-link">
              <Ionicons name="storefront-outline" size={14} color={colors.limeInk} />
              <Text style={styles.vendorLinkText} numberOfLines={1}>
                {p.vendorName} · 라임 입점 업체
              </Text>
              <Ionicons name="chevron-forward" size={14} color={colors.ink3} />
            </PressableScale>
          ) : null}

          {/* 평균 별점 · 리뷰 수 요약 — 리뷰가 있을 때만 (2027-01-02 · 6차) */}
          {reviewSummary.count > 0 ? (
            <View style={styles.ratingRow} testID="shop-review-summary">
              <Text style={styles.ratingStars}>{shopReviewStars(Math.round(reviewSummary.average))}</Text>
              <Text style={styles.ratingAvg}>{shopRatingAverageText(reviewSummary.average)}</Text>
              <Text style={styles.ratingCount}>· 리뷰 {reviewSummary.count}</Text>
            </View>
          ) : null}

          <Text style={styles.name}>{p.name}</Text>
          {p.spec ? <Text style={styles.spec}>{p.spec}</Text> : null}

          <View style={styles.priceRow}>
            {p.isOnSale ? <Text style={styles.priceWas}>{wonText(p.listPriceKrw)}</Text> : null}
            <Text style={[styles.price, p.isOnSale && styles.priceSale]}>{wonText(unitPrice)}</Text>
            {unit ? <Text style={styles.priceUnit}>/ {unit}</Text> : null}
            {p.isOnSale && p.discountPercent > 0 ? (
              <View style={styles.saleChip} testID="shop-detail-sale-chip">
                <Text style={styles.saleChipText}>세일 {p.discountPercent}%</Text>
              </View>
            ) : null}
            {p.pointRate > 0 ? (
              <View style={styles.pointChip}>
                <Text style={styles.pointChipText}>적립 {p.pointRate}%</Text>
              </View>
            ) : null}
          </View>
          {optionDelta > 0 ? (
            <Text style={styles.priceBreak}>
              {wonText(shopBasePrice(p))} + 옵션 {wonText(optionDelta)}
            </Text>
          ) : null}
          {p.stock !== null && p.stock > 0 ? (
            <Text style={styles.stockNote} testID="shop-detail-stock">
              남은 재고 {p.stock.toLocaleString('ko-KR')}개
            </Text>
          ) : null}
          {p.isSoldOut ? (
            <View style={styles.restockBox} testID="shop-restock-box">
              <Text style={styles.soldOutNote}>지금은 품절이에요. 다시 입고되면 주문할 수 있어요.</Text>
              <PressableScale
                onPress={() => void toggleRestock()}
                disabled={restockBusy}
                haptic="medium"
                pressedScale={0.97}
                style={[styles.restockBtn, restockOn && styles.restockBtnOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: restockOn }}
                accessibilityLabel={restockOn ? '재입고 알림 신청됨, 취소하기' : '재입고 알림 받기'}
                testID="shop-restock-toggle">
                <Ionicons
                  name={restockOn ? 'notifications' : 'notifications-outline'}
                  size={16}
                  color={restockOn ? colors.onLime : colors.limeInk}
                />
                <Text style={[styles.restockBtnText, restockOn && styles.restockBtnTextOn]}>
                  {restockBusy ? '처리 중…' : restockOn ? '재입고 알림 신청됨 · 취소' : '재입고 알림 받기'}
                </Text>
              </PressableScale>
              <Text style={styles.restockHint}>
                {restockOn
                  ? '재고가 다시 생기면 알림으로 알려 드려요.'
                  : '로그인한 회원만 신청할 수 있어요 · 재고가 생기면 알려 드려요.'}
              </Text>
            </View>
          ) : null}
          {!p.isSoldOut && p.stock !== null && p.stock > 0 && !shopStockShortage(p, qty).ok ? (
            <Text style={styles.stockWarn} testID="shop-detail-stock-short">
              남은 재고가 {p.stock}개예요. 수량을 줄여 주세요.
            </Text>
          ) : null}

          {optionGroups.length > 0 ? (
            <View style={styles.optBox}>
              {optionGroups.map((g) => (
                <View key={g.id} style={styles.optGroup}>
                  <Text style={styles.optLabel}>{g.label}</Text>
                  <View style={styles.optChips}>
                    {g.choices.map((c) => {
                      const on = (selected[g.id] ?? g.choices[0].id) === c.id;
                      return (
                        <PressableScale
                          key={`${g.id}-${c.id}`}
                          onPress={() => setSelected((cur) => ({ ...cur, [g.id]: c.id }))}
                          haptic="selection"
                          pressedScale={0.96}
                          style={[styles.optChip, on && styles.optChipOn]}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={`${g.label} ${c.label}${c.priceDeltaKrw > 0 ? ` 추가금 ${wonText(c.priceDeltaKrw)}` : ''}${on ? ' 선택됨' : ''}`}>
                          <Text style={[styles.optChipText, on && styles.optChipTextOn]}>
                            {on ? '✓ ' : ''}
                            {c.label}
                            {c.priceDeltaKrw > 0 ? ` +${wonText(c.priceDeltaKrw)}` : ''}
                          </Text>
                        </PressableScale>
                      );
                    })}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {p.leadTime ? (
            <View style={styles.leadRow}>
              <Ionicons name="time-outline" size={15} color={colors.limeInk} />
              <Text style={styles.leadText}>입고 예상 {p.leadTime}</Text>
            </View>
          ) : null}

          {p.description ? <Text style={styles.desc}>{p.description}</Text> : null}

          {p.details.length > 0 ? (
            <View style={styles.table}>
              {p.details.map((d, i) => (
                <View key={`${d.label}-${i}`} style={[styles.row, i < p.details.length - 1 && styles.rowLine]}>
                  <Text style={styles.rowLabel}>{d.label}</Text>
                  <Text style={styles.rowValue}>{d.value}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* 시공 리뷰 — 공개(승인)된 리뷰만 · 없으면 섹션 숨김 (2027-01-02 · 6차) */}
          {reviewItems.length > 0 ? (
            <View style={styles.sect} testID="shop-review-section">
              <View style={styles.sectHead}>
                <Text style={styles.sectTitle}>시공 리뷰</Text>
                <Text style={styles.sectMeta}>{reviewSummaryText}</Text>
              </View>
              {reviewItems.slice(0, 5).map((r) => {
                const photos = shopReviewPhotos(r);
                return (
                <View key={r.id} style={styles.reviewCard} testID={`shop-review-${r.id}`}>
                  {photos.length > 0 ? (
                    <View style={[styles.reviewPhotos, photos.length === 1 ? styles.reviewPhotosOne : null]}>
                      {photos.map((ph, i) => (
                        <PressableScale
                          key={`${r.id}-${i}`}
                          onPress={() => setZoomPhoto({ photos, index: i })}
                          haptic="light"
                          pressedScale={0.97}
                          style={photos.length === 1 ? styles.reviewPhotoOneWrap : styles.reviewPhotoCell}
                          accessibilityRole="button"
                          accessibilityLabel={`리뷰 사진 ${i + 1} 크게 보기`}
                          testID={`shop-review-photo-${r.id}-${i}`}>
                          <ShopPhoto
                            path={ph}
                            style={photos.length === 1 ? styles.reviewPhoto : styles.reviewPhotoThumb}
                            recyclingKey={`shop-review-${r.id}-${i}`}
                          />
                        </PressableScale>
                      ))}
                    </View>
                  ) : null}
                  <View style={styles.reviewHead}>
                    <Text style={styles.reviewStars}>{shopReviewStars(r.rating)}</Text>
                    <Text style={styles.reviewAuthor} numberOfLines={1}>
                      {r.authorName} · 구매 확인
                    </Text>
                  </View>
                  {r.body ? <Text style={styles.reviewBody}>{r.body}</Text> : null}
                </View>
                );
              })}
              {canReview ? (
                <PressableScale
                  onPress={() => {
                    setReviewErr('');
                    setView('review');
                  }}
                  haptic="light"
                  pressedScale={0.98}
                  style={styles.sectBtn}
                  accessibilityRole="button"
                  accessibilityLabel="리뷰 쓰기"
                  testID="shop-review-write">
                  <Text style={styles.sectBtnText}>리뷰 쓰기</Text>
                </PressableScale>
              ) : null}
            </View>
          ) : null}
          {reviewItems.length === 0 && canReview ? (
            <PressableScale
              onPress={() => {
                setReviewErr('');
                setView('review');
              }}
              haptic="light"
              pressedScale={0.98}
              style={styles.sectBtn}
              accessibilityRole="button"
              accessibilityLabel="리뷰 쓰기"
              testID="shop-review-write">
              <Text style={styles.sectBtnText}>리뷰 쓰기</Text>
            </PressableScale>
          ) : null}

          {/* 상품 Q&A — 질문 목록 요약 + 질문하기 (2027-01-02 · 5차) */}
          <View style={styles.sect} testID="shop-qna-section">
            <View style={styles.sectHead}>
              <Text style={styles.sectTitle}>상품 Q&amp;A</Text>
              <Text style={styles.sectMeta}>
                {qnaTotal > 0 ? `질문 ${qnaTotal} · 답변 ${qnaAnswered}` : qnaLoaded ? '아직 질문이 없어요' : '불러오는 중…'}
              </Text>
            </View>
            {qnaItems.slice(0, 3).map((q) => (
              <View key={q.id} style={styles.qnaCard} testID={`shop-qna-${q.id}`}>
                <View style={styles.qnaTop}>
                  <Text style={styles.qnaBadge}>{shopQnaStatusText(q.status) || '답변 대기'}</Text>
                  <Text style={styles.qnaAuthor} numberOfLines={1}>
                    {q.authorName} · {shopOrderDateText(q.createdAt)}
                  </Text>
                </View>
                <Text style={styles.qnaBody}>{q.body}</Text>
                {q.answers.map((a) => (
                  <View key={a.id} style={styles.qnaAnswer}>
                    <Text style={styles.qnaAnswerHead}>{a.author === 'admin' ? '라임 답변' : '답글'}</Text>
                    <Text style={styles.qnaAnswerBody}>{a.body}</Text>
                  </View>
                ))}
              </View>
            ))}
            {qnaTotal > 3 ? <Text style={styles.sectMeta}>최근 질문 3개만 보여 드려요 · 전체 {qnaTotal}개</Text> : null}
            <PressableScale
              onPress={() => {
                setQnaErr('');
                setView('ask');
              }}
              haptic="light"
              pressedScale={0.98}
              style={styles.sectBtn}
              accessibilityRole="button"
              accessibilityLabel="질문하기"
              testID="shop-qna-ask">
              <Text style={styles.sectBtnText}>질문하기</Text>
            </PressableScale>
          </View>

          <Text style={styles.notice}>
            요청을 남기면 확인 후 확정 견적과 입금·배송 방법을 안내드려요.
          </Text>
        </View>
      ) : null}
    </BottomSheet>
  );
}

const makeStyles = () =>
  StyleSheet.create({
    body: { gap: 10, paddingBottom: 4 },
    hero: {
      width: '100%',
      aspectRatio: 4 / 3,
      borderRadius: radius.lg,
      backgroundColor: colors.surface2,
    },
    brandRow: {
      marginTop: 4,
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 8,
    },
    brand: {
      ...type.badge,
      fontSize: 12.5,
      letterSpacing: 0.4,
      color: colors.limeInk,
      fontWeight: '800',
    },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    chipText: {
      ...type.badge,
      fontSize: 11.5,
      fontWeight: '600',
      color: colors.ink3,
    },
    chipSoldOut: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.ink,
    },
    chipSoldOutText: { ...type.badge, fontSize: 11.5, fontWeight: '800', color: colors.bg },
    soldOutNote: { ...type.small, fontSize: 13, fontWeight: '700', color: colors.danger, marginTop: -2 },

    /* 리뷰 요약 · 카드 */
    ratingRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    ratingStars: { ...type.chip, fontSize: 15, fontWeight: '800', color: colors.limeInk },
    ratingAvg: { ...type.chip, fontSize: 15, fontWeight: '900', color: colors.ink },
    ratingCount: { ...type.small, fontSize: 12.5, color: colors.ink3 },

    name: {
      ...type.header,
      fontSize: 21,
      lineHeight: 28,
      fontWeight: '800',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    spec: { ...type.sub, fontSize: 13.5, lineHeight: 19, color: colors.ink3 },
    priceRow: {
      marginTop: 2,
      flexDirection: 'row',
      alignItems: 'baseline',
      flexWrap: 'wrap',
      gap: 6,
    },
    price: { fontSize: 28, lineHeight: 35, fontWeight: '900', letterSpacing: -0.6, color: colors.ink },
    priceUnit: { ...type.sub, color: colors.ink3, fontWeight: '600' },
    priceBreak: { ...type.small, fontSize: 12.5, color: colors.ink3, fontWeight: '600', marginTop: -4 },

    /* 옵션 선택 — 아이콘 없이 글자 칩 · 선택된 칩에만 라임 표시 */
    optBox: { gap: 12, marginTop: 4, marginBottom: 2 },
    optGroup: { gap: 7 },
    optLabel: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    optChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    optChip: {
      minHeight: 42,
      justifyContent: 'center',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
    },
    optChipOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    optChipText: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: colors.ink2 },
    optChipTextOn: { color: colors.onLime, fontWeight: '800' },
    leadRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    leadText: { ...type.sub, fontSize: 13.5, color: colors.ink2, fontWeight: '600' },
    desc: { ...type.body, fontSize: 14.5, lineHeight: 22, color: colors.ink2 },
    table: {
      marginTop: 2,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 14,
    },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10 },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line2 },
    rowLabel: { ...type.sub, fontSize: 13, lineHeight: 19, color: colors.ink3, width: 78 },
    rowValue: { ...type.sub, flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.ink, fontWeight: '600' },

    /* 구역 (리뷰 · Q&A) */
    sect: { marginTop: 6, gap: 8 },
    sectHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
    sectTitle: { ...type.cardTitle, fontSize: 16, fontWeight: '800', color: colors.ink },
    sectMeta: { ...type.small, fontSize: 12, color: colors.ink3 },
    sectBtn: {
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    sectBtnText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk },
    reviewCard: {
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 10,
      gap: 6,
    },
    reviewPhoto: { width: '100%', aspectRatio: 4 / 3, borderRadius: radius.sm, backgroundColor: colors.surface2 },
    reviewHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    reviewStars: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    reviewAuthor: { flex: 1, ...type.small, fontSize: 12, color: colors.ink3 },
    reviewBody: { ...type.body, fontSize: 14, lineHeight: 20, color: colors.ink },
    qnaCard: {
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: 10,
      gap: 4,
    },
    qnaTop: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
    qnaBadge: { ...type.badge, fontSize: 11.5, fontWeight: '800', color: colors.limeInk },
    qnaAuthor: { ...type.small, fontSize: 11.5, color: colors.ink3 },
    qnaBody: { ...type.body, fontSize: 13.5, lineHeight: 19, color: colors.ink },
    qnaAnswer: {
      marginTop: 4,
      paddingTop: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line2,
      gap: 2,
    },
    qnaAnswerHead: { ...type.badge, fontSize: 11.5, fontWeight: '800', color: colors.ink3 },
    qnaAnswerBody: { ...type.body, fontSize: 13.5, lineHeight: 19, color: colors.ink2 },

    /* 질문 · 리뷰 쓰기 화면 */
    formWrap: { gap: 10, paddingBottom: 4 },
    backBtn: { alignSelf: 'flex-start' },
    formTitle: { ...type.header, fontSize: 20, lineHeight: 26, fontWeight: '800', color: colors.ink },
    formSub: { ...type.sub, fontSize: 13, color: colors.ink3, marginTop: -6 },
    formHint: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    field: { gap: 6 },
    fieldHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    fieldLabel: { ...type.chip, fontSize: 14, color: colors.ink, fontWeight: '700' },
    fieldReq: { ...type.badge, fontSize: 11.5, color: colors.limeInk, fontWeight: '800' },
    fieldOpt: { ...type.badge, fontSize: 11.5, color: colors.ink4, fontWeight: '600' },
    input: {
      minHeight: 48,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.line2,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontSize: 15,
      color: colors.ink,
    },
    inputMulti: { minHeight: 96, textAlignVertical: 'top' },
    inputErr: { borderColor: colors.danger },
    fieldHint: { ...type.small, fontSize: 12, color: colors.ink3 },
    fieldError: { ...type.small, fontSize: 12.5, color: colors.danger, fontWeight: '700' },
    errBox: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.inset,
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    errText: { ...type.small, fontSize: 12.5, lineHeight: 17, color: colors.danger, fontWeight: '700' },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
    checkBox: {
      width: 22,
      height: 22,
      borderRadius: 6,
      borderWidth: 1.5,
      borderColor: colors.line2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    checkBoxOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    checkRowText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.ink },
    checkRowSub: { ...type.small, fontSize: 12, color: colors.ink3 },
    starRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    starBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    starText: { fontSize: 30, lineHeight: 36, color: colors.ink4 },
    starTextOn: { color: colors.limeInk },
    starValue: { flex: 1, ...type.small, fontSize: 12.5, color: colors.ink3, marginLeft: 4 },
    reviewPhotoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    reviewPhotoPreview: { width: 104, height: 104, borderRadius: radius.md, backgroundColor: colors.surface2 },
    reviewPhotoActs: { flex: 1, gap: 8 },
    photoAdd: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    photoAddText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk },

    /* 업체 링크 · 세일 · 재고 · 재입고 (2027-01-02 · 7~12차) */
    vendorLink: {
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      maxWidth: '100%',
      minHeight: 32,
      paddingLeft: 10,
      paddingRight: 8,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    vendorLinkText: { ...type.chip, fontSize: 12.5, fontWeight: '800', color: colors.limeInk, flexShrink: 1 },
    priceWas: {
      ...type.sub,
      fontSize: 14,
      fontWeight: '600',
      color: colors.ink3,
      textDecorationLine: 'line-through',
    },
    priceSale: { color: colors.limeInk },
    saleChip: {
      height: 20,
      paddingHorizontal: 7,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    saleChipText: { fontSize: 11, lineHeight: 15, fontWeight: '800', color: colors.limeInk },
    pointChip: {
      height: 20,
      paddingHorizontal: 7,
      borderRadius: 6,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    pointChipText: { fontSize: 11, lineHeight: 15, fontWeight: '800', color: colors.ink2 },
    stockNote: { ...type.small, fontSize: 12.5, color: colors.ink3, fontWeight: '600' },
    stockWarn: { ...type.small, fontSize: 12.5, color: colors.danger, fontWeight: '800' },
    restockBox: { gap: 8, marginTop: 2 },
    restockBtn: {
      minHeight: 46,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    restockBtnOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    restockBtnText: { ...type.chip, fontSize: 14, fontWeight: '800', color: colors.limeInk },
    restockBtnTextOn: { color: colors.onLime },
    restockHint: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },

    /* 리뷰 사진 크게 보기 */
    zoomBox: {
      borderRadius: radius.lg,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    zoomPhoto: { width: '100%', aspectRatio: 1, backgroundColor: colors.surface2 },
    zoomClose: {
      position: 'absolute',
      top: 8,
      right: 8,
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    zoomNav: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 14,
      paddingVertical: 8,
    },
    zoomNavBtn: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    zoomCount: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },

    /* 리뷰 사진 그리드 (최대 4장) */
    reviewPhotos: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    reviewPhotosOne: { flexWrap: 'nowrap' },
    reviewPhotoOneWrap: { width: '100%' },
    reviewPhotoCell: { width: 72, height: 72 },
    reviewPhotoThumb: { width: '100%', height: '100%', borderRadius: radius.sm, backgroundColor: colors.surface2 },
    reviewPhotoRemove: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    reviewPhotoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

    /* 리뷰 영상 — 준비 중 비활성 안내 */
    videoSoon: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 12,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      opacity: 0.75,
    },
    videoSoonText: { ...type.chip, fontSize: 13.5, fontWeight: '700', color: colors.ink3 },
    videoSoonBadge: {
      marginLeft: 'auto',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    videoSoonBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.ink3 },

    /* 공개 업체 페이지 */
    vendorWrap: { gap: 10, paddingBottom: 4 },
    vendorState: { alignItems: 'center', paddingVertical: 24, gap: 8 },
    vendorStateText: { ...type.small, fontSize: 12.5, color: colors.ink3, textAlign: 'center' },
    vendorCard: {
      gap: 8,
      padding: 14,
      borderRadius: radius.xl,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    vendorTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    vendorLogo: { width: 52, height: 52, borderRadius: 16, backgroundColor: colors.surface2 },
    vendorLogoFallback: {
      width: 52,
      height: 52,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    vendorHeadText: { flex: 1, minWidth: 0, gap: 3 },
    vendorBadge: {
      alignSelf: 'flex-start',
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: 6,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    vendorBadgeText: { fontSize: 10.5, lineHeight: 14, fontWeight: '800', color: colors.limeInk },
    vendorName: { ...type.header, fontSize: 19, lineHeight: 25, fontWeight: '800', color: colors.ink },
    vendorRegion: { ...type.small, fontSize: 12.5, color: colors.ink3 },
    vendorIntro: { ...type.body, fontSize: 14, lineHeight: 21, color: colors.ink2 },
    vendorMeta: { ...type.small, fontSize: 12.5, color: colors.ink3, fontWeight: '600' },
    vendorBtns: { flexDirection: 'row', gap: 8 },
    vendorBtn: { flex: 1 },
    vendorNotice: { ...type.small, fontSize: 12, lineHeight: 17, color: colors.ink3 },
    vendorItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      padding: 8,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    vendorItemPhoto: { width: 56, height: 56, borderRadius: 12, backgroundColor: colors.surface2 },
    vendorItemBody: { flex: 1, minWidth: 0, gap: 2 },
    vendorItemBrand: { fontSize: 10.5, lineHeight: 14, fontWeight: '700', color: colors.ink4 },
    vendorItemName: { ...type.chip, fontSize: 14, fontWeight: '700', color: colors.ink },
    vendorItemPrice: { ...type.chip, fontSize: 13.5, fontWeight: '800', color: colors.ink },

    notice: { ...type.small, color: colors.ink3, lineHeight: 17, marginTop: 2 },
    foot: { gap: 10 },
    footTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
    footSum: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
    footSumLabel: { ...type.small, fontSize: 12, color: colors.ink3, fontWeight: '600' },
    footSumValue: {
      fontSize: 24,
      lineHeight: 30,
      fontWeight: '900',
      letterSpacing: -0.4,
      color: colors.ink,
    },
    footBtns: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
    scrapBtn: {
      width: 52,
      minHeight: 50,
      borderRadius: radius.pill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    cartBtn: { flex: 1 },
    buyBtn: { flex: 1 },
    stepper: {
      height: 52,
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.surface2,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
      paddingHorizontal: 2,
    },
    stepBtn: { width: 42, height: 46, alignItems: 'center', justifyContent: 'center' },
    stepQty: {
      minWidth: 30,
      textAlign: 'center',
      fontSize: 16.5,
      lineHeight: 22,
      fontWeight: '800',
      color: colors.ink,
    },
  });
