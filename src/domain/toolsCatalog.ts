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
  | 'new-3d'
  | 'pay'
  | 'scan'
  | 'lidar3d'
  | 'ruler'
  | 'level'
  | 'stud'
  | 'mapping'
  | 'docscan'
  | 'tour'
  | 'noise'
  | 'sun'
  | 'pipemap'
  | 'defect'
  | 'receipt'
  | 'bolt'
  | 'counter'
  | 'bubble'
  | 'magnet'
  | 'geofence'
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
    id: 'new-3d',
    label: 'New 3D',
    title: 'New 3D',
    open: 'sheet',
    guide: {
      first: [
        '찍으면 360° 로드뷰까지 한 번에 만들어요.',
        '위의 「찍기」를 누르고 현장을 걸어 다니세요.',
      ],
      manual: [
        '「찍기」를 누르면 걷기 스캔 화면이 열려요. 시작 지점에 서서 「스캔 시작」을 누르고 천천히 걸어 다니세요.',
        'AR 라임 표시가 찍힌 곳을 알려 줘요. 빈 곳을 비추며 한 바퀴 돌면 구석까지 찍혀요.',
        '「스캔 끝내기」 뒤 「360° 로드뷰로 만들기」를 누르면 지점·화살표가 자동으로 붙은 360° 로드뷰가 만들어져요.',
        '「360° 로드뷰 만들기」는 최근 걷기 스캔 한 번으로 다시 만들 때 눌러요.',
        '아래 「만든 것」에서 로드뷰를 누르면 그 자리에서 걸어 다니듯 볼 수 있고, 3D 스캔을 누르면 3D로 열려요.',
        '만든 것은 이 기기에 저장돼요. 3D 스캔 목록은 「3D 라이다」와 같은 목록이에요.',
      ],
      caution: '걸으면서 비추세요. 계단은 천천히 오르내리고, 같은 자리를 오래 비추면 흔들려요.',
    },
  },
  {
    id: 'pay',
    label: '일당·정산',
    title: '일당·정산',
    open: 'sheet',
    guide: {
      first: [
        '날짜별로 품(공수)을 적으면 노무비를 자동으로 합산해요.',
        '일당·인원을 넣고 품 칩을 누르면 바로 시작돼요.',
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
        '방을 한 바퀴 훑으면 벽·바닥·문·창문 치수가 잡혀요.',
        '휴대폰에 맞는 스캔 화면이 자동으로 열려요 — 아이폰 프로는 방 스캔, 그 밖에는 걷기 스캔 360° 로드뷰.',
      ],
      manual: [
        '방 스캔(LiDAR) — 「방 스캔 시작」을 누르고 방을 한 바퀴 돌며 모서리까지 비추세요. 끝나면 2D 평면도·벽 치수·문·창문이 정리돼요.',
        '스캔 방식은 도면용(깔끔한 화이트)과 실제 질감(사진 느낌) 중 고릅니다. 질감 모드는 파일이 커질 수 있어요.',
        '걸으며 스캔 — 현관에서 계단까지 걸어 다니며 3D 공간을 만들고, 두 지점을 찍어 거리를 잴 수 있어요.',
        '결과에서 물량 계산기로 보내거나 수공간 견적 스튜디오로 요약을 넘길 수 있어요.',
        'USDZ 3D 파일·치수 JSON·요약을 공유하고, 저장 목록에서 이름·층수 수정, 현장 사진·360° 사진 추가, 삭제를 할 수 있어요.',
        '방 스캔은 LiDAR가 있는 아이폰 프로에서만 돼요. 다른 휴대폰은 걷기 스캔으로 360° 로드뷰를 만들어요. 저장된 스캔은 어느 기기에서나 열려요.',
      ],
      caution: '스캔 치수에는 추정값이 섞일 수 있어요. 정밀 발주 전 줄자로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'lidar3d',
    label: '3D 라이다',
    title: '3D 라이다',
    open: 'sheet',
    guide: {
      first: [
        '걸어 다니며 LiDAR 메시와 사진을 모아 폰 안에서 바로 3D 모델을 만들어요.',
        '「스캔 시작」 → 방을 천천히 한 바퀴 → 「스캔 끝내기」 → 「3D로 만들기」를 누르세요.',
      ],
      manual: [
        '1× 표준 렌즈로 AR 위치와 LiDAR 메시를 함께 모으며 프레임을 모아요. 시작 지점에서 「스캔 시작」을 누르세요.',
        '천천히 걸어 다니며 벽·바닥·천장을 화면에 비춰 주세요. 문·계단을 지나도 이어서 모아요.',
        '「스캔 끝내기」 뒤 「3D로 만들기」를 누르면 사진을 LiDAR 메시에 입혀 폰 안에서 텍스처 3D(USDZ)를 만들어요. 서버에 올리지 않아 요금이 없어요.',
        '완성되면 「AR로 보기」로 실제 공간에 1:1 크기로 띄워 걸어 다니며 보고, 「링크 공유」로 현장 밖에서도 볼 수 있는 링크(최대 60MB)를 만들어요.',
        'LiDAR가 없는 기기(아이폰 프로가 아닌 아이폰)는 “이 기기는 사진 모드로 스캔돼요” 안내와 함께 360° 로드뷰로 이어 드려요.',
        '3D 파일은 폰 안에만 저장돼요. 「링크 공유」를 누를 때만 라임 서버에 올라가요.',
      ],
      caution:
        '카메라·LiDAR가 본 면만 복원돼요. 가구 뒤처럼 가려진 곳은 비어 보이고, 3D 모양은 실측과 몇 cm 차이가 날 수 있어요. 정밀 발주 전 줄자로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'ruler',
    label: 'AR 줄자',
    title: 'AR 줄자',
    open: 'sheet',
    guide: {
      first: [
        '카메라로 두 지점을 찍으면 거리를 재는 AR 줄자예요.',
        '[점 찍기]로 첫 점을 찍고, 조준점을 옮겨 다시 찍으세요.',
      ],
      manual: [
        '카메라 화면 가운데 조준점이 생겨요. 첫 지점에 조준점을 맞추고 [점 찍기]를 누릅니다.',
        '다음 지점으로 옮겨 다시 [점 찍기]를 누르면 두 점 사이 거리가 cm·m로 나와요.',
        '구간 거리와 합계가 아래 카드에 나오고, 복사 버튼으로 치수를 클립보드에 담을 수 있어요.',
        '되돌리기로 마지막 점을 지우고, 새로 재기로 처음부터 다시 잴 수 있어요.',
        'ARKit 평면 추정으로 재는 값이라 몇 cm 오차가 날 수 있어요.',
      ],
      caution: '정밀 발주 치수는 실측 줄자로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'level',
    label: '카메라 레벨',
    title: '카메라 레벨',
    open: 'sheet',
    guide: {
      first: [
        '폰 카메라로 수평·수직을 맞추는 레이저 레벨이에요.',
        '십자선을 기준에 맞추면 ±0.5° 안에서 라임색으로 켜져요.',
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
    title: '각재 찾기',
    open: 'route',
    guide: {
      first: [
        '폰을 벽에 대고 움직여 속 각재 위치를 찾아요.',
        '벽이 없는 곳에서 먼저 기준 잡기(보정)를 해 주세요.',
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
        '프로젝터 매핑·엣지 블렌딩·가운데 정렬을 현장에서 따라 해요.',
        '현장 상황을 고르거나 사진으로 AI 진단을 받아 보세요.',
      ],
      manual: [
        '매핑 — 프로젝터 정렬 패턴을 쏘고 폰으로 찍어 4모서리를 맞춥니다. 좌표·마스크를 매드매퍼로 보낼 수 있어요.',
        '엣지 블렌딩 — 2대 프로젝터의 겹침 비율·감마·곡선을 조절해 이음새를 없앱니다.',
        '가운데 정렬 코치 — 증상을 고르면 무엇을 어떻게 움직일지 알려 줘요.',
        'AI 카메라 진단은 사진 한 장, 실시간 AI 코칭은 카메라로 비추는 동안 4~6초마다 자동으로 진단하고 음성으로 알려 줘요.',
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
        '계약서·견적서·영수증을 찍으면 펴서 글자와 금액을 읽어요.',
        '「문서 스캔 시작」을 누르고 문서를 화면에 맞춰 찍으세요.',
      ],
      manual: [
        '「문서 스캔 시작」을 누르면 카메라가 열립니다. 문서가 화면 안에 들어오면 테두리를 잡아 주고, 셔터를 누르면 자동으로 펴고 밝게 정리해요.',
        '여러 장을 찍을 때는 계속 찍고, 다 찍었으면 오른쪽 위 「저장」을 누르세요. 한 번에 최대 12쪽까지 글자를 읽어요.',
        '글자는 한국어를 우선으로 영어까지 읽어요. 금액·날짜·사업자번호 같은 숫자는 「금액 · 숫자」 카드에 큰 금액부터 모아 보여 줘요.',
        '「복사」로 글 전체를 클립보드에 담고 「글 공유」로 문자·카톡 등에 보내요. 「PDF 공유」는 여러 쪽을 한 파일로 묶어 보내요.',
        '스캔 결과는 앱 문서 폴더에 저장되고, 「최근 스캔」에서 다시 열거나 삭제할 수 있어요.',
      ],
      caution: 'OCR로 읽은 글·금액은 빠짐이나 오타가 있을 수 있어요. 계약·정산 전 원본과 한 번 더 대조하세요.',
    },
  },
  {
    id: 'tour',
    label: '360° 로드뷰',
    title: '360° 로드뷰',
    open: 'sheet',
    guide: {
      first: [
        '지점마다 한 바퀴 돌며 찍은 사진 위에 화살표를 놓아 걸어 다니며 보는 무료 투어예요.',
        '「새 현장 투어 만들기」로 시작하고, 안내하는 다음 지점을 그 자리에서 찍으세요.',
      ],
      manual: [
        '「새 현장 투어 만들기」로 현장을 하나 만들고, 지점 이름 칸을 채워요.',
        '기본 순서(현관 → 거실 → 주방 → 방 1 · 방 2 → 욕실 → 베란다 → 계단)로 다음에 찍을 곳을 알려 줘요. 다른 이름은 직접 넣거나 칸을 건너뛰면 돼요.',
        '그 자리에 서서 제자리에서 한 바퀴 돌며 찍어요. 360° 사진은 좌우로 끝없이 돌려 볼 수 있고, 일반 사진도 그대로 투어에 쓸 수 있어요.',
        '뷰어에서 보고 있는 방향에 「화살표 놓기」를 누르면 그 자리에 다음 지점으로 가는 화살표가 생겨요.',
        '화살표를 누르면 살짝 확대되며 그 지점으로 이동하고, 아래 지점 칩으로도 바로 점프해요.',
        '지점 이름·층은 「이름·층」에서 바꾸고, 지점을 지우면 이어져 있던 화살표도 함께 정리돼요.',
      ],
      caution: '360° 사진은 아이폰 파노라마·360° 카메라로 찍은 사진이 가장 좋아요. 사진을 이어 붙이는 자동 스티칭은 하지 않아요.',
    },
  },
  {
    id: 'noise',
    label: '소음 측정기',
    title: '소음 측정기',
    open: 'sheet',
    guide: {
      first: [
        '휴대폰 마이크로 주변 소음을 데시벨(dB)로 재는 소음 측정기예요.',
        '[측정 시작]을 누르고 현장 소음을 비춰 보세요. 80 dB를 넘으면 가볍게 진동해요.',
      ],
      manual: [
        '「측정 시작」을 누르면 마이크 권한을 묻고 바로 재기 시작해요. 측정 중에는 화면이 꺼지지 않아요.',
        '큰 숫자가 지금 소음(추정 dB), 아래에 최소·평균·최대와 최근 30샘플 막대 그래프가 나와요. 가로 기준선은 민원 위험 기준 80 dB예요.',
        '소음 단계는 조용함(45 미만) · 보통(45~65) · 공사 소음·주의(65~80) · 민원 위험(80 이상)으로 나눠요.',
        '80 dB를 위로 넘어설 때만 가벼운 진동이 한 번 울려요(4초에 한 번까지).',
        '일시정지·계속 측정으로 멈췄다 이어 가고, 초기화는 측정값을 0부터 다시 세요.',
        '휴대폰마다 마이크 감도가 달라서, 공인 소음계와 나란히 재 보며 「마이크 기준 보정」(+80~+120 dB)을 맞추면 좋아요.',
        '「민원 대비 기록 저장」에 현장명·메모와 사진 한 장을 붙여 저장하고, 저장한 기록은 복사·공유·삭제할 수 있어요.',
      ],
      caution: '휴대폰 마이크 기반 추정치예요. 공인 소음계·법적 측정용이 아니며, 실제 민원·법적 분쟁에는 인증 소음계 측정값을 쓰세요.',
    },
  },
  {
    id: 'sun',
    label: '채광·방위·높이',
    title: '채광·방위·높이',
    open: 'sheet',
    guide: {
      first: [
        '폰을 창 쪽으로 들면 창 방위와 지금 햇빛이 드는지 알려 줘요.',
        '계절 칩으로 햇빛 시간을 비교하고, 계단에서는 기압계로 높이 차이를 재요.',
      ],
      manual: [
        '나침반 — 폰 윗면을 창 밖으로 향하면 실시간 방위(진북 기준)가 남향·동향 같은 이름과 도수로 나와요. 8방위가 바뀔 때마다 가볍게 진동해요.',
        '센서가 없는 기기(웹)이거나 방위가 안 잡히면 「수동으로 맞추기」를 눌러 8방위 칩과 ±15° 버튼으로 창 방향을 직접 맞출 수 있어요.',
        '채광·태양 — 지금 위치(없으면 서울 기준)와 시각으로 태양 방위·고도를 계산해 이 창에 햇빛이 직접 드는지, 비스듬히 드는지, 그늘인지 보여 줘요. 궤적의 라임 점이 햇빛이 드는 때예요.',
        '계절 칩(지금 · 하지 · 춘·추분 · 동지)을 누르면 그 날의 일출·남중·일몰, 남중 고도와 햇빛 드는 시간대가 바로 바뀌어요. 커튼·조명·단열을 판단할 때 써 보세요.',
        '높이 — 「현재 높이를 0m로」를 눌러 기준점을 잡은 뒤 계단을 오르내리면 기압 변화로 상대 높이(m)와 약 몇 층인지 알려 줘요(3.0m ≈ 1층 참고).',
        'GPS 해발 고도는 위치 권한이 있을 때만 나오고, 실내·지하에서는 오차가 커요. 기압계가 없는 기기에서는 상대 높이 대신 안내가 나와요.',
      ],
      caution:
        '태양 위치는 간략 계산식이라 시각 ±1~2분·각도 ±1~2° 오차가 있어요. 기압계 높이는 날씨(기압) 변화에 따라 조금씩 달라져요. 정밀 설계·발주에는 실측·전문 장비를 함께 쓰세요.',
    },
  },
  {
    id: 'pipemap',
    label: '배관·전선 지도',
    title: '배관·전선 지도',
    open: 'sheet',
    guide: {
      first: [
        '가벽 덮기 전 벽 사진 위에 배관·전선 경로를 그려 둬요.',
        '카메라로 찍거나 보관함에서 고른 뒤, 사진을 눌러 점을 이어 그으세요.',
      ],
      manual: [
        '「카메라로 찍기」나 「보관함에서」로 벽 사진을 고릅니다. 가벽을 덮기 전에 찍어 두면 나중에 겹쳐 보기 좋아요.',
        '급수·배수·전선·통신·가스 중 종류를 고르고, 사진 위를 눌러 점을 이어 가면 점선이 생겨요. 「선 마침」으로 그 선을 마무리합니다.',
        '그은 경로를 누르면 메모 칸이 열려요. 글자로 적거나 「말로 메모 적기」로 말하면 글로 바뀝니다.',
        '벽 메모에 전체 참고 사항을 적고, 「복사」·「공유」로 요약을 보낼 수 있어요.',
        '기록은 자동 저장되고, 아래 「저장한 지도」에서 다시 열거나 지울 수 있어요.',
        '「겹쳐 보기」를 누르면 뒤 카메라 화면 위에 그 사진과 선이 겹쳐 보여요. +/− 로 사진을 진하게·흐리게 하며 같은 자리에서 맞춰 보세요.',
      ],
      caution: '사진 위에 직접 그린 참고 지도예요. 타공·철거 전에는 배관·전선 탐지기로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'defect',
    label: '하자 검수',
    title: '하자 검수',
    open: 'sheet',
    guide: {
      first: [
        '사진 한 장과 한마디로 하자를 찍어 하자표를 만들어요.',
        '「새 검수 시작」 → 사진 · 공정 · 한마디 → [하자 추가] 순서로 찍어요.',
      ],
      manual: [
        '「새 검수 시작」을 누르고 제목과 현장 이름(선택)을 적어요.',
        '「사진 찍기」나 「보관함」으로 하자 사진을 붙이고, 공정 칩(라임 공정 21종 + 기타)을 고릅니다.',
        '하자 내용 칸에 한 줄로 적거나 「한마디 말하기」를 눌러 말로 적어요. 위치(선택)도 적을 수 있어요.',
        '큰 「하자 추가」 버튼을 누르면 번호가 붙어 하자표에 들어가요. 연달아 찍으면서 이어서 추가하세요.',
        '하자표는 공정별로 자동으로 묶여 보이고, 「남음」을 누르면 「조치 완료」로 바뀝니다.',
        '「하자표 복사」·「공유」로 번호·위치·내용·조치 여부가 정리된 글을 보내요. 검수는 자동 저장되고 목록에서 다시 열 수 있어요.',
      ],
      caution: '사진과 받아쓴 글이 정확하지 않을 수 있어요. 공유 전에 내용과 조치 여부를 한 번 더 확인하세요.',
    },
  },
  {
    id: 'receipt',
    label: '영수증 지출',
    title: '영수증 지출',
    open: 'sheet',
    guide: {
      first: [
        '영수증을 찍으면 날짜·상호·품목·금액 초안을 뽑아 현장 지출에 넣어요.',
        '「영수증 찍기」로 스캔하거나 OCR 글을 붙여넣고, 현장을 골라 저장하세요.',
      ],
      manual: [
        '「영수증 찍기」는 아이폰 문서 스캔 카메라로 영수증을 펴서 찍고 글자를 읽어요(OCR).',
        '읽은 글에서 날짜·상호·품목·합계 금액을 찾아 아래 「저장 전 확인 · 수정」 폼에 채워요. 틀린 값은 직접 고치세요.',
        '글자를 못 읽었거나 웹·구형 빌드에서는 「글 붙여넣기」로 영수증 글을 붙여 초안을 뽑거나 직접 입력합니다.',
        '지출 종류(자재비 · 기타 지출 · 인건비·일당)와 메모를 고르고, 내가 관리자인 현장을 선택하세요.',
        '「현장 지출에 저장」을 누르면 고른 현장의 돈 원장에 지출로 들어가고, 현장 돈 원장을 바로 열 수 있어요.',
      ],
      caution: 'OCR로 읽은 금액·날짜는 틀릴 수 있어요. 저장 전에 영수증 원본과 꼭 대조하세요.',
    },
  },
  {
    id: 'bolt',
    label: '볼트 규격 체커',
    title: '볼트 규격 체커',
    open: 'sheet',
    guide: {
      first: [
        '카드·동전 같은 기준 물체와 나란히 놓고 찍어 규격을 대략 재요.',
        '기준 → 길이 → 굵이 순서로 사진 위 두 점씩 누르세요.',
      ],
      manual: [
        '볼트·피스·경첩 옆에 신용카드나 동전을 나란히 놓고 카메라로 찍어요. 같은 높이에서 평평하게 찍을수록 정확해요.',
        '「기준 물체」에서 사진에 놓은 것(카드 긴 변 85.6mm · 짧은 변 53.98mm · 500원 26.5mm · 100원 23.5mm · 50원 22mm · AA 건전지 50.5mm)을 고릅니다.',
        '「기준」을 고른 채 기준 물체의 양 끝을 두 번 눌러요. 이어서 「길이」로 길이 양 끝, 「굵이」로 굵이 양 끝을 누릅니다(경첩은 굵이를 건너뛰어도 돼요).',
        '결과에 실측 길이·굵이와 가까운 표준 규격 후보(예: M4×30 · 3.5×30 · 3인치 경첩)가 나와요.',
        '점을 잘못 찍었으면 「한 점 되돌리기」·「점 지우기」로 다시 재세요.',
      ],
      caution:
        '사진 거리 비율로 계산한 대략 추정치예요. 정밀 체결 전에는 버니어캘리퍼스 · 줄자로 반드시 실측하세요.',
    },
  },
  {
    id: 'counter',
    label: '자재 카운터',
    title: '자재 카운터',
    open: 'sheet',
    guide: {
      first: [
        '사진 위를 눌러 자재 개수를 품목별로 세어요.',
        '품목을 추가하고 사진을 누르면 그 자리에 번호 점이 찍혀요.',
      ],
      manual: [
        '「새로 세기 시작」 → 사진을 찍거나 고르고, 「새 품목 이름」에 품목을 적어 추가해요(예: 600x600 타일).',
        '목록에서 품목을 누르면 그 품목이 골라지고, 사진 위를 누를 때마다 그 품목의 점이 찍히며 1·2·3… 번호가 붙어요.',
        '품목마다 색이 달라 사진 위에서도 구분돼요. 품목 이름은 그 자리에서 고칠 수 있어요.',
        '사진에 찍지 않고 개수만 더하거나 뺄 때는 큰 −/+ 버튼을 써요. − 는 그 품목의 마지막 점을 되돌립니다.',
        '「요약 복사」·「공유」로 품목별 개수를 보내고, 기록은 자동 저장되어 「저장한 세기 기록」에서 다시 열 수 있어요.',
        '사람이 직접 누른 개수예요. 사진으로 자동으로 세어 주는 기능은 아직 없어요.',
      ],
      caution: '사람이 직접 누른 개수예요. 발주 전 수량을 한 번 더 확인하세요.',
    },
  },
  {
    id: 'bubble',
    label: '물방울 수평계',
    title: '물방울 수평계',
    open: 'sheet',
    guide: {
      first: [
        '폰을 평평하게 눕혀 2축 물방울로 수평을 봐요.',
        '배수 구배 모드와 0° 잡기(영점 보정)도 여기서 함께 써요.',
      ],
      manual: [
        '폰을 평평하게 눕혀 바닥·가구·가전 위에 대면 원형 물방울이 기울기를 보여 줘요. 기포가 가운데 고리 안에 들어오면 수평(±0.5°)이고, 들어올 때 가볍게 울려요.',
        '큰 숫자는 전체 기울기(°), 아래에는 가로·세로 두 축의 기울기(°)가 나와요.',
        '「배수 구배」 모드로 바꾸면 1/50(2%) · 1/80 · 1/100(1%) · 1/200 목표를 고르고, 실측 구배(%)·1/N 비율·1m당 mm 를 목표와 비교해요(±0.25%p).',
        '「0° 잡기」를 누르면 지금 자세가 영점(0°)이 돼요. 폰을 180° 돌려 놓아도 영점이 유지되고, 「영점 지우기」로 되돌려요.',
        '웹·가속도 센서가 없는 기기에서는 안내만 나와요. 화면을 켜 둔 동안 화면이 꺼지지 않아요.',
      ],
      caution:
        '휴대폰 가속도 센서 기준이라 ±0.5~1° 정도 오차가 있어요. 정밀 시공 기준은 레이저 레벨기·수평대로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'magnet',
    label: '금속 탐지기',
    title: '금속 탐지기',
    open: 'sheet',
    guide: {
      first: [
        '자기 센서 수치·파형·비프음으로 철근·철물·나사 위치를 찾아요.',
        '금속 없는 곳에서 「기준 잡기」 → 벽·바닥을 천천히 훑으세요.',
      ],
      manual: [
        '금속·전자기기에서 떨어진 평평한 곳에 폰을 두고 「기준 잡기」를 누르면 8샘플 평균으로 주변 자기장을 0으로 맞춰요.',
        '큰 숫자는 지금 자기장(μT), 그 아래 기존 대비 차이(μT)와 단계(조용 · 약한 반응 · 금속 반응 · 강한 반응)가 나와요.',
        '폰을 벽·바닥에 편평하게 대고 천천히 움직이면 수치와 파형이 올라가요. 막대가 솟는 자리가 철물·나사가 있는 곳이에요.',
        '차이가 8 μT를 넘으면 0.5초마다, 20 μT를 넘으면 0.22초마다 비프음과 가벼운 진동이 울려요. 비프음은 끌 수 있어요.',
        '다른 곳으로 옮겼을 때는 다시 「기준 잡기」를 눌러 그 자리 기준으로 맞추세요.',
        '각재 찾기와 달리 방향·각재 발견 기록 없이 자기장 수치와 파형만 크게 보여 주는 도구예요.',
      ],
      caution:
        '자기 센서 기반이라 폰 케이스 자석·카드·차키·스피커·전자기기 가까이에서는 잘못 반응해요. 타공 전에는 배관·전선 탐지기로 한 번 더 확인하세요.',
    },
  },
  {
    id: 'geofence',
    label: '출퇴근 알림',
    title: '출퇴근 알림',
    open: 'sheet',
    guide: {
      first: [
        '현장 반경 안에 들어가면 도착, 나가면 퇴근 알림을 보내 드려요.',
        '「내 현장」에서 위치를 지정하고 오른쪽 스위치를 켜면 시작돼요.',
      ],
      manual: [
        '맨 위 「현장 출퇴근 자동 알림」 스위치를 켜고, 위치 권한을 1단계(앱 사용 중) → 2단계(항상 허용) 순서로 허용하세요.',
        '「내 현장」에서 현장마다 「현재 위치로 지정」을 눌러 위도·경도를 잡고, 반경(50·100·200·300m)을 고르세요.',
        '현장 스위치를 켜면 아이폰이 그 반경을 지켜봐요. 들어가면 도착 알림, 나가면 퇴근 알림이 뜨고 오늘 출퇴근 기록에 진입·이탈 시각과 체류 시간이 남아요.',
        '같은 현장은 10분 안에 알림이 다시 울리지 않아요 — 지나가다가 잠깐 걸쳐도 한 번만 울려요.',
        '아이폰은 앱마다 지오펜스가 20곳까지만 등록돼서, 켠 현장 중 최대 15곳만 최근에 간 곳·지금 위치에서 가까운 곳부터 감시해요.',
        '「도착 알림 테스트」·「퇴근 알림 테스트」로 실제 현장에 가지 않아도 알림 문구와 기록 흐름을 확인할 수 있어요. 기록은 이 기기에만 저장돼요.',
      ],
      caution:
        '백그라운드 위치는 최신 아이폰 앱에서 「항상 허용」을 켜야 동작해요. 위치 오차로 경계 근처에서는 알림이 조금 늦거나 일찍 울릴 수 있어요.',
    },
  },
  {
    id: 'unit',
    label: '평·헤베·루베',
    title: '평·헤베·루베',
    open: 'sheet',
    guide: {
      first: [
        '가로·세로·높이로 평·헤베(㎡)·루베(㎥)를 바로 계산해요.',
        '치수를 넣고 단위는 mm·cm·m 중 고르세요.',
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
    title: '계단·경사',
    open: 'sheet',
    guide: {
      first: [
        '층고와 수평길이로 계단 단수·단높이·디딤판을 계산해요.',
        '층고와 수평길이를 입력하면 경사각도 바로 나와요.',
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
        '공간 크기와 타일 규격으로 필요한 장수·재단 치수를 계산해요.',
        '가로·세로와 타일 규격을 넣어 시작하세요.',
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
    title: '물량 계산',
    open: 'sheet',
    guide: {
      first: [
        '가로·세로·천장고로 도배지·타일·마루·페인트 물량을 계산해요.',
        '치수를 넣거나 3D 스캔 면적을 그대로 불러오세요.',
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
  items: ToolId[];
};

/** 위쪽 묶음은 아이폰 카메라·센서로 현장을 재는 계기, 아래쪽은 손으로 계산·기록하는 계산기 */
export const TOOL_GROUPS: readonly ToolGroup[] = [
  {
    id: 'sensor',
    title: '카메라·센서 계기',
    items: ['new-3d', 'scan', 'lidar3d', 'ruler', 'level', 'stud', 'mapping', 'docscan', 'tour', 'noise', 'sun', 'pipemap', 'defect', 'receipt', 'bolt', 'counter', 'bubble', 'magnet', 'geofence'],
  },
  {
    id: 'calc',
    title: '계산·기록',
    items: ['pay', 'unit', 'stair', 'tile', 'calc'],
  },
];

export function isSensorTool(id: ToolId): boolean {
  return TOOL_GROUPS.some((g) => g.id === 'sensor' && g.items.includes(id));
}

export type ToolGroupRows = {
  id: ToolGroupId;
  title: string;
  rows: ToolCatalogItem[][];
};

/** 두 묶음의 박스를 각각 columns 열 줄로 나눠 돌려준다 (그리드 화면이 그대로 그린다) */
export function groupedToolRows(columns: number = TOOL_GRID_COLUMNS): ToolGroupRows[] {
  return TOOL_GROUPS.map((g) => ({
    id: g.id,
    title: g.title,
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

  // New 3D — 화면(components/New3DTool.tsx)이 기기 안내를 직접 한 줄로 하고 목록은 그대로 보여 준다
  if (id === 'new-3d') return null;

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

  if (id === 'lidar3d') {
    if (env.platform === 'ios') return null;
    return {
      title: FALLBACK_TITLE,
      body: web
        ? '3D 라이다는 LiDAR가 있는 아이폰 프로 앱에서만 폰 안에서 3D로 만들어요. 3D 스캔에 저장된 결과는 아래에서 그대로 볼 수 있어요.'
        : '3D 라이다는 LiDAR가 있는 아이폰 프로에서만 폰 안에서 3D로 만들어요. 치수를 직접 넣어 계산할 수도 있어요.',
      manualTool: 'calc',
      manualLabel: '치수 직접 넣어 계산하기',
    };
  }

  if (id === 'ruler') {
    if (!web && env.walkNative === true && env.arSupported !== false) return null;
    return {
      title: FALLBACK_TITLE,
      body: 'AR 줄자는 AR을 지원하는 아이폰에서만 열려요. 대신 치수를 직접 넣어 계산할 수 있어요.',
      manualTool: 'calc',
      manualLabel: '치수 직접 넣어 계산하기',
    };
  }

  if (id === 'level') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '카메라 레벨은 카메라와 기울기 센서가 있는 휴대폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }

  if (id === 'stud') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '각재 찾기는 자기 센서가 있는 휴대폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }

  if (id === 'tour') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '360° 로드뷰 투어는 사진을 찍는 휴대폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }

  // mapping — 사진 업로드·패턴·4점 핀·계산은 웹에서도 동작하므로 막지 않는다
  if (id === 'noise') {
    if (!web) return null;
    return {
      title: FALLBACK_TITLE,
      body: '소음 측정기는 마이크가 있는 아이폰 앱에서만 써요. 웹에서는 열 수 없어요.',
      manualTool: null,
      manualLabel: null,
    };
  }
  // sun — 나침반·태양 위치·높이: 센서가 없어도 수동 방위 + 서울 기준 계산으로 동작하므로 막지 않는다
  if (id === 'sun') return null;
  // geofence — 웹·구형 빌드에서도 화면은 열리고 모의 테스트·기록은 동작한다(화면이 직접 안내)
  if (id === 'geofence') return null;
  if (id === 'docscan') {
    if (env.platform === 'ios') return null;
    return {
      title: FALLBACK_TITLE,
      body: web
        ? '문서 스캔은 카메라가 있는 아이폰 앱에서만 써요. 웹에서는 열 수 없어요. 견적서·계약서는 사진 앱으로 찍어 두고 금액을 직접 넣어 계산할 수 있어요.'
        : '문서 스캔은 아이폰 앱에서만 써요.',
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
