/**
 * 현장 도구 메뉴 — 도구 목록 · 네모 박스 그리드 정렬 · 처음 안내(가이드) · 설명서 데이터
 *
 *  · 도구 메뉴 탭(/tools)은 이 목록을 2열 네모 박스 그리드로 그린다 (UI 는 (tabs)/tools.tsx).
 *  · 박스를 누르면 바로 전체 화면(/tool/[id]) 또는 전용 라우트(/stud-finder)로 연다.
 *  · 각 도구를 처음 열 때만 반투명 가이드(first)가 뜨고, 상단 ? 설명서 버튼으로 manual 을 다시 연다.
 *  · 보았는지 여부는 AsyncStorage `laim:tool-guides:v1` 에 도구 id 별로 저장한다(toolGuideStorage.ts).
 *  · 이 파일은 React Native 를 쓰지 않는 순수 모듈이라 node 테스트(tests/toolsCatalog.test.mjs)로 검증한다.
 */

import type { CalcSeed } from './roomplan';

export type ToolId =
  | 'pay'
  | 'scan'
  | 'ruler'
  | 'level'
  | 'stud'
  | 'mapping'
  | 'docscan'
  | 'unit'
  | 'stair'
  | 'tile'
  | 'calc';

/** 도구 메뉴 그리드 열 수 — 아이콘(실물 모양)이 또렷하게 보이도록 2열 */
export const TOOL_GRID_COLUMNS = 2;

/** 처음 안내를 보았는지 저장하는 AsyncStorage 키 */
export const TOOL_GUIDE_STORAGE_KEY = 'laim:tool-guides:v1';

export type ToolGuide = {
  /** 처음 안내 2~4줄 — 도구를 처음 열었을 때 반투명 시트에 보여 준다 */
  first: string[];
  /** 설명서 4~8줄 — 상단 ? 버튼으로 언제든 다시 연다 */
  manual: string[];
  /** 한계·주의 한 줄 — 안내·설명서 맨 아래에 따로 보여 준다 */
  caution: string;
};

export type ToolCatalogItem = {
  id: ToolId;
  /** 그리드 박스 아이콘 아래 짧은 이름 */
  label: string;
  /** 전체 화면 상단 `LAIM · <제목>` · 설명서 제목 */
  title: string;
  /** 'sheet' = /tool/[id] 전체 화면, 'route' = 별도 라우트(/stud-finder, 다른 브랜치에서 합쳐짐) */
  open: 'sheet' | 'route';
  guide: ToolGuide;
};

