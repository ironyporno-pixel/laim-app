import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ExportType, ScanStatus, useRoomPlan } from 'expo-roomplan';
import * as WebBrowser from 'expo-web-browser';
import {
  Alert,
  Linking,
  Platform,
  ScrollView,
  Share,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArRulerTool } from '@/components/ArRuler';
import { CameraLaserLevelTool } from '@/components/CameraLaserLevel';
import { MappingTool } from '@/components/MappingTool';
import { PressableScale } from '@/components/PressableScale';
import { RoomPlanDiagram } from '@/components/RoomPlanDiagram';
import { ScanPhotoViewer } from '@/components/ScanPhotoViewer';
import {
  PYEONG,
  buildCalcSeed,
  buildQuoteStudioUrl,
  buildSummaryText,
  fmtMm,
  heightSpreadNote,
  parseRoomPlanExport,
  type CalcSeed,
  type FloorPlanModel,
  type RoomPlanSummary,
} from '@/domain/roomplan';
import {
  FLOOR_TAGS,
  exportModeLabel,
  formatScanDate,
  sanitizeFloorTag,
  scanPhotoSpec,
  scanSpecPieces,
  type ScanExportMode,
  type ScanFloorValue,
  type ScanPhoto,
  type ScanPhotoKind,
  type StoredScan,
} from '@/domain/scanStore';
import {
  addPhotosToStore,
  deleteScanFromStore,
  loadScanSettings,
  loadStoredScans,
  removePhotoFromStore,
  saveScanFromResult,
  saveScanSettings,
  storedFileExists,
  updateScanInStore,
} from '@/domain/scanStorage';
import { pickScanImages } from '@/utils/scanPhotoPicker';
import { colors, radius, sp, themedStyles, type, useThemeVersion } from '@/theme/tokens';
import { isWalkNativeAvailable } from '../../../modules/laim-walk';

type WalkScanModalComponent = React.ComponentType<{
  onClose: () => void;
  roomSummary?: RoomPlanSummary | null;
  onGoCalc?: () => void;
}>;

/**
 * 걸며 3D 스캔 모달 — LaimWalk 네이티브 모듈(빌드 21+)이 있는 바이너리에서만 불러온다.
 * (빌드 20 이하에 OTA 로 내려가도 require 단계에서 네이티브 뷰를 건드리지 않도록 지연 로드)
 */
function loadWalkScanModal(): WalkScanModalComponent | null {
  if (Platform.OS === 'web') return null;
  try {
    if (!isWalkNativeAvailable()) return null;
    const mod = require('@/components/WalkScanModal') as typeof import('@/components/WalkScanModal');
    return mod?.WalkScanModal ?? null;
  } catch {
    return null;
  }
}

type ToolKey = 'pay' | 'scan' | 'ruler' | 'level' | 'unit' | 'stair' | 'tile' | 'calc' | 'mapping';
/** 전용 전체화면 라우트로 여는 도구 — 도구 탭이 아니라 화면을 따로 띄운다 (예: /stud-finder) */
type ToolRouteKey = 'stud';
type ToolTabKey = ToolKey | ToolRouteKey;

/** 이 길이(700mm) 미만 벽은 짧은 조각 벽으로 보고 목록 표에서 접어 둔다 */
const SHORT_WALL_M = 0.7;
/** 짧은 조각 벽이 이만큼(4개) 이상일 때만 접기 버튼을 띄운다 */
const SHORT_WALL_COLLAPSE_MIN = 4;

/** 홈 등 다른 화면에서 `?tool=` 로 넘어온 값 확인용 */
function isToolKey(v: unknown): v is ToolKey {
  return v === 'pay' || v === 'scan' || v === 'ruler' || v === 'level' || v === 'unit' || v === 'stair' || v === 'tile' || v === 'calc' || v === 'mapping';
}
type TaxMode = 'none' | '33' | 'vat';
type UnitMode = 'area' | 'vol' | 'both';
type InputUnit = 'mm' | 'cm' | 'm';
type LossRate = 5 | 10 | 15;
type DictCat = '전체' | '공통' | '철거' | '목공' | '타일' | '설비' | '전기' | '도장';

const TOOL_TABS: { key: ToolTabKey; label: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { key: 'pay', label: '일당·정산', icon: 'cash-outline' },
  { key: 'scan', label: '3D 스캔', icon: 'scan-outline' },
  { key: 'ruler', label: 'AR 줄자', icon: 'scan-circle-outline' },
  { key: 'level', label: '카메라 레이저 레벨', icon: 'locate-outline' },
  { key: 'unit', label: '평·헤베·루베', icon: 'resize-outline' },
  { key: 'stair', label: '계단·경사', icon: 'trending-up-outline' },
  { key: 'tile', label: '타일 분할', icon: 'grid-outline' },
  { key: 'calc', label: '물량 계산', icon: 'calculator-outline' },
  { key: 'mapping', label: '매핑', icon: 'videocam-outline' },
  { key: 'stud', label: '벽 속 각재 찾기', icon: 'magnet-outline' },
];

const CHO = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
function toCho(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i) - 44032;
    out += code >= 0 && code <= 11171 ? CHO[Math.floor(code / 588)] : str[i];
  }
  return out;
}

const DICT_CATS: DictCat[] = ['전체', '공통', '철거', '목공', '타일', '설비', '전기', '도장'];
const DICT_TERMS: { term: string; cat: Exclude<DictCat, '전체'>; mean: string; ex: string; tip?: string }[] = [
  { term: '헤베 (㎡)', cat: '공통', mean: '제곱미터(㎡)를 뜻하는 현장 면적 단위.', ex: '예: "거실 도배 몇 헤베 나와?"', tip: '1평 ≈ 3.3058헤베(㎡)' },
  { term: '루베 (㎥)', cat: '공통', mean: '세제곱미터(㎥)를 뜻하는 체적 단위. 몰탈·폐기물량에 사용.', ex: '예: "폐기물 2루베 좀 넘을 것 같아."', tip: '1톤 트럭 약 2~2.5루베' },
  { term: '야리끼리', cat: '공통', mean: '일당이 아니라 정해진 물량(구역)을 끝내면 일과를 마치는 방식.', ex: '예: "오늘 타일은 야리끼리로 갑니다."', tip: '추가 작업 범위를 미리 합의할 것' },
  { term: '품 (공수)', cat: '공통', mean: '작업자 1명이 하루 일하는 노동량 단위.', ex: '예: "목공 두 품만 잡으면 돼."', tip: '반나절 0.5품, 연장 시 1.5품' },
  { term: '노무비', cat: '공통', mean: '자재비를 뺀 순수 인건비.', ex: '예: "자재 별도, 노무비만 35만 원입니다."' },
  { term: '기공 / 조공', cat: '공통', mean: '기공은 숙련 기술자(메인), 조공은 보조 작업자.', ex: '예: "기공 1명에 조공 1명 붙여 줘."' },
  { term: '오야지 / 반장', cat: '공통', mean: '팀을 이끌고 현장을 총괄하는 팀장.', ex: '예: "목공 반장님한테 치수 먼저 확인해."' },
  { term: '단도리', cat: '공통', mean: '작업 전 준비·정리·일정 조율.', ex: '예: "내일 양중 단도리 다 해 놨어?"' },
  { term: '데모도', cat: '공통', mean: '기공 옆에서 자재 나르고 돕는 보조 인력.', ex: '예: "오늘 데모도 하나 더 필요해요."' },
  { term: '아시바', cat: '공통', mean: '높은 곳 작업용 임시 비계·발판.', ex: '예: "박공 천장은 아시바 안 치면 안 닿아."' },
  { term: '양중', cat: '공통', mean: '자재·장비를 위층이나 현장 안으로 운반하는 작업.', ex: '예: "석고보드 양중비 별도예요."' },
  { term: '보양', cat: '공통', mean: '기존 마감재(바닥·엘리베이터·가구)를 보호재로 덮는 작업.', ex: '예: "엘리베이터 보양 먼저 치고 철거 들어가."' },
  { term: '데마찌', cat: '공통', mean: '앞 공정이 덜 끝나 다음 작업자가 대기하는 상황.', ex: '예: "전기 배선 안 돼서 데마찌 탔어."', tip: '공정 스케줄 사전 조율 필수' },
  { term: '아다리', cat: '공통', mean: '부자재나 면이 딱 맞아떨어짐.', ex: '예: "문선 라인 아다리 딱 맞았네."' },
  { term: '도모도리 / 원청', cat: '공통', mean: '중간 하도급 없이 직접 계약·진행하는 것.', ex: '예: "이번 현장은 건축주랑 직접 하는 거야."' },
  { term: '하자 (A/S)', cat: '공통', mean: '완공 후 들뜸·누수·균열 등 보수가 필요한 문제.', ex: '예: "도배 실밥 터진 거 하자 보수 잡아 줘."' },
  { term: '실측', cat: '공통', mean: '실제 현장에서 줄자·레이저로 치수를 재는 작업.', ex: '예: "싱크대 실측 다시 따고 발주 넣어."' },
  { term: '먹매김 (먹줄)', cat: '공통', mean: '시공 기준선을 바닥·벽에 표시하는 작업.', ex: '예: "가벽 자리 먹부터 정확히 놓고 가자."' },
  { term: '하스리', cat: '철거', mean: '콘크리트·타일 표면을 함마드릴 등으로 깨내는 작업.', ex: '예: "욕실 바닥 구배 안 맞아서 하스리 쳐야 돼."', tip: '소음 민원·관리사무소 허가 필수' },
  { term: '뿌레카', cat: '철거', mean: '콘크리트·타일을 부수는 전동 파쇄기(브레이커).', ex: '예: "뿌레카 돌리기 전에 아랫집 안내했어?"' },
  { term: '올철거 / 부분철거', cat: '철거', mean: '골조만 남기고 전부 철거 vs 일부만 철거.', ex: '예: "이번 현장은 올철거 기준이에요."' },
  { term: '샌딩', cat: '철거', mean: '거친 면이나 접착제 자국을 연마기로 평탄하게 갈아내는 작업.', ex: '예: "본드 자국 샌딩 한 번 더 밀어야 마루 깔려."' },
  { term: '폐기물 마대', cat: '철거', mean: '철거 잔재를 담는 튼튼한 자루.', ex: '예: "철거 마대 40장 정도 나올 것 같아."' },
  { term: '다루끼', cat: '목공', mean: '가벽·천장 틀을 짜는 30×30mm 각재(한치각).', ex: '예: "천장 상 걸 때 다루끼 두 단으로 보강해."' },
  { term: '투바이 (2×4)', cat: '목공', mean: '다루끼보다 두꺼운 구조용 각재(38×89mm).', ex: '예: "중문 벽체는 투바이로 힘 받게 세워."' },
  { term: '석고보드 (9.5T)', cat: '목공', mean: '벽·천장 마감 바탕재. 표준 900×1800mm.', ex: '예: "방음 필요한 벽은 석고 투피(2겹)로 쳐."' },
  { term: '합판 / MDF / PB', cat: '목공', mean: '합판은 강함, MDF는 매끈함, PB는 가구 내부용.', ex: '예: "TV 걸 자리는 합판으로 보강 넣어 둬."', tip: '물 닿는 곳엔 일반 MDF 피하기' },
  { term: '무몰딩', cat: '목공', mean: '천장·벽 모서리 몰딩을 없애 깔끔하게 마감하는 방식.', ex: '예: "무몰딩은 퍼티·면 작업이 핵심이야."' },
  { term: '무문선 / 히든도어', cat: '목공', mean: '문틀 테두리(문선) 없이 벽과 일체감 있게 마감하는 문.', ex: '예: "무문선 작업이라 수직·수평 잘 봐야 돼."' },
  { term: '우레탄폼', cat: '목공', mean: '창호·문틀 틈새를 메우는 발포 충진재.', ex: '예: "샷시 주변 우레탄폼 빈틈없이 쏴 줘."' },
  { term: '가네', cat: '목공', mean: '직각(90°)이 맞는지 뜻하는 은어.', ex: '예: "이 벽 가네가 15mm나 틀어져 있어."' },
  { term: '구배', cat: '타일', mean: '물이 잘 빠지도록 주는 바닥 기울기(경사).', ex: '예: "욕실 바닥 유가 쪽으로 구배 확실히 잡아."' },
  { term: '유가', cat: '타일', mean: '욕실·베란다 바닥 배수구(트랩).', ex: '예: "타일 유가로 깔끔하게 맞춰 주세요."' },
  { term: '젠다이', cat: '타일', mean: '세면대·변기 뒤쪽에 쌓아 만든 선반 턱.', ex: '예: "젠다이 상판은 졸리컷으로 빼."' },
  { term: '졸리컷', cat: '타일', mean: '타일 모서리를 45°로 깎아 코너비드 없이 잇는 고급 마감.', ex: '예: "코너 전체 45도 졸리컷으로 마감할게요."' },
  { term: '메지 / 줄눈', cat: '타일', mean: '타일과 타일 사이 틈새를 채우는 마감재.', ex: '예: "비둘기색 메지로 얇게 넣어 주세요."' },
  { term: '떠붙임 / 압착', cat: '타일', mean: '울퉁불퉁한 면엔 모르타르 떠붙임, 평탄한 면엔 본드 압착.', ex: '예: "덧방은 압착, 조적 벽은 떠붙임으로 가."' },
  { term: '덧방', cat: '타일', mean: '기존 타일 위에 새 타일을 덮어 붙이는 시공.', ex: '예: "방수 문제 없으면 덧방으로 진행해도 돼."' },
  { term: '비드 (코너비드)', cat: '타일', mean: '타일·벽 모서리 깨짐을 막는 마감 몰딩.', ex: '예: "졸리컷 대신 슬림 실버 비드로 넣을게."' },
  { term: '입배수 설비', cat: '설비', mean: '급수·배수·난방 배관 설치·이동 공정.', ex: '예: "아일랜드 싱크대라 배관 바닥으로 빼야 돼."' },
  { term: '방수 (1·2차)', cat: '설비', mean: '욕실·발코니 누수를 막는 방수 작업.', ex: '예: "방수 2차 말리고 담수 테스트까지 봐."', tip: '양생 시간 충분히 지켜야 하자 없음' },
  { term: '엑셀 (XL) 파이프', cat: '설비', mean: '바닥 난방(보일러) 배관에 쓰는 내열 호스.', ex: '예: "하스리할 때 엑셀 찍지 않게 조심해."' },
  { term: '조적', cat: '설비', mean: '벽돌이나 블록을 쌓아 벽·욕조 턱·파티션을 만드는 작업.', ex: '예: "샤워부스 대신 조적 파티션으로 올릴게."' },
  { term: '입선 / 배선', cat: '전기', mean: '전선관 안에 전선을 넣는 작업(입선)과 회로 배치(배선).', ex: '예: "천장 막기 전에 전기 1차 배선 다 빼 놔."' },
  { term: '타공', cat: '전기', mean: '다운라이트·스위치용 구멍을 천장·벽에 뚫는 작업.', ex: '예: "2인치 다운라이트 간격 맞춰서 타공해 줘."' },
  { term: '전구색 / 주백색 / 주광색', cat: '전기', mean: '조명 색온도. 3000K 노란빛 / 4000K 자연빛 / 6500K 하얀빛.', ex: '예: "주거는 3000K~4000K가 제일 예뻐."' },
  { term: '퍼티 (줄/올퍼티)', cat: '도장', mean: '석고 이음새(줄) 또는 벽 전체(올)를 매끈하게 잡는 밑작업.', ex: '예: "도장 벽면은 올퍼티 안 치면 퀄리티 안 나와."' },
  { term: '초배 / 정배', cat: '도장', mean: '도배 전 밑지 작업(초배)과 최종 벽지 마감(정배).', ex: '예: "디아망은 부직포 초배 띄움 시공으로 가."' },
];