export const TOOL_CATALOG: readonly ToolCatalogItem[] = [
  {
    id: 'pay',
    label: '일당·정산',
    title: '품셈 · 일당 정산',
    open: 'sheet',
    guide: {
      first: [
        '날짜별로 품(공수)을 한 줄씩 적으면 날마다 노무비를 더해 자동으로 합산해요.',
        '세전 그대로 / 3.3% 공제 / VAT +10% 중 골라 실수령·청구액을 확인하세요.',
        '식대·경비는 노무비에 더해 따로 계산되고, 기록은 앱을 꺼도 남아요.',
      ],
      manual: [
        '일당(원)과 인원(명)을 넣습니다.',
        '날짜는 오늘로 시작해요. ‹ › 로 날짜를 바꾸고, 날짜를 누르면 오늘로 돌아옵니다.',
        '품 칩(0.5 · 1 · 1.5 · 2 · 2.5 · 3품)을 누르면 그 날짜로 한 줄이 추가돼요. 같은 날짜에 여러 줄도 됩니다.',
        '줄마다 일당 × 품 × 인원으로 노무비를 계산해 날짜별로 더하고, 총 품 합계와 총 노무비를 보여 줘요.',
        '식대/경비(원)를 넣고 정산 방식(세전 그대로 · 3.3% 공제 · VAT +10%)을 고르면 최종 금액이 나와요.',
        '기록은 자동 저장되고, 아래 「초기화」로 모두 지울 수 있어요.',
      ],
      caution: '계산은 참고용이에요. 실제 지급·청구 전 계약 조건과 세무 처리를 한 번 더 확인하세요.',
    },
  },
  {
    id: 'scan',
    label: '3D 스캔',
    title: '3D 스캔',
    open: 'sheet',
    guide: {
      first: [
        '아이폰 프로(LiDAR)로 방을 한 바퀴 훑으면 벽·바닥·문·창문 치수가 잡혀요.',
        '방 스캔은 LiDAR, 걸으며 스캔은 걷는 동안 프레임을 모아 3D로 만들어요.',
        '스캔은 자동 저장되고, 저장된 스캔에서 평면도·치수·물량·견적 연동을 다시 열 수 있어요.',
      ],
      manual: [
        '방 스캔(LiDAR) — 「방 스캔 시작」을 누르고 방을 한 바퀴 돌며 모서리까지 비추세요. 끝나면 2D 평면도·벽 치수·문·창문이 정리돼요.',
        '스캔 방식은 도면용(깔끔한 화이트)과 실제 질감(사진 느낌, iOS 17 이상) 중 고릅니다. 질감 모드는 파일이 커질 수 있어요.',
        '걸으며 스캔(빌드 21+) — 현관에서 계단까지 걸어 다니며 3D 공간을 만들고, 두 지점을 찍어 거리를 잴 수 있어요.',
        '결과에서 물량 계산기로 보내거나 수공간 견적 스튜디오로 요약을 넘길 수 있어요.',
        'USDZ 3D 파일·치수 JSON·요약을 공유하고, 저장 목록에서 이름·층수 수정, 현장 사진·360° 사진 추가, 삭제를 할 수 있어요.',
        '새 스캔은 LiDAR가 있는 아이폰 프로에서만 돼요. 다른 기기에서는 저장된 스캔만 열려요.',
      ],
      caution: '스캔 치수에는 추정값이 섞일 수 있어요. 정밀 발주 전 줄자로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'ruler',
    label: 'AR 줄자',
    title: 'AR 줄자',
    open: 'sheet',
    guide: {
      first: [
        '카메라 가운데 조준점을 벽·바닥에 맞춰 두 지점을 찍으면 거리를 재요.',
        '[점 찍기] → 조준점 옮기기 → [점 찍기], 그러면 cm·m로 바로 나와요.',
        '여러 구간을 이어 재면 합계도 보여 주고, 결과를 복사할 수 있어요.',
      ],
      manual: [
        '카메라 화면 가운데 조준점이 생겨요. 첫 지점에 조준점을 맞추고 [점 찍기]를 누릅니다.',
        '다음 지점으로 옮겨 다시 [점 찍기]를 누르면 두 점 사이 거리가 cm·m로 나와요.',
        '구간 거리와 합계가 아래 카드에 나오고, 복사 버튼으로 치수를 클립보드에 담을 수 있어요.',
        '되돌리기로 마지막 점을 지우고, 새로 재기로 처음부터 다시 잴 수 있어요.',
        'ARKit 평면 추정으로 재는 값이라 몇 cm 오차가 날 수 있어요.',
      ],
      caution: '정밀 발주 치수는 실측 줄자로 한 번 더 확인하세요. (빌드 21+ 필요)',
    },
  },
  {
    id: 'level',
    label: '카메라 레벨',
    title: '카메라 레이저 레벨',
    open: 'sheet',
    guide: {
      first: [
        '폰을 들고 카메라 화면 위 십자선을 수평·수직 기준에 맞추세요.',
        '각도가 ±0.5° 안에 들면 선이 라임색으로 켜지고 “틱” 진동이 울려요.',
        '아래 버튼으로 수평 ↔ 수직을 바꾸고, 전원 버튼을 누르면 꺼져요.',
      ],
      manual: [
        '수평 모드 — 폰을 세워 가로 십자선을 벽·문틀·창틀의 수평 라인에 맞춥니다.',
        '수직 모드 — 폰을 세로로 세워 세로 십자선을 문틀·기둥의 수직 라인에 맞춥니다.',
        '각도가 ±0.5° 안에 들어오면 선이 라임색으로 켜지고 한 번 “틱” 진동이 울립니다(벗어났다 다시 들어올 때만).',
        '위쪽 큰 숫자는 현재 모드의 오차, 그 아래는 좌우(롤)·앞뒤(피치) 기울기입니다.',
        '카메라 권한이 필요하고, 화면을 켜 둔 동안 화면이 꺼지지 않아요.',
      ],
      caution:
        '휴대폰 가속도 센서 기준이라 ±0.5~1° 정도 오차가 있을 수 있어요. 정밀 시공 기준은 레이저 레벨기로 한 번 더 확인해 주세요.',
    },
  },
  {
    id: 'stud',
    label: '각재 찾기',
    title: '벽 속 각재 찾기',
    open: 'route',
    guide: {
      first: [
        '폰을 벽에 평평하게 대고 천천히 움직여 각재(스터드) 위치를 찾아요.',
        '처음 한 번은 벽이 없는 곳에서 기준 잡기(보정)를 해 주세요.',
        '각재가 지나가면 게이지가 솟고 진동으로 알려 줘요.',
      ],
      manual: [
        '각재 찾기는 폰의 자기 센서를 써서 벽 안의 목재·금속 각재를 찾아요.',
        '벽이 없는 곳에서 기준 잡기를 눌러 보정하세요.',
        '폰을 벽에 평평하게 붙이고, 벽면과 수직으로 천천히 움직이면 값이 변해요.',
        '게이지가 솟고 진동이 울리면 그 자리가 각재 위치예요. 민감도로 반응 폭을 조절할 수 있어요.',
        '두꺼운 석고·금속 배관·전선이 지나가는 자리에서는 값이 다르게 나올 수 있어요.',
      ],
      caution: '드릴·타공 전에는 배관·전선 위치를 한 번 더 확인하세요.',
    },
  },
  {
    id: 'mapping',
    label: '프로젝터 매핑',
    title: '프로젝터 매핑',
    open: 'sheet',
    guide: {
      first: [
        '프로젝터 매핑·2대 엣지 블렌딩·가운데 정렬을 현장에서 하나씩 따라 해요.',
        '현장 상황을 3개 고르면 무엇을 먼저 볼지 순서를 알려 줘요.',
        '사진을 찍어 AI 진단을 받거나, 실시간 AI 코칭으로 말하며 맞출 수 있어요.',
      ],
      manual: [
        '매핑 — 프로젝터 정렬 패턴을 쏘고 폰으로 찍어 4모서리를 맞춥니다. 좌표·마스크를 매드매퍼로 보낼 수 있어요.',
        '엣지 블렌딩 — 2대 프로젝터의 겹침 비율·감마·곡선을 조절해 이음새를 없앱니다.',
        '가운데 정렬 코치 — 증상을 고르면 무엇을 어떻게 움직일지 알려 줘요.',
        'AI 카메라 진단은 사진 한 장, 실시간 AI 코칭은 카메라로 비추는 동안 4~6초마다 자동으로 진단하고 음성으로 알려 줘요.',
        '사용법 탭에 매핑 단계별 안내가 정리돼 있어요.',
      ],
      caution: 'AI 진단·실시간 코칭은 인터넷 연결과 카메라·마이크 권한이 필요해요.',
    },
  },
  {
    id: 'docscan',
    label: '문서 스캔',
    title: '문서 스캔',
    open: 'sheet',
    guide: {
      first: [
        '계약서·견적서·영수증·명함·자재 계산서를 카메라로 찍으면 테두리를 자동으로 맞춰 펴요.',
        '찍은 문서의 글자와 금액을 읽어서(OCR) 숫자를 라임색으로 강조해 보여 드려요.',
        '글은 복사·공유하고 PDF로도 저장·공유할 수 있어요. 최근 스캔은 이 기기에 남아요.',
      ],
      manual: [
        '「문서 스캔 시작」을 누르면 카메라가 열립니다. 문서가 화면 안에 들어오면 테두리를 잡아 주고, 셔터를 누르면 자동으로 펴고 밝게 정리해요.',
        '여러 장을 찍을 때는 계속 찍고, 다 찍었으면 오른쪽 위 「저장」을 누르세요. 한 번에 최대 12쪽까지 글자를 읽어요.',
        '글자는 한국어를 우선으로 영어까지 읽어요. 금액·날짜·사업자번호 같은 숫자는 「금액 · 숫자」 카드에 큰 금액부터 모아 보여 줘요.',
        '「복사」로 글 전체를 클립보드에 담고 「글 공유」로 문자·카톡 등에 보내요. 「PDF 공유」는 여러 쪽을 한 파일로 묶어 보내요.',
        '스캔 결과는 앱 문서 폴더에 저장되고, 「최근 스캔」에서 다시 열거나 삭제할 수 있어요.',
        '글자 읽기(OCR)는 빌드 23 이상에서 동작해요. 이전 빌드에서는 스캔 이미지와 PDF만 저장·공유돼요.',
      ],
      caution: 'OCR로 읽은 글·금액은 빠짐이나 오타가 있을 수 있어요. 계약·정산 전 원본과 한 번 더 대조하세요.',
    },
  },
  {
    id: 'unit',
    label: '평·헤베·루베',
    title: '평 · 헤베 · 루베',
    open: 'sheet',
    guide: {
      first: [
        '가로·세로·높이를 넣으면 평·헤베(㎡)·루베(㎥)가 한 번에 나와요.',
        '입력 단위는 mm·cm·m 중 골라 바꿀 수 있어요.',
        '아래 빠른 변환에서 평 ↔ 헤베도 바로 계산해요.',
      ],
      manual: [
        '계산 종류는 평·헤베(면적) / 루베(체적) / 둘 다 보기 중 고르세요.',
        '입력 단위를 mm·cm·m 중 고르면 입력한 치수가 그 단위로 바뀝니다.',
        '가로 × 세로 = 헤베(㎡), 1평 ≈ 3.3058㎡, 가로 × 세로 × 높이 = 루베(㎥)로 계산해요.',
        '루베 결과 아래에는 1톤 트럭으로 몇 대분인지 참고치가 나와요.',
        '빠른 평 ↔ 헤베 변환에 숫자를 넣으면 반대쪽이 바로 바뀝니다.',
      ],
      caution: '1평 = 3.3058㎡ 기준이에요. 거래·계약 시에는 현장 기준을 한 번 더 확인하세요.',
    },
  },
  {
    id: 'stair',
    label: '계단·경사',
    title: '계단 · 경사',
    open: 'sheet',
    guide: {
      first: [
        '층고와 수평길이를 넣으면 권장 단수·단높이·디딤판을 계산해요.',
        '경사각(°)과 경사도(%)도 바로 나와요.',
        '「쾌적 범위 / 조정 권장」 표시로 계단이 편한지 확인하세요.',
      ],
      manual: [
        '층고(mm)에 바닥에서 윗층 바닥까지 높이를, 수평길이에 계단이 차지하는 가로 길이를 넣으세요.',
        '목표 단높이(mm)를 넣으면 그에 가까운 단수를 계산해요. 기본 180mm.',
        '권장 단수·단높이(R)·디딤판(T)과 경사각(°)·경사도(%)가 나와요.',
        '보폭 지수(2R + T)가 590~660mm이고 단높이가 200mm 이하면 「쾌적 범위」로 표시돼요.',
        '높이 ÷ 수평길이로 경사도를 구해요.',
      ],
      caution: '건축법·시공 기준에는 별도 규정이 있을 수 있어요. 최종 도면 전 기준을 확인하세요.',
    },
  },
  {
    id: 'tile',
    label: '타일 분할',
    title: '타일 분할',
    open: 'sheet',
    guide: {
      first: [
        '공간 가로·세로와 타일 규격을 고르면 필요한 장수와 첫장 재단 치수를 계산해요.',
        '줄눈(mm)을 넣으면 줄눈 폭까지 반영해요.',
        '끝 조각이 100mm 미만이면 경고가 떠요.',
      ],
      manual: [
        '공간가로·공간세로·줄눈(mm)을 넣고 타일 규격(600×600, 300×600, 600×1200, 800×800)을 고르세요.',
        '장수는 공간 크기 ÷ (타일 + 줄눈) 올림으로 계산하고, +10% 로스 수량도 함께 보여 줘요.',
        '가로 첫장·세로 첫장은 중앙 대칭 배치 기준 양 끝 조각 크기예요.',
        '양 끝 조각이 100mm 미만이면 경고가 뜨고, 중앙선을 타일 반 장 이동해 재단하라고 안내해요.',
        '마루 분할에도 같은 계산을 쓸 수 있어요.',
      ],
      caution: '실제 재단 전 현장 실측과 벽 수평·수직을 한 번 더 확인하세요.',
    },
  },
  {
    id: 'calc',
    label: '물량 계산',
    title: '자재 물량 계산',
    open: 'sheet',
    guide: {
      first: [
        '가로·세로·천장고를 넣으면 도배지·타일·마루·페인트·석고보드·실리콘·몰탈·퍼티 물량을 계산해요.',
        '「품목·규격 편집」에서 품목을 켜고 끄거나 새 품목을 추가하고, 규격(1박스 면적·가로×세로·한 박스 장수)을 바꿀 수 있어요.',
        '로스율(5·10·15%)을 고르면 여유분까지 더해요.',
        '3D 스캔에서 「물량 계산기로 보내기」로 넘어오면 스캔 면적을 그대로 써요.',
      ],
      manual: [
        '가로·세로·천장고(m)를 넣거나, 3D 스캔에서 보내면 스캔 면적으로 채워져요.',
        '3D 스캔에서 보낸 경우 「스캔 면적 그대로」와 「가로×세로 직접」 중 입력 방식을 고를 수 있어요.',
        '로스율 +5·10·15% 중 고르면 모든 물량에 여유분이 붙어요. 수량 직접 품목은 그대로예요.',
        '기본 품목은 실크 도배지(1롤 15㎡) · 타일(600×600, 1박스 4장 1.44㎡) · 강마루(1박스 3.2㎡) · 수성 페인트(1통 18㎡) · 석고보드 9.5T(1장 1.62㎡) · 실리콘(1본 3.5㎡) · 몰탈(1포 0.8㎡) · 퍼티(1통 16㎡) 기준이에요.',
        '「품목·규격 편집」에서 품목 추가·삭제(기본 품목은 켜고 끄기)·규격 변경·기본값 되돌리기를 할 수 있고, 바뀐 내용은 이 기기에 저장돼요.',
        '계산 대상은 바닥 · 벽 · 벽+천장(벽면+천장=바닥 면적) · 전체(벽면+천장+바닥) · 수량 직접 중에서 고를 수 있어요.',
        '벽면은 문·창문 면적을 빼지 않은 겉면적이에요.',
      ],
      caution: '자재 규격·1박스 면적은 브랜드마다 달라요. 발주 전 실제 제품 규격을 확인하세요.',
    },
  },
] as const;

export const TOOL_IDS: readonly ToolId[] = TOOL_CATALOG.map((t) => t.id);

export function isToolId(v: unknown): v is ToolId {
  return typeof v === 'string' && (TOOL_IDS as readonly string[]).includes(v);
}

export function getTool(id: ToolId): ToolCatalogItem {
  const found = TOOL_CATALOG.find((t) => t.id === id);
  if (!found) throw new Error(`unknown tool: ${id}`);
  return found;
}

/** 그리드 줄 나누기 — 앞에서부터 columns 개씩 묶는다 (마지막 줄은 모자랄 수 있다) */
export function chunkRows<T>(items: readonly T[], columns: number = TOOL_GRID_COLUMNS): T[][] {
  const cols = Math.max(1, Math.floor(columns));
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }
  return rows;
}

/** 박스가 그리드 한 줄에서 차지하는 비율 (마지막 줄의 빈칸을 같은 너비로 채우려고) */
export function gridItemWidthPercent(columns: number = TOOL_GRID_COLUMNS): string {
  const cols = Math.max(1, Math.floor(columns));
  return `${100 / cols}%`;
}

/* ───── 그리드 두 묶음 — 위: 카메라·센서 계기 / 아래: 계산·기록 ───── */

export type ToolGroupId = 'sensor' | 'calc';

export type ToolGroup = {
  id: ToolGroupId;
  title: string;
  caption: string;
  items: ToolId[];
};

/** 위쪽 묶음은 아이폰 카메라·센서로 현장을 재는 계기, 아래쪽은 손으로 계산·기록하는 계산기 */
export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    id: 'sensor',
    title: '카메라·센서 계기',
    caption: '아이폰 카메라·센서로 재는 도구',
    items: ['scan', 'ruler', 'level', 'stud', 'mapping', 'docscan'],
  },
  {
    id: 'calc',
    title: '계산·기록',
    caption: '숫자만 넣으면 바로 계산',
    items: ['pay', 'unit', 'stair', 'tile', 'calc'],
  },
];

export function isSensorTool(id: ToolId): boolean {
  return TOOL_GROUPS.some((g) => g.id === 'sensor' && g.items.includes(id));
}