const TILE_SIZES = [
  { label: '600×600', tw: 600, th: 600 },
  { label: '300×600', tw: 300, th: 600 },
  { label: '600×1200', tw: 600, th: 1200 },
  { label: '800×800', tw: 800, th: 800 },
];

function parseNum(v: string, fallback = 0): number {
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : fallback;
}

function won(n: number): string {
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

function tapHaptic() {
  if (Platform.OS !== 'web') {
    Haptics.selectionAsync().catch(() => {});
  }
}

export default function ToolsScreen() {
  useThemeVersion();
  const router = useRouter();
  const params = useLocalSearchParams<{ tool?: string; t?: string }>();
  const [active, setActive] = useState<ToolKey>(() => (isToolKey(params.tool) ? params.tool : 'pay'));
  const [calcSeed, setCalcSeed] = useState<CalcSeed | null>(null);
  const handledNavRef = useRef<string | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  /** 카메라 레이저 레벨(풀스크린)을 끄면 돌아갈 이전 도구 탭 */
  const prevToolRef = useRef<ToolKey>('pay');

  const selectTool = (key: ToolKey) => {
    if (key !== 'level') prevToolRef.current = key;
    setActive(key);
  };

  // 홈 '이거 사용해 보세요' → /tools?tool=scan&t=… 로 들어오면 그 도구를 바로 연다
  // (탭 버튼으로 다시 들어올 때는 예전 파라미터가 남아 있어도 사용자가 고른 도구를 그대로 둔다)
  useEffect(() => {
    if (!isToolKey(params.tool) || !params.t) return;
    if (handledNavRef.current === params.t) return;
    handledNavRef.current = params.t;
    if (params.tool !== 'level') prevToolRef.current = params.tool;
    setActive(params.tool);
  }, [params.tool, params.t]);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>현장 도구</Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabRow}
        style={styles.tabScroll}
      >
        {TOOL_TABS.map((t) => {
          const on = active === t.key;
          return (
            <PressableScale
              key={t.key}
              onPress={() => {
                tapHaptic();
                // 각재 찾기는 탭 안이 아니라 전용 전체화면 라우트(/stud-finder)로 연다
                if (t.key === 'stud') {
                  router.push('/stud-finder' as never);
                  return;
                }
                selectTool(t.key);
              }}
              style={[styles.tabPill, on && styles.tabPillOn]}
              haptic="light"
            >
              <Ionicons name={t.icon} size={15} color={on ? colors.onLime : colors.ink3} />
              <Text style={[styles.tabLabel, on && styles.tabLabelOn]}>{t.label}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>

      <ScrollView ref={scrollRef} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {active === 'pay' && <PayTool />}
        {active === 'scan' && (
          <ScanTool
            onSendToCalc={(seed) => {
              setCalcSeed(seed);
              setActive('calc');
            }}
            onRequestScrollTop={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
          />
        )}
        {active === 'ruler' && <ArRulerTool />}
        {active === 'level' && <CameraLaserLevelTool onClose={() => setActive(prevToolRef.current)} />}
        {active === 'unit' && <UnitTool />}
        {active === 'stair' && <StairTool />}
        {active === 'tile' && <TileTool />}
        {active === 'calc' && <CalcTool seed={calcSeed} onClearSeed={() => setCalcSeed(null)} />}
        {active === 'mapping' && <MappingTool />}
      </ScrollView>
    </SafeAreaView>
  );
}

/* 1. 품셈 · 일당 · 3.3% · VAT 정산기 */
function PayTool() {
  const [rate, setRate] = useState('320000');
  const [people, setPeople] = useState('1');
  const [gongsu, setGongsu] = useState(1);
  const [days, setDays] = useState('1');
  const [meal, setMeal] = useState('0');
  const [taxMode, setTaxMode] = useState<TaxMode>('none');

  const res = useMemo(() => {
    const r = parseNum(rate, 0);
    const p = Math.max(1, parseNum(people, 1));
    const d = Math.max(0.5, parseNum(days, 1));
    const m = parseNum(meal, 0);
    const labor = r * gongsu * p * d;
    const sub = labor + m;
    if (taxMode === '33') {
      const tax = Math.round(labor * 0.033);
      return { label: '실수령액 (3.3% 공제)', total: sub - tax, labor, m, taxText: `-${won(tax)}`, taxNote: '소득세 3% + 지방세 0.3%' };
    }
    if (taxMode === 'vat') {
      const tax = Math.round(sub * 0.1);
      return { label: '청구 금액 (VAT 포함)', total: sub + tax, labor, m, taxText: `+${won(tax)}`, taxNote: '부가가치세 10%' };
    }
    return { label: '최종 지급 금액', total: sub, labor, m, taxText: '0원', taxNote: '세금 조정 없음' };
  }, [rate, people, gongsu, days, meal, taxMode]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>품셈 · 일당 · VAT 정산기</Text>
      <View style={styles.row2}>
        <Field label="일당 (원)" value={rate} onChange={setRate} />
        <Field label="인원 (명)" value={people} onChange={setPeople} />
      </View>

      <Text style={styles.fieldLabel}>공수</Text>
      <View style={styles.chipRow}>
        {[0.5, 1, 1.5, 2].map((g) => (
          <Chip key={g} label={`${g}품`} active={gongsu === g} onPress={() => setGongsu(g)} />
        ))}
      </View>

      <View style={styles.row2}>
        <Field label="식대 / 경비 (원)" value={meal} onChange={setMeal} />
        <Field label="작업일수 (일)" value={days} onChange={setDays} />
      </View>

      <Text style={styles.fieldLabel}>정산 방식</Text>
      <View style={styles.chipRow}>
        <Chip label="세전 그대로" active={taxMode === 'none'} onPress={() => setTaxMode('none')} />
        <Chip label="3.3% 공제" active={taxMode === '33'} onPress={() => setTaxMode('33')} />
        <Chip label="VAT +10%" active={taxMode === 'vat'} onPress={() => setTaxMode('vat')} />
      </View>

      <View style={styles.bigBox}>
        <Text style={styles.bigLabel}>{res.label}</Text>
        <Text style={styles.bigVal}>{won(res.total)}</Text>
        <Text style={styles.bigNote}>{res.taxNote}</Text>
      </View>

      <ResultRow name={`노무비 (${gongsu}품)`} note="인원 × 공수 × 일수 반영" val={won(res.labor)} />
      <ResultRow name="식대 / 경비" note="현장 별도 비용" val={won(res.m)} />
      <ResultRow name="세금 조정" note={res.taxNote} val={res.taxText} last />
    </View>
  );
}

/* 2. 3D 공간 스캔 (iPhone Pro LiDAR · Apple RoomPlan) — 파서·요약·2D 평면도 변환은 src/domain/roomplan.ts */
/* 2. 3D 공간 스캔 (iPhone Pro LiDAR · Apple RoomPlan) — 파서·요약·2D 평면도 변환은 src/domain/roomplan.ts
      저장 목록은 src/domain/scanStore.ts(순수 함수) + scanStorage.ts(AsyncStorage · 문서 폴더 파일) */
function ScanTool({
  onSendToCalc,
  onRequestScrollTop,
}: {
  onSendToCalc: (seed: CalcSeed) => void;
  onRequestScrollTop?: () => void;
}) {
  // 스캔 내보내기 방식: parametric(도면용·깔끔한 화이트, 기본) / model(실제 질감·사진 느낌, iOS 17+)
  const [exportMode, setExportMode] = useState<ScanExportMode>('parametric');
  const { startRoomPlan, roomScanStatus, scanUrl, jsonUrl, errorMessage } = useRoomPlan({
    exportType: exportMode === 'model' ? ExportType.Model : ExportType.Parametric,
    sendFileLoc: true,
  });
  const [starting, setStarting] = useState(false);
  const [parsed, setParsed] = useState<{ summary: RoomPlanSummary; plan: FloorPlanModel } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [readingJson, setReadingJson] = useState(false);

  // ── 걸으며 3D 스캔 (빌드 21+ LaimWalk 네이티브 모듈) ──
  const [walkOpen, setWalkOpen] = useState(false);
  const [WalkModal, setWalkModal] = useState<WalkScanModalComponent | null>(null);
  const [walkNotice, setWalkNotice] = useState<string | null>(null);

  // ── 저장된 스캔 (자동 저장 · 목록 · 이름/층수 수정 · 삭제 · 보내기 · 현장 사진/360°) ──
  const [scans, setScans] = useState<StoredScan[]>([]);
  const scansRef = useRef<StoredScan[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editFloor, setEditFloor] = useState<ScanFloorValue>('');
  const [shareOpenId, setShareOpenId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ scanId: string; photo: ScanPhoto } | null>(null);
  // 벽 목록 표: 700mm 미만 짧은 조각 벽이 많을 때 접어 두고 펼쳐서 본다
  const [shortWallsOpen, setShortWallsOpen] = useState(false);
  const autoSavedRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const done = roomScanStatus === ScanStatus.OK;

  const applyScans = (list: StoredScan[]) => {
    scansRef.current = list;
    setScans(list);
  };

  const showNotice = (text: string, ms = 2600) => {
    setSavedNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setSavedNotice(null), ms);
  };

  // 앱을 열면 저장 목록과 스캔 설정(내보내기 방식)을 불러온다 (최신순 · 최대 40건)
  useEffect(() => {
    let alive = true;
    loadStoredScans().then((list) => {
      if (!alive) return;
      scansRef.current = list;
      setScans(list);
    });
    loadScanSettings().then((settings) => {
      if (!alive) return;
      setExportMode(settings.exportMode);
    });
    return () => {
      alive = false;
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const changeExportMode = (mode: ScanExportMode) => {
    if (mode === exportMode) return;
    setExportMode(mode);
    saveScanSettings({ exportMode: mode }).catch(() => {});
  };

  // 스캔이 끝나면(OK) 치수 JSON 을 읽어 요약 + 2D 평면 모델을 만든다
  useEffect(() => {
    let alive = true;
    if (!done || !jsonUrl) return;
    setReadingJson(true);
    setParseError(null);
    fetch(jsonUrl)
      .then((res) => res.text())
      .then((txt) => {
        if (!alive) return;
        const result = parseRoomPlanExport(txt);
        if (result) {
          setParsed(result);
        } else {
          setParsed(null);
          setParseError('치수 JSON을 읽지 못했어요. 아래 JSON 공유 버튼으로 파일을 확인해 보세요.');
        }
      })
      .catch(() => {
        if (!alive) return;
        setParsed(null);
        setParseError('저장된 치수 파일을 불러오지 못했어요. JSON 공유 버튼으로 열어 보세요.');
      })
      .finally(() => {
        if (alive) setReadingJson(false);
      });
    return () => {
      alive = false;
    };
  }, [done, jsonUrl]);

  // 치수 파싱이 끝나면 목록에 자동 저장 (같은 jsonUrl 이면 중복 저장하지 않음)
  useEffect(() => {
    if (!done || !jsonUrl || !parsed) return;
    if (autoSavedRef.current === jsonUrl) return;
    autoSavedRef.current = jsonUrl;
    let alive = true;
    (async () => {
      try {
        const outcome = await saveScanFromResult(scansRef.current, {
          summary: parsed.summary,
          plan: parsed.plan,
          scanUrl,
          jsonUrl,
          mode: exportMode,
        });
        if (!alive) return;
        if (outcome.added) {
          scansRef.current = outcome.list;
          setScans(outcome.list);
          setSelectedId(outcome.record.id);
          showNotice('목록에 자동 저장됐어요', 3000);
        } else {
          setSelectedId(outcome.record.id);
        }
      } catch {
        // 저장에 실패해도 아래 현재 결과 보기는 그대로 동작한다
      }
    })();
    return () => {
      alive = false;
    };
  }, [done, jsonUrl, parsed, scanUrl, exportMode]);

  const openWalkScan = () => {
    tapHaptic();
    const mod = loadWalkScanModal();
    if (!mod) {
      setWalkNotice('걸으며 3D 스캔은 앱을 새 빌드(21)로 업데이트하면 열려요.');
      return;
    }
    setWalkNotice(null);
    setWalkModal(() => mod);
    setWalkOpen(true);
  };

  const start = async () => {
    tapHaptic();
    setStarting(true);
    setParsed(null);
    setParseError(null);
    setSelectedId(null);
    setEditingId(null);
    setShareOpenId(null);
    setSavedNotice(null);
    autoSavedRef.current = null;
    try {
      await startRoomPlan(`라임_현장스캔_${Date.now()}`);
    } catch {
      // 권한 거부·LiDAR 미지원 기기 등
    } finally {
      setStarting(false);
    }
  };

  const shareText = async (message: string, title: string) => {
    tapHaptic();
    try {
      await Share.share({ message, title });
    } catch {
      // 사용자가 공유 시트를 닫은 경우
    }
  };

  const shareFileUrl = async (url: string | null, label: string) => {
    if (!url) return;
    tapHaptic();
    try {
      await Share.share({ url, title: label });
    } catch {
      // 사용자가 공유 시트를 닫은 경우
    }
  };

  const openQuoteStudio = async (url: string) => {
    tapHaptic();
    try {
      // 앱 안 브라우저 시트로 열면 완료 후 앱으로 돌아온다 (실패 시 시스템 브라우저)
      await WebBrowser.openBrowserAsync(url);
    } catch {
      Linking.openURL(url).catch(() => {});
    }
  };

  const openSavedScan = (scan: StoredScan) => {
    tapHaptic();
    setEditingId(null);
    setShareOpenId(null);
    setShortWallsOpen(false);
    setParseError(null);
    setSelectedId(scan.id);
    onRequestScrollTop?.();
  };

  const closeSavedScan = () => {
    tapHaptic();
    setSelectedId(null);
    setShortWallsOpen(false);
    setParsed(null);
    setParseError(null);
  };

  const beginEditScan = (scan: StoredScan) => {
    tapHaptic();
    setShareOpenId(null);
    setEditingId(scan.id);
    setEditName(scan.name);
    setEditFloor(sanitizeFloorTag(scan.floorTag));
  };

  const saveEditScan = async (id: string) => {
    tapHaptic();
    const res = await updateScanInStore(scansRef.current, id, { name: editName, floorTag: editFloor });
    if (!res.record) return;
    applyScans(res.list);
    setEditingId(null);
    showNotice('이름·층수를 저장했어요');
  };

  const deleteScanNow = async (id: string) => {
    const res = await deleteScanFromStore(scansRef.current, id);
    if (!res.removed) return;
    applyScans(res.list);
    if (selectedId === id) {
      setSelectedId(null);
      setParsed(null);
      setParseError(null);
    }
    if (editingId === id) setEditingId(null);
    if (shareOpenId === id) setShareOpenId(null);
    showNotice('스캔을 삭제했어요');
  };

  const confirmDeleteScan = (scan: StoredScan) => {
    tapHaptic();
    const message = `'${scan.name}' 스캔을 목록에서 지울까요? 저장된 3D·JSON 파일도 함께 지워져요.`;
    if (Platform.OS === 'web') {
      // 웹 미리보기에서는 RN Alert 가 동작하지 않아 브라우저 확인창을 쓴다
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void deleteScanNow(scan.id);
      return;
    }
    Alert.alert('스캔 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void deleteScanNow(scan.id) },
    ]);
  };

  /* ───── 현장 사진 · 파노라마/360° 사진 (촬영/앨범 → 문서 폴더로 복사 → 보기/삭제) ───── */
  const addScanPhotos = async (scanId: string, source: 'camera' | 'library', kind: ScanPhotoKind) => {
    tapHaptic();
    try {
      const picks = await pickScanImages(source, {
        multiple: true,
        selectionLimit: kind === 'pano' ? 3 : 8,
      });
      if (picks.length === 0) return;
      const res = await addPhotosToStore(scansRef.current, scanId, picks, kind);
      if (!res.record) return;
      applyScans(res.list);
      if (res.added > 0) {
        showNotice(
          kind === 'pano' ? `360° 사진 ${res.added}장을 추가했어요` : `현장 사진 ${res.added}장을 추가했어요`,
        );
      }
    } catch {
      // 권한 거부·취소·지원하지 않는 형식
    }
  };

  const doDeletePhoto = async (scanId: string, photoId: string) => {
    const res = await removePhotoFromStore(scansRef.current, scanId, photoId);
    if (!res.removed) return;
    applyScans(res.list);
    setViewer((cur) => (cur && cur.photo.id === photoId ? null : cur));
    showNotice('사진을 삭제했어요');
  };

  const confirmDeletePhoto = (scanId: string, photo: ScanPhoto) => {
    tapHaptic();
    const message =
      photo.kind === 'pano' ? '이 360° 사진을 스캔에서 지울까요?' : '이 현장 사진을 스캔에서 지울까요?';
    if (Platform.OS === 'web') {
      const confirmFn = (globalThis as unknown as { confirm?: (m: string) => boolean }).confirm;
      if (typeof confirmFn === 'function' && confirmFn(message)) void doDeletePhoto(scanId, photo.id);
      return;
    }
    Alert.alert('사진 삭제', message, [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => void doDeletePhoto(scanId, photo.id) },
    ]);
  };

  const openPhotoViewer = (scanId: string, photo: ScanPhoto) => {
    tapHaptic();
    setViewer({ scanId, photo });
  };

  // 현재 결과 뷰: 선택한 저장 스캔 → 없으면 방금 스캔한 결과
  const selected = selectedId ? scans.find((s) => s.id === selectedId) ?? null : null;

  type ResultView = {
    summary: RoomPlanSummary;
    plan: FloorPlanModel;
    scanUrl: string | null;
    jsonUrl: string | null;
    record: StoredScan | null;
  };

  const view: ResultView | null = selected
    ? {
        summary: selected.summary,
        plan: selected.plan,
        scanUrl: selected.scanUrl,
        jsonUrl: selected.jsonUrl,
        record: selected,
      }
    : done && parsed
      ? { summary: parsed.summary, plan: parsed.plan, scanUrl, jsonUrl, record: null }
      : null;

  // 결과 뷰 한 벌: 요약 · 2D 평면도 · 치수 표 · 물량/견적 연동 · 공유
  const renderResult = (v: ResultView) => {
    const sum = v.summary;
    const calcSeed = buildCalcSeed(sum);
    const studioUrl = buildQuoteStudioUrl(sum);
    const scanFileOk = storedFileExists(v.scanUrl);
    const jsonFileOk = storedFileExists(v.jsonUrl);
    const heightNote = heightSpreadNote(sum);
    const shortWallCount = sum.walls.filter((w) => w.widthM < SHORT_WALL_M).length;
    const longWallCount = sum.walls.length - shortWallCount;
    // 700mm 미만 조각 벽이 4개 이상이면 기본은 접어 두고 버튼으로 펼친다
    const collapsibleWalls = shortWallCount >= SHORT_WALL_COLLAPSE_MIN && longWallCount > 0;
    const visibleWalls = collapsibleWalls && !shortWallsOpen ? sum.walls.filter((w) => w.widthM >= SHORT_WALL_M) : sum.walls;
    return (
      <View style={styles.scanDoneWrap}>
        {v.record ? (
          <View style={styles.scanOpenHead}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.scanOpenLabel}>저장된 스캔</Text>
              <Text style={styles.scanOpenName} numberOfLines={1}>
                {v.record.name}
                {v.record.floorTag ? ` · ${v.record.floorTag}` : ''} · {exportModeLabel(v.record.mode)}
              </Text>
            </View>
            <PressableScale onPress={closeSavedScan} style={styles.scanOpenClose} haptic="light">
              <Ionicons name="close" size={14} color={colors.ink2} />
              <Text style={styles.scanOpenCloseText}>닫기</Text>
            </PressableScale>
          </View>
        ) : null}

        <View style={styles.sumBox}>
          <SumCell
            val={sum.floorSqm !== null ? `${(sum.floorSqm / PYEONG).toFixed(1)}평` : '-'}
            label={
              sum.floorSqm !== null
                ? `${sum.floorEstimated ? '추정 ' : ''}${sum.floorSqm.toFixed(1)}㎡`
                : '바닥 면적'
            }
          />
          <View style={styles.sumDiv} />
          <SumCell val={`${sum.wallTotalSqm.toFixed(1)}㎡`} label={`벽 ${sum.walls.length}면`} />
          <View style={styles.sumDiv} />
          <SumCell val={sum.avgHeightM > 0 ? `${sum.avgHeightM.toFixed(2)}m` : '-'} label="평균 천장고" />
        </View>

        <View style={styles.scanMetaRow}>
          <Text style={styles.scanMetaText}>둘레 {sum.perimeterM.toFixed(2)}m</Text>
          <Text style={styles.scanMetaDot}>·</Text>
          <Text style={styles.scanMetaText}>문 {sum.doors.length}</Text>
          <Text style={styles.scanMetaDot}>·</Text>
          <Text style={styles.scanMetaText}>창문 {sum.windows.length}</Text>
          {sum.openings.length > 0 ? (
            <>
              <Text style={styles.scanMetaDot}>·</Text>
              <Text style={styles.scanMetaText}>개구부 {sum.openings.length}</Text>
            </>
          ) : null}
        </View>

        {heightNote ? <Text style={styles.scanHeightNote}>{heightNote}</Text> : null}

        {/* 2D 평면도 — 스캔한 벽·문·창문을 위에서 본 도면 (RN View 절대 위치 + 회전) */}
        <View style={styles.planBox}>
          <View style={styles.planHeadRow}>
            <Text style={styles.planTitle}>2D 평면도</Text>
            <Text style={styles.planCap}>
              위에서 본 벽 구조 · 치수 mm{v.plan.roomCount > 1 ? ` · 방 ${v.plan.roomCount}개` : ''}
            </Text>
          </View>
          <RoomPlanDiagram
            plan={v.plan}
            areaText={
              sum.floorSqm !== null
                ? `${sum.floorEstimated ? '≈' : ''}${(sum.floorSqm / PYEONG).toFixed(1)}평`
                : ''
            }
          />
        </View>

        {sum.walls.length > 0 ? (
          <View style={styles.scanTable}>
            {visibleWalls.map((w, idx) => (
              <ResultRow
                key={w.id}
                name={w.id}
                note={`가로 ${fmtMm(w.widthM)} × 높이 ${fmtMm(w.heightM)}`}
                val={`${w.areaSqm.toFixed(1)}㎡`}
                last={idx === visibleWalls.length - 1}
              />
            ))}
            {collapsibleWalls ? (
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  setShortWallsOpen((open) => !open);
                }}
                style={styles.shortWallToggle}
                haptic="light"
                accessibilityLabel="짧은 조각 벽 펼치기"
              >
                <Text style={styles.shortWallToggleText}>
                  {shortWallsOpen
                    ? `짧은 조각 벽 ${shortWallCount}개 접기`
                    : `짧은 조각 벽 ${shortWallCount}개 포함 · 펼쳐서 보기`}
                </Text>
                <Ionicons name={shortWallsOpen ? 'chevron-up' : 'chevron-down'} size={14} color={colors.ink2} />
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        {sum.doors.length > 0 || sum.windows.length > 0 ? (
          <View style={styles.scanTable}>
            {sum.doors.map((d, idx) => (
              <ResultRow
                key={`door-${idx}`}
                name={`문 ${idx + 1}`}
                note="폭 × 높이"
                val={`${fmtMm(d.widthM)} × ${fmtMm(d.heightM)}`}
                last={idx === sum.doors.length - 1 && sum.windows.length === 0}
              />
            ))}
            {sum.windows.map((w, idx) => (
              <ResultRow
                key={`win-${idx}`}
                name={`창문 ${idx + 1}`}
                note="폭 × 높이"
                val={`${fmtMm(w.widthM)} × ${fmtMm(w.heightM)}`}
                last={idx === sum.windows.length - 1}
              />
            ))}
          </View>
        ) : null}

        {/* 후속 3종 — 물량 계산기 자동 입력 · (위) 2D 평면도 · 수공간 견적 스튜디오 연동 */}
        {calcSeed || studioUrl ? (
          <View style={styles.scanBridgeBox}>
            {calcSeed ? (
              <PressableScale
                onPress={() => {
                  tapHaptic();
                  onSendToCalc(calcSeed);
                }}
                style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="calculator-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>물량 계산기로 보내기</Text>
              </PressableScale>
            ) : null}
            {studioUrl ? (
              <PressableScale
                onPress={() => openQuoteStudio(studioUrl)}
                style={[styles.scanSubBtnFull, styles.scanBridgeBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="document-text-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>수공간 견적 스튜디오로 보내기</Text>
              </PressableScale>
            ) : null}
            <Text style={styles.hintText}>
              물량 계산기는 스캔의 바닥·벽 면적을 그대로 써요. 견적 스튜디오에는 바닥·벽·천장고·문·창문 요약이
              넘어가요.
            </Text>
          </View>
        ) : null}

        {scanFileOk || jsonFileOk ? (
          <View style={styles.scanActionRow}>
            {scanFileOk ? (
              <PressableScale
                onPress={() => shareFileUrl(v.scanUrl, '라임 3D 스캔 (USDZ)')}
                style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                haptic="light"
              >
                <Ionicons name="cube-outline" size={16} color={colors.limeInk} />
                <Text style={styles.scanSubBtnTextPrimary}>3D 파일 공유</Text>
              </PressableScale>
            ) : null}
            {jsonFileOk ? (
              <PressableScale
                onPress={() => shareFileUrl(v.jsonUrl, '라임 스캔 치수 (JSON)')}
                style={styles.scanSubBtn}
                haptic="light"
              >
                <Ionicons name="document-text-outline" size={16} color={colors.ink2} />
                <Text style={styles.scanSubBtnText}>JSON 공유</Text>
              </PressableScale>
            ) : null}
          </View>
        ) : null}

        <PressableScale
          onPress={() => shareText(buildSummaryText(sum), '라임 3D 스캔 치수 요약')}
          style={styles.scanSubBtnFull}
          haptic="light"
        >
          <Ionicons name="share-outline" size={16} color={colors.ink2} />
          <Text style={styles.scanSubBtnText}>치수 요약 공유·복사</Text>
        </PressableScale>

        {/* 현장 실제 사진 · 파노라마/360° 사진 (저장된 스캔에만 버팀) */}
        {v.record ? (
          <View style={styles.photoBox}>
            <View style={styles.planHeadRow}>
              <Text style={styles.planTitle}>현장 사진 ({(v.record.photos ?? []).length})</Text>
              <Text style={styles.planCap}>사진을 누르면 크게 · 360°는 돌려 볼 수 있어요</Text>
            </View>
            {(v.record.photos ?? []).length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.photoRow}
              >
                {(v.record.photos ?? []).map((p) => (
                  <View key={p.id} style={styles.photoThumbWrap}>
                    <PressableScale
                      onPress={() => openPhotoViewer(v.record!.id, p)}
                      style={styles.photoThumbBtn}
                      haptic="light"
                    >
                      <Image source={{ uri: p.uri }} style={styles.photoThumb} contentFit="cover" />
                      {p.kind === 'pano' ? (
                        <View style={styles.photoPanoTag}>
                          <Text style={styles.photoPanoTagText}>360°</Text>
                        </View>
                      ) : null}
                    </PressableScale>
                    <PressableScale
                      onPress={() => confirmDeletePhoto(v.record!.id, p)}
                      style={styles.photoDel}
                      haptic="light"
                      accessibilityLabel="사진 삭제"
                    >
                      <Ionicons name="close" size={12} color="#FFFFFF" />
                    </PressableScale>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.hintText}>
                현장 사진을 붙여 두면 스캔과 함께 다시 볼 수 있어요.
              </Text>
            )}
            <View style={styles.photoAddRow}>
              <PressableScale
                onPress={() => addScanPhotos(v.record!.id, 'camera', 'photo')}
                style={styles.photoAddBtn}
                haptic="light"
              >
                <Ionicons name="camera-outline" size={15} color={colors.ink2} />
                <Text style={styles.photoAddText}>촬영</Text>
              </PressableScale>
              <PressableScale
                onPress={() => addScanPhotos(v.record!.id, 'library', 'photo')}
                style={styles.photoAddBtn}
                haptic="light"
              >
                <Ionicons name="images-outline" size={15} color={colors.ink2} />
                <Text style={styles.photoAddText}>앨범</Text>
              </PressableScale>
            </View>
            <PressableScale
              onPress={() => addScanPhotos(v.record!.id, 'library', 'pano')}
              style={[styles.scanSubBtnFull, styles.scanBridgeBtn]}
              haptic="light"
            >
              <Ionicons name="sync-circle-outline" size={16} color={colors.limeInk} />
              <Text style={styles.scanSubBtnTextPrimary}>파노라마 / 360° 사진 추가</Text>
            </PressableScale>
            <Text style={styles.hintText}>
              아이폰 파노라마·360° 카메라 사진을 올려 좌우로 돌려 볼 수 있어요. 구면 자동 스티칭·3D 공간 재구성은
              지원하지 않아요.
            </Text>
          </View>
        ) : null}
      </View>
    );
  };

  // 저장된 스캔 목록 카드 — 최신순 · 열기 · 이름/층수 수정 · 보내기 · 삭제
  const renderSavedScans = () => (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.cardTitle}>저장된 스캔 ({scans.length})</Text>
        {savedNotice ? <Text style={styles.countText}>{savedNotice}</Text> : null}
      </View>
      <Text style={styles.cardSub}>
        스캔을 마치면 자동으로 여기에 저장돼요. 항목을 누르면 2D 평면도·치수·물량·견적 연동을 다시 열 수 있어요.
      </Text>

      {scans.length === 0 ? (
        <View style={styles.savedEmpty}>
          <Ionicons name="scan-outline" size={22} color={colors.ink4} />
          <Text style={styles.savedEmptyText}>스캔하면 여기에 자동 저장돼요</Text>
        </View>
      ) : (
        <View style={styles.savedList}>
          {scans.map((scan) => {
            const active = scan.id === selectedId;
            const editing = editingId === scan.id;
            const shareOpen = shareOpenId === scan.id;
            const scanFileOk = storedFileExists(scan.scanUrl);
            const jsonFileOk = storedFileExists(scan.jsonUrl);
            return (
              <View key={scan.id} style={[styles.savedItem, active && styles.savedItemOn]}>
                <PressableScale onPress={() => openSavedScan(scan)} style={styles.savedItemMain} haptic="light">
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.savedNameRow}>
                      <Text style={styles.savedName} numberOfLines={1}>
                        {scan.name}
                      </Text>
                      {scan.floorTag ? (
                        <View style={styles.savedFloorTag}>
                          <Text style={styles.savedFloorTagText}>{scan.floorTag}</Text>
                        </View>
                      ) : null}
                      <View style={styles.savedModeTag}>
                        <Text style={styles.savedModeTagText}>{exportModeLabel(scan.mode)}</Text>
                      </View>
                    </View>
                    <Text style={styles.savedDate}>{formatScanDate(scan.createdAt)}</Text>
                    <View style={styles.savedMetaRow}>
                      {[...scanSpecPieces(scan.summary), scanPhotoSpec(scan.photos)]
                        .filter((piece): piece is string => !!piece)
                        .map((piece, i) => (
                          <Text key={`meta-${i}`} style={styles.savedMetaPiece}>
                            {i === 0 ? piece : `·\u00a0${piece}`}
                          </Text>
                        ))}
                    </View>
                  </View>
                  <Ionicons name={active ? 'chevron-up' : 'chevron-forward'} size={16} color={colors.ink3} />
                </PressableScale>

                {editing ? (
                  <View style={styles.savedPanel}>
                    <Text style={styles.savedPanelLabel}>현장명</Text>
                    <TextInput
                      value={editName}
                      onChangeText={setEditName}
                      placeholder="예: 잠실 17평 거실"
                      placeholderTextColor={colors.ink4}
                      style={styles.input}
                    />
                    <Text style={styles.savedPanelLabel}>층수</Text>
                    <View style={styles.chipRow}>
                      {(['', ...FLOOR_TAGS] as const).map((tag) => (
                        <Chip
                          key={tag || 'none'}
                          label={tag || '선택 안 함'}
                          active={editFloor === tag}
                          onPress={() => setEditFloor(tag)}
                          compact
                        />
                      ))}
                    </View>
                    <View style={styles.scanActionRow}>
                      <PressableScale
                        onPress={() => {
                          tapHaptic();
                          setEditingId(null);
                        }}
                        style={styles.scanSubBtn}
                        haptic="light"
                      >
                        <Text style={styles.scanSubBtnText}>취소</Text>
                      </PressableScale>
                      <PressableScale
                        onPress={() => saveEditScan(scan.id)}
                        style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                        haptic="light"
                      >
                        <Text style={styles.scanSubBtnTextPrimary}>저장</Text>
                      </PressableScale>
                    </View>
                  </View>
                ) : (
                  <>
                    <View style={styles.savedActions}>
                      <PressableScale
                        onPress={() => {
                          tapHaptic();
                          setEditingId(null);
                          setShareOpenId(shareOpen ? null : scan.id);
                        }}
                        style={styles.savedActionBtn}
                        haptic="light"
                      >
                        <Ionicons name="share-outline" size={14} color={colors.ink2} />
                        <Text style={styles.savedActionText}>보내기</Text>
                      </PressableScale>
                      <PressableScale onPress={() => beginEditScan(scan)} style={styles.savedActionBtn} haptic="light">
                        <Ionicons name="create-outline" size={14} color={colors.ink2} />
                        <Text style={styles.savedActionText}>이름·층수</Text>
                      </PressableScale>
                      <PressableScale onPress={() => confirmDeleteScan(scan)} style={styles.savedActionBtn} haptic="light">
                        <Ionicons name="trash-outline" size={14} color={colors.danger} />
                        <Text style={[styles.savedActionText, styles.savedActionTextDanger]}>삭제</Text>
                      </PressableScale>
                    </View>
                    {shareOpen ? (
                      <View style={styles.savedPanel}>
                        <PressableScale
                          onPress={() => shareText(buildSummaryText(scan.summary), '라임 3D 스캔 치수 요약')}
                          style={styles.scanSubBtnFull}
                          haptic="light"
                        >
                          <Ionicons name="document-text-outline" size={16} color={colors.limeInk} />
                          <Text style={styles.scanSubBtnTextPrimary}>치수 요약 보내기</Text>
                        </PressableScale>
                        {scanFileOk ? (
                          <PressableScale
                            onPress={() => shareFileUrl(scan.scanUrl, '라임 3D 스캔 (USDZ)')}
                            style={styles.scanSubBtnFull}
                            haptic="light"
                          >
                            <Ionicons name="cube-outline" size={16} color={colors.ink2} />
                            <Text style={styles.scanSubBtnText}>3D 파일 (USDZ) 보내기</Text>
                          </PressableScale>
                        ) : null}
                        {jsonFileOk ? (
                          <PressableScale
                            onPress={() => shareFileUrl(scan.jsonUrl, '라임 스캔 치수 (JSON)')}
                            style={styles.scanSubBtnFull}
                            haptic="light"
                          >
                            <Ionicons name="code-slash-outline" size={16} color={colors.ink2} />
                            <Text style={styles.scanSubBtnText}>JSON 파일 보내기</Text>
                          </PressableScale>
                        ) : null}
                        {!scanFileOk && !jsonFileOk ? (
                          <Text style={styles.hintText}>
                            파일이 기기에 남아 있지 않아 치수 요약으로 보낼 수 있어요.
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );

  const photoViewer = (
    <ScanPhotoViewer
      visible={!!viewer}
      photo={viewer?.photo ?? null}
      scanName={viewer ? scans.find((s) => s.id === viewer.scanId)?.name : undefined}
      onClose={() => setViewer(null)}
      onDelete={viewer ? (p) => confirmDeletePhoto(viewer.scanId, p) : undefined}
    />
  );

  if (Platform.OS !== 'ios') {
    const selectedView: ResultView | null = selected
      ? {
          summary: selected.summary,
          plan: selected.plan,
          scanUrl: selected.scanUrl,
          jsonUrl: selected.jsonUrl,
          record: selected,
        }
      : null;
    return (
      <View style={{ gap: sp.md }}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>3D 공간 스캔</Text>
          <Text style={styles.cardSub}>
            새 스캔은 아이폰 프로(LiDAR)에서만 할 수 있어요. 저장된 스캔은 여기에서 열어 보고 이름·층수 수정,
            현장 사진·360° 보기, 공유, 삭제할 수 있어요.
          </Text>
        </View>
        {selectedView ? <View style={styles.card}>{renderResult(selectedView)}</View> : null}
        {renderSavedScans()}
        {photoViewer}
      </View>
    );
  }

  return (
    <View style={{ gap: sp.md }}>
      <View style={[styles.card, { borderColor: colors.limeLine }]}>
        <View style={styles.headRow}>
          <Text style={styles.cardTitle}>걸으며 3D 스캔</Text>
          <View style={styles.walkBadge}>
            <Text style={styles.walkBadgeText}>NEW</Text>
          </View>
        </View>
        <Text style={styles.cardSub}>
          시작을 누르고 현관에서 문을 지나 계단까지 걸어 다니면 카메라가 프레임을 알아서 모아요. 끝나면 3D 공간으로 만들어
          걸어 들어가듯 둘러보고, 두 지점을 찍어 거리를 잴 수 있어요.
        </Text>
        <PressableScale onPress={openWalkScan} style={styles.scanBtn} haptic="medium">
          <Ionicons name="walk-outline" size={18} color={colors.onLime} />
          <Text style={styles.scanBtnText}>걸으며 스캔 시작</Text>
        </PressableScale>
        {walkNotice ? <Text style={styles.hintText}>{walkNotice}</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>3D 공간 스캔</Text>
        <Text style={styles.cardSub}>
          아이폰 프로의 LiDAR로 방을 지면·벽·창문·문까지 훑으면 구조와 치수가 자동으로 잡혀요.
        </Text>

        <Text style={styles.fieldLabel}>스캔 방식</Text>
        <View style={styles.chipRow}>
          <Chip
            label="도면용(깔끔한 화이트)"
            active={exportMode === 'parametric'}
            onPress={() => changeExportMode('parametric')}
          />
          <Chip
            label="실제 질감(사진 느낌)"
            active={exportMode === 'model'}
            onPress={() => changeExportMode('model')}
          />
        </View>
        <Text style={styles.hintText}>
          {exportMode === 'model'
            ? '실제 질감 모드는 사진 질감이 입혀진 3D 모델로 저장돼요(iOS 17 이상). 파일이 커질 수 있어요.'
            : '도면용은 벽·바닥이 깔끔한 화이트 모델로 저장돼요.'}
        </Text>

        <PressableScale onPress={start} style={styles.scanBtn} haptic="medium">
          <Ionicons name="scan-outline" size={18} color={colors.onLime} />
          <Text style={styles.scanBtnText}>
            {starting ? '스캔 화면 여는 중…' : done ? '다시 스캔하기' : '방 스캔 시작'}
          </Text>
        </PressableScale>

        {savedNotice ? (
          <View style={styles.savedToast}>
            <Ionicons name="checkmark-circle" size={15} color={colors.limeInk} />
            <Text style={styles.savedToastText}>{savedNotice}</Text>
          </View>
        ) : null}

        {view ? (
          renderResult(view)
        ) : done && (readingJson || parseError) ? (
          <View style={styles.scanDoneWrap}>
            {readingJson ? (
              <View style={styles.bigBox}>
                <Text style={styles.bigLabel}>스캔 완료</Text>
                <Text style={styles.bigNote}>치수를 정리하는 중…</Text>
              </View>
            ) : (
              <>
                <View style={styles.bigBox}>
                  <Text style={styles.bigLabel}>스캔 완료</Text>
                  <Text style={styles.bigVal}>3D 파일 저장됨</Text>
                  {parseError ? <Text style={styles.bigNote}>{parseError}</Text> : null}
                </View>
                <View style={styles.scanActionRow}>
                  {scanUrl ? (
                    <PressableScale
                      onPress={() => shareFileUrl(scanUrl, '라임 3D 스캔 (USDZ)')}
                      style={[styles.scanSubBtn, styles.scanSubBtnPrimary]}
                      haptic="light"
                    >
                      <Ionicons name="cube-outline" size={16} color={colors.limeInk} />
                      <Text style={styles.scanSubBtnTextPrimary}>3D 파일 공유</Text>
                    </PressableScale>
                  ) : null}
                  {jsonUrl ? (
                    <PressableScale
                      onPress={() => shareFileUrl(jsonUrl, '라임 스캔 치수 (JSON)')}
                      style={styles.scanSubBtn}
                      haptic="light"
                    >
                      <Ionicons name="document-text-outline" size={16} color={colors.ink2} />
                      <Text style={styles.scanSubBtnText}>JSON 공유</Text>
                    </PressableScale>
                  ) : null}
                </View>
              </>
            )}
          </View>
        ) : null}

        {roomScanStatus === ScanStatus.Canceled ? (
          <Text style={styles.hintText}>스캔이 취소됐어요. 다시 시작해 보세요.</Text>
        ) : null}

        {errorMessage ? <Text style={styles.hintText}>{errorMessage}</Text> : null}

        <Text style={styles.hintText}>
          전체 방을 한 바퀴 돌며 모서리까지 비춰 주세요. 천천히 기울이면 더 잘 잡혀요. 결과는 USDZ·JSON으로 저장되고
          목록에 자동 저장돼요.
        </Text>
      </View>

      {renderSavedScans()}
      {photoViewer}
      {walkOpen && WalkModal ? (
        <WalkModal
          onClose={() => setWalkOpen(false)}
          roomSummary={scans[0]?.summary ?? null}
          onGoCalc={
            scans[0]?.summary
              ? () => {
                  const seed = buildCalcSeed(scans[0].summary);
                  if (seed) onSendToCalc(seed);
                }
              : undefined
          }
        />
      ) : null}
    </View>
  );
}

/* 은어 사전 — 보완 전까지 잠시 숨김 (2026-12-26 대표님 지시) */
function DictTool() {
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<DictCat>('전체');

  const hits = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qCho = toCho(q);
    return DICT_TERMS.filter((it) => {
      if (cat !== '전체' && it.cat !== cat) return false;
      if (!q) return true;
      const hay = `${it.term} ${it.cat} ${it.mean} ${it.ex}`.toLowerCase();
      return hay.includes(q) || toCho(it.term).includes(qCho);
    });
  }, [query, cat]);

  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.cardTitle}>현장 은어 · 용어 사전</Text>
        <Text style={styles.countText}>{hits.length}개</Text>
      </View>
      <Text style={styles.cardSub}>단어·뜻·초성(예: ㅎㅅㄹ, ㅈㄷㅇ)으로 검색하세요</Text>

      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="검색어 또는 초성 입력"
        placeholderTextColor={colors.ink4}
        style={[styles.input, { marginTop: sp.md }]}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dictCatRow}>
        {DICT_CATS.map((c) => (
          <Chip key={c} label={c} active={cat === c} onPress={() => setCat(c)} compact />
        ))}
      </ScrollView>

      {hits.map((it) => (
        <View key={it.term} style={styles.dictItem}>
          <View style={styles.headRow}>
            <Text style={styles.dictTerm}>{it.term}</Text>
            <View style={styles.dictBadge}><Text style={styles.dictBadgeText}>{it.cat}</Text></View>
          </View>
          <Text style={styles.dictMean}>{it.mean}</Text>
          <Text style={styles.dictEx}>{it.ex}</Text>
          {it.tip ? <Text style={styles.dictTip}>팁: {it.tip}</Text> : null}
        </View>
      ))}
    </View>
  );
}

/* 3. 평 · 헤베(㎡) · 루베(㎥) 통합 계산기 */
function UnitTool() {
  const [mode, setMode] = useState<UnitMode>('both');
  const [unit, setUnit] = useState<InputUnit>('m');
  const [w, setW] = useState('4.5');
  const [d, setD] = useState('3.6');
  const [h, setH] = useState('2.3');
  const [qPy, setQPy] = useState('17');
  const [qM2, setQM2] = useState('56.2');

  const toM = (v: number, u: InputUnit) => (u === 'mm' ? v / 1000 : u === 'cm' ? v / 100 : v);

  const changeUnit = (next: InputUnit) => {
    if (next === unit) return;
    const mult = next === 'mm' ? 1000 : next === 'cm' ? 100 : 1;
    setW(String(Math.round(toM(parseNum(w), unit) * mult * 100) / 100));
    setD(String(Math.round(toM(parseNum(d), unit) * mult * 100) / 100));
    setH(String(Math.round(toM(parseNum(h), unit) * mult * 100) / 100));
    setUnit(next);
  };

  const out = useMemo(() => {
    const wm = toM(parseNum(w), unit);
    const dm = toM(parseNum(d), unit);
    const hm = toM(parseNum(h), unit);
    const area = wm * dm;
    const vol = area * hm;
    return { py: area / PYEONG, area, vol };
  }, [w, d, h, unit]);

  return (
    <>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>평 · 헤베(㎡) · 루베(㎥) 계산기</Text>
        <Text style={styles.fieldLabel}>계산 종류</Text>
        <View style={styles.chipRow}>
          <Chip label="평·헤베" active={mode === 'area'} onPress={() => setMode('area')} />
          <Chip label="루베" active={mode === 'vol'} onPress={() => setMode('vol')} />
          <Chip label="둘 다 보기" active={mode === 'both'} onPress={() => setMode('both')} />
        </View>

        <Text style={styles.fieldLabel}>입력 단위</Text>
        <View style={styles.chipRow}>
          {(['mm', 'cm', 'm'] as InputUnit[]).map((u) => (
            <Chip key={u} label={u} active={unit === u} onPress={() => changeUnit(u)} />
          ))}
        </View>

        <View style={styles.row3}>
          <Field label={`가로 (${unit})`} value={w} onChange={setW} />
          <Field label={`세로 (${unit})`} value={d} onChange={setD} />
          <Field label={`높이 (${unit})`} value={h} onChange={setH} />
        </View>

        {(mode === 'area' || mode === 'both') && (
          <View style={styles.sumBox}>
            <SumCell val={`${out.py.toFixed(2)}평`} label="평형" />
            <View style={styles.sumDiv} />
            <SumCell val={`${out.area.toFixed(2)}㎡`} label="헤베 (㎡)" />
          </View>
        )}

        {(mode === 'vol' || mode === 'both') && (
          <View style={styles.bigBox}>
            <Text style={styles.bigLabel}>루베 (체적 ㎥)</Text>
            <Text style={styles.bigVal}>{out.vol.toFixed(2)}㎥</Text>
            <Text style={styles.bigNote}>
              {out.vol > 0 ? `1톤 트럭 약 ${Math.max(1, Math.ceil(out.vol / 2.5))}~${Math.max(1, Math.ceil(out.vol / 2.0))}대분` : '치수를 입력해 주세요'}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>빠른 평 ↔ 헤베 변환</Text>
        <View style={styles.row2}>
          <Field
            label="평 입력"
            value={qPy}
            onChange={(v) => {
              setQPy(v);
              setQM2((parseNum(v) * PYEONG).toFixed(2));
            }}
          />
          <Field
            label="헤베 (㎡) 입력"
            value={qM2}
            onChange={(v) => {
              setQM2(v);
              setQPy((parseNum(v) / PYEONG).toFixed(2));
            }}
          />
        </View>
      </View>
    </>
  );
}

/* 4. 계단 · 단차 · 경사 계산기 */
function StairTool() {
  const [stH, setStH] = useState('2800');
  const [stL, setStL] = useState('3900');
  const [target, setTarget] = useState('180');

  const out = useMemo(() => {
    const H = Math.max(100, parseNum(stH, 2800));
    const L = Math.max(300, parseNum(stL, 3900));
    const t = Math.max(100, Math.min(240, parseNum(target, 180)));
    const steps = Math.max(2, Math.round(H / t));
    const rise = H / steps;
    const run = L / Math.max(1, steps - 1);
    const deg = (Math.atan2(H, L) * 180) / Math.PI;
    const pct = (H / L) * 100;
    const comfort = 2 * rise + run;
    return { steps, rise, run, deg, pct, comfort, ok: comfort >= 590 && comfort <= 660 && rise <= 200 };
  }, [stH, stL, target]);

  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <Text style={styles.cardTitle}>계단 · 단차 · 경사 계산기</Text>
        <Text style={[styles.countText, { color: out.ok ? colors.limeInk : colors.danger }]}>
          {out.ok ? '쾌적 범위' : '조정 권장'}
        </Text>
      </View>
      <View style={styles.row3}>
        <Field label="층고 (mm)" value={stH} onChange={setStH} />
        <Field label="수평길이" value={stL} onChange={setStL} />
        <Field label="목표단고" value={target} onChange={setTarget} />
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.steps}단`} label="권장 단수" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.rise)}mm`} label="단높이(R)" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.run)}mm`} label="디딤판(T)" />
      </View>

      <ResultRow name="경사각 / 경사도" note="수평 대비 기울기" val={`${out.deg.toFixed(1)}° / ${out.pct.toFixed(1)}%`} />
      <ResultRow name="보폭 지수 (2R + T)" note="권장 600 ~ 650mm" val={`${Math.round(out.comfort)}mm`} last />
    </View>
  );
}

/* 5. 타일 · 마루 분할 & 스타팅 치수 계산기 */
function TileTool() {
  const [tlW, setTlW] = useState('3200');
  const [tlD, setTlD] = useState('2400');
  const [grout, setGrout] = useState('2');
  const [sizeIdx, setSizeIdx] = useState(0);

  const out = useMemo(() => {
    const W = Math.max(300, parseNum(tlW, 3200));
    const D = Math.max(300, parseNum(tlD, 2400));
    const g = Math.max(0, parseNum(grout, 2));
    const { tw, th } = TILE_SIZES[sizeIdx];
    const px = tw + g;
    const py = th + g;
    const fullX = Math.floor((W / 2 - g / 2) / px);
    let remX = W / 2 - g / 2 - fullX * px;
    if (remX < 1) remX = tw;
    const fullY = Math.floor((D / 2 - g / 2) / py);
    let remY = D / 2 - g / 2 - fullY * py;
    if (remY < 1) remY = th;
    const qty = Math.ceil(W / px) * Math.ceil(D / py);
    return { qty, lossQty: Math.ceil(qty * 1.1), remX, remY, warn: remX < 100 || remY < 100 };
  }, [tlW, tlD, grout, sizeIdx]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>타일 · 마루 분할 계산기</Text>
      <View style={styles.row3}>
        <Field label="공간가로" value={tlW} onChange={setTlW} />
        <Field label="공간세로" value={tlD} onChange={setTlD} />
        <Field label="줄눈(mm)" value={grout} onChange={setGrout} />
      </View>

      <Text style={styles.fieldLabel}>타일 규격</Text>
      <View style={styles.chipRow}>
        {TILE_SIZES.map((s, idx) => (
          <Chip key={s.label} label={s.label} active={sizeIdx === idx} onPress={() => setSizeIdx(idx)} />
        ))}
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.qty}장`} label={`+10%: ${out.lossQty}장`} />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.remX)}mm`} label="가로 첫장" />
        <View style={styles.sumDiv} />
        <SumCell val={`${Math.round(out.remY)}mm`} label="세로 첫장" />
      </View>

      <Text style={[styles.hintText, out.warn && { color: colors.danger }]}>
        {out.warn
          ? '주의: 끝 조각이 100mm 미만입니다. 중앙선을 타일 가운데로 반 장 이동해 재단하면 더 깔끔해요.'
          : '중앙 대칭 기준 양쪽 끝 조각이 100mm 이상으로 안정적인 배치입니다.'}
      </Text>
    </View>
  );
}

/* 6. 자재 물량 계산기 — 직접 입력(가로×세로×천장고) 또는 3D 스캔 값(바닥·벽 면적) 그대로 */
function CalcTool({ seed, onClearSeed }: { seed: CalcSeed | null; onClearSeed: () => void }) {
  const [w, setW] = useState('4.5');
  const [d, setD] = useState('3.6');
  const [h, setH] = useState('2.35');
  const [loss, setLoss] = useState<LossRate>(10);
  const [mode, setMode] = useState<'dims' | 'scan'>('dims');

  // 스캔에서 넘어오면 입력칸을 등가 직사각형으로 채워 두고 '스캔 면적' 모드로 연다
  useEffect(() => {
    if (!seed) return;
    setW(String(seed.rectW));
    setD(String(seed.rectD));
    setH(String(seed.heightM > 0 ? seed.heightM : 2.35));
    setMode('scan');
  }, [seed]);

  const useScan = !!(seed && mode === 'scan');

  const out = useMemo(() => {
    const f = 1 + loss / 100;
    const hm = useScan && seed ? seed.heightM : Math.max(1.8, parseNum(h, 2.35));
    const wm = Math.max(0.5, parseNum(w, 4.5));
    const dm = Math.max(0.5, parseNum(d, 3.6));
    // 스캔 면적 모드: 바닥·벽 면적을 스캔 값 그대로 (문·창문 면적을 빼지 않은 겉면적)
    const fm = useScan && seed ? seed.floorSqm : wm * dm;
    const wall = useScan && seed ? seed.wallSqm : 2 * (wm + dm) * hm;
    return {
      py: fm / PYEONG,
      fm,
      wall,
      wallpaper: Math.ceil(((wall + fm) * f) / 15),
      tile: Math.ceil((fm * f) / 1.44),
      floor: Math.ceil((fm * f) / 3.2),
      paint: Math.ceil((wall * f) / 18),
      gypsum: Math.ceil((wall * f) / 1.62),
    };
  }, [w, d, h, loss, seed, useScan]);

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>자재 물량 계산기 (m)</Text>

      {seed ? (
        <>
          <View style={styles.seedBox}>
            <Ionicons name="scan-outline" size={16} color={colors.limeInk} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.seedTitle}>3D 스캔 치수로 채웠어요</Text>
              <Text style={styles.seedText}>
                {seed.floorEstimated ? '추정 ' : ''}바닥 {seed.floorSqm.toFixed(1)}㎡ ({(seed.floorSqm / PYEONG).toFixed(1)}
                평) · 벽면 {seed.wallSqm.toFixed(1)}㎡ · 평균 천장고 {seed.heightM.toFixed(2)}m
              </Text>
            </View>
            <PressableScale
              onPress={() => {
                tapHaptic();
                setMode('dims');
                onClearSeed();
              }}
              style={styles.seedClear}
              haptic="light"
            >
              <Text style={styles.seedClearText}>지우기</Text>
            </PressableScale>
          </View>

          <Text style={styles.fieldLabel}>입력 방식</Text>
          <View style={styles.chipRow}>
            <Chip label="스캔 면적 그대로" active={mode === 'scan'} onPress={() => setMode('scan')} />
            <Chip label="가로×세로 직접" active={mode === 'dims'} onPress={() => setMode('dims')} />
          </View>
        </>
      ) : null}

      {useScan && seed ? (
        <View style={styles.seedGrid}>
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.floorSqm.toFixed(1)}㎡</Text>
            <Text style={styles.seedCellLabel}>바닥 · {(seed.floorSqm / PYEONG).toFixed(1)}평</Text>
          </View>
          <View style={styles.sumDiv} />
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.wallSqm.toFixed(1)}㎡</Text>
            <Text style={styles.seedCellLabel}>벽면 전체 · 벽 {seed.wallCount}면</Text>
          </View>
          <View style={styles.sumDiv} />
          <View style={styles.seedCell}>
            <Text style={styles.seedCellVal}>{seed.heightM > 0 ? `${seed.heightM.toFixed(2)}m` : '-'}</Text>
            <Text style={styles.seedCellLabel}>평균 천장고 · 둘레 {seed.perimeterM.toFixed(1)}m</Text>
          </View>
        </View>
      ) : (
        <View style={styles.row3}>
          <Field label="가로 (m)" value={w} onChange={setW} />
          <Field label="세로 (m)" value={d} onChange={setD} />
          <Field label="천장고 (m)" value={h} onChange={setH} />
        </View>
      )}

      <Text style={styles.fieldLabel}>로스율</Text>
      <View style={styles.chipRow}>
        {([5, 10, 15] as LossRate[]).map((r) => (
          <Chip key={r} label={`+${r}%`} active={loss === r} onPress={() => setLoss(r)} />
        ))}
      </View>

      <View style={styles.sumBox}>
        <SumCell val={`${out.py.toFixed(1)}평`} label={`바닥 ${out.fm.toFixed(1)}㎡`} />
        <View style={styles.sumDiv} />
        <SumCell val={`${out.wall.toFixed(1)}㎡`} label={useScan ? '벽면 전체 (스캔)' : '벽면 전체'} />
      </View>

      {useScan && seed ? (
        <Text style={styles.hintText}>
          벽면은 문·창문 면적을 빼지 않은 스캔 겉면적이에요
          {seed.openingAreaSqm > 0 ? ` (문·창문·개구부 ${seed.openingAreaSqm.toFixed(1)}㎡)` : ''}.
          {seed.floorEstimated ? ' 바닥 면적은 벽 위치로 추정한 값이에요.' : ''}
        </Text>
      ) : null}

      <ResultRow name="실크 도배지 (벽+천장)" note="1롤 ≈ 15㎡" val={`${out.wallpaper}롤`} />
      <ResultRow name="600×600 타일 (바닥)" note="1박스 4장 · 1.44㎡" val={`${out.tile}박스`} />
      <ResultRow name="강마루 (바닥)" note="1박스 ≈ 3.2㎡" val={`${out.floor}박스`} />
      <ResultRow name="수성 페인트 (2회)" note="4L 1통 ≈ 18㎡" val={`${out.paint}통`} />
      <ResultRow name="석고보드 9.5T" note="900×1800 · 1.62㎡" val={`${out.gypsum}장`} last />
    </View>
  );
}

/* 공용 UI 부품 */
function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholderTextColor={colors.ink4}
        style={styles.input}
      />
    </View>
  );
}

function Chip({ label, active, onPress, compact }: { label: string; active: boolean; onPress: () => void; compact?: boolean }) {
  return (
    <PressableScale
      onPress={() => {
        tapHaptic();
        onPress();
      }}
      style={[styles.chip, compact && styles.chipCompact, active && styles.chipOn]}
      haptic="light"
    >
      <Text style={[styles.chipText, active && styles.chipTextOn]}>{label}</Text>
    </PressableScale>
  );
}

function SumCell({ val, label }: { val: string; label: string }) {
  return (
    <View style={styles.sumCell}>
      <Text style={styles.sumVal}>{val}</Text>
      <Text style={styles.sumLabel}>{label}</Text>
    </View>
  );
}

function ResultRow({ name, note, val, last }: { name: string; note: string; val: string; last?: boolean }) {
  return (
    <View style={[styles.resRow, !last && styles.resRowBorder]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.resName}>{name}</Text>
        <Text style={styles.resNote}>{note}</Text>
      </View>
      <Text style={styles.resVal}>{val}</Text>
    </View>
  );
}

const styles = themedStyles(() =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: { paddingHorizontal: sp.lg, paddingTop: sp.sm, paddingBottom: sp.md },
    title: { ...type.screenTitle },
    sub: { ...type.sub, marginTop: 2 },
    tabScroll: { flexGrow: 0 },
    tabRow: { paddingHorizontal: sp.lg, gap: sp.sm, paddingBottom: sp.md },
    tabPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 14,
      minHeight: 40,
      borderRadius: radius.pill,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    tabPillOn: { backgroundColor: colors.lime, borderColor: colors.lime },
    tabLabel: { ...type.chip, fontSize: 13.5, color: colors.ink3 },
    tabLabelOn: { color: colors.onLime },
    body: { paddingHorizontal: sp.lg, paddingBottom: 110, gap: sp.md },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      padding: sp.lg,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: sp.sm },
    cardTitle: { ...type.cardTitle },
    cardSub: { ...type.small, marginTop: 4 },
    countText: { ...type.chip, color: colors.limeInk },
    row2: { flexDirection: 'row', gap: sp.sm, marginTop: sp.sm },
    row3: { flexDirection: 'row', gap: sp.sm, marginTop: sp.sm },
    fieldLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginTop: sp.md, marginBottom: 6 },
    input: {
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 12,
      color: colors.ink,
      fontSize: 16,
      fontWeight: '700',
    },
    chipRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    chip: {
      flex: 1,
      minWidth: 62,
      minHeight: 38,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    chipCompact: { flex: 0, minWidth: 52 },
    chipOn: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    chipText: { ...type.small, fontWeight: '700', color: colors.ink2 },
    chipTextOn: { color: colors.limeInk },
    bigBox: {
      marginTop: sp.lg,
      padding: sp.lg,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardAccent,
      alignItems: 'center',
    },
    bigLabel: { ...type.small, color: colors.ink3 },
    bigVal: { fontSize: 28, lineHeight: 34, fontWeight: '800', color: colors.limeInk, marginTop: 4 },
    bigNote: { ...type.small, color: colors.ink2, marginTop: 4 },
    sumBox: {
      marginTop: sp.lg,
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
    },
    sumCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    sumVal: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.limeInk },
    sumLabel: { ...type.small, marginTop: 2 },
    sumDiv: { width: 1, height: 28, backgroundColor: colors.line },
    resRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, gap: sp.md },
    resRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    resName: { ...type.bodyBold, fontSize: 15 },
    resNote: { ...type.small, marginTop: 2 },
    resVal: { fontSize: 17, fontWeight: '800', color: colors.limeInk },
    hintText: { ...type.small, color: colors.ink3, marginTop: sp.md, lineHeight: 18 },
    dictCatRow: { gap: 6, marginTop: sp.md, paddingBottom: 4 },
    dictItem: { paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    dictTerm: { fontSize: 16, fontWeight: '800', color: colors.limeInk },
    dictBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.inset },
    dictBadgeText: { ...type.small, fontSize: 11, color: colors.ink2 },
    dictMean: { ...type.body, fontSize: 14, lineHeight: 20, marginTop: 4 },
    dictEx: { ...type.small, color: colors.ink3, marginTop: 4, lineHeight: 18 },
    dictTip: { ...type.small, color: colors.limeInk, marginTop: 4, fontWeight: '600' },
    scanBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      minHeight: 50,
      marginTop: sp.lg,
      borderRadius: radius.md,
      backgroundColor: colors.lime,
    },
    scanBtnText: { fontSize: 16, fontWeight: '800', color: colors.onLime },
    scanDoneWrap: { marginTop: sp.md, gap: sp.sm },
    scanMetaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 4,
    },
    scanMetaText: { ...type.small, fontWeight: '700', color: colors.ink2 },
    scanMetaDot: { ...type.small, color: colors.ink4 },
    scanHeightNote: {
      ...type.small,
      fontSize: 12,
      lineHeight: 17,
      fontWeight: '600',
      color: colors.ink2,
      textAlign: 'center',
      marginTop: 2,
    },
    shortWallToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      minHeight: 42,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    shortWallToggleText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },
    scanTable: {
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanActionRow: { flexDirection: 'row', gap: sp.sm, marginTop: 4 },
    scanSubBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 44,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      paddingHorizontal: 10,
    },
    scanSubBtnPrimary: { backgroundColor: colors.limeDim, borderColor: colors.limeLine },
    scanSubBtnFull: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: radius.md,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanSubBtnText: { ...type.small, fontSize: 13.5, fontWeight: '700', color: colors.ink2 },
    scanSubBtnTextPrimary: { ...type.small, fontSize: 13.5, fontWeight: '800', color: colors.limeInk },
    planBox: { gap: sp.sm },
    planHeadRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: sp.sm },
    planTitle: { ...type.chip, fontSize: 14, color: colors.ink },
    planCap: { ...type.small, fontSize: 11.5, color: colors.ink3, flexShrink: 1, textAlign: 'right' },
    scanBridgeBox: { gap: sp.sm, marginTop: 4 },
    scanBridgeBtn: { minHeight: 46 },
    seedBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      marginTop: sp.md,
      paddingVertical: 10,
      paddingHorizontal: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    seedTitle: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.limeInk },
    seedText: { ...type.small, fontSize: 12, color: colors.ink2, marginTop: 2, lineHeight: 17 },
    seedClear: {
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    seedClearText: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.ink2 },
    seedGrid: {
      marginTop: sp.md,
      paddingVertical: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      flexDirection: 'row',
      alignItems: 'center',
    },
    seedCell: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
    seedCellVal: { fontSize: 17, lineHeight: 23, fontWeight: '800', color: colors.ink },
    seedCellLabel: { ...type.small, fontSize: 11, marginTop: 2, textAlign: 'center' },
    /* 3D 스캔 저장 목록 (자동 저장 · 이름/층수 수정 · 보내기 · 삭제) */
    savedToast: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: sp.sm,
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    savedToastText: { ...type.small, fontSize: 12.5, fontWeight: '800', color: colors.limeInk },
    walkBadge: {
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    walkBadgeText: { ...type.small, fontSize: 11, fontWeight: '800', color: colors.limeInk },
    savedList: { gap: sp.sm, marginTop: sp.md },
    savedItem: {
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      overflow: 'hidden',
    },
    savedItemOn: { borderColor: colors.limeLine },
    savedItemMain: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingVertical: 12,
      minHeight: 64,
    },
    savedNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    savedName: { ...type.bodyBold, fontSize: 15.5, flexShrink: 1 },
    savedFloorTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.limeDim,
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    savedFloorTagText: { fontSize: 11.5, fontWeight: '800', color: colors.limeInk },
    savedDate: { ...type.small, fontSize: 11.5, marginTop: 2 },
    savedMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 4, rowGap: 2, marginTop: 3 },
    savedMetaPiece: { ...type.small, fontSize: 12.5, fontWeight: '600', color: colors.ink2 },
    savedActions: {
      flexDirection: 'row',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    savedActionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 42,
    },
    savedActionText: { ...type.small, fontSize: 12.5, fontWeight: '700', color: colors.ink2 },
    savedActionTextDanger: { color: colors.danger },
    savedPanel: {
      gap: sp.sm,
      paddingHorizontal: sp.md,
      paddingTop: sp.sm,
      paddingBottom: sp.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.line,
    },
    savedPanelLabel: { ...type.small, fontWeight: '600', color: colors.ink3, marginBottom: -2 },
    savedEmpty: { alignItems: 'center', gap: 6, paddingVertical: sp.xl },
    savedEmptyText: { ...type.small, color: colors.ink3 },
    scanOpenHead: { flexDirection: 'row', alignItems: 'center', gap: sp.sm },
    scanOpenLabel: { ...type.small, fontSize: 11.5, color: colors.ink3 },
    scanOpenName: { ...type.bodyBold, fontSize: 15.5, marginTop: 1 },
    scanOpenClose: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      minHeight: 34,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    scanOpenCloseText: { ...type.small, fontSize: 12, fontWeight: '700', color: colors.ink2 },
    /* 스캔 항목 모드 태그 (도면 / 실제 질감) */
    savedModeTag: {
      paddingHorizontal: 7,
      paddingVertical: 2,
      borderRadius: radius.pill,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    savedModeTagText: { fontSize: 11, fontWeight: '700', color: colors.ink3 },
    /* 현장 사진 · 360° 파노라마 */
    photoBox: {
      gap: sp.sm,
      marginTop: 4,
      padding: sp.md,
      borderRadius: radius.lg,
      backgroundColor: colors.inset,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoRow: { gap: sp.sm, paddingVertical: 2 },
    photoThumbWrap: { width: 92, height: 92 },
    photoThumbBtn: {
      width: 92,
      height: 92,
      borderRadius: radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoThumb: { width: '100%', height: '100%' },
    photoPanoTag: {
      position: 'absolute',
      left: 5,
      top: 5,
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.pill,
      backgroundColor: 'rgba(14,15,16,0.78)',
      borderWidth: 1,
      borderColor: colors.limeLine,
    },
    photoPanoTagText: { fontSize: 10.5, fontWeight: '800', color: colors.limeInk },
    photoDel: {
      position: 'absolute',
      right: -6,
      top: -6,
      width: 24,
      height: 24,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(14,15,16,0.92)',
      borderWidth: 1,
      borderColor: colors.cardBorder2,
    },
    photoAddRow: { flexDirection: 'row', gap: sp.sm },
    photoAddBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      minHeight: 42,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.cardBorder,
    },
    photoAddText: { ...type.small, fontSize: 13, fontWeight: '800', color: colors.ink2 },
  }),
);