export type ToolGroupRows = {
  id: ToolGroupId;
  title: string;
  caption: string;
  rows: ToolCatalogItem[][];
};

/** 두 묶음의 박스를 각각 columns 열 줄로 나눠 돌려준다 (그리드 화면이 그대로 그린다) */
export function groupedToolRows(columns: number = TOOL_GRID_COLUMNS): ToolGroupRows[] {
  return TOOL_GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
    caption: g.caption,
    rows: chunkRows(
      g.items.map((id) => getTool(id)),
      columns,
    ),
  }));
}

/* ───── 카메라·센서가 없는 기기(웹·구형·빌드 미지원)에서의 짧은 안내 ───── */

export type ToolRuntimeEnv = {
  /** 'ios' | 'android' | 'web' */
  platform: string;
  /** LaimWalk 네이티브(AR 줄자·걸으며 스캔) 사용 가능 여부 */
  walkNative?: boolean;
  /** ARWorldTracking 지원 여부 */
  arSupported?: boolean;
};

export type ToolFallback = {
  title: string;
  body: string;
  /** 수동 입력길로 보낼 도구 (있으면 버튼을 띄운다) */
  manualTool: ToolId | null;
  manualLabel: string | null;
};

const FALLBACK_TITLE = '이 기기에서는 카메라·센서를 쓸 수 없어요';

/**
 * 기기·웹 환경에서 그 도구를 쓸 수 없으면 짧은 안내를, 쓸 수 있으면 null 을 돌려준다.
 *  · 계산·기록 도구는 어디서나 동작하므로 항상 null.
 *  · 3D 스캔·AR 줄자는 사진 대신 '치수 직접 넣기'(물량 계산) 로 이어지는 길을 함께 안내한다.
 */
export function toolFallbackNotice(id: ToolId, env: ToolRuntimeEnv): ToolFallback | null {
  const web = env.platform === 'web';
  if (!isSensorTool(id)) return null;

  if (id === 'scan') {
    if (env.platform === 'ios') return null;
    return {
      title: FALLBACK_TITLE,
      body: web
        ? '3D 스캔은 LiDAR가 있는 아이폰 프로 앱에서만 새로 스캔할 수 있어요. 저장된 스캔은 아래에서 그대로 볼 수 있고, 현장 사진은 카메라로 찍어 두고 치수를 직접 넣어 계산할 수 있어요.'
        : '3D 스캔은 LiDAR가 있는 아이폰 프로에서만 새로 스캔할 수 있어요. 치수를 직접 넣어 계산할 수도 있어요.',
      manualTool: 'calc',
      manualLabel: '치수 직접 넣어 계산하기',
    };
  }

  if (id === 'ruler') {
    if (!web && env.walkNative === true && env.arSupported !== false) return null;
    return {
      title: FALLBACK_TITLE,
      body: 'AR 줄자는 AR을 지원하는 아이폰(빌드 21+)에서만 열려요. 대신 치수를 직접 넣어 계산할 수 있어요.',
      manualTool: 'calc',
      manualLabel: '치수 직접 넣어 계산하기',
    };
  }

  if (id === 'level') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '카메라 레이저 레벨은 카메라와 기울기 센서가 있는 휴대폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }

  if (id === 'stud') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '벽 속 각재 찾기는 자기 센서가 있는 휴대폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }

  // mapping — 사진 업로드·패턴·4점 핀·계산은 웹에서도 동작하므로 막지 않는다
  if (id === 'docscan') {
    if (env.platform === 'ios') return null;
    return {
      title: FALLBACK_TITLE,
      body: web
        ? '문서 스캔은 카메라가 있는 아이폰 앱에서만 써요. 웹에서는 열 수 없어요. 견적서·계약서는 사진 앱으로 찍어 두고 금액을 직접 넣어 계산할 수 있어요.'
        : '문서 스캔은 아이폰 앱(빌드 23+)에서만 써요.',
      manualTool: null,
      manualLabel: null,
    };
  }
  return null;
}

/* ───── 처음 안내(가이드) 보았는지 판정 · 저장 문자열 ───── */

export type GuideSeenMap = Record<string, true>;

/** AsyncStorage 에서 읽은 문자열을 안전하게 해석한다. 깨진 값은 '본 적 없음'으로 본다 */
export function parseGuideSeen(raw: string | null | undefined): GuideSeenMap {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: GuideSeenMap = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isToolId(key) && value === true) out[key] = true;
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeGuideSeen(seen: GuideSeenMap): string {
  const clean: GuideSeenMap = {};
  for (const id of TOOL_IDS) {
    if (seen[id]) clean[id] = true;
  }
  return JSON.stringify(clean);
}

export function isGuideSeen(seen: GuideSeenMap | null | undefined, id: ToolId): boolean {
  return !!seen && seen[id] === true;
}

/** 도구 하나를 '보았다'로 표시한 새 맵 (원본은 바꾸지 않는다) */
export function markGuideSeen(seen: GuideSeenMap | null | undefined, id: ToolId): GuideSeenMap {
  const next: GuideSeenMap = { ...(seen ?? {}) };
  next[id] = true;
  return next;
}

/**
 * 처음 열었을 때 안내를 띄울지.
 * seen === null 은 아직 저장소에서 읽기 전이므로 띄우지 않는다(깜빡임 방지).
 */
export function shouldShowFirstGuide(seen: GuideSeenMap | null | undefined, id: ToolId): boolean {
  if (!seen) return false;
  return !isGuideSeen(seen, id);
}

/** 처음 안내 · 설명서 버튼에 쓸 줄 묶음 (first 는 2~4줄, manual 은 4~8줄 범위인지 테스트로 확인) */
export function guideLines(id: ToolId, mode: 'first' | 'manual'): { title: string; lines: string[]; caution: string } {
  const tool = getTool(id);
  return {
    title: tool.title,
    lines: mode === 'first' ? [...tool.guide.first] : [...tool.guide.manual],
    caution: tool.guide.caution,
  };
}

/* ───── 3D 스캔 → 물량 계산 도구로 넘기는 값 (라우트 파라미터용) ───── */

export function encodeCalcSeed(seed: CalcSeed): string {
  return JSON.stringify(seed);
}

/** 라우트 파라미터로 받은 문자열을 CalcSeed 로 되돌린다. 형식이 안 맞으면 null */
export function decodeCalcSeed(raw: string | string[] | null | undefined): CalcSeed | null {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (!text) return null;
  try {
    const v: unknown = JSON.parse(text);
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    if (o.source !== 'scan') return null;
    const nums = [
      'floorSqm',
      'wallSqm',
      'openingAreaSqm',
      'heightM',
      'perimeterM',
      'rectW',
      'rectD',
      'wallCount',
      'doors',
      'windows',
      'openings',
    ] as const;
    for (const k of nums) {
      if (typeof o[k] !== 'number' || !Number.isFinite(o[k] as number)) return null;
    }
    if (typeof o.floorEstimated !== 'boolean') return null;
    return {
      source: 'scan',
      floorSqm: o.floorSqm as number,
      wallSqm: o.wallSqm as number,
      openingAreaSqm: o.openingAreaSqm as number,
      heightM: o.heightM as number,
      perimeterM: o.perimeterM as number,
      rectW: o.rectW as number,
      rectD: o.rectD as number,
      wallCount: o.wallCount as number,
      doors: o.doors as number,
      windows: o.windows as number,
      openings: o.openings as number,
      floorEstimated: o.floorEstimated as boolean,
    };
  } catch {
    return null;
  }
}

/** 도구 전체 화면 경로 — 그리드에서 박스를 누르면 이 주소로 이동한다 (stud 는 별도 라우트) */
export function toolRoutePath(id: ToolId): string {
  return id === 'stud' ? '/stud-finder' : `/tool/${id}`;
}
